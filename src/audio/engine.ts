/**
 * The Web Audio graph that plays the exploration loop.
 *
 * One graph per engine, built when the engine is created, and it is built
 * around the *character* the score asks for rather than around a single
 * oscillator per note. The piece is solo piano ("Pixel Art Piano Cura
 * ansiedad"), so there is exactly one pitched voice in this graph and no bed
 * for it to hide behind:
 *
 *   - a tone lowpass at 4 kHz is the brightness ceiling of the whole mix: high
 *     enough that the piano's attack and upper partials come through (the
 *     owner: "se siente vacío, estático y oscuro"), still low enough that the
 *     modelled partials never turn into a hiss;
 *   - the piano is modelled, not sampled: a triangle fundamental plus a sine
 *     second and third partial per note, a 6 ms attack and an exponential decay,
 *     with a touch of per-pitch detune that drifts over the decay so a chord
 *     breathes. The comping and the melody are the same voice, so the low chords
 *     and the high line share one timbre; no pad, no sawtooth, no string swell
 *     is ever created here;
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
 *
 * Three things this engine owns *exactly one of*, for the life of the page, and
 * `snapshot()` proves it: the scheduler interval, the delayed parking that a
 * `stop()` arms, and the graph itself. The parking used to be a repeating
 * interval whose handle was dropped inside its own callback, so from the first
 * stop on the context was suspended again about every second and only a page
 * reload could clear it — the stutter the owner reported after leaving the tab.
 * The scheduler also refuses to fire a note the clock has already passed, and
 * rebases the loop onto the current instant after a silence longer than a bar:
 * replaying what a pause swallowed is heard as a burst, not as music.
 */
import {
  composeSong,
  createRandom,
  midiToFrequency,
  type MusicNote,
  type MusicRole,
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
  /**
   * The context reports when the platform parks it (a locked screen, a phone
   * call) and when it comes back. Optional because a mock need not have it.
   */
  addEventListener?(type: 'statechange', listener: () => void): void;
  removeEventListener?(type: 'statechange', listener: () => void): void;
  resume(): Promise<void>;
  suspend(): Promise<void>;
  close(): Promise<void>;
}

/** The whole loop sits clearly under speech: the master bus is quiet by design. */
export const MASTER_LEVEL = 0.2;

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
 * A note this far behind `currentTime` is dropped, never fired late. Web Audio
 * plays a voice scheduled in the past immediately, so a handful of them is a
 * burst — the stutter the owner heard after every pause.
 */
export const LATE_TOLERANCE_SECONDS = 0.02;

/**
 * More than this much silence on the scheduler means a pause, not a hiccup: the
 * loop clock is rebased onto the current instant instead of replaying the bars
 * nobody heard. One bar, because that is the shortest stretch whose absence is
 * audible as a jump.
 */
export const PAUSE_REBASE_BARS = 1;

/**
 * The brightness ceiling of the whole pitched mix. The reference recording's
 * spectral centroid is ~1.7 kHz with a quarter of its energy above 1.5 kHz;
 * the old 1.6 kHz lowpass cut the piano's attack and made the piece dark. 4 kHz
 * lets the strike through while the model's few partials stay below the point
 * where they could hiss; Q stays at 0,7, so the corner has no resonant peak.
 */
export const TONE_LOWPASS_HZ = 4000;

/** The vinyl hiss is rolled off early; it is texture, not white noise. */
export const VINYL_LOWPASS_HZ = 3800;

/**
 * The reference recipe's vinyl weight (0,18), scaled to a level that sits
 * under the music instead of on top of it: 0,18 × 0,16 ≈ 0,029 before master.
 * The 0,16 is the old bed level on purpose: the master rose to 0,20 with the
 * rest of the mix, but the hiss keeps its absolute weight so the brighter
 * piano is what grew, not the surface noise.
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

/** …and high-passed, so the chord roots never build into mud. */
export const SPACE_HIGHPASS_HZ = 230;

/** The noise buffer both the hiss bed and the crackles read from, in seconds. */
export const NOISE_BUFFER_SECONDS = 2;

/** Piano: a few milliseconds of attack, then the hammer's decay does the work. */
const PIANO_ATTACK = 0.006;

/** Fraction of the peak the piano's exponential decay reaches at the note end. */
const PIANO_TAIL = 0.0025;

/**
 * Level of the piano's second partial, relative to the fundamental. Trimmed
 * from 0,26 when the tone filter opened to 4 kHz: those partials now pass
 * instead of being shelved away, so the trim keeps the RMS (and the peak) where
 * it was while the attack still reads as brighter.
 */
const PIANO_HARMONIC = 0.22;

/** Level of the third partial: a hint of string, not a second voice. */
const PIANO_THIRD_HARMONIC = 0.075;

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
  /** Scheduler intervals this engine owns: 0 or 1, never more. */
  schedulers: number;
  /** Delayed parkings it owns: 0 or 1, never more. */
  suspendTimers: number;
  /** Notes dropped because the clock had already passed them. */
  overdueSkipped: number;
  /** Times the loop clock was rebased onto `currentTime` after a pause. */
  rebased: number;
  /** Exceptions caught inside the scheduler. Never fatal, never silent. */
  schedulerErrors: number;
}

export interface MusicEngine {
  /**
   * Start or resume the loop and report whether the context is actually
   * running. The resume is issued synchronously, in the caller's task, because
   * mobile browsers only unlock audio from inside the user gesture; the promise
   * is the honest answer for a caller that wants to check.
   */
  start(): Promise<boolean>;
  stop(): void;
  dispose(): void;
  /** Schedule everything that falls inside the lookahead window. */
  pump(): void;
  snapshot(): MusicEngineSnapshot;
  /**
   * Observe the context's own state transitions (the platform parking it, and
   * it coming back). Nothing is torn down from here: the listener decides what
   * to show, the engine only reports. Returns the unsubscribe.
   */
  subscribe(listener: (state: string) => void): () => void;
}

export interface MusicEngineOptions {
  context: AudioContextLike;
  song?: Song;
  /** Scheduler timer injection; the default is `setInterval`. */
  setTick?: (callback: () => void, milliseconds: number) => unknown;
  clearTick?: (handle: unknown) => void;
  /** Milliseconds to wait after the fade-out before suspending the context. */
  suspendAfterMs?: number;
  /** How late a note may be before it is dropped instead of played. */
  lateToleranceSeconds?: number;
  /** Silence longer than this counts as a pause and rebases the loop clock. */
  pauseRebaseSeconds?: number;
}

const defaultSetTick = (callback: () => void, milliseconds: number): unknown =>
  setInterval(callback, milliseconds);

const defaultClearTick = (handle: unknown): void => {
  clearInterval(handle as ReturnType<typeof setInterval>);
};

/** The order voices share a start time in, for the merged timeline. */
const VOICE_RANK: Readonly<Record<MusicVoice | 'vinyl', number>> = {
  piano: 0,
  vinyl: 1,
};

/** A timestamped event the scheduler walks: a note or a vinyl crackle. */
interface TimelineEvent {
  voice: MusicVoice | 'vinyl';
  role: MusicRole;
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
  const lateTolerance = options.lateToleranceSeconds ?? LATE_TOLERANCE_SECONDS;
  const pauseRebaseSeconds = options.pauseRebaseSeconds ?? song.bar * PAUSE_REBASE_BARS;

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
      role: note.role,
      at: note.at,
      duration: note.duration,
      midi: note.midi,
      gain: note.gain,
      offset: 0,
    })),
    ...song.crackles.map((crackle: VinylCrackle) => ({
      voice: 'vinyl' as const,
      role: 'comping' as const,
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
  /** The one scheduler interval. Non-null means armed. */
  let schedulerTimer: unknown = null;
  /** The one delayed parking. Non-null means pending. */
  let suspendTimer: unknown = null;
  /**
   * Bumped on every start, stop and dispose. A delayed parking remembers the
   * generation it was armed for, so a stop that has already been undone cannot
   * park the context a restarted engine is using.
   */
  let generation = 0;
  /** When the scheduler last looked at the clock, to spot a pause. */
  let lastPumpAt: number | null = null;
  let overdueSkipped = 0;
  let rebased = 0;
  let schedulerErrors = 0;
  let reportedSchedulerError = false;
  const stateListeners = new Set<(state: string) => void>();

  const now = (): number => context.currentTime;

  /** One scheduler, ever: arming it twice is a no-op, so no clock doubles. */
  const armScheduler = (): void => {
    if (schedulerTimer !== null || disposed || !running) return;
    schedulerTimer = setTick(tick, SCHEDULER_TICK_MS);
  };

  const cancelScheduler = (): void => {
    if (schedulerTimer === null) return;
    clearTick(schedulerTimer);
    schedulerTimer = null;
  };

  /** One delayed parking, ever, and it disarms itself before it runs. */
  const cancelSuspend = (): void => {
    if (suspendTimer === null) return;
    clearTick(suspendTimer);
    suspendTimer = null;
  };

  /** Report a scheduler failure once: a failing loop must not flood its own log. */
  const reportSchedulerError = (error: unknown): void => {
    schedulerErrors += 1;
    if (reportedSchedulerError) return;
    reportedSchedulerError = true;
    if (typeof console !== 'undefined') {
      console.warn('[música] el planificador falló y siguió:', error);
    }
  };

  /**
   * Resume the context and report the truth. The call itself is synchronous
   * (the gesture requirement); only the answer is asynchronous, and a browser
   * that stays `suspended` gets `false` instead of an optimistic `true`.
   *
   * A resume that wins schedules at once: the first `pump` of a start ran while
   * the platform still reported `suspended`, so without this the first note
   * would wait for the next tick.
   */
  const resumeContext = (): Promise<boolean> => {
    if (context.state === 'running') return Promise.resolve(true);
    try {
      return context.resume().then(
        () => {
          const live = context.state === 'running';
          if (live) pump();
          return live;
        },
        () => false,
      );
    } catch {
      return Promise.resolve(false);
    }
  };

  /** The master gain mid-ramp, so a stop never jumps to a level that clicks. */
  const levelAt = (time: number): number => {
    const target = fadeTo;
    const from = fadeFrom;
    const span = running ? FADE_IN_SECONDS : FADE_OUT_SECONDS;
    if (span <= 0) return target;
    const progress = Math.min(1, Math.max(0, (time - fadeStartedAt) / span));
    return from + (target - from) * progress;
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
      role: event.role,
      at: event.at,
      duration: event.duration,
      midi: event.midi,
      gain: event.gain,
    };
    schedulePiano(note, at);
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

  /**
   * Drop every event the clock has already passed, counting them. A voice
   * started in the past sounds immediately, so firing the ones a pause swallowed
   * is exactly the burst that reads as a stutter; they are never played.
   */
  const dropPassedEvents = (time: number, maxWraps: number): void => {
    let wraps = 0;
    for (;;) {
      const event = timeline[nextIndex];
      if (!event) {
        if (wraps >= maxWraps) return;
        wraps += 1;
        nextIndex = 0;
        cycle += 1;
        continue;
      }
      const at = loopStart + cycle * song.loopSeconds + event.at;
      if (at >= time - lateTolerance) return;
      nextIndex += 1;
      overdueSkipped += 1;
    }
  };

  const pumpOnce = (): void => {
    const time = now();
    // A parked context has no clock to schedule against. Keep the score's place
    // and wait: `statechange` is what brings it back, never a rebuild.
    if (context.state !== 'running') {
      pruneVoices(time);
      return;
    }
    const horizon = time + SCHEDULE_AHEAD_SECONDS;
    const gap = lastPumpAt === null ? 0 : time - lastPumpAt;
    const pause = gap > pauseRebaseSeconds;
    // Two wraps are enough for a hiccup; a real pause is measured in loops.
    dropPassedEvents(time, pause ? Math.ceil(gap / song.loopSeconds) + 2 : 2);
    if (pause) {
      // Continue from this instant, at the top of the loop, instead of replaying
      // the bars that were never heard.
      loopStart = time;
      nextIndex = 0;
      cycle = 0;
      rebased += 1;
    }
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
      nextIndex += 1;
      scheduleEvent(event, at);
    }
    pruneVoices(time);
    lastPumpAt = time;
  };

  /**
   * The scheduler body, guarded: one exception must never take the interval with
   * it, and must never be silent either. It is caught, counted, and the next
   * tick carries on.
   */
  const pump = (): void => {
    if (!running || disposed) return;
    try {
      pumpOnce();
    } catch (error) {
      reportSchedulerError(error);
    }
  };

  const tick = (): void => {
    pump();
    // Self-healing: a lost timer would otherwise mean a silent loop forever.
    armScheduler();
  };

  const start = (): Promise<boolean> => {
    if (disposed) return Promise.resolve(false);
    // Issue resume synchronously, before anything else: a mobile browser only
    // unlocks an AudioContext when this happens inside the gesture's own task.
    // The promise is returned, never assumed to have worked.
    const resumed = resumeContext();
    // A second start while running is a resume and nothing else: no second
    // graph, no second scheduler, no re-scheduled bar.
    if (running) return resumed;
    // One of each, always: a start cancels whatever the last stop left pending,
    // including a parking that has not fired yet.
    cancelSuspend();
    cancelScheduler();
    generation += 1;
    running = true;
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
    lastPumpAt = null;
    pump();
    armScheduler();
    return resumed;
  };

  const stop = (): void => {
    if (!running) return;
    const time = now();
    // Read the ramp *before* flipping the flag: the level is computed against
    // the fade-in span, and the fade-out starts from exactly where it was.
    const level = levelAt(time);
    running = false;
    generation += 1;
    fadeFrom = level;
    fadeTo = 0;
    fadeStartedAt = time;
    master.gain.cancelScheduledValues(time);
    master.gain.setValueAtTime(level, time);
    master.gain.linearRampToValueAtTime(0, time + FADE_OUT_SECONDS);

    // The clock stops here: exactly one scheduler, and it is gone.
    cancelScheduler();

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
    //
    // This delay is armed exactly once and it disarms itself *before* it runs.
    // It used to be re-armed as a repeating interval whose handle was dropped
    // inside the callback: from the first stop on, the context was parked again
    // about every second for the rest of the page's life. That is the cutting
    // the owner heard after leaving the tab, and the reason only a reload
    // repaired it.
    cancelSuspend();
    const armedFor = generation;
    suspendTimer = setTick(() => {
      cancelSuspend();
      if (disposed || running || armedFor !== generation) return;
      for (const voice of liveVoices) {
        for (const gain of voice.gains) gain.disconnect();
        for (const source of voice.sources) source.disconnect();
      }
      liveVoices = [];
      // Never suspend a context the platform already parked: there is nothing
      // to gain, and a repeated suspend is one more thing to fight on resume.
      if (context.state !== 'running') return;
      void context.suspend().catch(() => undefined);
    }, suspendAfterMs);
  };

  /**
   * The context changed state on its own. Nothing is torn down from here: a
   * parked context (a locked screen, an OS interruption) is a pause, not a
   * failure. Listeners are told so the control can ask for a tap; when the
   * context comes back, the clock is picked up where it is, not where it was.
   */
  const onStateChange = (): void => {
    if (disposed) return;
    const state = context.state;
    for (const listener of [...stateListeners]) {
      try {
        listener(state);
      } catch {
        // A listener must never be able to break the audio.
      }
    }
    if (state === 'running' && running) pump();
  };

  const subscribe = (listener: (state: string) => void): (() => void) => {
    stateListeners.add(listener);
    return () => {
      stateListeners.delete(listener);
    };
  };

  if (typeof context.addEventListener === 'function') {
    context.addEventListener('statechange', onStateChange);
  }

  const dispose = (): void => {
    if (disposed) return;
    if (running) stop();
    disposed = true;
    running = false;
    generation += 1;
    cancelSuspend();
    cancelScheduler();
    if (typeof context.removeEventListener === 'function') {
      context.removeEventListener('statechange', onStateChange);
    }
    stateListeners.clear();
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
    tone.disconnect();
    master.disconnect();
    void context.close().catch(() => undefined);
  };

  return {
    start,
    stop,
    dispose,
    pump,
    subscribe,
    snapshot: () => ({
      running,
      graphBuilt: true,
      scheduled,
      live: liveVoices.length,
      masterGain: master.gain.value,
      contextState: context.state,
      schedulers: schedulerTimer === null ? 0 : 1,
      suspendTimers: suspendTimer === null ? 0 : 1,
      overdueSkipped,
      rebased,
      schedulerErrors,
    }),
  };
}

/**
 * One page, one audio: the guard that makes "one context, one graph, one
 * scheduler" true across React mounts, hot reloads and the StrictMode double
 * mount, instead of true per component instance.
 *
 * Consumers `retain()` while they are mounted and `release()` when they go. The
 * engine is built lazily — the first `engine()` call is the one that makes an
 * `AudioContext`, inside the gesture that asked for sound — and it is disposed
 * only when the last consumer lets go, so a remount reuses the context that is
 * already running instead of stacking a second one.
 */
export interface AudioSingletonOptions {
  createContext(): AudioContextLike | null;
  createEngine(context: AudioContextLike): MusicEngine;
}

export interface AudioSingleton {
  /** A component wants audio for as long as it stays mounted. */
  retain(): void;
  /** It is going away. The last one out disposes the graph. */
  release(): void;
  /** The page's engine, built on first use. Null with no consumers or no context. */
  engine(): MusicEngine | null;
  /** The engine, only if one already exists (never constructs). */
  existing(): MusicEngine | null;
  consumers(): number;
}

export function createAudioSingleton(options: AudioSingletonOptions): AudioSingleton {
  let consumers = 0;
  let current: MusicEngine | null = null;

  const drop = (): void => {
    if (!current) return;
    current.dispose();
    current = null;
  };

  return {
    retain: () => {
      consumers += 1;
    },
    release: () => {
      consumers = Math.max(0, consumers - 1);
      if (consumers > 0) return;
      drop();
    },
    engine: () => {
      if (consumers < 1) return null;
      // A context the platform closed is replaced; anything else is reused.
      if (current && current.snapshot().contextState === 'closed') drop();
      if (current) return current;
      const context = options.createContext();
      if (!context) return null;
      current = options.createEngine(context);
      return current;
    },
    existing: () => current,
    consumers: () => consumers,
  };
}
