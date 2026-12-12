/**
 * The first-visit tour: four coach marks that teach the map by doing.
 *
 * The tour is a small state machine, not a carousel: it starts on a fresh visit,
 * the current step advances when its own action happens OR when the visitor
 * presses `Siguiente`, and `Saltar` ends it. Completing or skipping marks it as
 * seen *for this version of the copy*, so a reload never nags but a rewritten
 * tour is offered once more; the info sheet can replay it from step 1.
 *
 * Everything here is pure and DOM-free (the store is injected), so the step
 * rules and the persistence are tested outside the browser.
 */
import { isSheetViewport } from './hero.ts';

/** The four steps, in order. The ids are also the action names. */
export const TOUR_STEPS = ['explorar', 'descubrir', 'recorrer', 'musica'] as const;

export type TourStep = (typeof TOUR_STEPS)[number];

/** Local-storage key of the "already seen" flag. */
export const TOUR_STORAGE_KEY = 'pxm:tour-visto';

/**
 * The version of the tour's copy and steps. The stored flag is *this* value, not
 * a bare `1`, so changing the tour re-offers it once to everyone who saw an
 * older one — the owner's report: a visitor who finished the tour before the
 * music existed never saw the step that announces it. Bump this whenever the
 * copy or the steps change; a reload of the same version stays quiet.
 */
export const TOUR_VERSION = 'v2-musica';

/** The slice of `Storage` the tour needs. */
export interface TourStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** `localStorage` of the current browser, or null when it is unavailable. */
export function browserTourStore(): TourStore | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Whether a previous visit already finished or skipped *this* version. */
export function readTourSeen(store: TourStore | null | undefined): boolean {
  if (!store) return false;
  try {
    return store.getItem(TOUR_STORAGE_KEY) === TOUR_VERSION;
  } catch {
    return false;
  }
}

/** Remember that this version of the tour has been seen. False when the store refused it. */
export function storeTourSeen(store: TourStore | null | undefined): boolean {
  if (!store) return false;
  try {
    store.setItem(TOUR_STORAGE_KEY, TOUR_VERSION);
    return true;
  } catch {
    return false;
  }
}

export interface TourState {
  /** Whether the tour is currently running (it may be paused by a card). */
  active: boolean;
  /** Zero-based index into `TOUR_STEPS` while active; 0 otherwise. */
  step: number;
  /** This version of the tour has been finished or skipped at least once. */
  seen: boolean;
}

/** What can keep the tour off the screen: an open card or the info sheet. */
export interface TourGate {
  blocked?: boolean;
}

/**
 * State for a page load: a fresh visitor starts at step 1, a returning visitor
 * stays quiet. An open card or info sheet keeps even a fresh visitor quiet.
 */
export function initialTourState({ seen, blocked = false }: { seen: boolean; blocked?: boolean }): TourState {
  return { active: !seen && !blocked, step: 0, seen };
}

/**
 * Replay the tour from the first step. `seen` is kept: replaying does not erase
 * the fact that the visitor already saw it once, so an interrupted replay does
 * not turn the next reload into a first visit.
 */
export function startTour(state: TourState, { blocked = false }: TourGate = {}): TourState {
  if (blocked) return state;
  return { active: true, step: 0, seen: state.seen };
}

/** Whether the coach mark may be painted right now. */
export function tourVisible(state: TourState, { blocked = false }: TourGate = {}): boolean {
  return !blocked && state.active && currentTourStep(state) !== null;
}

/** The step currently on screen, or null when the tour is not running. */
export function currentTourStep(state: TourState): TourStep | null {
  if (!state.active) return null;
  return TOUR_STEPS[state.step] ?? null;
}

export type TourEvent =
  /** Siguiente: advance without doing the action. */
  | { type: 'next' }
  /** Saltar / Escape: end now and remember it. */
  | { type: 'skip' }
  /** The visitor performed this step's action (drag, chip tap, rail use). */
  | { type: 'did'; step: TourStep };

/**
 * Advance when the current step's action happened. An action that belongs to a
 * later step is ignored (a chip tap while step 1 is asking for a drag does not
 * skip the drag), and a repeated event cannot advance twice from one step.
 */
export function reduceTour(state: TourState, event: TourEvent): TourState {
  if (!state.active) return state;

  if (event.type === 'skip') {
    return { active: false, step: 0, seen: true };
  }

  if (event.type === 'did' && currentTourStep(state) !== event.step) return state;

  const next = state.step + 1;
  if (next >= TOUR_STEPS.length) {
    return { active: false, step: 0, seen: true };
  }
  return { ...state, step: next };
}

export type TourDevice = 'touch' | 'desktop';

/** The same phone breakpoint as the sheet, so the copy matches the layout. */
export function tourDevice(viewportWidth: number): TourDevice {
  return isSheetViewport(viewportWidth) ? 'touch' : 'desktop';
}

export interface TourCopy {
  title: string;
  body: string;
}

/**
 * The exact Spanish copy of each step. Step 1 has two wordings: a phone has no
 * arrow keys, so it only ever says *arrastra*; a desktop mentions both.
 */
export function tourCopy(step: TourStep, device: TourDevice): TourCopy {
  switch (step) {
    case 'explorar':
      return {
        title: 'Explorar',
        body:
          device === 'touch'
            ? 'Arrastra para moverte por la costa. Puedes ver animales en el campo y gente en la playa.'
            : 'Arrastra o usa las flechas para moverte por la costa. Puedes ver animales en el campo y gente en la playa.',
      };
    case 'descubrir':
      return {
        title: 'Descubrir',
        body: 'Toca un nombre para conocer el lugar: qué es, cuándo ir y cómo llegar.',
      };
    case 'recorrer':
      return {
        title: 'Recorrer',
        body: 'Con el riel de abajo recorres los 4,7 km de costa y saltas de un lugar a otro.',
      };
    case 'musica':
      return {
        title: 'Música',
        // The soundtrack gets its own step, not a clause on the rail's: the
        // owner found the mention easy to miss, and the music starts with the
        // first gesture, so the tour is the honest place to say it exists and
        // where to silence it. The overlay rings the music control meanwhile.
        body: 'Suena de fondo; se apaga con el botón de la cabecera.',
      };
  }
}
