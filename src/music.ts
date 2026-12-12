/**
 * The app's music: one engine, one preference, one toggle.
 *
 * This is the only place where the DOM and Web Audio meet. It owns the autoplay
 * rules the browser forces on us:
 *
 *   - the music is on by default, but an `AudioContext` is only created after a
 *     real gesture (pointerdown, touchstart or keydown), so no tab ever makes a
 *     sound the visitor did not ask for;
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
    initialMusicState({ enabled: readMusicEnabled(browserMusicStore()) }),
  );
  const engineRef = useRef<MusicEngine | null>(null);

  // The autoplay gate. A press on the music control is deliberately excluded:
  // that press is handled by the toggle, which would otherwise start the fade
  // and then immediately mute it, leaving a blip.
  useEffect(() => {
    if (!supported) return;
    const onGesture = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && target.closest(MUSIC_CONTROL_SELECTOR)) return;
      setState((current) => reduceMusic(current, { type: 'gesture' }));
    };
    const options: AddEventListenerOptions = { capture: true, passive: true };
    window.addEventListener('pointerdown', onGesture, options);
    window.addEventListener('touchstart', onGesture, options);
    window.addEventListener('keydown', onGesture, { capture: true });
    return () => {
      window.removeEventListener('pointerdown', onGesture, options);
      window.removeEventListener('touchstart', onGesture, options);
      window.removeEventListener('keydown', onGesture, { capture: true });
    };
  }, [supported]);

  // A hidden tab is silent and cheap: park the engine, and resume on return
  // only when the music was on.
  useEffect(() => {
    const onVisibility = () => {
      setState((current) =>
        reduceMusic(current, { type: document.visibilityState === 'hidden' ? 'hide' : 'show' }),
      );
    };
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // The preference is storage's business; the state machine stays pure.
  useEffect(() => {
    storeMusicEnabled(browserMusicStore(), state.enabled);
  }, [state.enabled]);

  // One engine, created on the first play and reused afterwards. The store's
  // own checkbox is the only writer of `enabled`; this effect only follows it.
  useEffect(() => {
    if (!supported) return;
    if (!state.playing) {
      engineRef.current?.stop();
      return;
    }
    let engine = engineRef.current;
    if (!engine) {
      const context = createAudioContext();
      if (!context) return;
      engine = createMusicEngine({ context, song: composeSong() });
      engineRef.current = engine;
    }
    engine.start();
  }, [state.playing, supported]);

  // Leaving the page (or a hot reload) must not leave a graph behind.
  useEffect(
    () => () => {
      engineRef.current?.dispose();
      engineRef.current = null;
    },
    [],
  );

  const toggle = useCallback(() => {
    setState((current) => reduceMusic(current, { type: 'toggle' }));
  }, []);

  return {
    supported,
    enabled: state.enabled,
    playing: state.playing,
    label: musicLabel(state),
    toggle,
  };
}
