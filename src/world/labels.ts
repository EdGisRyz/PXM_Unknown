/**
 * Destination labels: where every name sits on screen.
 *
 * The owner's report was "no hay nombre en los lugares, los tengo que encontrar
 * dando clicks al mapa". The labels are therefore permanent, screen-sized (the
 * chip never scales with the world's zoom) and positioned from the same camera
 * projection as the markers. The rules live here, pure and DOM-free, so they
 * can be tested outside the browser:
 *
 * - a label sits at one fixed gap from its marker, and the side is chosen per
 *   destination (alternating along the catalogue order), so a chip always reads
 *   as part of its own marker;
 * - a chip never covers another chip, and never covers any marker — its own or
 *   a neighbour's. That was the owner's report: "Columpio de Zicatela" looked
 *   detached from its diamond and "Letras de Zicatela" crowded the next
 *   marker. A candidate slot that would collide is skipped; only when no slot
 *   is free does the destination fall back to marker-only;
 * - when neither side fits, the chip stacks centred above or below the marker
 *   at the same gap (a long name on a narrow phone). It is never clamped, so
 *   the gap is always the fixed distance and can never grow into looking
 *   detached;
 * - on a narrow screen only the few destinations nearest the viewport centre
 *   keep a label (the selected one always does), so names never pile up.
 *
 * The chip is positioned by its centre: `translate3d(x, y, 0)
 * translate(-50%, -50%)` on the element. `LABEL_HEIGHT`, the padding and the
 * border below are mirrored in `styles.css`; the width is measured from the DOM
 * on the first draw and falls back to `estimateLabelWidth` before that.
 */
import { worldToScreen, type Camera, type Point, type Size } from './camera.ts';

/** Chip height in CSS pixels: screen-sized at every zoom. */
export const LABEL_HEIGHT = 22;
/** Smallest gap, in CSS pixels, between a chip and the viewport edge. */
export const LABEL_MARGIN = 8;
/**
 * Marker footprint radius in CSS pixels: the diamond and its white ring. The
 * chip must never enter this box, and it starts `LABEL_GAP` beyond it.
 */
export const MARKER_RADIUS = 12;
/** Gap between the marker footprint and the chip, in CSS pixels. */
export const LABEL_GAP = 5;
/** Distance from the marker centre to the chip's inner edge. */
export const CHIP_OFFSET = MARKER_RADIUS + LABEL_GAP;
/** At or below this viewport width, only the nearest few labels stay on. */
export const NARROW_VIEWPORT = 620;
/** How many labels a narrow viewport keeps. */
export const NARROW_LABEL_LIMIT = 3;

/** Horizontal padding plus border of the chip, in CSS pixels. */
const CHIP_CHROME = 18;
/** Width of one character at the chip's type size, in CSS pixels. */
const CHAR_WIDTH = 7;
const MIN_LABEL_WIDTH = 44;
/** Vertical distance between two candidate rows of chips. */
const VERTICAL_STEP = LABEL_HEIGHT + 8;
/** Rows tried above and below the marker, nearest first. */
const VERTICAL_TRY = [0, -1, 1, -2, 2] as const;

export type LabelSide = 'right' | 'left' | 'above' | 'below';

export interface LabelTarget {
  id: string;
  name: string;
  /** LOD-0 world pixels. */
  point: Point;
}

export interface LabelPlacement {
  id: string;
  name: string;
  /** Marker centre on screen, from the camera projection. */
  marker: Point;
  /** Chip centre on screen, already clamped inside the viewport. */
  label: Point;
  width: number;
  height: number;
  side: LabelSide;
  /** The marker centre is inside the viewport. */
  visible: boolean;
  /** The chip is drawn; false means marker only. */
  showLabel: boolean;
}

export interface LabelLayoutInput {
  camera: Camera;
  viewport: Size;
  targets: readonly LabelTarget[];
  selectedId?: string | null;
  /** Measured chip widths in screen pixels, keyed by destination id. */
  widths?: ReadonlyMap<string, number>;
}

export interface LabelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Chip width before the DOM has been measured, from the Spanish name. */
export function estimateLabelWidth(name: string): number {
  return Math.max(MIN_LABEL_WIDTH, Math.round(name.length * CHAR_WIDTH + CHIP_CHROME));
}

/** The chip's screen rectangle. */
export function labelRect(placement: LabelPlacement): LabelRect {
  return {
    x: placement.label.x - placement.width / 2,
    y: placement.label.y - placement.height / 2,
    width: placement.width,
    height: placement.height,
  };
}

/**
 * The marker's on-screen footprint: the diamond plus its white ring. No chip is
 * ever placed inside it, so a name can never crowd a neighbouring marker.
 */
export function markerRect(marker: Point): LabelRect {
  return {
    x: marker.x - MARKER_RADIUS,
    y: marker.y - MARKER_RADIUS,
    width: MARKER_RADIUS * 2,
    height: MARKER_RADIUS * 2,
  };
}

/** Destination whose chip contains `point`, or null. */
export function labelAtPoint(
  placements: readonly LabelPlacement[],
  point: Point,
): string | null {
  for (const placement of placements) {
    if (!placement.showLabel) continue;
    const rect = labelRect(placement);
    if (
      point.x >= rect.x &&
      point.x <= rect.x + rect.width &&
      point.y >= rect.y &&
      point.y <= rect.y + rect.height
    ) {
      return placement.id;
    }
  }
  return null;
}

function intersects(a: LabelRect, b: LabelRect): boolean {
  return (
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
  );
}

/** The chip's centre beside its marker, on one vertical row, at the fixed gap. */
function chipCentre(marker: Point, side: LabelSide, width: number, dy: number): Point {
  return {
    x:
      side === 'left'
        ? marker.x - CHIP_OFFSET - width / 2
        : marker.x + CHIP_OFFSET + width / 2,
    y: marker.y + dy,
  };
}

/**
 * The chip's centre stacked above or below its marker.
 *
 * This is the narrow-screen fallback: a long name can fit beside neither side
 * of a marker that sits in the middle of a 400 px phone, and clamping it would
 * drag it away from the marker it belongs to. Centred above the marker it keeps
 * the same fixed gap, now vertical, and stays obviously attached.
 */
function stackedCentre(marker: Point, side: 'above' | 'below'): Point {
  return {
    x: marker.x,
    y:
      side === 'above'
        ? marker.y - CHIP_OFFSET - LABEL_HEIGHT / 2
        : marker.y + CHIP_OFFSET + LABEL_HEIGHT / 2,
  };
}

/**
 * The side a destination's chip prefers, chosen per destination and stable
 * while the camera moves: alternating along the destination order spreads the
 * chips instead of stacking them all on the same side of the row.
 */
function preferredSide(index: number): 'right' | 'left' {
  return index % 2 === 0 ? 'right' : 'left';
}

/** Whether a chip rect is fully inside the viewport with the edge margin. */
function insideViewport(rect: LabelRect, viewport: Size): boolean {
  return (
    rect.x >= LABEL_MARGIN &&
    rect.y >= LABEL_MARGIN &&
    rect.x + rect.width <= viewport.width - LABEL_MARGIN &&
    rect.y + rect.height <= viewport.height - LABEL_MARGIN
  );
}

export function layoutLabels(input: LabelLayoutInput): LabelPlacement[] {
  const { camera, viewport, targets, widths } = input;
  const selectedId = input.selectedId ?? null;
  const centre = { x: viewport.width / 2, y: viewport.height / 2 };

  const entries = targets.map((target, index) => {
    const marker = worldToScreen(camera, target.point);
    return {
      target,
      index,
      marker,
      visible:
        marker.x >= 0 && marker.y >= 0 && marker.x <= viewport.width && marker.y <= viewport.height,
      width: Math.max(MIN_LABEL_WIDTH, widths?.get(target.id) ?? estimateLabelWidth(target.name)),
      distance: Math.hypot(marker.x - centre.x, marker.y - centre.y),
    };
  });

  // Priority: the selected destination, then the ones nearest the viewport
  // centre (that is "the nearest few" on a phone), then the manifest order.
  const order = entries
    .filter((entry) => entry.visible)
    .sort((a, b) => {
      const selectedA = a.target.id === selectedId ? 0 : 1;
      const selectedB = b.target.id === selectedId ? 0 : 1;
      if (selectedA !== selectedB) return selectedA - selectedB;
      if (a.distance !== b.distance) return a.distance - b.distance;
      return a.index - b.index;
    });

  const budget =
    viewport.width <= NARROW_VIEWPORT ? Math.min(NARROW_LABEL_LIMIT, order.length) : order.length;

  // Every visible marker is an obstacle: a name may never land on one, its own
  // included (the fixed gap keeps it out by construction, the check keeps it
  // honest when a row above or below is used).
  const markerRects = entries
    .filter((entry) => entry.visible)
    .map((entry) => markerRect(entry.marker));

  const placed: LabelRect[] = [];
  const shown = new Map<string, { label: Point; side: LabelSide }>();

  for (const [rank, entry] of order.entries()) {
    if (rank >= budget) break;
    const first = preferredSide(entry.index);
    const second = first === 'right' ? 'left' : 'right';
    // The marker's own row first, then one step away, and so on: the chip stays
    // as close to its marker as the neighbours allow. A stacked slot above or
    // below the marker is the last resort, for names that fit beside neither
    // side of a narrow viewport.
    const candidates: Array<{ side: LabelSide; label: Point }> = [];
    for (const row of VERTICAL_TRY) {
      for (const side of [first, second] as const) {
        candidates.push({ side, label: chipCentre(entry.marker, side, entry.width, row * VERTICAL_STEP) });
      }
    }
    for (const side of ['above', 'below'] as const) {
      candidates.push({ side, label: stackedCentre(entry.marker, side) });
    }

    for (const candidate of candidates) {
      const label = candidate.label;
      const rect: LabelRect = {
        x: label.x - entry.width / 2,
        y: label.y - LABEL_HEIGHT / 2,
        width: entry.width,
        height: LABEL_HEIGHT,
      };
      if (!insideViewport(rect, viewport)) continue;
      if (markerRects.some((other) => intersects(rect, other))) continue;
      if (placed.some((other) => intersects(rect, other))) continue;
      placed.push(rect);
      shown.set(entry.target.id, { label, side: candidate.side });
      break;
    }
  }

  return entries.map((entry) => {
    const chosen = shown.get(entry.target.id);
    const fallbackSide = preferredSide(entry.index);
    return {
      id: entry.target.id,
      name: entry.target.name,
      marker: entry.marker,
      label: chosen?.label ?? chipCentre(entry.marker, fallbackSide, entry.width, 0),
      width: entry.width,
      height: LABEL_HEIGHT,
      side: chosen?.side ?? fallbackSide,
      visible: entry.visible,
      showLabel: chosen !== undefined,
    };
  });
}
