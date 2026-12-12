/**
 * Runtime motion of the world's animals and people.
 *
 * Every animal is drawn here: the painter bakes none of them, because a still
 * 26 px cow among 4,600 px of fields is invisible. What the eye finds long
 * before shape is motion, so each animal drifts slowly inside a small disc
 * around its home point (`faunaGroundPoint`). The people share the scheduler
 * but are pinned: their placements carry no wander plan.
 *
 * Both kits share one clock: the same frame maths, the same phase offsets, the
 * same reduced-motion rule and the same off-screen skip. A sprite only adds
 * which atlas it comes from and, optionally, its own frame period — people
 * walk on a slower loop than birds flap.
 *
 * Everything here is pure (no DOM, no React): the wander point, the frame and
 * the on-screen pose are functions of `(placement, camera, nowMs)`, and a small
 * animator turns that plan into paint calls. Nothing accumulates, so an animal
 * has no mutable state: the same time always gives the same point, which makes
 * it deterministic and resumable across reloads, camera moves and tab switches.
 *
 * Costs: one timer, one transform write per sprite per tick (visible or not —
 * the placement has to be current before a sprite can scroll into view), and
 * one canvas repaint per sprite per frame change. A wandering sprite does NOT
 * repaint: the move is a CSS transform on an unchanged canvas. Off-screen
 * sprites are skipped entirely, and reduced motion pins each one to its home
 * point, holds its pose and starts no timer at all.
 */
import { visibleWorldRect, worldToScreen, type Camera, type Point, type Size, type WorldRect } from './camera.ts';
import { FAUNA_FRAME_MS, type FaunaKind, type FaunaPlacement } from './fauna.ts';

const TAU = Math.PI * 2;

/** The wander maths runs in seconds; a missing or broken period is one second. */
function seconds(ms: number | undefined): number {
  return Number.isFinite(ms) && (ms as number) > 0 ? (ms as number) / 1000 : 1;
}

/** Which inlined atlas a sprite is cut from. */
export type SpriteAtlas = 'fauna' | 'people';

/** How often the layer looks for a frame change: a quarter of a frame. */
export const FAUNA_TICK_MS = Math.max(60, Math.round(FAUNA_FRAME_MS / 4));

/** One sprite: its generated kind, placement and stable index. */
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

/**
 * Where an animal stands at `nowMs`: its home point plus a slow, bounded
 * wander. Pure and stateless — no accumulated drift — so the same time always
 * gives the same point and the animal is resumable (a reload or a camera move
 * cannot teleport it).
 *
 * Three incommensurate periods make the path non-uniform:
 *
 *   reach = R * (0.5 + 0.35 sin(TAU t/drift + pB) + 0.15 sin(TAU t/sway + pA))
 *   angle = TAU t/orbit + pA + 0.8 sin(TAU t/sway + pB)
 *
 * The two unit-amplitude terms inside `reach` sum to at most 0.5, so `reach`
 * lies in [0, R]: the animal always stays inside its own disc, can reach the
 * exact home point (a pause to graze), and its speed varies around the loop
 * instead of marching. `angle` turns once per orbit (tens of seconds) with a
 * sway of ±0.8 rad on a third period. With reduced motion it does not move at
 * all: the pose is the home point.
 */
export function faunaGroundPoint(
  placement: FaunaPlacement,
  nowMs: number,
  reducedMotion: boolean,
): Point {
  const home = { x: placement.x, y: placement.y };
  const wander = placement.wander;
  if (!wander || reducedMotion) return home;
  const t = (Number.isFinite(nowMs) && nowMs > 0 ? nowMs : 0) / 1000;
  const orbit = seconds(wander.orbitMs);
  const drift = seconds(wander.driftMs);
  const sway = seconds(wander.swayMs);
  const reach =
    wander.radius *
    (0.5 +
      0.35 * Math.sin((TAU * t) / drift + TAU * wander.phaseB) +
      0.15 * Math.sin((TAU * t) / sway + TAU * wander.phaseA));
  const angle =
    (TAU * t) / orbit +
    TAU * wander.phaseA +
    0.8 * Math.sin((TAU * t) / sway + TAU * wander.phaseB);
  return { x: home.x + reach * Math.cos(angle), y: home.y + reach * Math.sin(angle) };
}

/** The frame a placement shows: a still animal holds its authored pose. */
export function faunaPlacementFrame(
  placement: FaunaPlacement,
  kind: FaunaKind,
  nowMs: number,
  reducedMotion: boolean,
  frameMs?: number,
): number {
  if (placement.animated === false) {
    const frame = placement.frame ?? 0;
    if (!Number.isFinite(frame) || frame < 0 || frame >= kind.frames) return 0;
    return Math.floor(frame);
  }
  return faunaFrameAt(
    placement.phase,
    kind.frames,
    nowMs,
    reducedMotion,
    placement.frameMs ?? frameMs,
  );
}

/** World rectangle of one frame, anchored on the animal's ground point. */
export function faunaWorldRect(
  kind: FaunaKind,
  placement: FaunaPlacement,
  ground: Point = placement,
): WorldRect {
  return {
    x: ground.x - kind.anchorX,
    y: ground.y - kind.anchorY,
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
  const ground = faunaGroundPoint(placement, nowMs, reducedMotion);
  const rect = faunaWorldRect(kind, placement, ground);
  const screen = worldToScreen(camera, { x: rect.x, y: rect.y });
  return {
    index: sprite.index,
    kind,
    placement,
    frame: faunaPlacementFrame(placement, kind, nowMs, reducedMotion, sprite.frameMs),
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
  /** Paint from poses the caller already planned (the layer plans once). */
  paint(poses: readonly FaunaPose[]): FaunaTickReport;
  /** Forget every painted frame (used when the atlas reloads). */
  reset(): void;
}

/**
 * Turns the plan into paint calls, remembering the last frame painted per
 * sprite. A sprite that only moved shows the same frame, so it costs no
 * canvas work at all: the layer moves its canvas with a transform. Off-screen
 * sprites are dropped from that memory, so a sprite that scrolls back in is
 * repainted at its current frame (and never animated while it is away).
 */
export function createFaunaAnimator(paint: (pose: FaunaPose) => void): FaunaAnimator {
  const last = new Map<number, number>();
  const paintPoses = (poses: readonly FaunaPose[]): FaunaTickReport => {
    let painted = 0;
    let unchanged = 0;
    let offscreen = 0;
    for (const pose of poses) {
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
  };
  return {
    tick(sprites, camera, viewport, nowMs, reducedMotion) {
      return paintPoses(planFauna(sprites, camera, viewport, nowMs, reducedMotion));
    },
    paint: paintPoses,
    reset() {
      last.clear();
    },
  };
}
