/**
 * The map camera, in one cell that records why it moved.
 *
 * Two failed fixes tried to find a camera that was being reset by a re-render.
 * The camera therefore lives in a single store now, and every write carries the
 * reason it happened. That makes two things provable instead of plausible:
 *
 * - only initialisation and viewport resize may write the camera from a
 *   render-triggered path;
 * - a gesture, the rail, the keyboard and the at-rest snap are the only other
 *   writers, so nothing a render does can silently rewind a drag.
 *
 * The store is a plain object (no React state) so a pointer move can write it
 * inside an animation frame without causing a render.
 */
import type { Camera } from './camera.ts';

export type CameraWriteReason = 'init' | 'resize' | 'gesture' | 'rail' | 'keyboard' | 'settle';

/** Every reason a camera write may carry. */
export const CAMERA_WRITE_REASONS: readonly CameraWriteReason[] = Object.freeze([
  'init',
  'resize',
  'gesture',
  'rail',
  'keyboard',
  'settle',
]);

/** The only reasons a React re-render is allowed to produce. */
export const RENDER_TRIGGERED_REASONS: readonly CameraWriteReason[] = Object.freeze([
  'init',
  'resize',
]);

export function isRenderTriggered(reason: CameraWriteReason): boolean {
  return RENDER_TRIGGERED_REASONS.includes(reason);
}

export interface CameraWrite {
  readonly reason: CameraWriteReason;
  readonly camera: Camera;
  readonly at: number;
}

export interface CameraStore {
  /** The camera to draw with. */
  read(): Camera;
  /** Replace the camera and record why. Returns the stored camera. */
  write(camera: Camera, reason: CameraWriteReason): Camera;
  /** The newest write, or null before the first one. */
  last(): CameraWrite | null;
  /** The last few writes, oldest first. Bounded, safe to display. */
  writes(): readonly CameraWrite[];
}

const HISTORY = 8;

export function createCameraStore(
  initial: Camera,
  now: () => number = () => Date.now(),
): CameraStore {
  let current = initial;
  let history: CameraWrite[] = [];
  return {
    read: () => current,
    write(camera, reason) {
      current = camera;
      history = [...history, { reason, camera, at: now() }].slice(-HISTORY);
      return camera;
    },
    last: () => history[history.length - 1] ?? null,
    writes: () => history,
  };
}
