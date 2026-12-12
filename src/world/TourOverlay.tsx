/**
 * The coach mark itself: one bubble, one spotlight ring, no click blocker.
 *
 * It is mounted by `App` only while the tour runs and nothing modal is open. The
 * target is found in the DOM so the overlay never owns map state:
 *  - `explorar` rings the map (`.world-map`),
 *  - `descubrir` rings the destination chip nearest the centre of the map that
 *    is currently on screen,
 *  - `recorrer` rings the beach rail,
 *  - `musica` rings the music control in the header (and falls back to the
 *    control row when the browser has no `AudioContext`, so no step can ever
 *    leave the tour invisible).
 *
 * The root is `pointer-events: none` and only the bubble opts back in, so a drag
 * that starts anywhere else still reaches the map, and the highlighted chip,
 * marker, rail and music control stay tappable. The spotlight is decorative; the bubble is a
 * labelled region with real text, reachable with Tab, and Escape skips from
 * anywhere while the tour is mounted.
 */
import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';

import { TOUR_STEPS, tourCopy, tourDevice, type TourStep } from './tour.ts';

export interface TourOverlayProps {
  step: TourStep;
  /** Zero-based position of `step` in the tour. */
  index: number;
  onNext: () => void;
  onSkip: () => void;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Viewport {
  width: number;
  height: number;
}

const MAP_TARGET = '[data-tour-target="map"]';
const RAIL_TARGET = '[data-tour-target="rail"]';
const MUSIC_TARGET = '[data-tour-target="music"]';
const CONTROLS_TARGET = '[data-tour-target="controls"]';
const RING_PAD = 4;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const readViewport = (): Viewport =>
  typeof window === 'undefined'
    ? { width: 0, height: 0 }
    : { width: window.innerWidth, height: window.innerHeight };

function readBox(element: Element | null): Box | null {
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
}

/**
 * One destination name that is painted and fully inside the map: the nearest to
 * the map's centre, so the ring lands on the name a visitor is looking at.
 */
function visibleChip(map: Box | null): Element | null {
  if (!map || typeof document === 'undefined') return null;
  const centreX = map.x + map.width / 2;
  const centreY = map.y + map.height / 2;
  let best: Element | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const chip of document.querySelectorAll<HTMLElement>('.poi-label')) {
    // The draw loop writes `visibility` inline for every chip, so only the ones
    // it marked `visible` are candidates. A suppressed chip is display:none and
    // therefore has a zero rect anyway.
    if (chip.style.visibility !== 'visible') continue;
    const box = readBox(chip);
    if (!box) continue;
    if (
      box.x < map.x + RING_PAD ||
      box.y < map.y + RING_PAD ||
      box.x + box.width > map.x + map.width - RING_PAD ||
      box.y + box.height > map.y + map.height - RING_PAD
    ) {
      continue;
    }
    const dx = box.x + box.width / 2 - centreX;
    const dy = box.y + box.height / 2 - centreY;
    const distance = dx * dx + dy * dy;
    if (distance < bestDistance) {
      best = chip;
      bestDistance = distance;
    }
  }
  return best;
}

/** The element the current step points at. */
function findTarget(step: TourStep): Element | null {
  if (typeof document === 'undefined') return null;
  if (step === 'descubrir') {
    const map = readBox(document.querySelector(MAP_TARGET));
    return visibleChip(map) ?? document.querySelector(MAP_TARGET);
  }
  if (step === 'musica') {
    // A browser without an `AudioContext` renders no music control; the ring
    // then falls back to the control row so the step still has a target.
    return (
      document.querySelector(MUSIC_TARGET) ?? document.querySelector(CONTROLS_TARGET)
    );
  }
  return document.querySelector(step === 'explorar' ? MAP_TARGET : RAIL_TARGET);
}

const sameBox = (a: Box | null, b: Box | null): boolean => {
  if (a === null || b === null) return a === b;
  return (
    Math.abs(a.x - b.x) < 0.5 &&
    Math.abs(a.y - b.y) < 0.5 &&
    Math.abs(a.width - b.width) < 0.5 &&
    Math.abs(a.height - b.height) < 0.5
  );
};

interface BubbleLayout {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  side: 'above' | 'below';
  pointerX: number;
}

/** Place the bubble beside the target and keep it inside the viewport. */
function placeBubble(step: TourStep, target: Box, viewport: Viewport): BubbleLayout {
  const width = Math.min(320, Math.max(0, viewport.width - 24));
  const centreX = target.x + target.width / 2;
  const maxLeft = Math.max(12, viewport.width - width - 12);
  const left = Math.min(Math.max(centreX - width / 2, 12), maxLeft);
  const pointerX = clamp(centreX - left, 18, Math.max(18, width - 18));

  // The map fills the stage: its bubble sits inside the top edge and points
  // down at the surface. Anything else goes above or below the target, never
  // on top of it, so the thing being explained stays visible.
  if (step === 'explorar') {
    return {
      left,
      width,
      top: Math.max(12, target.y + 12),
      side: 'below',
      pointerX,
    };
  }

  if (target.y >= viewport.height * 0.42) {
    return {
      left,
      width,
      bottom: Math.max(12, viewport.height - (target.y - 10)),
      side: 'above',
      pointerX,
    };
  }

  return {
    left,
    width,
    top: target.y + target.height + 10,
    side: 'below',
    pointerX,
  };
}

export function TourOverlay({ step, index, onNext, onSkip }: TourOverlayProps) {
  const [viewport, setViewport] = useState<Viewport>(readViewport);
  const [target, setTarget] = useState<Box | null>(null);
  const copy = tourCopy(step, tourDevice(viewport.width));
  const titleId = `tour-title-${step}`;

  // Resizing or rotating changes both the copy (phone/desktop wording) and the
  // placement; a listener is cheaper than one render per animation frame.
  useEffect(() => {
    const onResize = () => setViewport(readViewport());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // The map moves every frame a finger drags it, so the ring follows the target
  // in an animation frame. Only a changed box re-renders.
  useEffect(() => {
    let frame = 0;
    const track = () => {
      const next = readBox(findTarget(step));
      setTarget((previous) => (sameBox(previous, next) ? previous : next));
      frame = window.requestAnimationFrame(track);
    };
    frame = window.requestAnimationFrame(track);
    return () => window.cancelAnimationFrame(frame);
  }, [step]);

  // Escape skips from anywhere: the map, a chip, the rail or the bubble itself.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onSkip();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onSkip]);

  const bubble = useMemo(
    () => (target ? placeBubble(step, target, viewport) : null),
    [step, target, viewport],
  );

  if (!bubble || !target) return null;

  const bubbleStyle: CSSProperties = {
    left: bubble.left,
    width: bubble.width,
    ...(bubble.top === undefined ? { bottom: bubble.bottom } : { top: bubble.top }),
    ['--tour-pointer-x' as string]: `${bubble.pointerX}px`,
  };
  const spotlightStyle: CSSProperties = {
    left: Math.max(0, target.x - RING_PAD),
    top: Math.max(0, target.y - RING_PAD),
    width: target.width + RING_PAD * 2,
    height: target.height + RING_PAD * 2,
    borderRadius: step === 'descubrir' || step === 'musica' ? 999 : 16,
  };

  return (
    <div className="tour" data-step={step} aria-live="polite">
      <div className="tour__spotlight" style={spotlightStyle} aria-hidden="true" />
      <section
        className="tour__bubble"
        data-side={bubble.side}
        role="region"
        aria-labelledby={titleId}
        tabIndex={0}
        style={bubbleStyle}
      >
        <p className="tour__eyebrow">
          Paso {index + 1} de {TOUR_STEPS.length}
          <span className="tour__title" id={titleId}>
            {copy.title}
          </span>
        </p>
        <p className="tour__body">{copy.body}</p>
        <div className="tour__actions">
          <button type="button" className="tour__skip" onClick={onSkip}>
            Saltar
          </button>
          <button type="button" className="tour__next" onClick={onNext}>
            Siguiente
          </button>
        </div>
        <span className="tour__pointer" aria-hidden="true" />
      </section>
    </div>
  );
}
