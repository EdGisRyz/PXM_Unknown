/**
 * The exploration score, proved without Web Audio:
 *   node --test src/audio/song.test.ts
 *
 * The loop is a pure function of its seed, so the first bars can be pinned
 * exactly: the same visit, the same reload and this test all hear the same
 * music. Timings are in seconds inside the loop.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  MUSIC_BAR_SECONDS,
  MUSIC_BARS,
  MUSIC_BPM,
  MUSIC_LOOP_SECONDS,
  MUSIC_SCALE,
  MUSIC_SEED,
  composeSong,
  createRandom,
  midiToFrequency,
} from './song.ts';

/** Floating seconds are compared with a small tolerance, notes must not be. */
function near(actual: number, expected: number, message?: string): void {
  assert.ok(
    Math.abs(actual - expected) < 1e-9,
    message ?? `esperaba ${expected} s, llegó ${actual} s`,
  );
}

test('the score is deterministic: same seed, same notes; another seed, another melody', () => {
  const first = composeSong();
  const second = composeSong();
  assert.deepEqual(first.notes, second.notes, 'dos visitas escuchan lo mismo');
  assert.equal(first.seed, MUSIC_SEED);

  const other = composeSong(7);
  assert.notDeepEqual(other.notes, first.notes, 'otra semilla es otra melodía');

  const random = createRandom(MUSIC_SEED);
  const twin = createRandom(MUSIC_SEED);
  for (let i = 0; i < 5; i += 1) assert.equal(random(), twin(), 'el generador es reproducible');
});

test('the loop is 64 BPM, 8 bars of 4 beats, 30 seconds', () => {
  const song = composeSong();
  assert.equal(song.bpm, MUSIC_BPM);
  assert.equal(MUSIC_BPM >= 60 && MUSIC_BPM <= 70, true, 'tempo de paseo, no de menú');
  assert.equal(song.bars, MUSIC_BARS);
  near(song.beat, 60 / 64);
  near(song.bar, MUSIC_BAR_SECONDS);
  near(song.loopSeconds, MUSIC_LOOP_SECONDS);
  near(song.loopSeconds, 30);
  assert.deepEqual([...song.scale], [...MUSIC_SCALE]);
  // A minor pentatonic: two semitones above D would be a different scale.
  assert.deepEqual([...MUSIC_SCALE], [57, 60, 62, 64, 67]);
});

test('the first two bars are pinned, voice by voice', () => {
  const first = composeSong().notes.filter((note) => note.at < 7.5);

  assert.deepEqual(
    first.map((note) => [note.voice, note.at, note.midi]),
    [
      ['pad', 0, 45], // A2
      ['bass', 0, 33], // A1
      ['melody', 0, 74], // D5: the walk opens on the second degree
      ['pad', 0.06, 52], // E3, the pad's fifth, a breath later
      ['bass', 1.875, 33],
      ['bass', 3.75, 33],
      ['bass', 5.625, 33],
    ],
    'las primeras notas no cambian entre visitas',
  );

  near(first[0]?.duration ?? 0, 7.15, 'el acorde dura dos compases menos la liberación');
  near(first[1]?.duration ?? 0, 0.39375, 'el pulso es corto');
  near(first[2]?.duration ?? 0, 2.8125, 'la melodía abre con una nota de tres tiempos');

  const levels = new Map(first.map((note) => [note.voice, note.gain]));
  assert.ok((levels.get('pad') ?? 0) < 0.2, 'el pad es una cama, no un protagonista');
  assert.ok((levels.get('bass') ?? 1) <= 0.1, 'el pulso se siente más de lo que se oye');
  assert.ok((levels.get('melody') ?? 0) > (levels.get('pad') ?? 0), 'la melodía flota sobre el pad');
});

test('every note fits inside the loop, so the repeat has no seam', () => {
  const song = composeSong();
  let previousAt = -1;
  for (const note of song.notes) {
    assert.ok(note.at >= 0, 'ninguna nota empieza antes del bucle');
    assert.ok(note.at >= previousAt, 'las notas van ordenadas por tiempo');
    assert.ok(note.at < song.loopSeconds, 'ninguna nota arranca fuera del bucle');
    assert.ok(note.at + note.duration <= song.loopSeconds + 1e-9, 'ninguna nota cruza el punto de bucle');
    assert.ok(note.duration > 0, 'toda nota suena');
    previousAt = note.at;
  }
  // Both ends of the loop are musical: it opens with a phrase and resolves on
  // the tonic, so the listener cannot hear where the loop restarts.
  const melody = song.notes.filter((note) => note.voice === 'melody');
  assert.ok(melody.length >= 12, 'la melodía es dispersa pero no ausente');
  assert.equal(melody[0]?.at, 0, 'el bucle abre con melodía');
  assert.equal(melody.at(-1)?.midi, 69, 'el bucle cierra en la tónica (A)');
  assert.ok((melody.at(-1)?.at ?? 0) + (melody.at(-1)?.duration ?? 0) <= song.loopSeconds);
});

test('the melody only uses the pentatonic scale, one octave up', () => {
  const song = composeSong();
  const allowed = new Set(MUSIC_SCALE.map((midi) => midi + 12));
  for (const note of song.notes.filter((entry) => entry.voice === 'melody')) {
    assert.ok(allowed.has(note.midi), `${note.midi} no está en la pentatónica`);
  }
  for (const note of song.notes.filter((entry) => entry.voice !== 'melody')) {
    assert.ok(note.midi < 69, 'el pad y el pulso viven por debajo de la melodía');
  }
});

test('midiToFrequency uses equal temperament, A4 = 440 Hz', () => {
  assert.equal(midiToFrequency(69), 440);
  near(midiToFrequency(57), 220);
  near(midiToFrequency(81), 880);
  near(midiToFrequency(60), 261.6255653005986);
});
