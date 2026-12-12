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
import type { Point, Size } from './camera.ts';
import type { LabelRect } from './labels.ts';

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

/* ------------------------------------------------------------------------- */
/* The speech bubble                                                          */
/* ------------------------------------------------------------------------- */

/**
 * The explorer's voice: a small cream bubble anchored on the sprite that says
 * what it is doing, instead of a panel of state buttons.
 *
 * The board-01 artboard (`design/zicatela-world/01-corredor-costero.html`) draws
 * exactly this: a cream bubble with a downward tail above the character, and a
 * four-button "Estado del personaje" panel below it. The owner's verdict is that
 * the panel is design scaffolding and must not ship, and that the bubble is
 * right. The panel is therefore absent from the product and this is the bubble.
 *
 * The rules, all pure and DOM-free so they can be tested outside the browser:
 *
 * - it is screen-sized: never scaled with the world's zoom, so the copy stays
 *   legible at zoom 1..3, and it is placed from the same camera projection as
 *   the sprite (its feet point) so it follows the explorer exactly;
 * - it speaks only when there is something to say: `pensar` asks `¿Qué zona?`,
 *   `leer` shows the destination's own name (warmer and more useful than
 *   "Leyendo"), and `caminar`/`esperar` say nothing because the motion says it;
 * - it is never clipped by the viewport: it sits above the sprite, and when the
 *   character is too close to the top edge it flips below it (the tail then
 *   points up);
 * - it never lands on the selected destination's chip: the chips sit beside the
 *   same marker, so the bubble is pushed past the chip (above it, or under it
 *   when flipped) whenever the plain slot would touch it. The ladder of
 *   candidate slots below is fixed, so the choice is deterministic and a test
 *   can assert it against the real catalogue geometry at zoom 1, 2 and 3.
 *
 * `BUBBLE_HEIGHT` and the type size are mirrored in `styles.css`; the width is
 * estimated here and set on the element, so what is measured and what is drawn
 * are the same box. The clearance from the chip is wider than the tail, so the
 * tail can never touch the chip either.
 */
export const BUBBLE_HEIGHT = 24;
/** Smallest gap, in CSS pixels, between the bubble and the viewport edge. */
export const BUBBLE_MARGIN = 8;
/** Gap between the sprite and the bubble, in CSS pixels. */
export const BUBBLE_GAP = 6;
/** Smallest gap between the bubble and the selected destination chip. */
export const BUBBLE_CLEARANCE = 8;
/** The tail's own height, in CSS pixels (mirrored in `styles.css`). */
export const BUBBLE_TAIL = 5;

/** Horizontal padding plus border of the bubble, in CSS pixels. */
const BUBBLE_CHROME = 18;
/** One character at the bubble's type size; slightly generous on purpose. */
const BUBBLE_CHAR_WIDTH = 7;
const BUBBLE_MIN_WIDTH = 44;
/** Keeps the whole tail triangle on the bubble's edge. */
const BUBBLE_TAIL_INSET = 12;
const EPSILON = 1e-9;

/** Where the bubble sits relative to the character. */
export type BubbleSide = 'above' | 'below';

export interface HeroBubbleInput {
  state: HeroState;
  /** Name of the destination being read; only `leer` speaks it. */
  destinationName?: string | null;
  /** The sprite's feet on screen, bottom-centre, from the camera projection. */
  hero: Point;
  /** The sprite's on-screen size at this zoom (`HERO_*` × zoom). */
  sprite: Size;
  viewport: Size;
  /** The selected destination's chip, when it is actually drawn. */
  chip: LabelRect | null;
}

export interface HeroBubble {
  text: string;
  side: BubbleSide;
  /** Top-left anchored box on screen, in CSS pixels. */
  rect: LabelRect;
  /** Tail centre on screen, in CSS pixels: it points at the character. */
  tailX: number;
  /** False when there is nothing to say: nothing is drawn, nothing is read. */
  visible: boolean;
}

/**
 * What the explorer says in a state, in Spanish.
 *
 * `leer` says the destination's name instead of "Leyendo": the visitor clicked
 * a name and the character walked there, so the name is the useful thing to
 * read next to it. With no name there is nothing to say.
 */
export function bubbleText(state: HeroState, destinationName: string | null = null): string {
  switch (state) {
    case 'pensar':
      return '¿Qué zona?';
    case 'leer':
      return destinationName ?? '';
    case 'caminar':
    case 'esperar':
    default:
      return '';
  }
}

/** The bubble's box width for a text, in CSS pixels. */
export function bubbleWidth(text: string, viewport: Size): number {
  if (text === '') return 0;
  const natural = Math.max(
    BUBBLE_MIN_WIDTH,
    Math.round(text.length * BUBBLE_CHAR_WIDTH + BUBBLE_CHROME),
  );
  // A viewport narrower than the bubble wins: the box never grows past it, so
  // the text is never pushed off screen by its own bubble.
  const room = Math.max(BUBBLE_MIN_WIDTH, viewport.width - BUBBLE_MARGIN * 2);
  return Math.min(natural, room);
}

const intersects = (bubble: LabelRect, chip: LabelRect): boolean =>
  bubble.x < chip.x + chip.width + BUBBLE_CLEARANCE &&
  chip.x - BUBBLE_CLEARANCE < bubble.x + bubble.width &&
  bubble.y < chip.y + chip.height + BUBBLE_CLEARANCE &&
  chip.y - BUBBLE_CLEARANCE < bubble.y + bubble.height;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/**
 * Where the bubble goes for one frame.
 *
 * The candidate slots are tried in a fixed order and the first one that is
 * fully inside the viewport and clear of the chip wins:
 *
 * 1. above the sprite (the artboard's slot);
 * 2. above the chip: pushed past it, as long as that slot also clears the
 *    sprite (a chip beside the feet would otherwise put the bubble on the
 *    character's own head);
 * 3. below the sprite: the top-edge flip;
 * 4. below the chip: the same push when the bubble has flipped.
 *
 * Horizontal position is the character's centre, clamped inside the viewport;
 * the tail follows the character independently, so it still points at it after
 * a clamp. The ladder always resolves on a real viewport: the four slots span
 * the sprite plus one chip, and a viewport taller than ~120 px always has room
 * for one of them. The last resort clamps the preferred slot into the viewport,
 * so the bubble is never clipped even then.
 */
export function placeHeroBubble(input: HeroBubbleInput): HeroBubble {
  const { hero, sprite, viewport } = input;
  const chip = input.chip;
  const text = bubbleText(input.state, input.destinationName ?? null);
  if (text === '') {
    return {
      text,
      side: 'above',
      rect: { x: hero.x, y: hero.y, width: 0, height: 0 },
      tailX: hero.x,
      visible: false,
    };
  }

  const width = bubbleWidth(text, viewport);
  const minY = BUBBLE_MARGIN;
  const maxY = Math.max(minY, viewport.height - BUBBLE_MARGIN - BUBBLE_HEIGHT);
  const minX = BUBBLE_MARGIN;
  const maxX = Math.max(minX, viewport.width - BUBBLE_MARGIN - width);
  const x = clamp(hero.x - width / 2, minX, maxX);
  const aboveSprite = hero.y - sprite.height - BUBBLE_GAP - BUBBLE_HEIGHT;
  const spriteRect: LabelRect = {
    x: hero.x - sprite.width / 2,
    y: hero.y - sprite.height,
    width: sprite.width,
    height: sprite.height,
  };

  const candidates: Array<{ y: number; side: BubbleSide; pushed?: boolean }> = [
    { y: aboveSprite, side: 'above' },
  ];
  if (chip) {
    candidates.push({ y: chip.y - BUBBLE_CLEARANCE - BUBBLE_HEIGHT, side: 'above', pushed: true });
  }
  candidates.push({ y: hero.y + BUBBLE_GAP, side: 'below' });
  if (chip) {
    candidates.push({
      y: chip.y + chip.height + BUBBLE_CLEARANCE,
      side: 'below',
      pushed: true,
    });
  }

  const fits = (candidate: { y: number; pushed?: boolean }): boolean => {
    const rect: LabelRect = { x, y: candidate.y, width, height: BUBBLE_HEIGHT };
    if (candidate.y < minY - EPSILON || candidate.y > maxY + EPSILON) return false;
    // A slot pushed past the chip may not end up on the character itself.
    if (candidate.pushed && intersects(rect, spriteRect)) return false;
    return chip ? !intersects(rect, chip) : true;
  };

  const chosen = candidates.find(fits) ?? { y: clamp(aboveSprite, minY, maxY), side: 'above' as const };
  const rect: LabelRect = { x, y: chosen.y, width, height: BUBBLE_HEIGHT };
  const tailX = clamp(hero.x, rect.x + BUBBLE_TAIL_INSET, rect.x + rect.width - BUBBLE_TAIL_INSET);

  return { text, side: chosen.side, rect, tailX, visible: true };
}

/* ------------------------------------------------------------------------- */
/* Screen-space layout on a phone                                             */
/* ------------------------------------------------------------------------- */

/**
 * The destination card becomes a bottom sheet on a phone, and on a phone every
 * target has to be reachable with a thumb. Both are screen-space rules, so they
 * live here beside the bubble's placement ladder: pure, DOM-free and testable
 * outside the browser. The components only apply them — `PoiCard` drags the
 * sheet with them, `WorldMap` uses `markerClearShift` to keep the selected
 * marker visible and `touchBandPadding` to widen the tap band of a name chip.
 *
 * The numbers that also appear in `styles.css` (`SHEET_MAX_SHARE` → `60vh`,
 * `SHEET_BREAKPOINT` → `max-width: 720px`, `TOUCH_TARGET` → `2.75rem`) are
 * repeated there because CSS cannot read a TypeScript constant; the specimen in
 * the stylesheet names this file so the pair stays discoverable.
 */

/** The last viewport width treated as a phone: the breakpoint in `styles.css`. */
export const SHEET_BREAKPOINT = 720;
/**
 * Tallest the sheet may be, as a share of the viewport height.
 *
 * The owner's report on a 412x915 phone: "cuando muestras la card informativa
 * considero que puedes usar todo el espacio de abajo y ocultar la línea de
 * 'Arrastra para explorar…' y el botón de información". So while a sheet is open
 * the footer's line and the `i` control step aside and the sheet runs to the
 * bottom of the screen, over the footer band it used to stop above. 0.60 is
 * therefore the same band of visible map as the old 0.56 that ended at the
 * stage's bottom: at 915 px the sheet is 549 px instead of 512 px and the map
 * above it keeps 366 px instead of 403 px minus the 52 px footer it no longer
 * has to share — the visible map band grows by ~14 px, not shrinks.
 */
export const SHEET_MAX_SHARE = 0.6;
/** Share of the sheet's own height a downward drag must cover to dismiss it. */
export const SHEET_DISMISS_SHARE = 0.25;
/** Smallest downward drag, in CSS pixels, that dismisses a short sheet. */
export const SHEET_DISMISS_MIN = 88;
/** Gap kept between the selected marker and the sheet's top edge, in CSS pixels. */
export const SHEET_MARKER_MARGIN = 28;
/** Smallest comfortable touch target on a phone, in CSS pixels. */
export const TOUCH_TARGET = 44;

/** Whether the viewport is a phone, and therefore gets the bottom sheet. */
export function isSheetViewport(viewportWidth: number): boolean {
  if (!Number.isFinite(viewportWidth)) return false;
  return viewportWidth <= SHEET_BREAKPOINT;
}

/** The sheet's height ceiling for a viewport, in whole CSS pixels. */
export function sheetMaxHeight(viewportHeight: number): number {
  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) return 0;
  return Math.round(viewportHeight * SHEET_MAX_SHARE);
}

/**
 * How far the handle has to be dragged down to dismiss the sheet: a quarter of
 * its own height, but never less than `SHEET_DISMISS_MIN`, so a short hito card
 * is not closed by a thumb's tremor.
 */
export function sheetDismissDistance(sheetHeight: number): number {
  const height = Number.isFinite(sheetHeight) && sheetHeight > 0 ? sheetHeight : 0;
  return Math.max(SHEET_DISMISS_MIN, Math.round(height * SHEET_DISMISS_SHARE));
}

/** The sheet's offset while dragging: it follows the finger down, never up. */
export function sheetDragOffset(dragY: number): number {
  if (!Number.isFinite(dragY) || dragY <= 0) return 0;
  return dragY;
}

/** Whether releasing the handle at `dragY` closes the sheet. */
export function dismissesSheet(dragY: number, sheetHeight: number): boolean {
  return sheetDragOffset(dragY) >= sheetDismissDistance(sheetHeight);
}

/**
 * The smallest upward pan, in CSS pixels, that brings a marker out from behind
 * the sheet. Zero when it is already visible: opening a card must not move the
 * map unless the place it talks about would be hidden — and then only by the
 * distance that shows it again, with `margin` px to spare.
 */
export function markerClearShift(
  markerY: number,
  sheetTop: number,
  margin: number = SHEET_MARKER_MARGIN,
): number {
  if (!Number.isFinite(markerY) || !Number.isFinite(sheetTop) || !Number.isFinite(margin)) return 0;
  const clearY = sheetTop - Math.max(0, margin);
  return Math.max(0, markerY - clearY);
}

/**
 * The band a touch target needs above and below a box shorter than
 * `TOUCH_TARGET`, so the whole target is reachable with a thumb. A box that is
 * already tall enough gets no band, so nothing is ever made harder to hit.
 */
export function touchBandPadding(boxHeight: number): number {
  if (!Number.isFinite(boxHeight)) return 0;
  return Math.max(0, (TOUCH_TARGET - boxHeight) / 2);
}
