/**
 * The exploration loop, composed once and played forever.
 *
 * The owner's reference prompt was **"Pixel Art Piano Cura ansiedad"**, and the
 * mood wins over the tool's default instrumentation: the piece is *solo piano*.
 * There is no pad or synth bed and no pulse — the tool's `lead: pad` and
 * `drums: soft` fields described what that generator filled in, not what he
 * asked for. One modelled piano voice carries everything:
 *
 *   - the comping is a *flowing broken chord*, not block chords on the beat. The
 *     reference recording runs at 2,48 onsets per second with most inter-onset
 *     gaps between 150 and 350 ms; at 90 BPM a beat is 667 ms, so a piece that
 *     only hits the strong beats leaves 667 ms holes (the owner: "se siente
 *     vacío, estático"). The loop therefore moves on a 400 ms pulse — five notes
 *     every three beats — with eighth-note lifts and two sixteenth-note turns,
 *     which puts ~2,58 piano attacks per second (55 attacks in 64/3 s) and no
 *     gap above 400 ms. The arithmetic matters: at 90 BPM a hole-free eighth
 *     note grid would be 3 attacks/s, and a 2,48/s average with a 400 ms cap is
 *     only reachable at ~400 ms per note. The chord tones still spell I–ii–IV–I
 *     in G# dorian, so the harmony is the same, only played out instead of
 *     struck;
 *   - a sparse melody an octave above it, speaking in six of the eight bars
 *     (resting on the two returns to the tonic and on the final bar) and never on
 *     a downbeat, doubled an octave below so the middle of the voicing is not
 *     hollow;
 *   - four-note voicings: each chord adds the octave (I and ii) or the ninth
 *     (IV) to its triad, and the first attack of every bar states all four.
 *
 * The melody is derived from a seeded generator, so the same visit, the same
 * reload and the same test all hear the same first bars. Nothing here touches
 * Web Audio: this module is the *score* (which note, when, how long, how loud),
 * so the composition is deterministic and testable in Node.
 */

/** The only pitched voice. The vinyl crackle is texture, not a note. */
export type MusicVoice = 'piano';

/** Which hand of the one piano plays a note. The mixer treats both alike. */
export type MusicRole = 'comping' | 'melody';

/** One scheduled note of the loop. Times are seconds from the loop start. */
export interface MusicNote {
  voice: MusicVoice;
  /** Comping (the flowing broken chord) or melody (the singing top line). */
  role: MusicRole;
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
 * human hand, large enough to break the grid. The flowing comping is built from
 * long/short gaps (400 ms against 167 ms) which carries the same limp; the
 * constant and `swingOffset` stay part of the score's contract.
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
  /** Four-note voicing: root, third, fifth, and the octave or the ninth. */
  notes: readonly number[];
}

/**
 * The three chords of the loop, voiced with four notes each so the middle of
 * the texture is not hollow. I and ii add the octave; IV adds the ninth (D#4),
 * which is the dorian colour and keeps the top of the voicing moving.
 */
const CHORDS: Readonly<Record<string, Chord>> = {
  I: { degree: 'I', root: 44, notes: [44, 47, 51, 56] }, // G#2 B2 D#3 G#3  (G#m + octave)
  ii: { degree: 'ii', root: 46, notes: [46, 49, 53, 58] }, // A#2 C#3 F3 A#3  (A#m + octave)
  IV: { degree: 'IV', root: 49, notes: [49, 53, 56, 63] }, // C#3 F3 G#3 D#4  (C# + ninth)
};

/** The chord of one bar of the loop. */
export function chordOfBar(bar: number): Chord {
  const degree = MUSIC_PROGRESSION[bar % MUSIC_PROGRESSION.length] ?? 'I';
  return CHORDS[degree] ?? (CHORDS.I as Chord);
}

/**
 * The flowing pulse: 400 ms, which is 0,6 of a beat at 90 BPM. Five pulses fill
 * three beats exactly, so the flow realigns with the beat every five notes even
 * as it drifts across the four-beat bars. It is deliberately not an eighth note
 * (333 ms): a hole-free eighth grid would run at 3 attacks/s, and the owner's
 * reference sits at 2,48/s with a 400 ms ceiling.
 */
export const MUSIC_FLOW_STEP = 0.4;

/** How many piano attacks the loop has: 55 in 64/3 s is 2,58 per second. */
export const MUSIC_FLOW_NOTES = 55;

/**
 * Gap indices that lift to an eighth (1/3 s) or turn on a sixteenth (1/6 s),
 * which is what keeps the flow from sounding like a metronome. Everything else
 * is the 0,4 s pulse. The two sixteenths and three eighths are placed by hand so
 * the turns land near phrase edges; the resulting bar starts stay within 267 ms
 * of the bar line. The invariant is arithmetic: 50 × 0,4 + 3 × 1/3 + 2 × 1/6
 * = 64/3 s, every gap ≤ 400 ms.
 */
const FLOW_EIGHTH_GAPS: readonly number[] = [2, 6, 11];
const FLOW_SIXTEENTH_GAPS: readonly number[] = [21, 31];

/**
 * The attack grid of the whole loop, in seconds from the start. The last gap is
 * the seam back to 0, so the repeat has the same 400 ms pulse as the rest.
 */
export function flowOnsets(): number[] {
  const gaps = new Array<number>(MUSIC_FLOW_NOTES).fill(MUSIC_FLOW_STEP);
  for (const index of FLOW_EIGHTH_GAPS) gaps[index] = MUSIC_BEAT_SECONDS / 2;
  for (const index of FLOW_SIXTEENTH_GAPS) gaps[index] = MUSIC_BEAT_SECONDS / 4;
  const onsets: number[] = [0];
  let at = 0;
  for (let index = 0; index < gaps.length - 1; index += 1) {
    at += gaps[index] as number;
    onsets.push(at);
  }
  return onsets;
}

/** The five or more attacks of each bar, in order. */
function onsetsByBar(): number[][] {
  const bars: number[][] = Array.from({ length: MUSIC_BARS }, () => []);
  for (const at of flowOnsets()) {
    const bar = Math.min(MUSIC_BARS - 1, Math.floor(at / MUSIC_BAR_SECONDS + 1e-9));
    bars[bar]?.push(at);
  }
  return bars;
}

/**
 * The rolling figure that walks the four-note voicing after the bar's chord
 * statement: fifth, ninth/octave, third, fifth, root (doubled), ninth/octave,
 * third. Indices point into `Chord.notes`; a root also brings its octave.
 */
const FLOW_FIGURE: readonly number[] = [2, 3, 1, 2, 0, 3, 1];

/** The comping carries the harmony, so it is the body of the mix. */
const COMPING_GAIN = 0.17;

/** A chord tone in the bar-opening four-note statement. */
const CHORD_GAIN = 0.13;

/** An octave added under a root in the flowing figure, for body. */
const COMPING_OCTAVE_GAIN = 0.11;

/**
 * A melody note is alone where it sounds, so it can sit a little above the
 * comping per note without ever becoming a second bed: the piano is still one
 * voice, the top of it simply sings.
 */
const MELODY_GAIN = 0.24;

/** The melody's octave doubling: audible weight under the line, not a solo. */
const MELODY_DOUBLING_GAIN = 0.15;

/**
 * Bars where the melody speaks: six of the eight. It rests on the two bars that
 * return to the tonic (3 and 7), so the loop still breathes and the last bar
 * lets the broken tonic ring into the seam.
 */
export const MUSIC_MELODY_BARS: readonly number[] = [0, 1, 2, 4, 5, 6];

/** Which attack of a speaking bar sings: the second and the fourth, never the first. */
export const MUSIC_MELODY_SLOTS: readonly number[] = [1, 3];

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

/** Sounding length of a flowing note: longer than its gap, so the line is legato. */
function flowDuration(at: number, beats: number): number {
  return Math.max(0.05, Math.min(beats * MUSIC_BEAT_SECONDS, MUSIC_LOOP_SECONDS - at));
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
 * The comping: a flowing broken chord, not a block-chord grid. Every bar opens
 * with its four-note voicing; the rest of the bar walks the same voicing on the
 * 400 ms pulse, with a root doubled an octave down when the figure reaches it.
 * The harmony is the same I–ii–IV–I, played out.
 */
function composeComping(random: () => number): MusicNote[] {
  const notes: MusicNote[] = [];
  const bars = onsetsByBar();
  for (let bar = 0; bar < MUSIC_BARS; bar += 1) {
    const chord = chordOfBar(bar);
    for (const [slot, at] of (bars[bar] ?? []).entries()) {
      // A hand, not a sequencer: the same chord is never the same level twice.
      const human = 0.94 + random() * 0.12;
      if (slot === 0) {
        const duration = flowDuration(at, 1.5);
        for (const midi of chord.notes) {
          notes.push({
            voice: 'piano',
            role: 'comping',
            at,
            duration,
            midi,
            gain: CHORD_GAIN * human,
          });
        }
        continue;
      }

      const toneIndex = FLOW_FIGURE[(slot - 1) % FLOW_FIGURE.length] as number;
      const midi = chord.notes[toneIndex] ?? (chord.notes[0] as number);
      notes.push({
        voice: 'piano',
        role: 'comping',
        at,
        duration: flowDuration(at, 1.2),
        midi,
        gain: COMPING_GAIN * human,
      });
      if (toneIndex === 0) {
        // The root at the bottom of the figure brings its octave: four-note
        // harmony without waiting for the next bar's chord statement.
        notes.push({
          voice: 'piano',
          role: 'comping',
          at,
          duration: flowDuration(at, 1.2),
          midi: midi + 12,
          gain: COMPING_OCTAVE_GAIN * human,
        });
      }
    }
  }
  return notes;
}

/** Independent seed for the melody's stream, so the line is stable. */
function seedForMelody(seed: number): number {
  return seed ^ 0x9e37;
}

/**
 * The melody: the piano's right hand. Same voice, same model, an octave above
 * the chords; it walks the dorian scale by step, rides the comping's own attack
 * grid (so it never adds a hole or an extra stroke), sits on the second and
 * fourth attacks of six bars, and is doubled an octave below.
 */
function composeMelody(seed: number): MusicNote[] {
  const notes: MusicNote[] = [];
  const lastDegree = MUSIC_SCALE.length - 1;
  const bars = onsetsByBar();
  // A stream of its own, so the melody's line does not change when the comping
  // draws a different number of humanising values: the same seed is the same
  // phrase, note by note, on every visit.
  const melody = createRandom(seedForMelody(seed));
  let degree = 4;

  for (const bar of MUSIC_MELODY_BARS) {
    for (const [slotIndex, slot] of MUSIC_MELODY_SLOTS.entries()) {
      const at = bars[bar]?.[slot];
      if (at === undefined) continue;
      // The first slot of a speaking bar always sings; the later one is the
      // seed's business, so the phrase has a shape but never a routine.
      if (slotIndex > 0 && melody() >= MUSIC_MELODY_CHANCE) continue;
      degree = clamp(degree + pick(melody, [-2, -1, -1, 0, 1, 1, 2]), 0, lastDegree);
      const duration = flowDuration(at, 1.5);
      const top = (MUSIC_SCALE[degree] as number) + 12;
      // A hand, not a sequencer: the same note is never the same level twice.
      notes.push({
        voice: 'piano',
        role: 'melody',
        at,
        duration,
        midi: top,
        gain: MELODY_GAIN * (0.92 + melody() * 0.16),
      });
      // The octave under the line fills the middle of the voicing instead of
      // leaving the register between the broken chord and the melody empty.
      notes.push({
        voice: 'piano',
        role: 'melody',
        at,
        duration,
        midi: top - 12,
        gain: MELODY_DOUBLING_GAIN * (0.92 + melody() * 0.16),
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
  const notes = [...composeComping(random), ...composeMelody(seed)];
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
