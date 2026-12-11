/**
 * The beach fauna layer: ten world-anchored runtime sprites drawn over the
 * baked world (the flying pelicans, the flying gulls and the crabs). Their
 * static relatives are already in the chunks, so this layer only adds the
 * animals that move.
 *
 * It follows the same contract as the explorer: the camera projection of the
 * animal's world point places a canvas, the canvas keeps its native art size
 * and is scaled in CSS so it stays pixel-crisp at every zoom, and the element
 * is inert (`pointer-events: none`, `aria-hidden`) so it can never take a tap.
 *
 * The map's draw loop calls `place()` once per camera update; the layer owns a
 * slow timer that repaints a sprite only when its frame changed and it is on
 * screen. With `prefers-reduced-motion` it paints one frame and starts no timer
 * at all.
 */
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react';

import type { Camera, Size } from './camera.ts';
import { FAUNA_ANIMATED, FAUNA_ATLAS, FAUNA_KINDS } from './fauna.ts';
import {
  FAUNA_TICK_MS,
  createFaunaAnimator,
  planFauna,
  type FaunaAnimator,
  type FaunaPose,
  type FaunaSprite,
} from './faunaAnimation.ts';

export interface FaunaLayerHandle {
  /** Place every sprite for this camera; called from the map's draw loop. */
  place(camera: Camera, viewport: Size): void;
}

export interface FaunaLayerProps {
  /** `prefers-reduced-motion`: hold a single frame and stop the timer. */
  reducedMotion: boolean;
}

export const FaunaLayer = forwardRef<FaunaLayerHandle, FaunaLayerProps>(function FaunaLayer(
  { reducedMotion },
  ref,
) {
  const canvases = useRef<Array<HTMLCanvasElement | null>>([]);
  const atlasRef = useRef<HTMLImageElement | null>(null);
  const animatorRef = useRef<FaunaAnimator | null>(null);
  const viewRef = useRef<{ camera: Camera; viewport: Size } | null>(null);
  const reducedRef = useRef(reducedMotion);

  useEffect(() => {
    reducedRef.current = reducedMotion;
  }, [reducedMotion]);

  /** The generated table, resolved against its kinds (unknown ids are dropped). */
  const sprites = useMemo<readonly FaunaSprite[]>(
    () =>
      FAUNA_ANIMATED.flatMap((placement, index) => {
        const kind = FAUNA_KINDS[placement.kind];
        return kind && kind.animated ? [{ index, kind, placement }] : [];
      }),
    [],
  );

  /** Draw one frame of one animal into its canvas, at native art size. */
  const paint = useMemo(
    () =>
      (pose: FaunaPose): void => {
        const canvas = canvases.current[pose.index];
        const atlas = atlasRef.current;
        if (!canvas || !atlas) return;
        const context = canvas.getContext('2d');
        if (!context) return;
        const { frameWidth, frameHeight } = pose.kind;
        context.clearRect(0, 0, frameWidth, frameHeight);
        context.drawImage(
          atlas,
          pose.kind.atlasX + pose.frame * frameWidth,
          pose.kind.atlasY,
          frameWidth,
          frameHeight,
          0,
          0,
          frameWidth,
          frameHeight,
        );
      },
    [],
  );

  useImperativeHandle(
    ref,
    () => ({
      place(camera, viewport) {
        viewRef.current = { camera, viewport };
        const now = performance.now();
        for (const pose of planFauna(sprites, camera, viewport, now, reducedRef.current)) {
          const canvas = canvases.current[pose.index];
          if (!canvas) continue;
          canvas.style.transform = `translate3d(${pose.left}px, ${pose.top}px, 0)`;
          canvas.style.width = `${pose.width}px`;
          canvas.style.height = `${pose.height}px`;
          canvas.style.visibility = pose.visible ? 'visible' : 'hidden';
        }
        // A camera move can reveal a sprite the timer has not painted yet, and
        // with reduced motion there is no timer at all. The animator dedupes,
        // so this costs nothing when nothing changed.
        animatorRef.current?.tick(sprites, camera, viewport, now, reducedRef.current);
      },
    }),
    [sprites],
  );

  useEffect(() => {
    const atlas = new Image();
    atlas.decoding = 'async';
    const animator = createFaunaAnimator(paint);
    animatorRef.current = animator;
    let timer = 0;
    let started = false;

    const tick = (): void => {
      const view = viewRef.current;
      if (!view) return;
      animator.tick(sprites, view.camera, view.viewport, performance.now(), reducedRef.current);
    };
    const start = (): void => {
      if (started) return;
      started = true;
      atlasRef.current = atlas;
      animator.reset();
      tick();
      if (reducedMotion) return;
      timer = window.setInterval(tick, FAUNA_TICK_MS);
    };

    atlas.addEventListener('load', start, { once: true });
    atlas.src = FAUNA_ATLAS;
    // A decoded data URI can already be complete when the handler is attached.
    if (atlas.complete && atlas.naturalWidth > 0) start();

    return () => {
      window.clearInterval(timer);
      atlas.removeEventListener('load', start);
      atlasRef.current = null;
      animatorRef.current = null;
    };
  }, [paint, reducedMotion, sprites]);

  return (
    <div className="world-fauna" aria-hidden="true">
      {sprites.map((sprite) => (
        <canvas
          key={sprite.index}
          ref={(element) => {
            canvases.current[sprite.index] = element;
          }}
          width={sprite.kind.frameWidth}
          height={sprite.kind.frameHeight}
        />
      ))}
    </div>
  );
});
