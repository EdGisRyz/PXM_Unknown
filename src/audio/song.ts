/**
 * The exploration loop, composed once and played forever.
 *
 * The music is a slow coastal walk in the spirit of 16-bit RPG field themes: a
 * warm two-voice pad, a sparse pentatonic melody on a plucked voice and a very
 * quiet low pulse. Nothing here touches Web Audio: this module is the *score*
 * (which note, when, how long, how loud), so the composition is deterministic,
 * testable in Node, and identical on every visit.
 *
 * The melody is derived from a seeded generator, so the same visit, the same
 * reload and the same test all hear the same first bars.
 */

export type MusicVoice = 'pad' | 'melody' | 'bass';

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
  /** MIDI notes of the scale the melody walks. */
  scale: readonly number[];
  notes: readonly MusicNote[];
}

/** The seed of the shipped loop: arbitrary, but pinned so the score never drifts. */
export const MUSIC_SEED = 0x0c0a57;

/** 64 BPM: a walking pace, well under the 70 BPM ceiling. */
export const MUSIC_BPM = 64;

export const MUSIC_BEAT_SECONDS = 60 / MUSIC_BPM; // 0.9375 s

export const MUSIC_BAR_BEATS = 4;

export const MUSIC_BAR_SECONDS = MUSIC_BEAT_SECONDS * MUSIC_BAR_BEATS; // 3.75 s

/** Eight bars: one loop is exactly 30 s, long enough not to feel like a ringtone. */
export const MUSIC_BARS = 8;

export const MUSIC_LOOP_SECONDS = MUSIC_BAR_SECONDS * MUSIC_BARS; // 30 s

/**
 * A minor pentatonic, A3 to G4 (the relative major's tones without the leading
 * tone), so no melody note can land on a semitone clash with the pad.
 */
export const MUSIC_SCALE: readonly number[] = [57, 60, 62, 64, 67];

/** Voice mixing order for notes that share a start time. */
const VOICE_ORDER: Readonly<Record<MusicVoice, number>> = { pad: 0, bass: 1, melody: 2 };

/**
 * Two-bar chords over the eight bars: Am – Am – C – G, the last bar of each
 * pair stacked as root and fifth only, which is all a warm pad needs.
 */
interface Chord {
  root: number;
  fifth: number;
}

const CHORDS: readonly Chord[] = [
  { root: 45, fifth: 52 }, // A2 + E3 (Am)
  { root: 45, fifth: 52 }, // A2 + E3 (Am)
  { root: 48, fifth: 55 }, // C3 + G3 (C)
  { root: 43, fifth: 50 }, // G2 + D3 (G)
];

/** The pad's own level: a bed, never a lead. */
const PAD_GAIN = 0.17;

/** The plucked melody sits above the pad but still well under any speech. */
const MELODY_GAIN = 0.34;

/** The low pulse is felt more than heard. */
const BASS_GAIN = 0.1;

/**
 * The pad releases a little before the loop point so two loops never overlap
 * and the seam is silent, not a click.
 */
const PAD_RELEASE = 0.35;

interface RhythmNote {
  beat: number;
  beats: number;
}

/**
 * Melody rhythms, in beats inside a bar. Sparse by construction: at most three
 * notes per bar, and one of the choices is a rest.
 */
const MELODY_RHYTHMS: readonly (readonly RhythmNote[])[] = [
  [
    { beat: 0, beats: 2 },
    { beat: 2, beats: 1 },
    { beat: 3, beats: 1 },
  ],
  [
    { beat: 0, beats: 1.5 },
    { beat: 1.5, beats: 1 },
    { beat: 2.5, beats: 1.5 },
  ],
  [{ beat: 0, beats: 3 }],
  [
    { beat: 1, beats: 1 },
    { beat: 2, beats: 2 },
  ],
  [
    { beat: 0, beats: 1 },
    { beat: 1, beats: 1 },
    { beat: 2, beats: 2 },
  ],
  [],
];

/**
 * Each two-bar phrase starts on one of these scale degrees (0 = A, 1 = C,
 * 2 = D, 3 = E, 4 = G). The fourth phrase starts on the tonic so the loop
 * closes at home.
 */
const PHRASE_BASES: readonly number[] = [0, 1, 2, 0];

/**
 * The contours a phrase may walk, in scale degrees above its base. Short
 * shapes, so a phrase reads as a hummed line rather than a scale exercise.
 */
const PHRASE_SHAPES: readonly (readonly number[])[] = [
  [0, 1, 2, 1, 0],
  [0, 2, 3, 2],
  [2, 1, 0, 1],
  [0, 1, 2, 4],
  [3, 2, 1, 0],
  [1, 2, 3, 2, 1],
];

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

/** The pad: one chord every two bars, held under the melody. */
function composePad(): MusicNote[] {
  const notes: MusicNote[] = [];
  CHORDS.forEach((chord, index) => {
    const at = index * 2 * MUSIC_BAR_SECONDS;
    const duration = 2 * MUSIC_BAR_SECONDS - PAD_RELEASE;
    notes.push({ voice: 'pad', at, duration, midi: chord.root, gain: PAD_GAIN });
    notes.push({
      voice: 'pad',
      at: at + 0.06,
      duration: duration - 0.06,
      midi: chord.fifth,
      gain: PAD_GAIN * 0.8,
    });
  });
  return notes;
}

/** The low pulse: the chord root an octave down, on beats 1 and 3 of every bar. */
function composeBass(): MusicNote[] {
  const notes: MusicNote[] = [];
  for (let bar = 0; bar < MUSIC_BARS; bar += 1) {
    const chord = CHORDS[Math.floor(bar / 2)] as Chord;
    const barAt = bar * MUSIC_BAR_SECONDS;
    for (const beat of [0, 2]) {
      notes.push({
        voice: 'bass',
        at: barAt + beat * MUSIC_BEAT_SECONDS,
        duration: 0.42 * MUSIC_BEAT_SECONDS,
        midi: chord.root - 12,
        gain: BASS_GAIN,
      });
    }
  }
  return notes;
}

/**
 * The melody: eight bars of pentatonic walking, in four two-bar phrases. The
 * generator chooses each phrase's rhythm and contour; the contour is anchored
 * to the phrase's base degree, so the line moves by scale steps instead of
 * wandering, and the last phrase starts and ends on the tonic — the loop closes
 * on a resolution, not mid-sentence.
 */
function composeMelody(random: () => number): MusicNote[] {
  const notes: MusicNote[] = [];
  const last = MUSIC_SCALE.length - 1;

  PHRASE_BASES.forEach((base, phrase) => {
    const shape = pick(random, PHRASE_SHAPES);
    let noteIndex = 0;

    for (let offset = 0; offset < 2; offset += 1) {
      const bar = phrase * 2 + offset;
      const isFirstBar = bar === 0;
      const isLastBar = bar === MUSIC_BARS - 1;
      // The first and last bars always sing: a loop that opens on a rest reads
      // as a bug, and a loop that ends on one never resolves.
      let rhythm = pick(random, MELODY_RHYTHMS);
      if (rhythm.length === 0 && (isFirstBar || isLastBar)) {
        rhythm = MELODY_RHYTHMS[0] as readonly RhythmNote[];
      }

      rhythm.forEach((entry, index) => {
        const isFinalNote = isLastBar && index === rhythm.length - 1;
        const relative = isFinalNote ? 0 : (shape[noteIndex] ?? shape[shape.length - 1] ?? 0);
        noteIndex += 1;
        const degree = clamp(base + relative, 0, last);

        notes.push({
          voice: 'melody',
          at: bar * MUSIC_BAR_SECONDS + entry.beat * MUSIC_BEAT_SECONDS,
          duration: entry.beats * MUSIC_BEAT_SECONDS,
          // One octave above the scale's A3: a small, bright pluck over the pad.
          midi: (MUSIC_SCALE[degree] as number) + 12,
          gain: MELODY_GAIN + random() * 0.06,
        });
      });
    }
  });
  return notes;
}

/**
 * Compose the whole loop. Pure: same seed, same score, on every visit.
 * Notes are sorted by start time (pad first, then bass, then melody), because
 * the scheduler and the tests read them in that order.
 */
export function composeSong(seed: number = MUSIC_SEED): Song {
  const random = createRandom(seed);
  const notes = [...composePad(), ...composeBass(), ...composeMelody(random)];
  notes.sort(
    (a, b) => a.at - b.at || (VOICE_ORDER[a.voice] - VOICE_ORDER[b.voice]) || a.midi - b.midi,
  );
  return {
    seed,
    bpm: MUSIC_BPM,
    beat: MUSIC_BEAT_SECONDS,
    bar: MUSIC_BAR_SECONDS,
    bars: MUSIC_BARS,
    loopSeconds: MUSIC_LOOP_SECONDS,
    scale: MUSIC_SCALE,
    notes,
  };
}

/** Equal temperament, A4 = 440 Hz. */
export function midiToFrequency(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}
