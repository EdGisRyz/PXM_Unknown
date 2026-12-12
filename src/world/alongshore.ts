/**
 * The along-shore axis of the drawn coast: metres along the waterline
 * (`s = 0` at the north end of the open Zicatela beach) <-> LOD-0 world pixels.
 *
 * The rail at the bottom of the map is this axis. It must not be a fixed pixel
 * span, so the axis is built from the baked anchors: each one carries both its
 * along-shore metre (`s_m`) and the world pixel the georef projected it to. A
 * piecewise-linear axis through those points is exact at every stop (that is
 * what "a stop maps to a camera that centres it" needs), interpolates between
 * them, and extrapolates the two ends of the drawn coast.
 *
 * The frame is not `[0, length)`: the drawn world grew west over the Bay of
 * Puerto Escondido, whose anchors sit at negative metres. The caller supplies
 * that origin as `minM`, so the axis spans `[minM, minM + lengthM]` and every
 * readout (fraction, km, the two ends) is relative to it.
 *
 * Pure and DOM-free: it typechecks under Node's type stripping and the rail
 * maths is unit tested outside the browser.
 */
import { cameraCentre, type Camera, type Point, type Size } from './camera.ts';

/**
 * Along-shore metre where the drawn coast starts: Bahía de los Poetas, the
 * western end of the bay the world now paints. It is negative because `s = 0`
 * stays where the survey put it, at the north end of the open Zicatela beach
 * (Mirador Romance de Verano).
 */
export const DRAWN_COAST_START_M = -1170.04;

/** Along-shore metre of Punta Zicatela, the south-east end of the drawn coast. */
export const DRAWN_COAST_END_M = 3540;

/**
 * Length of the drawn coast in metres, from Bahía de los Poetas to Punta
 * Zicatela. Name it for what it measures: this is the coast the map draws, not
 * the length of Zicatela's own beach, which is the ~3,512 m from `s = 0` to the
 * Punta.
 */
export const DRAWN_COAST_LENGTH_M = DRAWN_COAST_END_M - DRAWN_COAST_START_M;

/** One destination: its along-shore metre and its world pixel. */
export interface AlongshoreAnchor {
  id: string;
  /** Metres along the waterline, `s = 0` at the north end of the open beach. */
  sM: number;
  /** LOD-0 world pixels, the camera frame. */
  point: Point;
}

export interface AlongshoreStop extends AlongshoreAnchor {
  /** Position on the rail, 0 at the west end of the axis and 1 at the east end. */
  fraction: number;
}

export interface AlongshoreAxis {
  /** Lowest along-shore metre the axis covers: the west end of the drawn coast. */
  readonly minM: number;
  /** Length of the full axis in metres; the axis spans `[minM, minM + lengthM]`. */
  readonly lengthM: number;
  /** Every destination, ordered from north-west to south-east. */
  readonly stops: readonly AlongshoreStop[];
  /** World point at an along-shore metre; clamped to the axis. */
  pointAt(sM: number): Point;
  /** World point at a 0..1 position on the rail. */
  pointAtFraction(fraction: number): Point;
  /** Along-shore metre of the axis point nearest to a world point. */
  sAt(point: Point): number;
  /** Position on the rail nearest to a world point. */
  fractionAt(point: Point): number;
}

interface AxisNode {
  s: number;
  point: Point;
}

const EPSILON = 1e-9;

const clamp = (value: number, min: number, max: number): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;

const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Point on the line through `a` and `b` at along-shore metre `s`. */
function extrapolate(a: AlongshoreAnchor, b: AlongshoreAnchor, s: number): Point {
  const ds = b.sM - a.sM;
  if (Math.abs(ds) < EPSILON) return { x: b.point.x, y: b.point.y };
  const k = (s - a.sM) / ds;
  return { x: a.point.x + (b.point.x - a.point.x) * k, y: a.point.y + (b.point.y - a.point.y) * k };
}

/**
 * Build the axis from the manifest anchors. `minM` is the lowest along-shore
 * metre the axis covers (0 for the old corridor-only frame, so callers that do
 * not care keep working); the axis spans `minM` to `minM + lengthM`. The two
 * ends of the drawn coast are extrapolated from the outermost pair of anchors,
 * so the rail always shows the whole coast even where no destination stands.
 */
export function createAlongshoreAxis(
  anchors: readonly AlongshoreAnchor[],
  minM: number = 0,
  lengthM: number = DRAWN_COAST_LENGTH_M,
): AlongshoreAxis {
  const start = Number.isFinite(minM) ? minM : 0;
  const span = Number.isFinite(lengthM) && lengthM > 0 ? lengthM : DRAWN_COAST_LENGTH_M;
  const end = start + span;

  const ordered = anchors
    .filter(
      (anchor) =>
        Number.isFinite(anchor.sM) &&
        Number.isFinite(anchor.point.x) &&
        Number.isFinite(anchor.point.y),
    )
    .map((anchor) => ({ ...anchor, sM: clamp(anchor.sM, start, end) }))
    .sort((a, b) => a.sM - b.sM);

  const first = ordered[0];
  const last = ordered[ordered.length - 1];
  if (!first || !last) {
    throw new TypeError('createAlongshoreAxis necesita al menos un ancla con posición.');
  }

  const nodes: AxisNode[] = [];
  const addNode = (s: number, point: Point) => {
    const previous = nodes[nodes.length - 1];
    if (previous && Math.abs(previous.s - s) < EPSILON) return;
    nodes.push({ s, point });
  };

  const second = ordered[1] ?? first;
  const penultimate = ordered[ordered.length - 2] ?? last;
  if (first.sM > start) addNode(start, extrapolate(first, second, start));
  for (const anchor of ordered) addNode(anchor.sM, anchor.point);
  if (last.sM < end) addNode(end, extrapolate(penultimate, last, end));

  const lastNode = nodes[nodes.length - 1] as AxisNode;

  const pointAt = (sM: number): Point => {
    const s = clamp(sM, start, end);
    for (let index = 0; index < nodes.length - 1; index += 1) {
      const from = nodes[index] as AxisNode;
      const to = nodes[index + 1] as AxisNode;
      if (s > to.s) continue;
      const width = to.s - from.s;
      const k = width > EPSILON ? (s - from.s) / width : 0;
      return {
        x: from.point.x + (to.point.x - from.point.x) * k,
        y: from.point.y + (to.point.y - from.point.y) * k,
      };
    }
    return { x: lastNode.point.x, y: lastNode.point.y };
  };

  const sAt = (point: Point): number => {
    let bestS = nodes[0]?.s ?? start;
    let bestDistance = Number.POSITIVE_INFINITY;

    for (let index = 0; index < nodes.length - 1; index += 1) {
      const from = nodes[index] as AxisNode;
      const to = nodes[index + 1] as AxisNode;
      const dx = to.point.x - from.point.x;
      const dy = to.point.y - from.point.y;
      const lengthSquared = dx * dx + dy * dy;
      const t =
        lengthSquared > EPSILON
          ? clamp(
              ((point.x - from.point.x) * dx + (point.y - from.point.y) * dy) / lengthSquared,
              0,
              1,
            )
          : 0;
      const candidate = {
        x: from.point.x + dx * t,
        y: from.point.y + dy * t,
      };
      const candidateDistance = distance(candidate, point);
      if (candidateDistance < bestDistance - EPSILON) {
        bestDistance = candidateDistance;
        bestS = from.s + (to.s - from.s) * t;
      }
    }

    return clamp(bestS, start, end);
  };

  const fractionAt = (point: Point): number => clamp((sAt(point) - start) / span, 0, 1);

  const stops: AlongshoreStop[] = ordered.map((anchor) => ({
    ...anchor,
    fraction: clamp((anchor.sM - start) / span, 0, 1),
  }));

  return {
    minM: start,
    lengthM: span,
    stops,
    pointAt,
    pointAtFraction: (fraction) => pointAt(start + clamp(fraction, 0, 1) * span),
    sAt,
    fractionAt,
  };
}

/** Position on the rail of the world point under the middle of the viewport. */
export function alongshoreFractionAtCamera(
  axis: AlongshoreAxis,
  camera: Camera,
  viewport: Size,
): number {
  return axis.fractionAt(cameraCentre(camera, viewport));
}
