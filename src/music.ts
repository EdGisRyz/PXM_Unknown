/**
 * The app's music: one engine, one preference, one toggle.
 *
 * This is the only place where the DOM and Web Audio meet. It owns the autoplay
 * rules the browser forces on us:
 *
 *   - the music is on by default, but an `AudioContext` is only created after a
 *     real gesture (a tap, a scroll, a wheel turn or a key press anywhere on the
 *     page), so no tab ever makes a sound the visitor did not ask for; a visitor
 *     who tapped before the app mounted already gave that gesture, so it starts
 *     at mount;
 *   - the context is constructed and resumed *synchronously inside the gesture
 *     handler*, because a phone only unlocks audio from that task. React state
 *     lags the event, so the handler starts the engine first and commits the
 *     state after; the effect then finds it running. `resume()`'s promise is
 *     checked: a context that stays `suspended` marks the state `blocked`, the
 *     control asks for a tap (`Reanudar música`) instead of claiming it plays,
 *     and the next gesture retries;
 *   - turning it off writes `pxm:musica=0` and it never starts on its own again,
 *     on this visit or the next;
 *   - a hidden tab parks the engine (suspend) and showing it resumes only when
 *     the visitor had it on;
 *   - unmounting disposes the engine, so a hot reload cannot stack two graphs.
 *
 * The state rules live in `src/audio/state.ts`, the graph in
 * `src/audio/engine.ts` and the score in `src/audio/song.ts`; this hook is glue.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import { createMusicEngine } from './audio/engine.ts';
import type { AudioContextLike, MusicEngine } from './audio/engine.ts';
import { composeSong } from './audio/song.ts';
import {
  MUSIC_GESTURE_EVENTS,
  browserMusicStore,
  initialMusicState,
  musicLabel,
  readMusicEnabled,
  reduceMusic,
  storeMusicEnabled,
} from './audio/state.ts';
import type { MusicState } from './audio/state.ts';

/** Marks the one element whose presses must not count as a page gesture. */
export const MUSIC_CONTROL_SELECTOR = '[data-music-control]';

/** The constructor shape only: nothing is constructed until it is needed. */
type AudioContextConstructor = new () => unknown;

interface AudioWindow {
  AudioContext?: AudioContextConstructor;
  webkitAudioContext?: AudioContextConstructor;
}

function audioContextConstructor(): AudioContextConstructor | null {
  if (typeof window === 'undefined') return null;
  const scope = window as unknown as AudioWindow;
  return scope.AudioContext ?? scope.webkitAudioContext ?? null;
}

/** Whether this browser can play the music at all; false hides the control. */
export function audioSupported(): boolean {
  return audioContextConstructor() !== null;
}

/**
 * Whether the page already has user activation, so a gesture happened before
 * this component mounted (a tap during the first paint, for example). Chrome
 * exposes it; everywhere else the answer is no and the gesture gate stands.
 */
function pageAlreadyActive(): boolean {
  if (typeof navigator === 'undefined') return false;
  const activation = (navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } })
    .userActivation;
  return activation?.hasBeenActive === true;
}

/**
 * One `AudioContext`, or null when the browser refuses to make one (a locked-down
 * embed, a browser out of resources). The cast is the single, deliberate bridge
 * from the platform type to the narrow interface the engine is tested against.
 */
function createAudioContext(): AudioContextLike | null {
  const Constructor = audioContextConstructor();
  if (!Constructor) return null;
  try {
    return new Constructor() as AudioContextLike;
  } catch {
    return null;
  }
}

export interface MusicControls {
  /** The browser can play it; when false, the header shows no control. */
  supported: boolean;
  /** The visitor's preference, and what `aria-pressed` reports. */
  enabled: boolean;
  /** The loop is running right now. */
  playing: boolean;
  /** The control's Spanish accessible name, for the state it would change. */
  label: string;
  toggle(): void;
}

export function useExplorationMusic(): MusicControls {
  const [supported] = useState(audioSupported);
  const [state, setState] = useState<MusicState>(() =>
    initialMusicState({
      enabled: readMusicEnabled(browserMusicStore()),
      // A visitor who tapped while the page was still painting already gave the
      // gesture autoplay needs; waiting for a second one made the music late.
      active: pageAlreadyActive(),
    }),
  );
  // React state is asynchronous; a gesture handler must know the truth *now*.
  // Every write goes through `commit`, so the mirror never lags.
  const stateRef = useRef(state);
  const engineRef = useRef<MusicEngine | null>(null);

  const commit = useCallback((next: MusicState): void => {
    stateRef.current = next;
    setState(next);
  }, []);

  /**
   * One engine, built synchronously in the caller's task. A closed context (the
   * platform may close it when the tab is backgrounded for long) is replaced;
   * everything else reuses the same graph, so stopping and starting never stacks
   * a second one.
   */
  const ensureEngine = useCallback((): MusicEngine | null => {
    const existing = engineRef.current;
    if (existing) {
      if (existing.snapshot().contextState !== 'closed') return existing;
      existing.dispose();
      engineRef.current = null;
    }
    const context = createAudioContext();
    if (!context) return null;
    const engine = createMusicEngine({ context, song: composeSong() });
    engineRef.current = engine;
    return engine;
  }, []);

  /**
   * Start (or resume) the loop and check the answer. When this runs from a real
   * event handler, `new AudioContext()` and `resume()` happen in the gesture's
   * own task — the only moment a mobile browser unlocks audio. Nothing is
   * awaited before that call and no timer/import sits in between.
   *
   * The promise is the truth: if the context stays suspended, the state becomes
   * `blocked` (the control asks for a tap), and the next gesture retries.
   */
  const startNow = useCallback((): void => {
    const engine = ensureEngine();
    if (!engine) return;
    void engine.start().then((running) => {
      const current = stateRef.current;
      const next = running
        ? reduceMusic(current, { type: 'gesture' })
        : reduceMusic(current, { type: 'interrupted' });
      if (next !== current) commit(next);
    });
  }, [commit, ensureEngine]);

  // The autoplay gate. A press on the music control is deliberately excluded:
  // that press is handled by the toggle, which starts inside its own handler.
  // Every other first gesture on the page counts — a tap, a scroll, a wheel turn
  // or a key press — because a visitor who never drags the map should still hear
  // the music.
  useEffect(() => {
    if (!supported) return;
    const onGesture = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && target.closest(MUSIC_CONTROL_SELECTOR)) return;
      const current = stateRef.current;
      const next = reduceMusic(current, { type: 'gesture' });
      if (next !== current) {
        // Start inside the gesture, before React can defer the effect.
        if (next.playing && !current.playing) startNow();
        commit(next);
        return;
      }
      // The state already says playing, but the platform may have parked or
      // closed the context behind our back (an OS interruption can arrive with
      // no visibility event). The gesture is the only place a resume can win.
      const engine = engineRef.current;
      if (current.playing && (!engine || engine.snapshot().contextState === 'suspended')) {
        startNow();
      }
    };
    // Capture phase, so a gesture consumed by the map's own listeners still
    // counts; passive, so scrolling is never delayed by the soundtrack.
    const options: AddEventListenerOptions = { capture: true, passive: true };
    for (const type of MUSIC_GESTURE_EVENTS) window.addEventListener(type, onGesture, options);
    return () => {
      for (const type of MUSIC_GESTURE_EVENTS)
        window.removeEventListener(type, onGesture, options);
    };
  }, [supported, startNow, commit]);

  // A hidden tab is silent and cheap: park the engine. On return we try the
  // resume, but a phone may refuse it outside a gesture — the promise then marks
  // the state blocked and the next gesture is what actually restarts it. We do
  // not fight the platform.
  useEffect(() => {
    const onVisibility = () => {
      const current = stateRef.current;
      const next = reduceMusic(current, {
        type: document.visibilityState === 'hidden' ? 'hide' : 'show',
      });
      if (next === current) return;
      if (next.playing && !current.playing) startNow();
      commit(next);
    };
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [startNow, commit]);

  // The preference is storage's business; the state machine stays pure.
  useEffect(() => {
    storeMusicEnabled(browserMusicStore(), state.enabled);
  }, [state.enabled]);

  // The effect only follows the state: the gesture and toggle handlers already
  // started the engine synchronously. This path covers a mount with pre-existing
  // user activation; on a phone its promise may come back false, which is the
  // blocked state.
  useEffect(() => {
    if (!supported) return;
    if (!state.playing) {
      engineRef.current?.stop();
      return;
    }
    startNow();
  }, [state.playing, supported, startNow]);

  // Leaving the page (or a hot reload) must not leave a graph behind.
  useEffect(
    () => () => {
      engineRef.current?.dispose();
      engineRef.current = null;
    },
    [],
  );

  const toggle = useCallback(() => {
    const current = stateRef.current;
    const next = reduceMusic(current, { type: 'toggle' });
    if (next === current) return;
    // The click is itself the gesture: starting here is what makes a phone play.
    if (next.playing) startNow();
    commit(next);
  }, [startNow, commit]);

  return {
    supported,
    enabled: state.enabled,
    playing: state.playing,
    label: musicLabel(state),
    toggle,
  };
}
