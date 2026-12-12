/**
 * The exploration loop, composed once and played forever.
 *
 * The owner's reference prompt was **"Pixel Art Piano Cura ansiedad"**, and the
 * mood wins over the tool's default instrumentation: the piece is *solo piano*.
 * There is no pad or synth bed and no pulse — the tool's `lead: pad` and
 * `drums: soft` fields described what that generator filled in, not what he
 * asked for. One modelled piano voice carries everything:
 *
 *   - the comping, in the low/mid register, on a 90 BPM I–ii–IV–I in G#
 *     dorian, with swung ghost chords between the accents;
 *   - a sparse melody an octave above it, speaking in the I and IV bars and
 *     resting completely in the other two, so half the loop is comping alone.
 *
 * The melody is derived from a seeded generator, so the same visit, the same
 * reload and the same test all hear the same first bars. Nothing here touches
 * Web Audio: this module is the *score* (which note, when, how long, how loud),
 * so the composition is deterministic and testable in Node.
 */

/** The only pitched voice. The vinyl crackle is texture, not a note. */
export type MusicVoice = 'piano';

/** One scheduled note of the loop. Times are seconds from the loop start. */
export interface MusicNote {
  voice: MusicVoice;
  /** Offset inside the loop, in seconds. */
  at: number;
  /** Sounding length in seconds, release included. */
  duration: number;
  /** MIDI note number. */
  midi: number;
  /** Peak gain of the voice on its own, before the master bus. */
  gain: number;
}

/**
 * One vinyl crackle: a short burst read from a shared, deterministic noise
 * buffer. It has no pitch, so it is not a `MusicNote`; the engine plays it as
 * texture through the same vinyl layer as the hiss bed.
 */
export interface VinylCrackle {
  /** Offset inside the loop, in seconds. */
  at: number;
  /** Length of the burst in seconds. */
  duration: number;
  /** Level of the burst relative to the vinyl layer's own gain. */
  gain: number;
  /** Read offset into the shared crackle buffer, in seconds. */
  offset: number;
}

export interface Song {
  seed: number;
  bpm: number;
  /** Seconds per beat. */
  beat: number;
  /** Seconds per bar (4 beats). */
  bar: number;
  bars: number;
  /** Length of one full loop, in seconds. */
  loopSeconds: number;
  /** Tonic of the mode, as a name. */
  key: string;
  /** The mode the melody and harmony share. */
  mode: string;
  /** Swing of the off-beat eighths: a fraction of the eighth-note pair. */
  swing: number;
  /** MIDI notes of the scale the melody walks, ascending from the tonic. */
  scale: readonly number[];
  /** The chord of each bar, as Roman numerals. */
  progression: readonly string[];
  notes: readonly MusicNote[];
  crackles: readonly VinylCrackle[];
}

/** The seed of the shipped loop: arbitrary, but pinned so the score never drifts. */
export const MUSIC_SEED = 0x0c0a57;

/** 90 BPM: the reference recipe's tempo, a calm walking pace. */
export const MUSIC_BPM = 90;

export const MUSIC_BEAT_SECONDS = 60 / MUSIC_BPM; // 0.666… s

export const MUSIC_BAR_BEATS = 4;

export const MUSIC_BAR_SECONDS = MUSIC_BEAT_SECONDS * MUSIC_BAR_BEATS; // 2.666… s

/**
 * Eight bars: the four-bar progression twice, 64/3 s per loop. Long enough
 * that the repeat is a return, not a ringtone.
 */
export const MUSIC_BARS = 8;

export const MUSIC_LOOP_SECONDS = MUSIC_BAR_SECONDS * MUSIC_BARS; // 21.33… s

/** G#, the recipe's key (its enharmonic Ab would sound identical). */
export const MUSIC_KEY = 'G#';

export const MUSIC_MODE = 'dorian';

/**
 * Swing as a fraction of the eighth-note pair: the second eighth of each pair
 * arrives 4,5 % late. At 90 BPM that is 15 ms — small enough to read as a
 * human hand, large enough to break the grid.
 */
export const MUSIC_SWING = 0.045;

/**
 * G# dorian, G#3 to F#4: G# A# B C# D# E#(F) F#. The mode's tell is the major
 * sixth (E#), which is what makes it dorian and not aeolian.
 */
export const MUSIC_SCALE: readonly number[] = [56, 58, 59, 61, 63, 65, 66];

/**
 * The reference progression, one chord per bar: I – ii – IV – I. In G# dorian
 * the tonic and the second degree are minor triads and the fourth is major, so
 * the harmony is G#m, A#m, C# and back home.
 */
export const MUSIC_PROGRESSION: readonly string[] = ['I', 'ii', 'IV', 'I'];

interface Chord {
  degree: string;
  /** MIDI root of the chord as the piano voices it. */
  root: number;
  /** The triad, close-voiced above the root. */
  notes: readonly number[];
}

/** The three chords of the loop, voiced in the G#3–G#4 octave. */
const CHORDS: Readonly<Record<string, Chord>> = {
  I: { degree: 'I', root: 44, notes: [44, 47, 51] }, // G#2 B2 D#3  (G#m)
  ii: { degree: 'ii', root: 46, notes: [46, 49, 53] }, // A#2 C#3 F3  (A#m)
  IV: { degree: 'IV', root: 49, notes: [49, 53, 56] }, // C#3 F3 G#3  (C#)
};

/** The chord of one bar of the loop. */
export function chordOfBar(bar: number): Chord {
  const degree = MUSIC_PROGRESSION[bar % MUSIC_PROGRESSION.length] ?? 'I';
  return CHORDS[degree] ?? (CHORDS.I as Chord);
}

/** The piano comps the harmony: an accent on 1 and 3, ghosts between them. */
interface CompingHit {
  /** Beat inside the bar, on the eighth-note grid. */
  beat: number;
  /** Sounding length in beats. */
  beats: number;
  velocity: number;
}

/**
 * Four hits per bar: the strong beats carry the chord, the off-beat eighths are
 * ghosts. The ghosts are the swung ones (1,5 and 3,5), so the comping breathes
 * instead of marching. The last bar drops the ghosts and lets the tonic ring.
 */
const COMPING: readonly CompingHit[] = [
  { beat: 0, beats: 1.5, velocity: 1 },
  { beat: 1.5, beats: 1, velocity: 0.4 },
  { beat: 2, beats: 1.5, velocity: 0.76 },
  { beat: 3.5, beats: 0.9, velocity: 0.32 },
];

/** The final bar resolves: the tonic chord on 1 and 3, then silence. */
const FINAL_COMPING: readonly CompingHit[] = [
  { beat: 0, beats: 1.5, velocity: 1 },
  { beat: 2, beats: 1.6, velocity: 0.7 },
];

/** The comping carries the harmony, so it is the body of the mix. */
const PIANO_GAIN = 0.24;

/**
 * A melody note is alone where it sounds, so it can sit a little above the
 * comping per note without ever becoming a second bed: the piano is still one
 * voice, the top of it simply sings.
 */
const MELODY_GAIN = 0.3;

/**
 * The melody speaks in the I and IV bars of each four-bar group (0 and 2) and
 * rests completely in the other two. Half the loop is comping alone, which is
 * what makes the piece breathe instead of narrate.
 */
export const MUSIC_MELODY_BARS: readonly number[] = [0, 2];

/** The beats a melody note may fall on: never the downbeat, which is the comping's. */
const MELODY_BEATS: readonly number[] = [1, 2, 3];

/**
 * Chance that a later slot of a speaking bar also sings. The first slot of a
 * speaking bar always does, so the phrase answers the chord instead of waiting.
 */
export const MUSIC_MELODY_CHANCE = 0.45;

/**
 * Swing offset in seconds for a position given in beats. On-beat eighths (and
 * anything that is not an eighth) are untouched; the second eighth of each pair
 * arrives late by `swing` of its pair.
 */
export function swingOffset(beat: number, swing: number = MUSIC_SWING): number {
  const eighth = beat * 2;
  const rounded = Math.round(eighth);
  if (Math.abs(eighth - rounded) > 1e-9 || rounded % 2 === 0) return 0;
  return swing * (MUSIC_BEAT_SECONDS / 2);
}

/** Where a comping hit sounds, swing included. */
function hitAt(bar: number, beat: number): number {
  return bar * MUSIC_BAR_SECONDS + beat * MUSIC_BEAT_SECONDS + swingOffset(beat);
}

/**
 * mulberry32: a tiny, fast, deterministic PRNG. The score is a pure function of
 * the seed, so the loop is the same on every visit and a test can pin it.
 */
export function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(random: () => number, values: readonly T[]): T {
  const index = Math.min(values.length - 1, Math.floor(random() * values.length));
  return values[index] as T;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * The comping: one chord per bar, on the strong beats with ghost eighths. Each
 * hit is a triad in the low/mid register; the engine gives it a percussive
 * attack and a natural decay, so the harmony is played, not held.
 */
function composePiano(random: () => number): MusicNote[] {
  const notes: MusicNote[] = [];
  for (let bar = 0; bar < MUSIC_BARS; bar += 1) {
    const chord = chordOfBar(bar);
    const comping = bar === MUSIC_BARS - 1 ? FINAL_COMPING : COMPING;
    for (const hit of comping) {
      const at = hitAt(bar, hit.beat);
      const end = Math.min(at + hit.beats * MUSIC_BEAT_SECONDS, MUSIC_LOOP_SECONDS);
      // A human touch: the same chord is never hit at exactly the same level.
      const human = 0.94 + random() * 0.12;
      for (const midi of chord.notes) {
        notes.push({
          voice: 'piano',
          at,
          duration: end - at,
          midi,
          gain: PIANO_GAIN * hit.velocity * human,
        });
      }
    }
  }
  return notes;
}

/**
 * The melody: the piano's right hand. Same voice, same model, an octave above
 * the chords; it walks the dorian scale by step and rests entire bars.
 */
function composeMelody(random: () => number): MusicNote[] {
  const notes: MusicNote[] = [];
  const lastDegree = MUSIC_SCALE.length - 1;
  let degree = 2;

  for (let bar = 0; bar < MUSIC_BARS; bar += 1) {
    if (!MUSIC_MELODY_BARS.includes(bar % MUSIC_PROGRESSION.length)) continue;
    for (const [slot, beat] of MELODY_BEATS.entries()) {
      // The first note of a speaking bar always arrives; the rest are the
      // seed's business, so the phrase has a shape but never a routine.
      if (slot > 0 && random() >= MUSIC_MELODY_CHANCE) continue;
      degree = clamp(degree + pick(random, [-2, -1, -1, 0, 1, 1, 2]), 0, lastDegree);

      const at = bar * MUSIC_BAR_SECONDS + beat * MUSIC_BEAT_SECONDS + swingOffset(beat);
      const duration = Math.min(2 * MUSIC_BEAT_SECONDS, MUSIC_LOOP_SECONDS - at);
      notes.push({
        voice: 'piano',
        at,
        duration,
        midi: (MUSIC_SCALE[degree] as number) + 12,
        // A hand, not a sequencer: the same note is never the same level twice.
        gain: MELODY_GAIN * (0.92 + random() * 0.16),
      });
    }
  }
  return notes;
}

/**
 * The vinyl texture: a few crackles per loop, never closer than a second. They
 * are part of the score so the surface is the same on every visit; the engine
 * plays them as short bursts of its deterministic noise buffer.
 */
export function composeCrackles(seed: number): VinylCrackle[] {
  const random = createRandom(seed ^ 0x5eed1e);
  const crackles: VinylCrackle[] = [];
  let at = 0.5 + random() * 1.5;
  while (at < MUSIC_LOOP_SECONDS - 0.2) {
    const duration = 0.02 + random() * 0.04;
    crackles.push({
      at,
      duration,
      gain: 0.35 + random() * 0.4,
      offset: random() * 0.5,
    });
    at += 1.2 + random() * 2.4;
  }
  return crackles;
}

/**
 * Compose the whole loop. Pure: same seed, same score, on every visit.
 * Notes are sorted by start time, then by pitch, because the scheduler and the
 * tests read them in that order.
 */
export function composeSong(seed: number = MUSIC_SEED): Song {
  const random = createRandom(seed);
  const notes = [...composePiano(random), ...composeMelody(random)];
  notes.sort((a, b) => a.at - b.at || a.midi - b.midi);
  return {
    seed,
    bpm: MUSIC_BPM,
    beat: MUSIC_BEAT_SECONDS,
    bar: MUSIC_BAR_SECONDS,
    bars: MUSIC_BARS,
    loopSeconds: MUSIC_LOOP_SECONDS,
    key: MUSIC_KEY,
    mode: MUSIC_MODE,
    swing: MUSIC_SWING,
    scale: MUSIC_SCALE,
    progression: Array.from({ length: MUSIC_BARS }, (_, bar) => chordOfBar(bar).degree),
    notes,
    crackles: composeCrackles(seed),
  };
}

/** Equal temperament, A4 = 440 Hz. */
export function midiToFrequency(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}
