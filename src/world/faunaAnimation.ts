/**
 * Runtime animation of the animated beach fauna (the flying pelican, the flying
 * gull and the crab) and of the animated people (the couple walking the shore,
 * the surfer carrying a board and the children playing).
 *
 * Both kits share this one scheduler: the same frame maths, the same phase
 * offsets, the same reduced-motion rule and the same off-screen skip. A sprite
 * only adds which atlas it comes from and, optionally, its own frame period —
 * people walk on a slower loop than birds flap.
 *
 * Their static relatives are baked into the world chunks; these ten sprites are
 * drawn over the world as world-anchored canvases so they follow the camera
 * exactly like the destinations and the explorer. Everything here is pure (no
 * DOM, no React): the scheduler decides *which* frame a sprite shows at a given
 * time and *whether* it is on screen, and a small animator turns that plan into
 * paint calls. That is what lets the frame maths, the phase offsets, the
 * reduced-motion rule and the off-screen skip be tested outside the browser.
 *
 * Costs: one timer, and one canvas repaint per sprite per frame change while it
 * is visible. Off-screen sprites are not repainted at all, and reduced motion
 * paints each visible sprite exactly once and then stops. The layer's timer is
 * 1/4 of a frame, so at most one repaint per sprite per 280 ms.
 */
import { visibleWorldRect, worldToScreen, type Camera, type Size, type WorldRect } from './camera.ts';
import { FAUNA_FRAME_MS, type FaunaKind, type FaunaPlacement } from './fauna.ts';

/** Which inlined atlas a sprite is cut from. */
export type SpriteAtlas = 'fauna' | 'people';

/** How often the layer looks for a frame change: a quarter of a frame. */
export const FAUNA_TICK_MS = Math.max(60, Math.round(FAUNA_FRAME_MS / 4));

/** One animated sprite: its generated kind, placement and stable index. */
export interface FaunaSprite {
  readonly index: number;
  readonly kind: FaunaKind;
  readonly placement: FaunaPlacement;
  /** Atlas the frames come from (defaults to the fauna atlas). */
  readonly atlas?: SpriteAtlas;
  /** Frame period in ms (defaults to the fauna period). */
  readonly frameMs?: number;
}

/** Where a sprite is drawn on screen, and whether it is on screen at all. */
export interface FaunaPose {
  readonly index: number;
  readonly kind: FaunaKind;
  readonly placement: FaunaPlacement;
  readonly frame: number;
  /** Which atlas this sprite's frames live in. */
  readonly atlas: SpriteAtlas;
  /** CSS pixels, top-left of the frame. */
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly visible: boolean;
}

/**
 * The frame a sprite shows at `nowMs`.
 *
 * The phase is a fraction of the cycle, so two sprites of the same kind change
 * frame at different moments instead of moving in lockstep. With reduced motion
 * every sprite holds frame 0: a static single frame, never a slow crawl.
 */
export function faunaFrameAt(
  phase: number,
  frames: number,
  nowMs: number,
  reducedMotion: boolean,
  frameMs: number = FAUNA_FRAME_MS,
): number {
  if (frames <= 1) return 0;
  if (reducedMotion) return 0;
  const offset = Number.isFinite(phase) ? phase : 0;
  const time = Number.isFinite(nowMs) && nowMs > 0 ? nowMs : 0;
  const period = Number.isFinite(frameMs) && frameMs > 0 ? frameMs : FAUNA_FRAME_MS;
  const step = Math.floor(time / period + offset * frames);
  return ((step % frames) + frames) % frames;
}

/** World rectangle of one frame, anchored on the animal's ground point. */
export function faunaWorldRect(kind: FaunaKind, placement: FaunaPlacement): WorldRect {
  return {
    x: placement.x - kind.anchorX,
    y: placement.y - kind.anchorY,
    width: kind.frameWidth,
    height: kind.frameHeight,
  };
}

function intersects(rect: WorldRect, view: WorldRect): boolean {
  return (
    rect.x < view.x + view.width &&
    rect.x + rect.width > view.x &&
    rect.y < view.y + view.height &&
    rect.y + rect.height > view.y
  );
}

/** Screen pose of one sprite for the current camera and time. */
export function faunaPoseAt(
  sprite: FaunaSprite,
  camera: Camera,
  viewport: Size,
  nowMs: number,
  reducedMotion: boolean,
): FaunaPose {
  const { kind, placement } = sprite;
  const rect = faunaWorldRect(kind, placement);
  const screen = worldToScreen(camera, { x: rect.x, y: rect.y });
  return {
    index: sprite.index,
    kind,
    placement,
    frame: faunaFrameAt(
      placement.phase,
      kind.frames,
      nowMs,
      reducedMotion,
      sprite.frameMs,
    ),
    atlas: sprite.atlas ?? 'fauna',
    left: screen.x,
    top: screen.y,
    width: rect.width * camera.zoom,
    height: rect.height * camera.zoom,
    visible:
      viewport.width > 0 && viewport.height > 0 && intersects(rect, visibleWorldRect(camera, viewport)),
  };
}

/** Every sprite's pose at `nowMs`, visible or not. */
export function planFauna(
  sprites: readonly FaunaSprite[],
  camera: Camera,
  viewport: Size,
  nowMs: number,
  reducedMotion: boolean,
): FaunaPose[] {
  return sprites.map((sprite) => faunaPoseAt(sprite, camera, viewport, nowMs, reducedMotion));
}

export interface FaunaTickReport {
  /** Sprites whose frame changed and were on screen: the paint calls made. */
  readonly painted: number;
  /** Visible sprites that already showed this frame: nothing to do. */
  readonly unchanged: number;
  /** Sprites outside the viewport: never painted, never animate. */
  readonly offscreen: number;
}

export interface FaunaAnimator {
  tick(
    sprites: readonly FaunaSprite[],
    camera: Camera,
    viewport: Size,
    nowMs: number,
    reducedMotion: boolean,
  ): FaunaTickReport;
  /** Forget every painted frame (used when the atlas reloads). */
  reset(): void;
}

/**
 * Turns the plan into paint calls, remembering the last frame painted per
 * sprite. Off-screen sprites are dropped from that memory, so a sprite that
 * scrolls back in is repainted at its current frame (and never animated while
 * it is away).
 */
export function createFaunaAnimator(paint: (pose: FaunaPose) => void): FaunaAnimator {
  const last = new Map<number, number>();
  return {
    tick(sprites, camera, viewport, nowMs, reducedMotion) {
      let painted = 0;
      let unchanged = 0;
      let offscreen = 0;
      for (const sprite of sprites) {
        const pose = faunaPoseAt(sprite, camera, viewport, nowMs, reducedMotion);
        if (!pose.visible) {
          offscreen += 1;
          last.delete(pose.index);
          continue;
        }
        if (last.get(pose.index) === pose.frame) {
          unchanged += 1;
          continue;
        }
        paint(pose);
        last.set(pose.index, pose.frame);
        painted += 1;
      }
      return { painted, unchanged, offscreen };
    },
    reset() {
      last.clear();
    },
  };
}
