/**
 * The map drag, as a pure reducer.
 *
 * Why this file exists: the owner's map could not be dragged at all while the
 * rail still moved the camera, and the console was clean. A gesture that lives
 * inside React's synthetic handlers and inside a `useCallback` closure cannot be
 * proved right without a browser, and there is no browser here. So the maths and
 * the per-pointer bookkeeping are collected here: pure, DOM-free, and driven in
 * the tests by sequences of pointer positions.
 *
 * The rules it keeps:
 * - one active pointer pans, two pinch and translate with the midpoint;
 * - a press is a pan when `beginsPan` allows its origin (empty sand, a name, a
 *   marker) and never when it lands on the card, the rail or a link;
 * - travel beyond `DRAG_THRESHOLD` turns the press into a drag, so a press
 *   without travel can still select its marker — and a drag never selects;
 * - `pointerup` and `pointercancel` are both ends of the gesture: a cancelled
 *   stream must not leave a stale pointer behind (touch browsers cancel when
 *   they claim a gesture);
 * - the camera only ever moves by the pointer delta divided by the zoom, and it
 *   is clamped to the world on both axes.
 */
import {
  panBy,
  zoomAt,
  type Camera,
  type CoastBand,
  type Point,
  type Size,
} from './camera.ts';
import { beginsPan, type DragOrigin } from './gestures.ts';

/** Pointer travel, in CSS pixels, that turns a press into a pan instead of a click. */
export const DRAG_THRESHOLD = 6;

export interface PinchState {
  distance: number;
  midpoint: Point;
}

/** Everything the gesture remembers between two pointer events. */
export interface PanSession {
  /** Screen-space point per active pointer id. */
  readonly points: Map<number, Point>;
  /** Marker id pressed by each pointer, so a drag never selects. */
  readonly markers: Map<number, string>;
  /** Where the gesture began, for the press/drag threshold. */
  origin: Point | null;
  /** The press travelled far enough to be a drag. */
  moved: boolean;
  /** Last pinch frame; null while fewer than two pointers are down. */
  pinch: PinchState | null;
}

/** World and viewport the camera has to stay inside. */
export interface PanContext {
  readonly world: Size;
  readonly viewport: Size;
  /** Vertical span of the drawn coast, for the zoom-out guard. */
  readonly coastBand?: CoastBand | undefined;
}

export interface PanPressInput {
  pointerId: number;
  point: Point;
  origin: DragOrigin;
  markerId?: string | null;
}

export interface PanTravelInput {
  pointerId: number;
  point: Point;
}

export type PanEndKind = 'up' | 'cancel';

export interface PanReleaseResult {
  /** The pointer had a press registered and it was removed. */
  released: boolean;
  /** Marker to select on release: a press without travel on a marker. */
  selected: string | null;
  /** Pointers still down after this release. */
  remaining: number;
  /** The press travelled far enough to be a drag before it ended. */
  travelled: boolean;
}

export function createPanSession(): PanSession {
  return { points: new Map(), markers: new Map(), origin: null, moved: false, pinch: null };
}

/** Forget everything: used on unmount so no pointer survives the map. */
export function resetPanSession(session: PanSession): void {
  session.points.clear();
  session.markers.clear();
  session.origin = null;
  session.moved = false;
  session.pinch = null;
}

export function panPointerCount(session: PanSession): number {
  return session.points.size;
}

function readPinch(session: PanSession): PinchState | null {
  const points = [...session.points.values()];
  const first = points[0];
  const second = points[1];
  if (!first || !second) return null;
  return {
    distance: Math.max(1, Math.hypot(first.x - second.x, first.y - second.y)),
    midpoint: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
  };
}

/**
 * Register the press. Returns false when the origin keeps its own pointer
 * semantics (card, rail, link, a button that is not a marker): the caller must
 * then not capture the pointer and must not pan.
 */
export function panPress(session: PanSession, input: PanPressInput): boolean {
  if (!beginsPan(input.origin)) return false;
  session.points.set(input.pointerId, input.point);
  session.origin = input.point;
  session.moved = false;
  const markerId = input.markerId ?? null;
  if (markerId) session.markers.set(input.pointerId, markerId);
  else session.markers.delete(input.pointerId);
  session.pinch = readPinch(session);
  return true;
}

/**
 * Apply one pointer movement. Returns the next camera, or null when the pointer
 * is not part of the gesture (a stray event, a rail drag, a pointer that was
 * already released) or when a pinch frame has no previous frame to compare with.
 */
export function panTravel(
  session: PanSession,
  input: PanTravelInput,
  camera: Camera,
  context: PanContext,
): Camera | null {
  const previous = session.points.get(input.pointerId);
  if (!previous) return null;
  session.points.set(input.pointerId, input.point);

  if (session.points.size === 1) {
    const origin = session.origin;
    if (origin && Math.hypot(input.point.x - origin.x, input.point.y - origin.y) > DRAG_THRESHOLD) {
      session.moved = true;
    }
    return panBy(
      camera,
      { x: input.point.x - previous.x, y: input.point.y - previous.y },
      context.world,
      context.viewport,
    );
  }

  const before = session.pinch;
  const after = readPinch(session);
  session.pinch = after;
  if (!before || !after) return null;
  session.moved = true;

  // Pinch anchored on the gesture midpoint, then translated with it so the two
  // fingers drag and scale the world in the same motion.
  const previousZoom = camera.zoom;
  const scaled = zoomAt(
    camera,
    before.midpoint,
    previousZoom * (after.distance / before.distance),
    context.world,
    context.viewport,
  );
  return panBy(
    scaled,
    { x: after.midpoint.x - before.midpoint.x, y: after.midpoint.y - before.midpoint.y },
    context.world,
    context.viewport,
  );
}

/**
 * End one pointer. `pointerup` and `pointercancel` both come through here, so a
 * gesture the browser claims (touch pan, app switch) leaves nothing behind.
 */
export function panRelease(session: PanSession, input: { pointerId: number; kind: PanEndKind }): PanReleaseResult {
  const markerId = session.markers.get(input.pointerId) ?? null;
  session.markers.delete(input.pointerId);
  const had = session.points.delete(input.pointerId);
  session.pinch = readPinch(session);
  const travelled = session.moved;
  if (!had) {
    return { released: false, selected: null, remaining: session.points.size, travelled };
  }

  let selected: string | null = null;
  if (input.kind === 'up' && !session.moved && markerId) {
    selected = markerId;
    // The press is spent: the click that follows must not select again.
    session.moved = true;
  }
  if (session.points.size === 0) session.origin = null;
  return { released: true, selected, remaining: session.points.size, travelled };
}

/**
 * Read and clear the "this press became a drag" flag. The click handler uses it
 * so a pan never opens a card.
 */
export function consumeMoved(session: PanSession): boolean {
  const moved = session.moved;
  session.moved = false;
  return moved;
}
