/**
 * Camera for the illustrated world map.
 *
 * Coordinate frames
 * - World pixels: LOD-0 art pixels, origin at the top-left of the drawn world,
 *   y pointing down. This is the frame the manifest anchors (`x`, `y`) and every
 *   chunk rectangle use, whatever LOD the renderer streams.
 * - Screen/CSS pixels: the map viewport, origin at its top-left corner.
 *
 * The camera stores the world point under the viewport's top-left corner plus a
 * zoom factor, where zoom 1 means one art pixel per CSS pixel.
 *
 * Everything here is pure and DOM-free (it typechecks under Node's type
 * stripping), so the map gestures and the renderer share one transform and it
 * can be unit tested outside the browser.
 */

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Camera {
  /** World x under the viewport's left edge. */
  readonly x: number;
  /** World y under the viewport's top edge. */
  readonly y: number;
  /** CSS pixels per art pixel, always within [MIN_ZOOM, MAX_ZOOM]. */
  readonly zoom: number;
}

export interface WorldRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface LodLevel {
  readonly name: string;
  /** Art pixels covered by one pixel of this LOD (lod0 = 1). */
  readonly scale: number;
}

/** One art pixel per CSS pixel: the native, sharpest view. */
export const MIN_ZOOM = 1;
/** Three CSS pixels per art pixel: as far in as this slice allows. */
export const MAX_ZOOM = 3;
/**
 * Resting zoom step, in CSS pixels per art pixel. The ladder is fixed in CSS
 * pixels, not in device pixels: a fractional device pixel ratio must never
 * remove 1 or 3 from the reachable range (the owner's stuck wheel zoom).
 */
export const ZOOM_STEP = 0.5;

const EPSILON = 1e-9;

export function clampZoom(zoom: number): number {
  if (Number.isNaN(zoom)) return MIN_ZOOM;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** Every resting zoom between MIN_ZOOM and MAX_ZOOM, both ends included. */
export const ZOOM_LADDER: readonly number[] = Object.freeze(
  Array.from(
    { length: Math.round((MAX_ZOOM - MIN_ZOOM) / ZOOM_STEP) + 1 },
    (_unused, index) => Math.min(MAX_ZOOM, MIN_ZOOM + index * ZOOM_STEP),
  ),
);

export function worldToScreen(camera: Camera, point: Point): Point {
  return {
    x: (point.x - camera.x) * camera.zoom,
    y: (point.y - camera.y) * camera.zoom,
  };
}

export function screenToWorld(camera: Camera, point: Point): Point {
  return {
    x: camera.x + point.x / camera.zoom,
    y: camera.y + point.y / camera.zoom,
  };
}

/** World point sitting under the middle of the viewport. */
export function cameraCentre(camera: Camera, viewport: Size): Point {
  return screenToWorld(camera, { x: viewport.width / 2, y: viewport.height / 2 });
}

/**
 * Put `point` in the middle of the viewport, keeping the current zoom. Used by
 * the along-shore rail: a destination stop or a rail position becomes a camera.
 * The result is clamped, never snapped, so a drag stays continuous; snap it
 * with `snapCamera` when the gesture ends.
 */
export function centreOn(camera: Camera, point: Point, world: Size, viewport: Size): Camera {
  const zoom = clampZoom(camera.zoom);
  return clampCamera(
    {
      x: point.x - viewport.width / (2 * zoom),
      y: point.y - viewport.height / (2 * zoom),
      zoom,
    },
    world,
    viewport,
  );
}

/** World rectangle covered by the viewport, in LOD-0 art pixels. */
export function visibleWorldRect(camera: Camera, viewport: Size): WorldRect {
  return {
    x: camera.x,
    y: camera.y,
    width: viewport.width / camera.zoom,
    height: viewport.height / camera.zoom,
  };
}

/**
 * Clamp one axis of the camera to the world bounds. When the world is smaller
 * than the viewport on that axis, the world is centred instead of pinned.
 */
export function clampAxis(value: number, worldSize: number, visibleSize: number): number {
  if (visibleSize >= worldSize) return (worldSize - visibleSize) / 2;
  return Math.min(Math.max(value, 0), worldSize - visibleSize);
}

export function clampCamera(camera: Camera, world: Size, viewport: Size): Camera {
  const zoom = clampZoom(camera.zoom);
  const visibleWidth = viewport.width / zoom;
  const visibleHeight = viewport.height / zoom;
  return {
    x: clampAxis(Number.isFinite(camera.x) ? camera.x : 0, world.width, visibleWidth),
    y: clampAxis(Number.isFinite(camera.y) ? camera.y : 0, world.height, visibleHeight),
    zoom,
  };
}

/**
 * Drag pan: screen-space delta (the pointer movement, in CSS pixels) applied to
 * the camera. Positive dx drags the artwork to the right, so the camera moves
 * left. The result stays inside the world bounds; it is not snapped, so the
 * gesture stays continuous. Snap with `snapCamera` when the gesture ends.
 */
export function panBy(camera: Camera, deltaScreen: Point, world: Size, viewport: Size): Camera {
  const zoom = clampZoom(camera.zoom);
  return clampCamera(
    {
      x: camera.x - deltaScreen.x / zoom,
      y: camera.y - deltaScreen.y / zoom,
      zoom,
    },
    world,
    viewport,
  );
}

/**
 * Zoom while keeping the world point under `focalScreen` anchored there (wheel
 * cursor, pinch midpoint, keyboard viewport centre). There is no recentring:
 * only the anchor constraint and the world bounds move the camera.
 */
export function zoomAt(
  camera: Camera,
  focalScreen: Point,
  zoom: number,
  world: Size,
  viewport: Size,
): Camera {
  const nextZoom = clampZoom(zoom);
  const anchor = screenToWorld(camera, focalScreen);
  return clampCamera(
    {
      x: anchor.x - focalScreen.x / nextZoom,
      y: anchor.y - focalScreen.y / nextZoom,
      zoom: nextZoom,
    },
    world,
    viewport,
  );
}

/**
 * Snap a zoom factor to the fixed CSS-pixel ladder (0.5 steps). It is
 * deliberately independent of the device pixel ratio: snapping to integral
 * device pixels used to remove 1 from dpr 1.25/1.5, so zooming out snapped back
 * to the same factor and the wheel looked dead. Resampling at a fractional dpr
 * is acceptable; a narrowed zoom range is not. `devicePixelRatio` stays in the
 * signature because callers settle both axes together, and it is used by the
 * axis snap for the device-pixel check.
 */
export function snapZoom(zoom: number, _devicePixelRatio = 1): number {
  const index = Math.round((clampZoom(zoom) - MIN_ZOOM) / ZOOM_STEP);
  return clampZoom(MIN_ZOOM + index * ZOOM_STEP);
}

function normaliseDevicePixelRatio(devicePixelRatio: number): number {
  return Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
}

/**
 * Integer-snapped axis value at rest, clamped to whole world pixels. With an
 * integer device scale (dpr 1 or 2 on this ladder) that also lands every art
 * pixel on a device pixel; at a fractional dpr the browser resamples the art,
 * which is the unavoidable price of keeping the whole 1..3 range reachable.
 */
function snapAxisAtRest(value: number, worldSize: number, visibleSize: number): number {
  if (visibleSize >= worldSize) return Math.round((worldSize - visibleSize) / 2);
  const max = Math.floor(worldSize - visibleSize + EPSILON);
  return Math.min(Math.max(Math.round(value), 0), Math.max(0, max));
}

/**
 * At-rest camera: integral art-pixel offset and integral device scale. Call it
 * when a gesture ends (pointer up, wheel idle) so the art lands exactly on the
 * device pixel grid; never call it mid-gesture.
 */
export function snapCamera(camera: Camera, world: Size, viewport: Size, devicePixelRatio: number): Camera {
  const zoom = snapZoom(camera.zoom, devicePixelRatio);
  const clamped = clampCamera({ ...camera, zoom }, world, viewport);
  return {
    x: snapAxisAtRest(clamped.x, world.width, viewport.width / zoom),
    y: snapAxisAtRest(clamped.y, world.height, viewport.height / zoom),
    zoom,
  };
}

/** Initial camera: view a world point in the middle of the viewport. */
export function createCamera(
  world: Size,
  viewport: Size,
  center: Point,
  zoom: number = MIN_ZOOM,
  devicePixelRatio: number = 1,
): Camera {
  const nextZoom = clampZoom(zoom);
  return snapCamera(
    {
      x: center.x - viewport.width / (2 * nextZoom),
      y: center.y - viewport.height / (2 * nextZoom),
      zoom: nextZoom,
    },
    world,
    viewport,
    devicePixelRatio,
  );
}

/**
 * Pick the LOD whose pixels are never finer than one CSS pixel: the coarsest
 * level with `scale <= 1 / zoom`. Under the current 1..3 range that always
 * resolves to lod0 (native 1:1 art), which is exactly right: coarser LODs only
 * help once the view can zoom *out* past 1, and using them while magnified
 * would throw away art detail. The rule is still generic and tested for the
 * zoom-out range a later slice will add.
 */
export function selectLod<T extends LodLevel>(levels: readonly T[], zoom: number): T {
  const first = levels[0];
  if (!first) throw new TypeError('selectLod necesita al menos un nivel LOD.');
  // Evaluated on the raw factor so the rule stays testable outside the camera's
  // 1..3 range; the camera itself never leaves that range.
  const displayScale = Number.isFinite(zoom) && zoom > 0 ? zoom : MIN_ZOOM;
  const targetScale = 1 / displayScale;
  let chosen = first;
  for (const level of levels) {
    if (level.scale <= targetScale + EPSILON && level.scale > chosen.scale) chosen = level;
  }
  return chosen;
}

/**
 * Keyboard zoom: move by key steps away from the current resting factor,
 * anchored on `focalScreen`. A step is one device-scale unit (1 / dpr CSS
 * pixels), so the keys keep their old feel, and the result snaps to the CSS
 * ladder, so repeated presses always reach 1 and 3 on every dpr.
 */
export function zoomByDeviceSteps(
  camera: Camera,
  steps: number,
  devicePixelRatio: number,
  focalScreen: Point,
  world: Size,
  viewport: Size,
): Camera {
  const dpr = normaliseDevicePixelRatio(devicePixelRatio);
  const current = snapZoom(camera.zoom, dpr);
  const nextZoom = clampZoom(snapZoom(current + steps / dpr, dpr));
  return snapCamera(zoomAt(camera, focalScreen, nextZoom, world, viewport), world, viewport, dpr);
}

/** Vertical span of the drawn coast, in LOD-0 world pixels. */
export interface CoastBand {
  readonly minY: number;
  readonly maxY: number;
}

/**
 * Guard for zooming out: if the camera's viewport no longer contains the coast
 * band at all (for example the user zoomed out from a deep inland point), move
 * it the shortest distance that brings the coast back into view. When the band
 * is already visible the camera is untouched, so ordinary zooming stays
 * anchored on the cursor.
 */
