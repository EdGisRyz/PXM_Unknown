/**
 * The music toggle: a preference, a gesture gate, and a small state machine.
 *
 * Browsers refuse audio before a user gesture, so "music on" cannot mean
 * "sound comes out of the tab". The state therefore keeps four separate
 * truths:
 *
 *   - `enabled` — the visitor's preference; persisted, on by default;
 *   - `started` — a real gesture has happened, so audio may run at all;
 *   - `playing` — the engine should be running right now (not muted, not
 *     paused by a hidden tab);
 *   - `blocked` — it should play but the browser kept the `AudioContext`
 *     suspended, so the next gesture must retry.
 *
 * Everything here is pure and DOM-free (the store is injected), so the toggle
 * logic is tested outside the browser.
 */

/** Local-storage key of the preference: `1` on, `0` off. */
export const MUSIC_STORAGE_KEY = 'pxm:musica';

/** The `aria-label` while the music is on: the next click silences it. */
export const MUSIC_ON_LABEL = 'Silenciar música';

/** The `aria-label` while the music is off: the next click turns it on. */
export const MUSIC_OFF_LABEL = 'Música';

/**
 * The `aria-label` while the browser refused to resume the context: the next
 * tap (on the control or anywhere on the page) retries instead of muting a
 * silence. It is the honest state for a phone that stayed suspended.
 */
export const MUSIC_RESUME_LABEL = 'Reanudar música';

/**
 * Every page gesture that counts as the first interaction: a tap (or click), a
 * touch, a key press, a wheel turn and a scroll. Any of them starts the music,
 * so a visitor who scrolls or taps before dragging the map is not left in
 * silence; the hook listens for exactly these, capture-phase and passive.
 */
export const MUSIC_GESTURE_EVENTS = ['pointerdown', 'touchstart', 'keydown', 'wheel', 'scroll'] as const;

/** The slice of `Storage` the preference needs. */
export interface MusicStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** `localStorage` of the current browser, or null when it is unavailable. */
export function browserMusicStore(): MusicStore | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Read the preference. Music is **on** by default (the owner's "cuando
 * interactúas la primera vez ... que la música se active"); only an explicit
 * `0` turns it off, and a denied store falls back to on rather than breaking.
 */
export function readMusicEnabled(store: MusicStore | null | undefined): boolean {
  if (!store) return true;
  try {
    return store.getItem(MUSIC_STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
}

/** Persist the preference. False when the store refused it. */
export function storeMusicEnabled(
  store: MusicStore | null | undefined,
  enabled: boolean,
): boolean {
  if (!store) return false;
  try {
    store.setItem(MUSIC_STORAGE_KEY, enabled ? '1' : '0');
    return true;
  } catch {
    return false;
  }
}

export interface MusicState {
  /** The visitor's preference; this is what the toggle reads and writes. */
  enabled: boolean;
  /** A real gesture has happened: audio is allowed to run. */
  started: boolean;
  /** The engine should be running right now. */
  playing: boolean;
  /** The tab is hidden: the engine is parked and resumes on `show`. */
  hidden: boolean;
  /**
   * The music should play but the `AudioContext` stayed suspended (a mobile
   * browser refused the resume outside a gesture). The next gesture retries;
   * the control invites a tap instead of claiming it is playing.
   */
  blocked: boolean;
}

export type MusicEvent =
  /** A real page gesture (pointerdown, touchstart or keydown). */
  | { type: 'gesture' }
  /** The header's music control was activated. */
  | { type: 'toggle' }
  /** The tab went away. */
  | { type: 'hide' }
  /** The tab came back. */
  | { type: 'show' }
  /** A start attempt finished and the context is still suspended. */
  | { type: 'interrupted' };

/**
 * A page load: the stored preference, silent until the first gesture — unless
 * the page is already interactive when the app mounts (`active`), which happens
 * when the visitor tapped before hydration finished. Then the music starts at
 * mount instead of waiting for a gesture that already happened.
 */
export function initialMusicState({
  enabled,
  active = false,
}: {
  enabled: boolean;
  /** The page already has user activation: a gesture happened before mount. */
  active?: boolean;
}): MusicState {
  if (!active || !enabled)
    return { enabled, started: false, playing: false, hidden: false, blocked: false };
  return { enabled, started: true, playing: true, hidden: false, blocked: false };
}

/**
 * The toggle rules.
 *
 * - A page gesture starts the music only when the preference is on; a visitor
 *   who turned it off never hears it start on its own.
 * - The control is a real invitation, not just a mute: activating it while the
 *   preference is on but nothing has played yet *starts* the loop (the click is
 *   itself the gesture) instead of muting a silence. Once it plays, the same
 *   control silences it, and activating it again turns it back on.
 * - A hidden tab parks the engine; coming back resumes only if it was on.
 * - A start that stays suspended (a phone outside the gesture's task) does not
 *   pretend to play: `blocked` asks for the next gesture, and any gesture
 *   retries it while the preference is on.
 */
export function reduceMusic(state: MusicState, event: MusicEvent): MusicState {
  switch (event.type) {
    case 'gesture':
      if (!state.enabled || state.hidden || state.playing) return state;
      // The first gesture starts the loop; a later one also retries a start the
      // browser refused, because the gesture is what makes resume possible.
      return { ...state, started: true, playing: true, blocked: false };
    case 'interrupted':
      // A stale failure after the visitor turned the music off changes nothing.
      if (!state.playing) return state;
      return { ...state, playing: false, blocked: true };
    case 'toggle':
      if (!state.enabled) {
        // Turning it on: the click is the gesture, so it starts at once.
        return { ...state, enabled: true, started: true, playing: !state.hidden, blocked: false };
      }
      if (state.blocked || !state.started) {
        // First activation, or the retry the blocked state is asking for: the
        // press is the gesture, so it starts instead of muting a silence.
        return { ...state, started: true, playing: !state.hidden, blocked: false };
      }
      return { ...state, enabled: false, playing: false };
    case 'hide':
      if (state.hidden) return state;
      return { ...state, hidden: true, playing: false };
    case 'show':
      if (!state.hidden) return state;
      return {
        ...state,
        hidden: false,
        blocked: false,
        playing: state.enabled && state.started,
      };
  }
}

/** The toggle's accessible name, which describes what a click will do. */
export function musicLabel(state: Pick<MusicState, 'enabled' | 'blocked'>): string {
  if (state.blocked) return MUSIC_RESUME_LABEL;
  return state.enabled ? MUSIC_ON_LABEL : MUSIC_OFF_LABEL;
}
