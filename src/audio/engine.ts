/**
 * The Web Audio graph that plays the exploration loop.
 *
 * One graph per engine, built when the engine is created, and it is built
 * around the *character* the score asks for rather than around a single
 * oscillator per note:
 *
 *   - a tone lowpass at 1.6 kHz is the brightness ceiling of the whole mix, so
 *     nothing above roughly 2 kHz ever bites;
 *   - the piano is modelled, not sampled: a triangle fundamental plus a sine
 *     second partial per note, a 6 ms attack and an exponential decay, with a
 *     touch of per-pitch detune that drifts over the decay so a chord breathes;
 *   - the pad lead gets its own 1.2 kHz lowpass, two sawtooths seven cents apart
 *     and a half-second swell: wide and soft, never a bright saw pad;
 *   - the drums are a single low sine with a short downward glide — a pulse you
 *     feel, not a snare that snaps;
 *   - the space is a send into a three-tap, damped feedback network (high-passed
 *     so lows never smear, low-passed in the loop so the tail darkens as it
 *     decays) spread across three stereo positions;
 *   - the vinyl is one deterministic noise buffer: a very quiet filtered hiss
 *     bed plus the sparse crackles the score schedules.
 *
 * Notes are scheduled ahead of the clock as short-lived oscillator → envelope →
 * bus voices; there is never a second graph and no note node outlives its
 * sound. Nothing here starts on its own: `start()` is the only door, and the
 * caller (the React hook, after a real gesture) owns that decision.
 */
import {
  composeSong,
  createRandom,
  midiToFrequency,
  type MusicNote,
  type MusicVoice,
  type Song,
  type VinylCrackle,
} from './song.ts';

/** The slice of `AudioParam` the engine schedules on. */
export interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
  exponentialRampToValueAtTime(value: number, time: number): unknown;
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

/** A node that can be started and stopped: an oscillator or a buffer source. */
export interface SourceLike extends AudioNodeLike {
  start(when?: number, offset?: number, duration?: number): unknown;
  stop(when?: number): unknown;
}

export interface OscillatorNodeLike extends SourceLike {
  type: string;
  frequency: AudioParamLike;
  detune: AudioParamLike;
}

export interface AudioBufferLike {
  readonly length: number;
  readonly sampleRate: number;
  readonly duration: number;
  getChannelData(channel: number): Float32Array;
}

export interface AudioBufferSourceNodeLike extends SourceLike {
  buffer: AudioBufferLike | null;
  loop: boolean;
  playbackRate: AudioParamLike;
}

export interface BiquadFilterNodeLike extends AudioNodeLike {
  type: string;
  frequency: AudioParamLike;
  Q: AudioParamLike;
}

export interface DelayNodeLike extends AudioNodeLike {
  delayTime: AudioParamLike;
}

export interface StereoPannerNodeLike extends AudioNodeLike {
  pan: AudioParamLike;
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
  createStereoPanner(): StereoPannerNodeLike;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBufferLike;
  createBufferSource(): AudioBufferSourceNodeLike;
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

/**
 * The brightness ceiling of the whole pitched mix. The owner's reference
 * recipe asks for a low brightness; 1.6 kHz keeps everything above ~2 kHz out
 * of the way, which is where the old sawtooth pad's edge lived.
 */
export const TONE_LOWPASS_HZ = 1600;

/** The pad lead's own ceiling, on top of the tone filter: soft, no sizzle. */
export const LEAD_LOWPASS_HZ = 1200;

/** The vinyl hiss is rolled off early; it is texture, not white noise. */
export const VINYL_LOWPASS_HZ = 3800;

/**
 * The reference recipe's vinyl weight (0,18), scaled to a level that sits
 * under the music instead of on top of it: 0,18 × 0,16 ≈ 0,029 before master.
 */
export const VINYL_WEIGHT = 0.18;
export const VINYL_LEVEL = VINYL_WEIGHT * 0.16;

/** The reference recipe's space weight (0,80): the send level of the network. */
export const SPACE_WEIGHT = 0.8;

/**
 * Three taps, fed one from the last, so the repeats walk outwards:
 * 0,29 s (left), 0,72 s (right), 1,39 s (slightly right). The first is the
 * audible slap; the next two are the tail.
 */
export const SPACE_TAPS = [
  { seconds: 0.29, pan: -0.7, level: 0.2 },
  { seconds: 0.43, pan: 0.65, level: 0.15 },
  { seconds: 0.67, pan: 0.15, level: 0.1 },
] as const;

/** Feedback of the tail network: ~2 s to -60 dB at the first tap's timing. */
export const SPACE_FEEDBACK = 0.38;

/** The feedback loop is damped: every repeat is darker, never harsher. */
export const SPACE_DAMP_HZ = 1400;

/** …and high-passed, so the kick and the chord roots never build into mud. */
export const SPACE_HIGHPASS_HZ = 230;

/** The noise buffer both the hiss bed and the crackles read from, in seconds. */
export const NOISE_BUFFER_SECONDS = 2;

/** Piano: a few milliseconds of attack, then the hammer's decay does the work. */
const PIANO_ATTACK = 0.006;

/** Fraction of the peak the piano's exponential decay reaches at the note end. */
const PIANO_TAIL = 0.0025;

/** Level of the piano's second partial, relative to the fundamental. */
const PIANO_HARMONIC = 0.26;

/** Level of the third partial: a hint of string, not a second voice. */
const PIANO_THIRD_HARMONIC = 0.1;

/** How far the pad's two sawtooths are detuned from each other, in cents. */
const PAD_DETUNE = 7;

/** Pad envelope: a half-second swell and a long release: it is a pad, not a pluck. */
const PAD_ATTACK = 0.5;
const PAD_RELEASE = 0.45;

/** Drums: a soft thump, tuned down by a short glide instead of a click. */
const DRUM_ATTACK = 0.008;
const DRUM_TAIL = 0.001;
const DRUM_GLIDE_RATIO = 1.35;
const DRUM_GLIDE_SECONDS = 0.05;

/** How far a vinyl crackle rises, in seconds: a click, not a hit. */
const CRACKLE_ATTACK = 0.002;

/** A note or a crackle handed to the context, kept so it can be stopped. */
interface LiveVoice {
  sources: SourceLike[];
  gains: GainNodeLike[];
  endsAt: number;
}

/** One scheduled event, for the diagnostic snapshot. */
export interface ScheduledEvent {
  voice: MusicVoice | 'vinyl';
  midi: number;
  at: number;
  duration: number;
}

export interface MusicEngineSnapshot {
  /** The engine is inside a fade-in/playing phase (as opposed to stopped). */
  running: boolean;
  /** The graph has been built (it is built once, at construction). */
  graphBuilt: boolean;
  /** Events scheduled since the engine was created. */
  scheduled: readonly ScheduledEvent[];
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

/** The order voices share a start time in, for the merged timeline. */
const VOICE_RANK: Readonly<Record<MusicVoice | 'vinyl', number>> = {
  piano: 0,
  drums: 1,
  pad: 2,
  vinyl: 3,
};

/** A timestamped event the scheduler walks: a note or a vinyl crackle. */
interface TimelineEvent {
  voice: MusicVoice | 'vinyl';
  at: number;
  duration: number;
  midi: number;
  gain: number;
  /** Crackle only: where in the shared noise buffer the burst reads from. */
  offset: number;
}

/** One mono buffer of seeded white noise, deterministic on every visit. */
function createNoiseBuffer(
  context: AudioContextLike,
  seed: number,
  seconds: number,
): AudioBufferLike {
  const sampleRate = context.sampleRate;
  const length = Math.max(1, Math.round(seconds * sampleRate));
  const buffer = context.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  const random = createRandom(seed);
  for (let index = 0; index < data.length; index += 1) {
    data[index] = random() * 2 - 1;
  }
  return buffer;
}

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

  // --- the one graph ---------------------------------------------------------
  // Everything pitched passes `tone`: the low brightness the recipe asks for.
  const master = context.createGain();
  master.gain.setValueAtTime(0, context.currentTime);
  master.connect(context.destination);

  const tone = context.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.setValueAtTime(TONE_LOWPASS_HZ, context.currentTime);
  tone.Q.setValueAtTime(0.7, context.currentTime);
  tone.connect(master);

  const leadFilter = context.createBiquadFilter();
  leadFilter.type = 'lowpass';
  leadFilter.frequency.setValueAtTime(LEAD_LOWPASS_HZ, context.currentTime);
  leadFilter.Q.setValueAtTime(0.5, context.currentTime);
  leadFilter.connect(tone);

  // --- the space: three taps, damped feedback, spread in stereo ---------------
  const spaceSend = context.createGain();
  spaceSend.gain.setValueAtTime(SPACE_WEIGHT, context.currentTime);
  tone.connect(spaceSend);

  // Lows are kept out of the tail: a reverb that swallows the pulse is mud.
  const spaceHighpass = context.createBiquadFilter();
  spaceHighpass.type = 'highpass';
  spaceHighpass.frequency.setValueAtTime(SPACE_HIGHPASS_HZ, context.currentTime);
  spaceHighpass.Q.setValueAtTime(0.6, context.currentTime);
  spaceSend.connect(spaceHighpass);

  const delays: DelayNodeLike[] = [];
  let feed: AudioNodeLike = spaceHighpass;
  for (const tap of SPACE_TAPS) {
    const delay = context.createDelay(2);
    delay.delayTime.setValueAtTime(tap.seconds, context.currentTime);
    const panner = context.createStereoPanner();
    panner.pan.setValueAtTime(tap.pan, context.currentTime);
    const level = context.createGain();
    level.gain.setValueAtTime(tap.level, context.currentTime);

    feed.connect(delay);
    delay.connect(panner);
    panner.connect(level);
    level.connect(master);

    delays.push(delay);
    // The next tap is fed by this one, so the repeats walk outwards in time.
    feed = delay;
  }

  const damp = context.createBiquadFilter();
  damp.type = 'lowpass';
  damp.frequency.setValueAtTime(SPACE_DAMP_HZ, context.currentTime);
  damp.Q.setValueAtTime(0.4, context.currentTime);
  const feedback = context.createGain();
  feedback.gain.setValueAtTime(SPACE_FEEDBACK, context.currentTime);
  const firstDelay = delays[0] as DelayNodeLike;
  firstDelay.connect(damp);
  damp.connect(feedback);
  feedback.connect(firstDelay);

  // --- the vinyl: one deterministic noise buffer, hiss and crackles from it ---
  const vinylFilter = context.createBiquadFilter();
  vinylFilter.type = 'lowpass';
  vinylFilter.frequency.setValueAtTime(VINYL_LOWPASS_HZ, context.currentTime);
  vinylFilter.Q.setValueAtTime(0.5, context.currentTime);

  const vinylGain = context.createGain();
  vinylGain.gain.setValueAtTime(VINYL_LEVEL, context.currentTime);
  vinylFilter.connect(vinylGain);
  vinylGain.connect(master);

  const noiseBuffer = createNoiseBuffer(context, song.seed ^ 0x9e3779b9, NOISE_BUFFER_SECONDS);

  // The hiss bed is a looped noise source: one node for the whole session. It
  // is silent until the master fades in, and it never restarts, so stopping and
  // starting the music cannot make it click.
  const hiss = context.createBufferSource();
  hiss.buffer = noiseBuffer;
  hiss.loop = true;
  hiss.connect(vinylFilter);
  hiss.start(0);

  // --- the timeline: notes and crackles, merged and ordered once -------------
  const timeline: readonly TimelineEvent[] = [
    ...song.notes.map((note: MusicNote) => ({
      voice: note.voice,
      at: note.at,
      duration: note.duration,
      midi: note.midi,
      gain: note.gain,
      offset: 0,
    })),
    ...song.crackles.map((crackle: VinylCrackle) => ({
      voice: 'vinyl' as const,
      at: crackle.at,
      duration: crackle.duration,
      midi: 0,
      gain: crackle.gain,
      offset: crackle.offset,
    })),
  ].sort(
    (a, b) =>
      a.at - b.at || VOICE_RANK[a.voice] - VOICE_RANK[b.voice] || a.midi - b.midi,
  );

  let running = false;
  let disposed = false;
  let fadeFrom = 0;
  let fadeStartedAt = 0;
  let fadeTo = 0;
  let loopStart = 0;
  let nextIndex = 0;
  let cycle = 0;
  let scheduled: ScheduledEvent[] = [];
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

  /**
   * A piano note: a triangle fundamental plus sine second and third partials,
   * all under one 6 ms attack. The fundamental decays through the shared
   * envelope; each partial decays through its own, faster slope, so the note
   * loses its brightness before it loses its body. Both partials are detuned by
   * a deterministic few cents — opposite signs, drifting apart as the note
   * dies — so a three-note chord beats gently instead of buzzing in tune.
   */
  const schedulePiano = (note: MusicNote, at: number): void => {
    const end = at + note.duration;
    const frequency = midiToFrequency(note.midi);
    const drift = ((note.midi * 7) % 5) - 2; // -2…2 cents, fixed per pitch

    const envelope = context.createGain();
    envelope.connect(tone);
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(note.gain, at + PIANO_ATTACK);
    envelope.gain.exponentialRampToValueAtTime(note.gain * PIANO_TAIL, end);
    // Exact zero after the decay: no gate, so no click when the voice stops.
    envelope.gain.setValueAtTime(0, end);

    const body = context.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(frequency, at);
    body.detune.setValueAtTime(drift, at);
    body.detune.linearRampToValueAtTime(drift + 3, end);
    body.connect(envelope);
    body.start(at);
    body.stop(end + 0.02);

    const sources: OscillatorNodeLike[] = [body];
    const gains: GainNodeLike[] = [envelope];
    for (const partial of [
      { ratio: 2, level: PIANO_HARMONIC, tail: 0.002 },
      { ratio: 3, level: PIANO_THIRD_HARMONIC, tail: 0.0015 },
    ]) {
      const osc = context.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(frequency * partial.ratio, at);
      osc.detune.setValueAtTime(-drift * (partial.ratio - 1), at);
      const partialGain = context.createGain();
      partialGain.gain.setValueAtTime(note.gain * partial.level, at);
      // The partials die sooner than the fundamental: that is what makes a
      // piano fade instead of buzz.
      partialGain.gain.exponentialRampToValueAtTime(note.gain * partial.tail, end);
      partialGain.gain.setValueAtTime(0, end);
      osc.connect(partialGain);
      partialGain.connect(tone);
      osc.start(at);
      osc.stop(end + 0.02);
      sources.push(osc);
      gains.push(partialGain);
    }

    liveVoices.push({ sources, gains, endsAt: end + 0.02 });
    scheduled.push({ voice: 'piano', midi: note.midi, at, duration: note.duration });
  };

  /**
   * The pad lead: two sawtooths seven cents apart under a half-second swell,
   * through the lead lowpass. Long sustain, no percussive edge.
   */
  const schedulePad = (note: MusicNote, at: number): void => {
    const end = at + note.duration;
    const attack = Math.min(PAD_ATTACK, note.duration * 0.35);
    const release = Math.min(PAD_RELEASE, note.duration * 0.3);
    const sustainUntil = Math.max(at + attack, end - release);
    const frequency = midiToFrequency(note.midi);

    const envelope = context.createGain();
    envelope.connect(leadFilter);
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(note.gain, at + attack);
    envelope.gain.setValueAtTime(note.gain, sustainUntil);
    envelope.gain.exponentialRampToValueAtTime(note.gain * 0.002, end);
    envelope.gain.setValueAtTime(0, end);

    const sources: OscillatorNodeLike[] = [];
    for (const cents of [-PAD_DETUNE, PAD_DETUNE]) {
      const osc = context.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(frequency, at);
      osc.detune.setValueAtTime(cents, at);
      osc.connect(envelope);
      osc.start(at);
      osc.stop(end + 0.02);
      sources.push(osc);
    }

    liveVoices.push({ sources, gains: [envelope], endsAt: end + 0.02 });
    scheduled.push({ voice: 'pad', midi: note.midi, at, duration: note.duration });
  };

  /** The drums: one sine, glided down a little, under a short decay. */
  const scheduleDrums = (note: MusicNote, at: number): void => {
    const end = at + note.duration;
    const frequency = midiToFrequency(note.midi);

    const envelope = context.createGain();
    envelope.connect(tone);
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(note.gain, at + DRUM_ATTACK);
    envelope.gain.exponentialRampToValueAtTime(note.gain * DRUM_TAIL, end);
    envelope.gain.setValueAtTime(0, end);

    const osc = context.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(frequency * DRUM_GLIDE_RATIO, at);
    osc.frequency.linearRampToValueAtTime(frequency, at + DRUM_GLIDE_SECONDS);
    osc.connect(envelope);
    osc.start(at);
    osc.stop(end + 0.02);

    liveVoices.push({ sources: [osc], gains: [envelope], endsAt: end + 0.02 });
    scheduled.push({ voice: 'drums', midi: note.midi, at, duration: note.duration });
  };

  /** A vinyl crackle: a short burst read from the shared noise buffer. */
  const scheduleCrackle = (crackle: VinylCrackle, at: number): void => {
    const end = at + crackle.duration;

    const gain = context.createGain();
    gain.connect(vinylFilter);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(crackle.gain, at + CRACKLE_ATTACK);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    gain.gain.setValueAtTime(0, end);

    const source = context.createBufferSource();
    source.buffer = noiseBuffer;
    source.connect(gain);
    source.start(at, crackle.offset, crackle.duration + 0.01);
    source.stop(end + 0.02);

    liveVoices.push({ sources: [source], gains: [gain], endsAt: end + 0.02 });
    scheduled.push({ voice: 'vinyl', midi: 0, at, duration: crackle.duration });
  };

  const scheduleEvent = (event: TimelineEvent, at: number): void => {
    if (event.voice === 'vinyl') {
      scheduleCrackle(event, at);
      return;
    }
    const note: MusicNote = {
      voice: event.voice,
      at: event.at,
      duration: event.duration,
      midi: event.midi,
      gain: event.gain,
    };
    switch (note.voice) {
      case 'piano':
        schedulePiano(note, at);
        return;
      case 'pad':
        schedulePad(note, at);
        return;
      case 'drums':
        scheduleDrums(note, at);
        return;
    }
  };

  /** Drop voices whose stop time has passed, so the list cannot grow forever. */
  const pruneVoices = (time: number): void => {
    liveVoices = liveVoices.filter((voice) => {
      if (voice.endsAt > time) return true;
      for (const gain of voice.gains) gain.disconnect();
      for (const source of voice.sources) source.disconnect();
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
      const event = timeline[nextIndex];
      if (!event) {
        if (wraps >= 2) break;
        wraps += 1;
        nextIndex = 0;
        cycle += 1;
        continue;
      }
      const at = loopStart + cycle * song.loopSeconds + event.at;
      if (at >= horizon) break;
      scheduleEvent(event, at);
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
      for (const source of voice.sources) {
        try {
          source.stop(releaseAt);
        } catch {
          // Already stopped; a released source is harmless.
        }
      }
    }

    // A suspended context stops consuming audio; the graph and the score stay
    // in memory, so turning the music back on is one resume and one fade-in.
    clearSuspend();
    suspendHandle = setTick(() => {
      suspendHandle = null;
      for (const voice of liveVoices) {
        for (const gain of voice.gains) gain.disconnect();
        for (const source of voice.sources) source.disconnect();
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
      for (const source of voice.sources) {
        try {
          source.stop();
        } catch {
          // Already stopped.
        }
        source.disconnect();
      }
      for (const gain of voice.gains) gain.disconnect();
    }
    liveVoices = [];
    try {
      hiss.stop();
    } catch {
      // Already stopped.
    }
    hiss.disconnect();
    vinylFilter.disconnect();
    vinylGain.disconnect();
    for (const delay of delays) delay.disconnect();
    spaceHighpass.disconnect();
    spaceSend.disconnect();
    damp.disconnect();
    feedback.disconnect();
    leadFilter.disconnect();
    tone.disconnect();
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
