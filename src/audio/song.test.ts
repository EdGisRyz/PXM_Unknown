/**
 * The exploration score, proved without Web Audio:
 *   node --test src/audio/song.test.ts
 *
 * The loop is a pure function of its seed, so the first bars can be pinned
 * exactly: the same visit, the same reload and this test all hear the same
 * music. Timings are in seconds inside the loop.
 *
 * The score is solo piano ("Pixel Art Piano Cura ansiedad"): G# dorian at 90
 * BPM, a I–ii–IV–I progression played as a *flowing broken chord* rather than
 * block chords on the beat, four-note voicings, a sparse melody an octave above
 * it (doubled an octave below) that speaks in six bars and rests two, and vinyl
 * texture. No pad, no sawtooth bed and no pulse.
 *
 * The rhythm is measured here, not assumed: 55 piano attacks in 64/3 s is 2,58
 * per second, and no inter-onset gap — including the seam — exceeds 400 ms. The
 * arithmetic is why the flow is 400 ms rather than an eighth note: a hole-free
 * eighth grid at 90 BPM is 3 attacks/s, and an average below 2,5/s is
 * mathematically a mean gap above the 400 ms cap.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  MUSIC_MELODY_BARS,
  MUSIC_MELODY_CHANCE,
  MUSIC_MELODY_SLOTS,
  MUSIC_BAR_SECONDS,
  MUSIC_BARS,
  MUSIC_BEAT_SECONDS,
  MUSIC_BPM,
  MUSIC_FLOW_NOTES,
  MUSIC_FLOW_STEP,
  MUSIC_KEY,
  MUSIC_LOOP_SECONDS,
  MUSIC_MODE,
  MUSIC_PROGRESSION,
  MUSIC_SCALE,
  MUSIC_SEED,
  MUSIC_SWING,
  composeSong,
  createRandom,
  flowOnsets,
  midiToFrequency,
  swingOffset,
  type Song,
} from './song.ts';

/** Floating seconds are compared with a small tolerance, notes must not be. */
function near(actual: number, expected: number, message?: string): void {
  assert.ok(
    Math.abs(actual - expected) < 1e-9,
    message ?? `esperaba ${expected} s, llegó ${actual} s`,
  );
}

/** The bar a time in seconds falls in, tolerant of the swung off-beats. */
function barOf(at: number): number {
  return Math.floor(at / MUSIC_BAR_SECONDS + 1e-9);
}

/** The distinct attack times of the piano, in order: the score's onsets. */
function pianoOnsets(song: Song): number[] {
  const times = song.notes.filter((note) => note.voice === 'piano').map((note) => note.at);
  return [...new Set(times)].sort((a, b) => a - b);
}

/** The inter-onset gaps, closing the loop from the last attack back to 0. */
function onsetGaps(song: Song): { gaps: number[]; largest: number } {
  const onsets = pianoOnsets(song);
  const internal = onsets.slice(1).map((at, index) => at - (onsets[index] as number));
  const seam = song.loopSeconds - (onsets.at(-1) as number) + (onsets[0] as number);
  const gaps = [...internal, seam];
  return { gaps, largest: Math.max(...gaps) };
}

/** The notes of the first attack of each bar, low to high. */
function openingChords(song: Song): number[][] {
  const chords: number[][] = [];
  for (let bar = 0; bar < song.bars; bar += 1) {
    const inBar = song.notes.filter((note) => barOf(note.at) === bar);
    const first = Math.min(...inBar.map((note) => note.at));
    chords.push(
      inBar
        .filter((note) => Math.abs(note.at - first) < 1e-9)
        .map((note) => note.midi)
        .sort((a, b) => a - b),
    );
  }
  return chords;
}

test('the score is deterministic: same seed, same notes; another seed, another melody', () => {
  const first = composeSong();
  const second = composeSong();
  assert.deepEqual(first.notes, second.notes, 'dos visitas escuchan lo mismo');
  assert.deepEqual(first.crackles, second.crackles, 'la textura de vinilo también es fija');
  assert.equal(first.seed, MUSIC_SEED);

  const other = composeSong(7);
  assert.notDeepEqual(other.notes, first.notes, 'otra semilla es otra línea');
  assert.notDeepEqual(other.crackles, first.crackles, 'otra semilla es otra textura');
  assert.notDeepEqual(
    other.notes.filter((note) => note.role === 'melody'),
    first.notes.filter((note) => note.role === 'melody'),
    'otra semilla es otra melodía',
  );

  const random = createRandom(MUSIC_SEED);
  const twin = createRandom(MUSIC_SEED);
  for (let i = 0; i < 5; i += 1) assert.equal(random(), twin(), 'el generador es reproducible');
});

test('the loop is 90 BPM in G# dorian, eight bars, 64/3 seconds', () => {
  const song = composeSong();
  assert.equal(song.bpm, 90, 'el recetario pide 90 BPM');
  assert.equal(song.bpm, MUSIC_BPM);
  near(song.beat, 60 / 90);
  near(MUSIC_BEAT_SECONDS, 2 / 3);
  assert.equal(song.bars, MUSIC_BARS);
  assert.equal(song.bars, 8);
  near(song.bar, MUSIC_BAR_SECONDS);
  near(MUSIC_BAR_SECONDS, 8 / 3);
  near(song.loopSeconds, MUSIC_LOOP_SECONDS);
  near(song.loopSeconds, 64 / 3);

  assert.equal(song.key, MUSIC_KEY);
  assert.equal(song.key, 'G#');
  assert.equal(song.mode, MUSIC_MODE);
  assert.equal(song.mode, 'dorian');

  // G# dorian on G#3: G# A# B C# D# E#(F) F#.
  assert.deepEqual([...MUSIC_SCALE], [56, 58, 59, 61, 63, 65, 66]);
  assert.deepEqual([...song.scale], [...MUSIC_SCALE]);
  const semitones = MUSIC_SCALE.map((midi) => midi - 56);
  assert.deepEqual(semitones, [0, 2, 3, 5, 7, 9, 10]);
  // The dorian tell: a major sixth (9), never the aeolian's minor sixth (8).
  assert.ok(semitones.includes(9) && !semitones.includes(8), 'dórico, no eólico');
});

test('the harmony is I–ii–IV–I in G#: four-note voicings, minor, minor, major', () => {
  const song = composeSong();
  assert.deepEqual([...song.progression], ['I', 'ii', 'IV', 'I', 'I', 'ii', 'IV', 'I']);
  assert.deepEqual([...MUSIC_PROGRESSION], ['I', 'ii', 'IV', 'I']);

  // Each bar opens by stating its whole voicing: four notes, not a triad.
  assert.deepEqual(
    openingChords(song),
    [
      [44, 47, 51, 56], // I   G#m + octave
      [46, 49, 53, 58], // ii  A#m + octave
      [49, 53, 56, 63], // IV  C#  + ninth (D#4)
      [44, 47, 51, 56], // I
      [44, 47, 51, 56], // I
      [46, 49, 53, 58], // ii
      [49, 53, 56, 63], // IV
      [44, 47, 51, 56], // I   resolves at the loop's second half
    ],
    'la progresión es la del recetario, compás a compás',
  );

  // Quality comes from the intervals, not from the note names: the ii is a
  // minor triad even though it is the second degree of a major-ish mode.
  const chords = openingChords(song);
  const third = (chord: number[] | undefined): number => (chord?.[1] ?? 0) - (chord?.[0] ?? 0);
  assert.deepEqual(
    chords.map(third),
    [3, 3, 4, 3, 3, 3, 4, 3],
    'i, ii, IV, i, i, ii, IV, i',
  );
  // The fourth note is the octave (5 above the fifth) on I and ii, and the
  // ninth (7 above the fifth) on IV, which is the dorian colour.
  const extension = (chord: number[] | undefined): number => (chord?.[3] ?? 0) - (chord?.[2] ?? 0);
  assert.deepEqual(chords.map(extension), [5, 5, 7, 5, 5, 5, 7, 5]);
});

test('the comping flows: 2,4–2,6 attacks per second and no gap above 400 ms', () => {
  const song = composeSong();
  const onsets = pianoOnsets(song);

  // The mandatory measurement, taken from the score itself. 55 attacks in
  // 64/3 s is 2,58/s, inside the reference's 2,4–2,6 window and far from the
  // old block-chord grid (1,64/s with 667 ms holes).
  assert.equal(onsets.length, MUSIC_FLOW_NOTES, 'el flujo tiene un número fijo de ataques');
  const rate = onsets.length / song.loopSeconds;
  assert.ok(
    rate >= 2.4 && rate <= 2.6,
    `la tasa de ataques medida es ${rate.toFixed(3)}/s, fuera de 2,4–2,6`,
  );

  // No hole anywhere in the loop, including the seam: the next cycle's first
  // attack is as close as any other.
  const { gaps, largest } = onsetGaps(song);
  assert.ok(largest <= 0.4 + 1e-9, `el hueco mayor mide ${(largest * 1000).toFixed(1)} ms, más de 400`);
  for (const gap of gaps) assert.ok(gap > 0, 'dos ataques nunca caen en el mismo instante');

  // The flow is not a metronome: it has eighth-note lifts and sixteenth-note
  // turns, while the pulse itself is 400 ms.
  const eighths = gaps.filter((gap) => Math.abs(gap - MUSIC_BEAT_SECONDS / 2) < 1e-9);
  const sixteenths = gaps.filter((gap) => Math.abs(gap - MUSIC_BEAT_SECONDS / 4) < 1e-9);
  assert.equal(eighths.length, 3, 'tres apoyos de corchea');
  assert.equal(sixteenths.length, 2, 'dos giros de semicorchea');
  const pulses = gaps.filter((gap) => Math.abs(gap - MUSIC_FLOW_STEP) < 1e-9);
  assert.equal(pulses.length, 50, 'el resto es el pulso de 0,4 s');

  // 50 × 0,4 + 3 × 1/3 + 2 × 1/6 = 64/3 exactly: the loop closes.
  near(
    pulses.length * MUSIC_FLOW_STEP +
      eighths.length * (MUSIC_BEAT_SECONDS / 2) +
      sixteenths.length * (MUSIC_BEAT_SECONDS / 4),
    MUSIC_LOOP_SECONDS,
    'el flujo cierra el bucle exacto',
  );

  // The same grid is what the engine will schedule.
  assert.deepEqual(
    flowOnsets().map((at) => Number(at.toFixed(6))),
    onsets.map((at) => Number(at.toFixed(6))),
    'la partitura usa la rejilla publicada',
  );
});

test('the eighth notes still swing, and the flow keeps its long/short limp', () => {
  const song = composeSong();
  assert.equal(song.swing, MUSIC_SWING);
  assert.equal(MUSIC_SWING, 0.045, 'el recetario pide 0,045');

  const expected = MUSIC_SWING * (MUSIC_BEAT_SECONDS / 2); // 0,015 s
  near(expected, 0.015);
  assert.equal(swingOffset(0), 0);
  assert.equal(swingOffset(2), 0);
  assert.equal(swingOffset(3), 0);
  near(swingOffset(1.5), expected);
  near(swingOffset(3.5), expected);
  near(swingOffset(2.5), expected);

  // The flowing comping expresses the same limp as long/short gaps instead of a
  // quantised eighth grid: every sixteenth turn is a quick step after a 400 ms
  // note, and the eighths sit between the two.
  const { gaps } = onsetGaps(song);
  for (const gap of gaps) {
    assert.ok(
      Math.abs(gap - MUSIC_FLOW_STEP) < 1e-9 ||
        Math.abs(gap - MUSIC_BEAT_SECONDS / 2) < 1e-9 ||
        Math.abs(gap - MUSIC_BEAT_SECONDS / 4) < 1e-9,
      `${gap} no es un paso del flujo`,
    );
  }
});

test('the melody is sparse, speaks in six bars and is doubled an octave below', () => {
  const song = composeSong();
  assert.deepEqual([...MUSIC_MELODY_BARS], [0, 1, 2, 4, 5, 6], 'seis compases, no cuatro');
  assert.deepEqual([...MUSIC_MELODY_SLOTS], [1, 3], 'nunca el primer ataque del compás');

  const melody = song.notes.filter((note) => note.role === 'melody');
  const top = melody.filter((note) => note.midi >= 68);
  const doubling = melody.filter((note) => note.midi < 68);
  assert.equal(top.length, doubling.length, 'cada nota aguda lleva su octava debajo');
  assert.ok(top.length > 0, 'hay una línea, no silencio');

  // The octave doubling is exactly an octave under the same attack.
  for (const note of top) {
    assert.ok(
      doubling.some(
        (under) => Math.abs(under.at - note.at) < 1e-9 && under.midi === note.midi - 12,
      ),
      `${note.midi} no tiene su octava debajo`,
    );
  }

  // Six speaking bars, two at rest: the loop still breathes and the final bar
  // lets the broken tonic ring into the seam without a voice on top.
  const perBar = Array.from({ length: song.bars }, (_, bar) =>
    top.filter((note) => barOf(note.at) === bar).length,
  );
  assert.deepEqual(perBar, [1, 2, 1, 0, 1, 1, 2, 0], 'los compases que cantan y los que callan');
  assert.equal(perBar.filter((count) => count > 0).length, 6, 'más de cuatro compases cantan');

  // Sparse relative to the comping: at most two melody attacks per speaking
  // bar and far fewer attacks than the broken chord carries.
  const compingAttacks = new Set(
    song.notes.filter((note) => note.role === 'comping').map((note) => note.at),
  ).size;
  assert.ok(top.length <= song.bars * 2 * (MUSIC_MELODY_CHANCE + 0.7), 'sigue siendo escasa');
  assert.ok(top.length < compingAttacks / 3, `${top.length} notas no son una segunda voz`);

  // It sits above the chords, never on a downbeat, always in the upper register.
  for (const note of top) {
    assert.ok(note.midi >= 68 && note.midi <= 80, 'la melodía vive en el registro agudo');
    const barStart = barOf(note.at) * MUSIC_BAR_SECONDS;
    assert.ok(note.at - barStart > 1e-9, `${note.at} cae en el tiempo fuerte`);
  }

  // A piano melody is played, not held: at most two beats, and it never crosses
  // the loop seam.
  for (const note of melody) {
    assert.ok(note.duration > 0, 'toda nota suena');
    assert.ok(note.duration <= 2 * MUSIC_BEAT_SECONDS + 1e-9, 'y no se sostiene como un pad');
    assert.ok(note.at + note.duration <= song.loopSeconds + 1e-9);
  }
});

test('the first bar is pinned, voice by voice', () => {
  const first = composeSong().notes.filter((note) => note.at < MUSIC_BAR_SECONDS);

  assert.deepEqual(
    first.map((note) => [note.role, Number(note.at.toFixed(6)), note.midi]),
    [
      ['comping', 0, 44], // the four-note G#m voicing opens the bar
      ['comping', 0, 47],
      ['comping', 0, 51],
      ['comping', 0, 56],
      ['comping', 0.4, 51], // the broken chord starts moving on the 400 ms pulse
      ['melody', 0.4, 61], // the melody is doubled an octave below ...
      ['melody', 0.4, 73], // ... and sings above the chord
      ['comping', 0.8, 56],
      ['comping', 1.133333, 47], // an eighth-note lift after the pulse
      ['comping', 1.533333, 51],
      ['comping', 1.933333, 44], // the figure reaches the root ...
      ['comping', 1.933333, 56], // ... and doubles it
      ['comping', 2.333333, 56],
    ],
    'las primeras notas no cambian entre visitas',
  );

  // The bar opens with the whole chord and the flowing notes behind it are
  // lighter: a statement, then motion.
  const opening = first.filter((note) => note.at === 0);
  const flowing = first.filter((note) => note.at === 0.4 && note.role === 'comping');
  assert.notEqual(opening.length, 0);
  assert.ok((opening[0]?.gain ?? 0) < (flowing[0]?.gain ?? 0), 'el flujo lleva el cuerpo');
  assert.equal(opening.length, 4, 'el acorde del compás tiene cuatro notas');
  assert.equal(opening[0]?.duration, 1.5 * MUSIC_BEAT_SECONDS, 'y se deja sonar');
});

test('there is one voice and no pulse: nothing but piano sounds in the loop', () => {
  const song = composeSong();
  assert.ok(
    song.notes.every((note) => note.voice === 'piano'),
    'una sola voz: ni colchón, ni sierras, ni pulsos',
  );
  assert.ok(
    song.notes.every((note) => note.role === 'comping' || note.role === 'melody'),
    'dos manos, un instrumento',
  );
  // No drum register at all: a calm solo piano keeps time with its own attacks.
  assert.equal(song.notes.filter((note) => note.midi <= 37).length, 0, 'sin bombo');
  // Two registers, one instrument: comping 44–63, melody 68–78 (doubled 56–66).
  const midis = song.notes.map((note) => note.midi);
  assert.equal(Math.min(...midis), 44, 'el comping empieza en G#2');
  assert.equal(Math.max(...midis), 78, 'y la melodía no pasa de F#5');
  // Every note is struck and decays; none is a held bed.
  for (const note of song.notes) assert.ok(note.duration <= 2 * MUSIC_BEAT_SECONDS + 1e-9);
});

test('the last bar resolves: the broken tonic rings into the seam, no melody', () => {
  const song = composeSong();
  const lastBar = song.notes.filter((note) => barOf(note.at) === song.bars - 1);
  assert.equal(lastBar.filter((note) => note.role === 'melody').length, 0, 'la melodía calla al final');

  // Six attacks, the first the full tonic voicing, and the last is the tonic
  // root with its octave ending exactly at the loop point.
  const onsets = [...new Set(lastBar.map((note) => note.at))].sort((a, b) => a - b);
  assert.equal(onsets.length, 6, 'el último compás sigue fluyendo');
  const last = lastBar.filter((note) => Math.abs(note.at - (onsets.at(-1) as number)) < 1e-9);
  assert.deepEqual(last.map((note) => note.midi).sort((a, b) => a - b), [44, 56], 'tónica y octava');
  for (const note of last) {
    near(note.at + note.duration, song.loopSeconds, 'la última nota llega justo al borde');
  }
  const { largest } = onsetGaps(song);
  assert.ok(largest <= 0.4 + 1e-9, 'el empalme no abre un hueco');
});

test('the vinyl crackles are sparse, deterministic and inside the loop', () => {
  const song = composeSong();
  const crackles = song.crackles;
  assert.deepEqual(crackles, composeSong().crackles, 'la textura no cambia entre visitas');
  assert.ok(crackles.length >= 4 && crackles.length <= 12, 'unas chispas, no una pared de ruido');

  for (let index = 0; index < crackles.length; index += 1) {
    const crackle = crackles[index]!;
    assert.ok(crackle.at >= 0, 'ninguna chispa antes del bucle');
    assert.ok(crackle.at + crackle.duration <= MUSIC_LOOP_SECONDS, 'ninguna cruza el punto de bucle');
    assert.ok(crackle.duration > 0 && crackle.duration <= 0.06, 'una chispa es un clic corto');
    assert.ok(crackle.gain > 0 && crackle.gain <= 1, 'medida relativa a la capa de vinilo');
    assert.ok(crackle.offset >= 0, 'el offset lee dentro del buffer de chispas');
    if (index > 0) {
      assert.ok(crackle.at - (crackles[index - 1]?.at ?? 0) >= 1, 'no se amontonan');
    }
  }
});

test('every note fits inside the loop, so the repeat has no seam', () => {
  const song = composeSong();
  let previousAt = -1;
  for (const note of song.notes) {
    assert.ok(note.at >= 0, 'ninguna nota empieza antes del bucle');
    assert.ok(note.at >= previousAt, 'las notas van ordenadas por tiempo');
    assert.ok(note.at < song.loopSeconds, 'ninguna nota arranca fuera del bucle');
    assert.ok(
      note.at + note.duration <= song.loopSeconds + 1e-9,
      'ninguna nota cruza el punto de bucle',
    );
    assert.ok(note.duration > 0, 'toda nota suena');
    assert.ok(note.gain > 0, 'toda nota tiene nivel');
    previousAt = note.at;
  }
  // No trailing tail: the last event of the loop ends exactly at the seam or
  // before it, so the first bar of the next cycle is clean.
  const last = song.notes.at(-1);
  assert.ok((last?.at ?? 0) + (last?.duration ?? 0) <= song.loopSeconds + 1e-9);
});

test('the melody stays on G# dorian tones', () => {
  const song = composeSong();
  const pitchClasses = new Set(MUSIC_SCALE.map((midi) => midi % 12));
  const melody = song.notes.filter((note) => note.role === 'melody');
  assert.ok(melody.length > 0);
  for (const note of melody) {
    assert.ok(pitchClasses.has(note.midi % 12), `${note.midi} no es del modo dórico`);
  }
});

test('midiToFrequency uses equal temperament, A4 = 440 Hz', () => {
  assert.equal(midiToFrequency(69), 440);
  near(midiToFrequency(57), 220);
  near(midiToFrequency(81), 880);
  near(midiToFrequency(60), 261.6255653005986);
});
