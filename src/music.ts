/**
 * The app's music: one page, one context, one toggle.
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
 *   - **one page, one graph.** `createAudioSingleton` owns the context and the
 *     engine for the whole page, not per component: a remount, a hot reload or
 *     React's double mount reuses the same graph, and only the last consumer to
 *     leave disposes it. Nothing accumulates per gesture or per toggle, which is
 *     what used to turn a single stop into a context that was parked again
 *     every second until the page was reloaded;
 *   - **the gesture gate removes itself.** `createGestureGate` listens until a
 *     start reports that the music is running, then detaches. It comes back only
 *     when the context is genuinely not running: a refused resume, or the
 *     platform parking the context behind our back (a locked phone screen);
 *   - **the platform may park the context.** `statechange` only ever reports:
 *     the music is not turned off, nothing is torn down, and the control shows
 *     `Reanudar música` until it runs again. The engine keeps its scheduler and
 *     rebases its clock, so coming back is a resume and never a rebuild;
 *   - turning it off writes `pxm:musica=0` and it never starts on its own again,
 *     on this visit or the next;
 *   - unmounting releases the page singleton, so the last one out disposes the
 *     engine and a hot reload cannot stack two graphs.
 *
 * The state rules live in `src/audio/state.ts`, the graph in
 * `src/audio/engine.ts` and the score in `src/audio/song.ts`; this hook is glue.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  createAudioSingleton,
  createMusicEngine,
} from './audio/engine.ts';
import type { AudioContextLike, MusicEngine } from './audio/engine.ts';
import { composeSong } from './audio/song.ts';
import {
  MUSIC_GESTURE_EVENTS,
  browserMusicStore,
  createGestureGate,
  initialMusicState,
  musicLabel,
  readMusicEnabled,
  reduceMusic,
  storeMusicEnabled,
} from './audio/state.ts';
import type { GestureGate, GestureHost, MusicState } from './audio/state.ts';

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

/**
 * The page's audio, built once. Module scope is the guard: every mount of the
 * hook shares this singleton, so two components (or React's double mount, or a
 * hot reload) can never own two contexts, two graphs or two schedulers.
 */
const pageAudio = createAudioSingleton({
  createContext: createAudioContext,
  createEngine: (context) => createMusicEngine({ context, song: composeSong() }),
});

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
  const gateRef = useRef<GestureGate | null>(null);
  const unsubscribeRef = useRef<(() => void) | null>(null);

  const commit = useCallback((next: MusicState): void => {
    stateRef.current = next;
    setState(next);
  }, []);

  /**
   * Listen to the context the first time we have one. The engine only reports:
   * a context the platform parked is a pause, so the control stops claiming the
   * music is audible and the gate comes back to catch the tap that resumes it.
   * Nothing here stops, fades or disposes anything.
   */
  const watchContext = useCallback(
    (engine: MusicEngine): void => {
      if (unsubscribeRef.current) return;
      unsubscribeRef.current = engine.subscribe((contextState) => {
        const current = stateRef.current;
        if (contextState === 'running') {
          gateRef.current?.disarm();
          const next = reduceMusic(current, { type: 'resumed' });
          if (next !== current) commit(next);
          return;
        }
        if (contextState !== 'suspended' && contextState !== 'interrupted') return;
        // Parked on purpose (a hidden tab, the visitor turning it off): silent.
        if (!current.playing) return;
        gateRef.current?.arm();
        const next = reduceMusic(current, { type: 'suspended' });
        if (next !== current) commit(next);
      });
    },
    [commit],
  );

  /**
   * Start (or resume) the loop and check the answer. When this runs from a real
   * event handler, `new AudioContext()` and `resume()` happen in the gesture's
   * own task — the only moment a mobile browser unlocks audio. Nothing is
   * awaited before that call and no timer/import sits in between.
   *
   * The promise is the truth: if the context stays suspended, the state becomes
   * `blocked` (the control asks for a tap), the gate stays armed so the next
   * gesture retries, and the music is never turned off. A second start while
   * running returns immediately inside the engine.
   */
  const startNow = useCallback((): void => {
    const engine = pageAudio.engine();
    if (!engine) return;
    watchContext(engine);
    void engine.start().then(
      (running) => {
        const current = stateRef.current;
        if (running) {
          // Nothing left to start: the gate takes itself off the page.
          gateRef.current?.disarm();
          const next = reduceMusic(current, { type: 'resumed' });
          if (next !== current) commit(next);
          return;
        }
        gateRef.current?.arm();
        const next = reduceMusic(current, { type: 'interrupted' });
        if (next !== current) commit(next);
      },
      () => {
        // A rejected resume is the same honest answer as a refused one.
        gateRef.current?.arm();
      },
    );
  }, [commit, watchContext]);

  // The autoplay gate. A press on the music control is deliberately excluded:
  // that press is handled by the toggle, which starts inside its own handler.
  // Every other first gesture on the page counts — a tap, a scroll, a wheel turn
  // or a key press — because a visitor who never drags the map should still hear
  // the music. Once the music runs, the gate removes itself; it is armed again
  // only when a start is refused or the platform parks the context.
  useEffect(() => {
    if (!supported) return;
    const gate = createGestureGate({
      host: window as unknown as GestureHost,
      events: MUSIC_GESTURE_EVENTS,
      options: { capture: true, passive: true },
      onGesture: (event) => {
        const target = event.target;
        if (target instanceof Element && target.closest(MUSIC_CONTROL_SELECTOR)) return false;
        const current = stateRef.current;
        // A visitor who turned it off has nothing to start: stop listening.
        if (!current.enabled) return true;
        const next = reduceMusic(current, { type: 'gesture' });
        if (next !== current) {
          // Start inside the gesture, before React can defer the effect.
          if (next.playing && !current.playing) startNow();
          commit(next);
          return false;
        }
        // The state already says playing, but the platform may have parked or
        // closed the context behind our back; the gesture is the only place a
        // resume can win.
        const engine = pageAudio.existing();
        if (current.playing && (!engine || engine.snapshot().contextState !== 'running')) {
          startNow();
          return false;
        }
        // Already playing: this gate has nothing left to watch.
        return true;
      },
    });
    gateRef.current = gate;
    gate.arm();
    return () => {
      gate.disarm();
      gateRef.current = null;
    };
  }, [supported, startNow, commit]);

  // A hidden tab is silent and cheap: park the engine. On return we resume the
  // context we already have — never construct anything — and a phone that
  // refuses outside a gesture gets the blocked state and the gate's next tap.
  // We do not fight the platform.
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
      pageAudio.existing()?.stop();
      return;
    }
    startNow();
  }, [state.playing, supported, startNow]);

  // Mounting claims the page's audio; the last unmount gives it back and the
  // singleton disposes the graph. A remount reuses whatever is already here.
  useEffect(() => {
    pageAudio.retain();
    return () => {
      unsubscribeRef.current?.();
      unsubscribeRef.current = null;
      pageAudio.release();
    };
  }, []);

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
