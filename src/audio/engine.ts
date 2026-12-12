/**
 * The Web Audio graph that plays the exploration loop.
 *
 * One graph per engine, built when the engine is created: a master gain, one
 * gentle lowpass, one short delay for space and its wet return. Notes are
 * scheduled ahead of the clock as short-lived oscillator → envelope → bus
 * voices; there is never a second graph and no note node outlives its sound.
 *
 * The engine takes the `AudioContext` in, typed as the smallest subset of the
 * real interface it uses (`AudioContextLike`). That is what makes it testable
 * in Node with a mocked context: node counts, start times, gain ramps and the
 * suspend/resume lifecycle are observable without a browser.
 *
 * Nothing here starts on its own: `start()` is the only door, and the caller
 * (the React hook, after a real gesture) owns that decision.
 */
import {
  composeSong,
  midiToFrequency,
  type MusicNote,
  type MusicVoice,
  type Song,
} from './song.ts';

/** The slice of `AudioParam` the engine schedules on. */
export interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
  cancelScheduledValues(time: number): unknown;
}

/** The slice of `AudioNode` the engine connects. */
export interface AudioNodeLike {
  connect(destination: AudioNodeLike): unknown;
  disconnect(): unknown;
}

export interface GainNodeLike extends AudioNodeLike {
  gain: AudioParamLike;
}

export interface OscillatorNodeLike extends AudioNodeLike {
  type: string;
  frequency: AudioParamLike;
  detune: AudioParamLike;
  start(when?: number): unknown;
  stop(when?: number): unknown;
}

export interface BiquadFilterNodeLike extends AudioNodeLike {
  type: string;
  frequency: AudioParamLike;
  Q: AudioParamLike;
}

export interface DelayNodeLike extends AudioNodeLike {
  delayTime: AudioParamLike;
}

/**
 * The slice of `AudioContext` the engine needs. The real context is passed in
 * through one explicit cast in `src/music.ts`; a test passes a mock.
 */
export interface AudioContextLike {
  currentTime: number;
  state: string;
  sampleRate: number;
  destination: AudioNodeLike;
  createGain(): GainNodeLike;
  createOscillator(): OscillatorNodeLike;
  createBiquadFilter(): BiquadFilterNodeLike;
  createDelay(maxDelayTime?: number): DelayNodeLike;
  resume(): Promise<void>;
  suspend(): Promise<void>;
  close(): Promise<void>;
}

/** The whole loop sits clearly under speech: the master bus is quiet by design. */
export const MASTER_LEVEL = 0.16;

/** The bed is at its level in 0,8 s: the first gesture must not be followed by a
 * two-second wait for the music to arrive (the owner: "se tarda demasiado en
 * arrancar"). Short enough to feel immediate, long enough not to click. */
export const FADE_IN_SECONDS = 0.8;

/** …and leaves over one, so switching it off is not a cut. */
export const FADE_OUT_SECONDS = 1;

/** How far ahead of the clock notes are scheduled. */
export const SCHEDULE_AHEAD_SECONDS = 0.3;

/** How often the scheduler wakes. */
export const SCHEDULER_TICK_MS = 100;

/** One gentle lowpass for the whole bus: the pixel-art warmth, not a filter sweep. */
const LOWPASS_HZ = 1800;

/** A short slap delay for space; no feedback, so it can never build up. */
const DELAY_SECONDS = 0.32;
const DELAY_WET = 0.22;

interface VoiceSettings {
  wave: string;
  attack: number;
  release: number;
  detune: number;
}

const VOICES: Readonly<Record<MusicVoice, VoiceSettings>> = {
  // A long, soft swell under everything.
  pad: { wave: 'sawtooth', attack: 1.1, release: 0.9, detune: -4 },
  // A short pluck: the only voice with a percussive edge.
  melody: { wave: 'triangle', attack: 0.012, release: 0.35, detune: 0 },
  // A felt pulse, no attack to speak of.
  bass: { wave: 'sine', attack: 0.08, release: 0.35, detune: 0 },
};

/** A note that has been handed to the context, kept so it can be stopped. */
interface LiveVoice {
  osc: OscillatorNodeLike;
  gain: GainNodeLike;
  endsAt: number;
}

/** A note the scheduler has emitted, for the diagnostic snapshot. */
export interface ScheduledNote {
  voice: MusicVoice;
  midi: number;
  at: number;
  duration: number;
}

export interface MusicEngineSnapshot {
  /** The engine is inside a fade-in/playing phase (as opposed to stopped). */
  running: boolean;
  /** The graph has been built (it is built once, at construction). */
  graphBuilt: boolean;
  /** Notes scheduled since the engine was created. */
  scheduled: readonly ScheduledNote[];
  /** Voices not yet released. */
  live: number;
  /** The master gain as the context reports it right now. */
  masterGain: number;
  /** The context state as the mock or the browser reports it. */
  contextState: string;
}

export interface MusicEngine {
  start(): void;
  stop(): void;
  dispose(): void;
  /** Schedule everything that falls inside the lookahead window. */
  pump(): void;
  snapshot(): MusicEngineSnapshot;
}

export interface MusicEngineOptions {
  context: AudioContextLike;
  song?: Song;
  /** Scheduler timer injection; the default is `setInterval`. */
  setTick?: (callback: () => void, milliseconds: number) => unknown;
  clearTick?: (handle: unknown) => void;
  /** Milliseconds to wait after the fade-out before suspending the context. */
  suspendAfterMs?: number;
}

const defaultSetTick = (callback: () => void, milliseconds: number): unknown =>
  setInterval(callback, milliseconds);

const defaultClearTick = (handle: unknown): void => {
  clearInterval(handle as ReturnType<typeof setInterval>);
};

/**
 * Build the bus and return an engine that can start, stop, suspend and dispose.
 * The graph exists from the first call and never a second time: `start()` only
 * resumes and fades, so two starts in a row add no nodes.
 */
export function createMusicEngine(options: MusicEngineOptions): MusicEngine {
  const { context } = options;
  const song = options.song ?? composeSong();
  const setTick = options.setTick ?? defaultSetTick;
  const clearTick = options.clearTick ?? defaultClearTick;
  const suspendAfterMs = options.suspendAfterMs ?? (FADE_OUT_SECONDS + 0.15) * 1000;

  // --- the one graph: bus → lowpass → master → destination, plus one delay ---
  const master = context.createGain();
  master.gain.setValueAtTime(0, context.currentTime);
  master.connect(context.destination);

  const lowpass = context.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.setValueAtTime(LOWPASS_HZ, context.currentTime);
  lowpass.Q.setValueAtTime(0.7, context.currentTime);

  const delay = context.createDelay(1);
  delay.delayTime.setValueAtTime(DELAY_SECONDS, context.currentTime);
  const delayReturn = context.createGain();
  delayReturn.gain.setValueAtTime(DELAY_WET, context.currentTime);

  lowpass.connect(master);
  lowpass.connect(delay);
  delay.connect(delayReturn);
  delayReturn.connect(master);

  let running = false;
  let disposed = false;
  let fadeFrom = 0;
  let fadeStartedAt = 0;
  let fadeTo = 0;
  let loopStart = 0;
  let nextIndex = 0;
  let cycle = 0;
  let scheduled: ScheduledNote[] = [];
  let liveVoices: LiveVoice[] = [];
  let tickHandle: unknown = null;
  let suspendHandle: unknown = null;

  const now = (): number => context.currentTime;

  /** The master gain mid-ramp, so a stop never jumps to a level that clicks. */
  const levelAt = (time: number): number => {
    const target = fadeTo;
    const from = fadeFrom;
    const span = running ? FADE_IN_SECONDS : FADE_OUT_SECONDS;
    if (span <= 0) return target;
    const progress = Math.min(1, Math.max(0, (time - fadeStartedAt) / span));
    return from + (target - from) * progress;
  };

  const clearSuspend = (): void => {
    if (suspendHandle === null) return;
    clearTick(suspendHandle);
    suspendHandle = null;
  };

  const scheduleNote = (note: MusicNote, at: number): void => {
    const settings = VOICES[note.voice];
    const osc = context.createOscillator();
    osc.type = settings.wave;
    osc.frequency.setValueAtTime(midiToFrequency(note.midi), at);
    osc.detune.setValueAtTime(settings.detune, at);

    const gain = context.createGain();
    // Every note starts at silence, swells, holds and releases to exact zero
    // *before* its oscillator stops: no gate, so no click.
    const attack = Math.min(settings.attack, note.duration * 0.4);
    const sustainUntil = Math.max(at + attack, at + note.duration - settings.release);
    const end = at + note.duration;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(note.gain, at + attack);
    gain.gain.setValueAtTime(note.gain, sustainUntil);
    gain.gain.linearRampToValueAtTime(0, end);

    osc.connect(gain);
    gain.connect(lowpass);
    osc.start(at);
    osc.stop(end + 0.02);

    liveVoices.push({ osc, gain, endsAt: end + 0.02 });
    scheduled.push({ voice: note.voice, midi: note.midi, at, duration: note.duration });
  };

  /** Drop voices whose stop time has passed, so the list cannot grow forever. */
  const pruneVoices = (time: number): void => {
    liveVoices = liveVoices.filter((voice) => {
      if (voice.endsAt > time) return true;
      voice.gain.disconnect();
      voice.osc.disconnect();
      return false;
    });
  };

  const pump = (): void => {
    if (!running || disposed) return;
    const time = now();
    const horizon = time + SCHEDULE_AHEAD_SECONDS;
    // The horizon is much shorter than the loop, so one wrap per pump is the
    // norm; the guard only exists so a pathological song can never spin.
    let wraps = 0;
    for (;;) {
      const note = song.notes[nextIndex];
      if (!note) {
        if (wraps >= 2) break;
        wraps += 1;
        nextIndex = 0;
        cycle += 1;
        continue;
      }
      const at = loopStart + cycle * song.loopSeconds + note.at;
      if (at >= horizon) break;
      scheduleNote(note, at);
      nextIndex += 1;
    }
    pruneVoices(time);
  };

  const start = (): void => {
    if (disposed || running) return;
    clearSuspend();
    running = true;
    // The context may be suspended (a phone, or a tab that came back). Resume
    // is best-effort: a rejected promise must not break the toggle.
    if (context.state === 'suspended' || context.state === 'interrupted') {
      void context.resume().catch(() => undefined);
    }
    const time = now();
    master.gain.cancelScheduledValues(time);
    master.gain.setValueAtTime(0, time);
    master.gain.linearRampToValueAtTime(MASTER_LEVEL, time + FADE_IN_SECONDS);
    fadeFrom = 0;
    fadeTo = MASTER_LEVEL;
    fadeStartedAt = time;
    loopStart = time;
    nextIndex = 0;
    cycle = 0;
    scheduled = [];
    pump();
    tickHandle = setTick(() => pump(), SCHEDULER_TICK_MS);
  };

  const stop = (): void => {
    if (!running) return;
    const time = now();
    // Read the ramp *before* flipping the flag: the level is computed against
    // the fade-in span, and the fade-out starts from exactly where it was.
    const level = levelAt(time);
    running = false;
    fadeFrom = level;
    fadeTo = 0;
    fadeStartedAt = time;
    master.gain.cancelScheduledValues(time);
    master.gain.setValueAtTime(level, time);
    master.gain.linearRampToValueAtTime(0, time + FADE_OUT_SECONDS);

    if (tickHandle !== null) {
      clearTick(tickHandle);
      tickHandle = null;
    }

    // Release every voice at the end of the fade, not at the start: the tail
    // you hear is the envelope, and the nodes go away just after it.
    const releaseAt = time + FADE_OUT_SECONDS + 0.05;
    for (const voice of liveVoices) {
      try {
        voice.osc.stop(releaseAt);
      } catch {
        // Already stopped; a released oscillator is harmless.
      }
    }

    // A suspended context stops consuming audio; the graph and the score stay
    // in memory, so turning the music back on is one resume and one fade-in.
    clearSuspend();
    suspendHandle = setTick(() => {
      suspendHandle = null;
      for (const voice of liveVoices) {
        voice.gain.disconnect();
        voice.osc.disconnect();
      }
      liveVoices = [];
      void context.suspend().catch(() => undefined);
    }, suspendAfterMs);
  };

  const dispose = (): void => {
    if (disposed) return;
    if (running) stop();
    disposed = true;
    running = false;
    clearSuspend();
    if (tickHandle !== null) {
      clearTick(tickHandle);
      tickHandle = null;
    }
    for (const voice of liveVoices) {
      try {
        voice.osc.stop();
      } catch {
        // Already stopped.
      }
      voice.osc.disconnect();
      voice.gain.disconnect();
    }
    liveVoices = [];
    lowpass.disconnect();
    delay.disconnect();
    delayReturn.disconnect();
    master.disconnect();
    void context.close().catch(() => undefined);
  };

  return {
    start,
    stop,
    dispose,
    pump,
    snapshot: () => ({
      running,
      graphBuilt: true,
      scheduled,
      live: liveVoices.length,
      masterGain: master.gain.value,
      contextState: context.state,
    }),
  };
}
