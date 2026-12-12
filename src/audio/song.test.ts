/**
 * The exploration score, proved without Web Audio:
 *   node --test src/audio/song.test.ts
 *
 * The loop is a pure function of its seed, so the first bars can be pinned
 * exactly: the same visit, the same reload and this test all hear the same
 * music. Timings are in seconds inside the loop.
 *
 * The score is solo piano ("Pixel Art Piano Cura ansiedad"): G# dorian at 90
 * BPM, a I–ii–IV–I progression comped by one percussive piano voice, a sparse
 * melody an octave above it that rests whole bars, and vinyl texture. No pad,
 * no sawtooth bed and no pulse: the mood won over the recipe's instrument
 * fields.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  MUSIC_MELODY_BARS,
  MUSIC_MELODY_CHANCE,
  MUSIC_BAR_SECONDS,
  MUSIC_BARS,
  MUSIC_BEAT_SECONDS,
  MUSIC_BPM,
  MUSIC_KEY,
  MUSIC_LOOP_SECONDS,
  MUSIC_MODE,
  MUSIC_PROGRESSION,
  MUSIC_SCALE,
  MUSIC_SEED,
  MUSIC_SWING,
  composeSong,
  createRandom,
  midiToFrequency,
  swingOffset,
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

test('the score is deterministic: same seed, same notes; another seed, another melody', () => {
  const first = composeSong();
  const second = composeSong();
  assert.deepEqual(first.notes, second.notes, 'dos visitas escuchan lo mismo');
  assert.deepEqual(first.crackles, second.crackles, 'la textura de vinilo también es fija');
  assert.equal(first.seed, MUSIC_SEED);

  const other = composeSong(7);
  assert.notDeepEqual(other.notes, first.notes, 'otra semilla es otra línea');
  assert.notDeepEqual(other.crackles, first.crackles, 'otra semilla es otra textura');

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

test('the harmony is I–ii–IV–I in G#: minor, minor, major, and it resolves home', () => {
  const song = composeSong();
  assert.deepEqual([...song.progression], ['I', 'ii', 'IV', 'I', 'I', 'ii', 'IV', 'I']);
  assert.deepEqual([...MUSIC_PROGRESSION], ['I', 'ii', 'IV', 'I']);

  // The chord of each bar is what the piano plays on the downbeat.
  const downbeats = new Map<number, number[]>();
  for (const note of song.notes) {
    if (note.voice !== 'piano') continue;
    if (Math.abs(note.at - barOf(note.at) * MUSIC_BAR_SECONDS) > 1e-9) continue;
    const bar = barOf(note.at);
    downbeats.set(bar, [...(downbeats.get(bar) ?? []), note.midi].sort((a, b) => a - b));
  }

  assert.deepEqual(
    [...downbeats.entries()],
    [
      [0, [44, 47, 51]], // I   G#m: G#2 B2 D#3
      [1, [46, 49, 53]], // ii  A#m: A#2 C#3 F3
      [2, [49, 53, 56]], // IV  C#:  C#3 F3 G#3
      [3, [44, 47, 51]], // I   G#m
      [4, [44, 47, 51]], // I
      [5, [46, 49, 53]], // ii
      [6, [49, 53, 56]], // IV
      [7, [44, 47, 51]], // I   resolves at the loop's second half
    ],
    'la progresión es la del recetario, compás a compás',
  );

  // Quality comes from the intervals, not from the note names: the ii is a
  // minor triad even though it is the second degree of a major-ish mode.
  const third = (bar: number): number => {
    const notes = downbeats.get(bar) ?? [];
    return (notes[1] ?? 0) - (notes[0] ?? 0);
  };
  assert.deepEqual([third(0), third(1), third(2), third(3)], [3, 3, 4, 3], 'i, ii, IV, i');
});

test('the eighth notes swing: off-beats arrive late, on-beats do not', () => {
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

  const piano = song.notes.filter((note) => note.voice === 'piano');
  // The ghost chord on the "and" of 2 lands 15 ms late; the downbeat chord is
  // on the grid, so the bar breathes instead of marching.
  const ghostAt = MUSIC_BEAT_SECONDS * 1.5 + expected;
  const ghosts = piano.filter((note) => Math.abs(note.at - ghostAt) < 1e-9);
  assert.equal(ghosts.length, 3, 'el acorde fantasma del contratiempo');
  const onGrid = piano.filter((note) => Math.abs(note.at - MUSIC_BEAT_SECONDS * 1.5) < 1e-9);
  assert.equal(onGrid.length, 0, 'ningún fantasma queda cuantizado');

  // Every piano note is either on the eighth-note grid or exactly one swing
  // offset late on an odd eighth; nothing is early and nothing else moves.
  for (const note of piano) {
    const beats = note.at / MUSIC_BEAT_SECONDS;
    const eighth = Math.round(beats * 2);
    const gridSeconds = (eighth / 2) * MUSIC_BEAT_SECONDS;
    const shift = note.at - gridSeconds;
    if (eighth % 2 === 0) {
      near(shift, 0, `${note.at} debería caer en el tiempo`);
    } else {
      near(shift, expected, `${note.at} debería llegar tarde por el swing`);
    }
  }
});

test('the melody is sparse and half the bars pass with nothing at all', () => {
  const song = composeSong();
  // The melody is the piano's high register; the comping stays low. Register
  // is the only thing that separates them, because they are one voice.
  const melody = song.notes.filter((note) => note.midi >= 60);
  const comping = song.notes.filter((note) => note.midi < 60);

  assert.deepEqual([...MUSIC_MELODY_BARS], [0, 2], 'habla en los compases I y IV');

  // Whole bars of rest: this is music for anxiety, so it breathes.
  const perBar = Array.from({ length: song.bars }, (_, bar) =>
    melody.filter((note) => barOf(note.at) === bar).length,
  );
  assert.deepEqual(perBar, [2, 0, 2, 0, 2, 0, 2, 0], 'en el resto del bucle, silencio');
  assert.equal(perBar.filter((count) => count === 0).length, 4, 'la mitad del bucle no canta');

  // Sparse, not a solo: one phrase note per speaking bar at least, and never
  // the full three slots of every bar.
  const speakingBars = song.bars / 2;
  assert.ok(melody.length >= speakingBars, 'hay una línea, no silencio');
  assert.ok(
    melody.length <= speakingBars * (1 + 2 * (MUSIC_MELODY_CHANCE + 0.25)),
    `${melody.length} notas no son una melodía escasa`,
  );

  // It sits above the chords, never inside their register.
  const highestChord = Math.max(...comping.map((note) => note.midi));
  for (const note of melody) {
    assert.ok(note.midi > highestChord, `${note.midi} compite con el piano`);
    assert.ok(note.midi >= 68 && note.midi <= 80, 'la melodía vive en el registro agudo');
  }

  // A piano melody is played, not held: at least one beat, at most two, and it
  // never crosses the loop seam.
  for (const note of melody) {
    assert.ok(note.duration >= MUSIC_BEAT_SECONDS, 'la nota dura al menos un tiempo');
    assert.ok(note.duration <= 2 * MUSIC_BEAT_SECONDS + 1e-9, 'y no se sostiene como un pad');
    assert.ok(note.at + note.duration <= song.loopSeconds + 1e-9);
  }

  // It also stays off the downbeat: the comping announces the bar, the melody
  // answers it.
  for (const note of melody) {
    const barStart = barOf(note.at) * MUSIC_BAR_SECONDS;
    assert.ok(Math.abs(note.at - barStart) > 1e-9, `${note.at} cae en el tiempo fuerte`);
  }
});

test('the first bar is pinned, voice by voice', () => {
  const first = composeSong().notes.filter((note) => note.at < MUSIC_BAR_SECONDS);

  assert.deepEqual(
    first.map((note) => [note.voice, Number(note.at.toFixed(6)), note.midi]),
    [
      ['piano', 0, 44], // G#m on the downbeat: G#2 B2 D#3
      ['piano', 0, 47],
      ['piano', 0, 51],
      ['piano', 0.666667, 70], // the melody answers a beat later, an octave up
      ['piano', 1.015, 44], // the ghost chord on the "and" of 2, 15 ms late
      ['piano', 1.015, 47],
      ['piano', 1.015, 51],
      ['piano', 1.333333, 44], // beat 3
      ['piano', 1.333333, 47],
      ['piano', 1.333333, 51],
      ['piano', 1.333333, 73], // the melody lands with it
      ['piano', 2.348333, 44], // the last ghost, 15 ms late again
      ['piano', 2.348333, 47],
      ['piano', 2.348333, 51],
    ],
    'las primeras notas no cambian entre visitas',
  );

  // The downbeat chord rings for 1,5 beats (a piano, not an organ) and the
  // ghost is a whisper of the same chord. The melody is the same instrument,
  // a touch louder per note because it is alone where it sounds.
  const piano = first.filter((note) => note.voice === 'piano');
  near(piano[0]?.duration ?? 0, 1.5 * MUSIC_BEAT_SECONDS);
  const accents = piano.filter((note) => note.at === 0);
  const ghosts = piano.filter((note) => Math.abs(note.at - 1.015) < 1e-9);
  assert.ok((accents[0]?.gain ?? 0) > (ghosts[0]?.gain ?? 1) * 2, 'el acento lleva el compás');

  const melody = first.find((note) => note.midi >= 60);
  const highestChord = Math.max(...piano.filter((note) => note.midi < 60).map((note) => note.midi));
  assert.ok(melody && melody.midi > highestChord, 'la melodía no compite con el comping');
  assert.ok((melody?.gain ?? 0) > (accents[0]?.gain ?? 1), 'y se oye por encima del acento');
});

test('there is one voice and no pulse: nothing but piano sounds in the loop', () => {
  const song = composeSong();
  assert.ok(
    song.notes.every((note) => note.voice === 'piano'),
    'una sola voz: ni colchón, ni sierras, ni pulsos',
  );
  // No drum register at all: the old pulse lived at MIDI 32. A calm solo piano
  // keeps time with its own attacks.
  assert.equal(song.notes.filter((note) => note.midi <= 37).length, 0, 'sin bombo');
  // Two registers, one instrument: comping 44–56, melody 68–80.
  const midis = song.notes.map((note) => note.midi);
  assert.equal(Math.min(...midis), 44, 'el comping empieza en G#2');
  assert.equal(Math.max(...midis), 77, 'y la melodía no pasa de F5');
  // Every note is struck and decays; none is a held bed.
  for (const note of song.notes) assert.ok(note.duration <= 2 * MUSIC_BEAT_SECONDS + 1e-9);
});

test('the last bar is the piano alone: the tonic rings into the seam', () => {
  const song = composeSong();
  const lastBar = song.notes.filter((note) => barOf(note.at) === song.bars - 1);
  // The melody rests its final bar and lets the comping close the loop: two
  // hits of the tonic chord, no ghosts, nothing else.
  assert.equal(lastBar.filter((note) => note.midi >= 60).length, 0, 'la melodía calla al final');
  assert.deepEqual(
    lastBar.map((note) => [Number((note.at - (song.bars - 1) * MUSIC_BAR_SECONDS).toFixed(6)), note.midi]),
    [
      [0, 44],
      [0, 47],
      [0, 51],
      [1.333333, 44],
      [1.333333, 47],
      [1.333333, 51],
    ],
    'dos acordes de tónica y ni un fantasma',
  );
  // The tonic's second hit decays into the loop point without crossing it, so
  // the seam lands on silence plus a dying piano note, never on a cut.
  const last = lastBar.at(-1);
  assert.ok(last);
  assert.ok(last.at + last.duration <= song.loopSeconds + 1e-9, 'ninguna nota cruza el bucle');
  assert.ok(song.loopSeconds - (last.at + last.duration) < MUSIC_BEAT_SECONDS, 'llega al borde');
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
  const melody = song.notes.filter((note) => note.midi >= 60);
  assert.ok(melody.length > 0);
  for (const note of melody) {
    assert.ok(pitchClasses.has(note.midi % 12), `${note.midi} no es del modo dórico`);
    assert.ok(note.midi >= 68 && note.midi <= 80, 'la melodía vive por encima del comping');
  }
});

test('midiToFrequency uses equal temperament, A4 = 440 Hz', () => {
  assert.equal(midiToFrequency(69), 440);
  near(midiToFrequency(57), 220);
  near(midiToFrequency(81), 880);
  near(midiToFrequency(60), 261.6255653005986);
});
