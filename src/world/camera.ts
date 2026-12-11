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

const EPSILON = 1e-9;

export function clampZoom(zoom: number): number {
  if (Number.isNaN(zoom)) return MIN_ZOOM;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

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
 * Snap a zoom factor so that the scale is an integral number of device pixels
 * per art pixel. With dpr 1 that is 1, 2, 3; with dpr 2 it is 1, 1.5, 2, …; with
 * dpr 1.5 the smallest resting factor is 4/3, i.e. 2 device pixels per art
 * pixel, because 1.5 device pixels per art pixel cannot be sampled evenly. This
 * is what keeps the art on an exact pixel grid once a gesture settles.
 */
export function snapZoom(zoom: number, devicePixelRatio: number): number {
  const dpr = devicePixelRatio;
  const minScale = deviceMinScale(dpr);
  const maxScale = deviceMaxScale(dpr);
  const deviceScale = Math.min(maxScale, Math.max(minScale, Math.round(clampZoom(zoom) * dpr)));
  return clampZoom(deviceScale / dpr);
}

/** Smallest integral device scale that still reaches the native 1:1 view. */
function deviceMinScale(dpr: number): number {
  return Math.max(1, Math.ceil(dpr - EPSILON));
}

/** Largest integral device scale that still stays inside MAX_ZOOM. */
function deviceMaxScale(dpr: number): number {
  return Math.max(deviceMinScale(dpr), Math.floor(MAX_ZOOM * dpr + EPSILON));
}

function normaliseDevicePixelRatio(devicePixelRatio: number): number {
  return Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
}

/** Integer-snapped axis value at rest, clamped to whole world pixels. */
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
 * Keyboard zoom: move an integral number of device-scale steps away from the
 * current resting factor, anchored on `focalScreen`.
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
  const currentScale = Math.round(snapZoom(camera.zoom, dpr) * dpr);
  const nextScale = Math.min(
    deviceMaxScale(dpr),
    Math.max(deviceMinScale(dpr), currentScale + steps),
  );
  const nextZoom = clampZoom(nextScale / dpr);
  return snapCamera(zoomAt(camera, focalScreen, nextZoom, world, viewport), world, viewport, dpr);
}
