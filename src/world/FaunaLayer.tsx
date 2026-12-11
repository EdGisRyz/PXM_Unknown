/**
 * The sprite layer: the world-anchored runtime sprites drawn over the baked
 * world — the flying pelicans, the flying gulls and the crabs, the inland hens
 * pecking in the yards, plus the couple walking the shore, the surfer carrying
 * a board and the children playing. Their static relatives, animal and human,
 * are already in the chunks, so this layer only adds the ones that move. Both
 * kits run on one scheduler, each with its own generated atlas and frame
 * period; a kind may also bring its own period, which the scheduler honours.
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
import {
  FAUNA_ANIMATED,
  FAUNA_ATLAS,
  FAUNA_FRAME_MS,
  FAUNA_KINDS,
  PEOPLE_ANIMATED,
  PEOPLE_ATLAS,
  PEOPLE_FRAME_MS,
  PEOPLE_KINDS,
  type FaunaKind,
} from './fauna.ts';
import {
  FAUNA_TICK_MS,
  createFaunaAnimator,
  planFauna,
  type FaunaAnimator,
  type FaunaPose,
  type FaunaSprite,
  type SpriteAtlas,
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
  const peopleAtlasRef = useRef<HTMLImageElement | null>(null);
  const animatorRef = useRef<FaunaAnimator | null>(null);
  const viewRef = useRef<{ camera: Camera; viewport: Size } | null>(null);
  const reducedRef = useRef(reducedMotion);

  useEffect(() => {
    reducedRef.current = reducedMotion;
  }, [reducedMotion]);

  /**
   * The generated tables, resolved against their kinds (unknown ids are
   * dropped) and merged into one list with stable indices, so the scheduler
   * and the canvases see a single population.
   */
  const sprites = useMemo<readonly FaunaSprite[]>(() => {
    const resolve = (
      placements: readonly { kind: string; x: number; y: number; phase: number }[],
      kinds: Readonly<Record<string, FaunaKind>>,
      atlas: SpriteAtlas,
      frameMs: number,
    ): FaunaSprite[] =>
      placements.flatMap((placement) => {
        const kind = kinds[placement.kind];
        // A kind may carry its own period (the inland hen pecks slowly); the
        // rest of its atlas keeps the atlas period.
        return kind && kind.animated
          ? [{ index: 0, kind, placement, atlas, frameMs: kind.frameMs ?? frameMs }]
          : [];
      });
    const merged = [
      ...resolve(FAUNA_ANIMATED, FAUNA_KINDS, 'fauna', FAUNA_FRAME_MS),
      ...resolve(PEOPLE_ANIMATED, PEOPLE_KINDS, 'people', PEOPLE_FRAME_MS),
    ];
    return merged.map((sprite, index) => ({ ...sprite, index }));
  }, []);

  /** Draw one frame of one animal into its canvas, at native art size. */
  const paint = useMemo(
    () =>
      (pose: FaunaPose): void => {
        const canvas = canvases.current[pose.index];
        const atlas = pose.atlas === 'people' ? peopleAtlasRef.current : atlasRef.current;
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
    const peopleAtlas = new Image();
    atlas.decoding = 'async';
    peopleAtlas.decoding = 'async';
    const animator = createFaunaAnimator(paint);
    animatorRef.current = animator;
    let timer = 0;
    let started = false;
    let loaded = 0;

    const tick = (): void => {
      const view = viewRef.current;
      if (!view) return;
      animator.tick(sprites, view.camera, view.viewport, performance.now(), reducedRef.current);
    };
    const start = (): void => {
      if (started) return;
      started = true;
      atlasRef.current = atlas;
      peopleAtlasRef.current = peopleAtlas;
      animator.reset();
      tick();
      if (reducedMotion) return;
      timer = window.setInterval(tick, FAUNA_TICK_MS);
    };
    // Both atlases have to decode before anything is painted: one sprite's
    // frames can come from either.
    const ready = (): void => {
      loaded += 1;
      if (loaded >= 2) start();
    };

    atlas.addEventListener('load', ready, { once: true });
    peopleAtlas.addEventListener('load', ready, { once: true });
    atlas.src = FAUNA_ATLAS;
    peopleAtlas.src = PEOPLE_ATLAS;
    // A decoded data URI can already be complete when the handler is attached.
    if (atlas.complete && atlas.naturalWidth > 0) ready();
    if (peopleAtlas.complete && peopleAtlas.naturalWidth > 0) ready();

    return () => {
      window.clearInterval(timer);
      atlas.removeEventListener('load', ready);
      peopleAtlas.removeEventListener('load', ready);
      atlasRef.current = null;
      peopleAtlasRef.current = null;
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
