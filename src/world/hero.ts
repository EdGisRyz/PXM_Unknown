/**
 * The 2D explorer: a world-anchored pixel sprite plus the state machine that
 * drives its four poses (esperar, caminar, pensar, leer).
 *
 * The sprite is the approved art (`Proyect-Context/05-character-design/3D
 * Adventurer Character.png`) reduced to the 32x48 pixel layout and palette that
 * the board-01 artboard already drew in `paintHero`: teal hooded raincoat,
 * brown bandolier and belt with a brass buckle, sword on the back, dark gloves,
 * brown laced boots, dark hair. It is drawn at native art scale, so it lines up
 * with the world's tiles instead of being a HUD sticker.
 *
 * Everything here is pure (no DOM, no React) so the poses, the travel curve and
 * the state transitions can be tested outside the browser.
 */
import type { Point } from './camera.ts';

export type HeroState = 'esperar' | 'caminar' | 'pensar' | 'leer';

/** Native art pixels, the sprite's own frame. */
export const HERO_WIDTH = 32;
export const HERO_HEIGHT = 48;

/** How long the character thinks between a click and the card opening. */
export const THINKING_MS = 360;
/** How long a walk between two destinations takes: short and fixed. */
export const TRAVEL_MS = 720;
/** Frame length per state, as on the board (`tick`), in milliseconds. */
export const FRAME_MS: Readonly<Record<HeroState, number>> = {
  esperar: 380,
  caminar: 160,
  pensar: 380,
  leer: 380,
};

/**
 * Colours shared with the artboard's `paintHero`; every one of them also reads
 * against the pale sand and the dark ocean of the drawn world.
 */
export const HERO_PALETTE = {
  skin: '#F0C69C',
  coat: '#7FD8C8',
  coatShade: '#5FC0B0',
  coatLight: '#8FE2D2',
  coatHighlight: '#A6EDDF',
  eye: '#2B2320',
  strap: '#4E4034',
  leather: '#8E6A47',
  brass: '#F2A65A',
  steel: '#9A8F7D',
  boot: '#4A4238',
  bootSole: '#3A332B',
  paper: '#F1E4CB',
} as const;

export interface HeroPixel {
  x: number;
  y: number;
  w: number;
  h: number;
  colour: string;
}

const pixel = (x: number, y: number, w: number, h: number, colour: string): HeroPixel => ({
  x,
  y,
  w,
  h,
  colour,
});

/**
 * The sprite as filled rectangles, in the artboard's paint order.
 *
 * `animate` is the `prefers-reduced-motion` switch: with it off the poses stay
 * static (no bob, no stepping leg), which is exactly the requirement.
 */
export function heroPixels(state: HeroState, frame: number, animate: boolean): HeroPixel[] {
  const bob = animate && state === 'esperar' ? frame % 2 : 0;
  const lean = animate && state === 'caminar' ? frame % 2 : 0;

  const pixels: HeroPixel[] = [
    // head, under the hood
    pixel(13, 15 + bob, 7, 7, HERO_PALETTE.skin),
    // raincoat body
    pixel(12, 22 + bob, 9, 20, HERO_PALETTE.coat),
    // sleeve in shadow
    pixel(11, 24 + bob, 3, 12, HERO_PALETTE.coatShade),
    // eyes
    pixel(13, 17 + bob, 2, 1, HERO_PALETTE.eye),
    pixel(18, 17 + bob, 2, 1, HERO_PALETTE.eye),
    // hood: front, crown, highlight
    pixel(12, 12 + bob, 9, 5, HERO_PALETTE.coat),
    pixel(11, 10 + bob, 11, 4, HERO_PALETTE.coatLight),
    pixel(15, 9 + bob, 4, 2, HERO_PALETTE.coatHighlight),
    // bandolier across the chest
    pixel(16, 22 + bob, 2, 16, HERO_PALETTE.strap),
    // belt and brass buckle
    pixel(12, 31 + bob, 9, 2, HERO_PALETTE.leather),
    pixel(15, 31 + bob, 3, 2, HERO_PALETTE.brass),
    // sword on the back: blade and grip
    pixel(22, 18 + bob, 2, 12, HERO_PALETTE.steel),
    pixel(23, 16 + bob, 5, 2, HERO_PALETTE.leather),
  ];

  switch (state) {
    case 'caminar':
      // One foot forward, alternating: the stepping leg lifts by one pixel.
      pixels.push(
        pixel(13, 42, 3, 6, HERO_PALETTE.boot),
        pixel(17, 42, 3, 6, HERO_PALETTE.bootSole),
        pixel(13, 44 - lean, 3, 4, HERO_PALETTE.boot),
      );
      break;
    case 'pensar':
      // Gloved hand raised to the chin.
      pixels.push(
        pixel(13, 42, 3, 6, HERO_PALETTE.boot),
        pixel(18, 42, 3, 6, HERO_PALETTE.bootSole),
        pixel(19, 25 + bob, 3, 4, HERO_PALETTE.coatShade),
        pixel(20, 23 + bob, 2, 2, HERO_PALETTE.skin),
      );
      break;
    case 'leer':
      // Open guide held in both hands.
      pixels.push(
        pixel(13, 42, 3, 5, HERO_PALETTE.boot),
        pixel(18, 42, 3, 5, HERO_PALETTE.bootSole),
        pixel(20, 28 + bob, 6, 5, HERO_PALETTE.paper),
        pixel(21, 29 + bob, 4, 1, HERO_PALETTE.leather),
        pixel(21, 31 + bob, 3, 1, HERO_PALETTE.leather),
      );
      break;
    case 'esperar':
    default:
      pixels.push(pixel(13, 42, 3, 6, HERO_PALETTE.boot), pixel(17, 42, 3, 6, HERO_PALETTE.bootSole));
      break;
  }

  return pixels;
}

/** Draw one pose into a 32x48 canvas context. */
export function paintHero(
  context: CanvasRenderingContext2D,
  state: HeroState,
  frame: number,
  animate: boolean,
): void {
  context.clearRect(0, 0, HERO_WIDTH, HERO_HEIGHT);
  for (const entry of heroPixels(state, frame, animate)) {
    context.fillStyle = entry.colour;
    context.fillRect(entry.x, entry.y, entry.w, entry.h);
  }
}

export interface HeroTravel {
  /** Destination the walk starts from; null means the default start point. */
  from: string | null;
  /** Destination the walk ends at. */
  to: string;
}

export interface HeroTimeline {
  state: HeroState;
  /** Destination the character is standing at; null while at the start point. */
  standing: string | null;
  /** Destination whose card is open: the state is `leer`. */
  reading: string | null;
  /** Destination clicked, card not open yet: the state is `pensar`. */
  choosing: string | null;
  /** Walk in progress: the state is `caminar`. */
  travel: HeroTravel | null;
}

export const INITIAL_HERO: HeroTimeline = Object.freeze({
  state: 'esperar',
  standing: null,
  reading: null,
  choosing: null,
  travel: null,
});

/**
 * The timeline the map opens with: idle, and standing on the destination the
 * camera opens on.
 *
 * The explorer is drawn at that destination's shore from the first frame, so
 * the state machine has to agree with the drawing. With `standing: null` the
 * first click on another destination teleported the character instead of
 * walking it, which contradicted what the visitor could see.
 */
export function initialHero(standing: string | null): HeroTimeline {
  return { ...INITIAL_HERO, standing };
}

export type HeroEvent =
  | { type: 'seleccionar'; id: string }
  | { type: 'abrir-ficha' }
  | { type: 'llegar' }
  | { type: 'cerrar' };

/**
 * Character state machine.
 *
 * - click a destination -> `pensar` (card still closed);
 * - the thinking delay ends -> `leer` if the character is already there, or
 *   `caminar` when it has to travel to another destination;
 * - arrival -> `leer`; closing the card -> `esperar`.
 *
 * A second selection is ignored while one is in flight so the timers cannot
 * stack; a click on the destination whose card is already open is a no-op.
 */
export function reduceHero(hero: HeroTimeline, event: HeroEvent): HeroTimeline {
  switch (event.type) {
    case 'seleccionar': {
      if (hero.choosing !== null || hero.travel !== null) return hero;
      if (hero.reading === event.id) return hero;
      return { ...hero, state: 'pensar', choosing: event.id, reading: null };
    }
    case 'abrir-ficha': {
      if (hero.choosing === null) return hero;
      const target = hero.choosing;
      if (hero.standing !== null && hero.standing !== target) {
        return {
          state: 'caminar',
          standing: hero.standing,
          reading: null,
          choosing: null,
          travel: { from: hero.standing, to: target },
        };
      }
      return { state: 'leer', standing: target, reading: target, choosing: null, travel: null };
    }
    case 'llegar': {
      if (hero.travel === null) return hero;
      const target = hero.travel.to;
      return { state: 'leer', standing: target, reading: target, choosing: null, travel: null };
    }
    case 'cerrar': {
      if (hero.reading === null && hero.choosing === null && hero.travel === null) return hero;
      return { ...hero, state: 'esperar', reading: null, choosing: null, travel: null };
    }
  }
}

/** Delay until the next state change, or null when nothing is pending. */
export function heroDelayMs(hero: HeroTimeline): number | null {
  if (hero.travel !== null) return TRAVEL_MS;
  if (hero.choosing !== null) return THINKING_MS;
  return null;
}

/**
 * Position along the walk: a quadratic curve bowed off the straight line, so a
 * short fixed-duration walk reads as a stroll along the beach instead of a
 * teleport. `progress` is clamped to 0..1.
 */
export function travelPoint(from: Point, to: Point, progress: number): Point {
  const t = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return { x: from.x, y: from.y };

  const bow = Math.min(length * 0.18, 64);
  const control = {
    x: (from.x + to.x) / 2 + (dy / length) * bow,
    y: (from.y + to.y) / 2 - (dx / length) * bow,
  };
  const rest = 1 - t;
  return {
    x: rest * rest * from.x + 2 * rest * t * control.x + t * t * to.x,
    y: rest * rest * from.y + 2 * rest * t * control.y + t * t * to.y,
  };
}

export type HeroAnchorLookup = (id: string) => Point | null;

/**
 * Where the character stands, in LOD-0 world pixels. It is always anchored to
 * the shoreline point of a destination (the manifest's `anchors[].shore`) or to
 * the start point, never to a screen offset, so it follows the camera exactly
 * like the destination markers do.
 */
export function heroWorldPoint(
  hero: HeroTimeline,
  anchorOf: HeroAnchorLookup,
  startPoint: Point,
  progress = 1,
): Point {
  if (hero.travel !== null) {
    const from = hero.travel.from === null ? startPoint : anchorOf(hero.travel.from) ?? startPoint;
    const to = anchorOf(hero.travel.to) ?? startPoint;
    return travelPoint(from, to, progress);
  }
  const current = hero.reading ?? hero.standing;
  if (current !== null) {
    const anchor = anchorOf(current);
    if (anchor) return anchor;
  }
  return startPoint;
}
