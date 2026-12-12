/**
 * The Web Audio engine, driven through a mocked AudioContext:
 *   node --test src/audio/engine.test.ts
 *
 * There is no sound in Node, so what is pinned here is everything a browser
 * would otherwise be the only witness of: one graph and only one, the seeded
 * events scheduled at their exact times, the modelled voices (a percussive
 * piano, a filtered pad, a soft pulse), the space network's taps and pans, the
 * seeded vinyl bed and its crackles, the master fade envelope, suspend/resume
 * on the tab's lifecycle, and a full teardown when the engine is disposed.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  FADE_IN_SECONDS,
  FADE_OUT_SECONDS,
  LEAD_LOWPASS_HZ,
  MASTER_LEVEL,
  SCHEDULE_AHEAD_SECONDS,
  SPACE_DAMP_HZ,
  SPACE_FEEDBACK,
  SPACE_HIGHPASS_HZ,
  SPACE_TAPS,
  SPACE_WEIGHT,
  TONE_LOWPASS_HZ,
  VINYL_LEVEL,
  VINYL_LOWPASS_HZ,
  createMusicEngine,
} from './engine.ts';
import type {
  AudioBufferLike,
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  BiquadFilterNodeLike,
  DelayNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
  StereoPannerNodeLike,
} from './engine.ts';
import { MUSIC_LOOP_SECONDS, composeSong } from './song.ts';

interface ParamCall {
  method:
    | 'setValueAtTime'
    | 'linearRampToValueAtTime'
    | 'exponentialRampToValueAtTime'
    | 'cancelScheduledValues';
  value?: number;
  time: number;
}

/** An `AudioParam` that records every scheduled call, so the envelope is visible. */
function mockParam(initial = 0): { param: AudioParamLike; calls: ParamCall[] } {
  const calls: ParamCall[] = [];
  const param: AudioParamLike = {
    value: initial,
    setValueAtTime(value: number, time: number) {
      calls.push({ method: 'setValueAtTime', value, time });
      param.value = value;
      return undefined;
    },
    linearRampToValueAtTime(value: number, time: number) {
      calls.push({ method: 'linearRampToValueAtTime', value, time });
      param.value = value;
      return undefined;
    },
    exponentialRampToValueAtTime(value: number, time: number) {
      calls.push({ method: 'exponentialRampToValueAtTime', value, time });
      param.value = value;
      return undefined;
    },
    cancelScheduledValues(time: number) {
      calls.push({ method: 'cancelScheduledValues', time });
      return undefined;
    },
  };
  return { param, calls };
}

interface MockNode {
  connections: AudioNodeLike[];
  disconnects: number;
}

function mockNode(): MockNode {
  return { connections: [], disconnects: 0 };
}

type MockGain = ReturnType<typeof mockGain>;
function mockGain(): {
  node: GainNodeLike;
  calls: ParamCall[];
  state: MockNode;
  param: AudioParamLike;
} {
  const { param, calls } = mockParam();
  const state = mockNode();
  const node: GainNodeLike = {
    gain: param,
    connect(destination) {
      state.connections.push(destination);
      return destination;
    },
    disconnect() {
      state.disconnects += 1;
    },
  };
  return { node, calls, state, param };
}

type MockOscillator = ReturnType<typeof mockOscillator>;
function mockOscillator(): {
  node: OscillatorNodeLike;
  starts: number[];
  stops: number[];
  frequency: ParamCall[];
  detune: ParamCall[];
  state: MockNode;
} {
  const frequency = mockParam();
  const detune = mockParam();
  const starts: number[] = [];
  const stops: number[] = [];
  const state = mockNode();
  const node: OscillatorNodeLike = {
    type: 'sine',
    frequency: frequency.param,
    detune: detune.param,
    connect(destination) {
      state.connections.push(destination);
      return destination;
    },
    disconnect() {
      state.disconnects += 1;
    },
    start(when = 0) {
      starts.push(when);
      return undefined;
    },
    stop(when = 0) {
      stops.push(when);
      return undefined;
    },
  };
  return { node, starts, stops, frequency: frequency.calls, detune: detune.calls, state };
}

type MockBuffer = AudioBufferLike & { data: Float32Array };
function mockBuffer(length: number, sampleRate: number): MockBuffer {
  const data = new Float32Array(length);
  return {
    length,
    sampleRate,
    duration: length / sampleRate,
    getChannelData: () => data,
    data,
  };
}

interface BufferStart {
  when: number;
  offset?: number;
  duration?: number;
}

type MockBufferSource = ReturnType<typeof mockBufferSource>;
function mockBufferSource(): {
  node: AudioBufferSourceNodeLike;
  starts: BufferStart[];
  stops: number[];
  state: MockNode;
} {
  const starts: BufferStart[] = [];
  const stops: number[] = [];
  const state = mockNode();
  const node: AudioBufferSourceNodeLike = {
    buffer: null,
    loop: false,
    playbackRate: mockParam(1).param,
    connect(destination) {
      state.connections.push(destination);
      return destination;
    },
    disconnect() {
      state.disconnects += 1;
    },
    start(when = 0, offset = 0, duration = 0) {
      starts.push({ when, offset, duration });
      return undefined;
    },
    stop(when = 0) {
      stops.push(when);
      return undefined;
    },
  };
  return { node, starts, stops, state };
}

type MockFilter = ReturnType<typeof mockFilter>;
function mockFilter(): {
  node: BiquadFilterNodeLike;
  frequency: ParamCall[];
  q: ParamCall[];
  state: MockNode;
} {
  const frequency = mockParam();
  const q = mockParam();
  const state = mockNode();
  const node: BiquadFilterNodeLike = {
    type: 'lowpass',
    frequency: frequency.param,
    Q: q.param,
    connect(destination) {
      state.connections.push(destination);
      return destination;
    },
    disconnect() {
      state.disconnects += 1;
    },
  };
  return { node, frequency: frequency.calls, q: q.calls, state };
}

type MockDelay = ReturnType<typeof mockDelay>;
function mockDelay(): { node: DelayNodeLike; delayTime: ParamCall[]; state: MockNode } {
  const delayTime = mockParam();
  const state = mockNode();
  const node: DelayNodeLike = {
    delayTime: delayTime.param,
    connect(destination) {
      state.connections.push(destination);
      return destination;
    },
    disconnect() {
      state.disconnects += 1;
    },
  };
  return { node, delayTime: delayTime.calls, state };
}

type MockPanner = ReturnType<typeof mockPanner>;
function mockPanner(): { node: StereoPannerNodeLike; pan: ParamCall[]; state: MockNode } {
  const pan = mockParam();
  const state = mockNode();
  const node: StereoPannerNodeLike = {
    pan: pan.param,
    connect(destination) {
      state.connections.push(destination);
      return destination;
    },
    disconnect() {
      state.disconnects += 1;
    },
  };
  return { node, pan: pan.calls, state };
}

/** The whole browser contract, mocked and counted. */
function mockContext() {
  const gains: MockGain[] = [];
  const oscillators: MockOscillator[] = [];
  const filters: MockFilter[] = [];
  const delays: MockDelay[] = [];
  const panners: MockPanner[] = [];
  const bufferSources: MockBufferSource[] = [];
  const buffers: MockBuffer[] = [];
  let time = 0;
  let state = 'suspended';
  let resumes = 0;
  let suspends = 0;
  let closes = 0;

  const destination: AudioNodeLike = {
    connect() {
      return undefined;
    },
    disconnect() {
      return undefined;
    },
  };

  const context: AudioContextLike = {
    get currentTime() {
      return time;
    },
    get state() {
      return state;
    },
    sampleRate: 48000,
    destination,
    createGain() {
      const entry = mockGain();
      gains.push(entry);
      return entry.node;
    },
    createOscillator() {
      const entry = mockOscillator();
      oscillators.push(entry);
      return entry.node;
    },
    createBiquadFilter() {
      const entry = mockFilter();
      filters.push(entry);
      return entry.node;
    },
    createDelay() {
      const entry = mockDelay();
      delays.push(entry);
      return entry.node;
    },
    createStereoPanner() {
      const entry = mockPanner();
      panners.push(entry);
      return entry.node;
    },
    createBuffer(_channels: number, length: number, sampleRate: number) {
      const entry = mockBuffer(length, sampleRate);
      buffers.push(entry);
      return entry;
    },
    createBufferSource() {
      const entry = mockBufferSource();
      bufferSources.push(entry);
      return entry.node;
    },
    resume() {
      state = 'running';
      resumes += 1;
      return Promise.resolve();
    },
    suspend() {
      state = 'suspended';
      suspends += 1;
      return Promise.resolve();
    },
    close() {
      state = 'closed';
      closes += 1;
      return Promise.resolve();
    },
  };

  return {
    context,
    gains,
    oscillators,
    filters,
    delays,
    panners,
    bufferSources,
    buffers,
    advance(seconds: number) {
      time += seconds;
    },
    stats: () => ({ resumes, suspends, closes, currentTime: time }),
  };
}

/** `setInterval`/`clearInterval` stand-ins the test drives by hand. */
function fakeTimers() {
  interface Timer {
    id: number;
    callback: () => void;
    ms: number;
    cleared: boolean;
    fired: boolean;
  }
  const timers: Timer[] = [];
  let nextId = 1;
  return {
    timers,
    setTick(callback: () => void, ms: number): unknown {
      const id = nextId;
      nextId += 1;
      timers.push({ id, callback, ms, cleared: false, fired: false });
      return id;
    },
    clearTick(handle: unknown): void {
      const timer = timers.find((entry) => entry.id === handle);
      if (timer) timer.cleared = true;
    },
    /** Run the last timer that has not been cleared: the stop's suspend. */
    runPending(): void {
      const timer = [...timers].reverse().find((entry) => !entry.cleared && !entry.fired);
      assert.ok(timer, 'había un temporizador pendiente');
      timer.fired = true;
      timer.cleared = true;
      timer.callback();
    },
    pending(): number {
      return timers.filter((entry) => !entry.cleared && !entry.fired).length;
    },
  };
}

function setup(song = composeSong()) {
  const mock = mockContext();
  const timers = fakeTimers();
  const engine = createMusicEngine({
    context: mock.context,
    song,
    setTick: timers.setTick,
    clearTick: timers.clearTick,
  });
  return { mock, timers, engine, song };
}

/** The fixed graph is built before any note: remember how many nodes it owns. */
const FIXED_GAINS = 7;

test('the graph exists once: tone, lead, space network and one vinyl bed', () => {
  const { mock, engine } = setup();

  assert.equal(mock.oscillators.length, 0, 'crear el motor no enciende ninguna nota');
  assert.equal(mock.bufferSources.length, 1, 'solo el lecho de vinilo arranca en silencio');
  assert.equal(mock.bufferSources[0]?.node.loop, true, 'el lecho se repite');
  assert.equal(mock.gains.length, FIXED_GAINS, 'master, envío, tres taps, feedback y vinilo');

  // Brightness: the tone filter is the ceiling of the whole pitched mix.
  const lowpasses = mock.filters
    .filter((filter) => filter.node.type === 'lowpass')
    .map((filter) => filter.frequency[0]?.value);
  assert.deepEqual(
    lowpasses,
    [TONE_LOWPASS_HZ, LEAD_LOWPASS_HZ, SPACE_DAMP_HZ, VINYL_LOWPASS_HZ],
    'tono, lead, cola del espacio y vinilo',
  );
  assert.ok((TONE_LOWPASS_HZ as number) <= 1800, 'el brillo no sube: nada por encima de ~2 kHz');
  assert.ok((LEAD_LOWPASS_HZ as number) < (TONE_LOWPASS_HZ as number), 'el pad es más oscuro que la mezcla');

  const highpass = mock.filters.find((filter) => filter.node.type === 'highpass');
  assert.equal(highpass?.frequency[0]?.value, SPACE_HIGHPASS_HZ, 'los graves no entran a la cola');

  // Space: three taps walking outwards, spread across the stereo field.
  assert.deepEqual(
    mock.delays.map((delay) => delay.delayTime[0]?.value),
    SPACE_TAPS.map((tap) => tap.seconds),
  );
  assert.deepEqual(
    mock.panners.map((panner) => panner.pan[0]?.value),
    SPACE_TAPS.map((tap) => tap.pan),
  );
  assert.deepEqual(
    [...new Set(mock.panners.map((panner) => panner.pan[0]?.value))].length,
    3,
    'tres posiciones distintas: el espacio es ancho',
  );
  assert.equal(mock.gains[1]?.param.value, SPACE_WEIGHT, 'el envío pesa 0,80');
  assert.equal(mock.gains[5]?.param.value, SPACE_FEEDBACK, 'la red realimenta 0,38');
  assert.equal(mock.gains[6]?.param.value, VINYL_LEVEL, 'el vinilo pesa 0,18 escalado');

  // The bus is wired: master → destination.
  assert.deepEqual(mock.gains[0]?.state.connections, [mock.context.destination]);

  // Building the engine never schedules: `pump` before `start` is a no-op.
  engine.pump();
  assert.equal(mock.oscillators.length, 0);
  assert.deepEqual(engine.snapshot().scheduled, []);
  assert.equal(engine.snapshot().running, false);
});

test('the scheduler emits the seeded events at their exact times', () => {
  const { mock, engine } = setup();
  engine.start();

  // Horizon = now + 0.3 s: the opening chord (three piano notes) and the pulse
  // on beat 1 land inside it; nothing else does.
  assert.deepEqual(
    engine.snapshot().scheduled.map((event) => [event.voice, event.midi, event.at]),
    [
      ['piano', 44, 0],
      ['piano', 47, 0],
      ['piano', 51, 0],
      ['drums', 32, 0],
    ],
  );
  // Three oscillators per piano note (body + two partials) and one per pulse.
  assert.equal(mock.oscillators.length, 10);
  assert.deepEqual(
    mock.oscillators.map((oscillator) => oscillator.starts[0]),
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  );

  // A later wake-up only adds what the new horizon reaches.
  mock.advance(1.8);
  engine.pump();
  assert.deepEqual(
    engine.snapshot().scheduled.slice(4).map((event) => [event.voice, event.midi]),
    [
      ['piano', 44],
      ['piano', 47],
      ['piano', 51],
      ['piano', 44],
      ['piano', 47],
      ['piano', 51],
      ['drums', 32],
      ['pad', 75], // the first lead note, above the chord
      ['vinyl', 0], // the first crackle of the texture
    ],
  );
  // Frequencies are equal-tempered MIDI, not guesses.
  const body = mock.oscillators[0];
  assert.ok((body?.frequency[0]?.value ?? 0) > 103 && (body?.frequency[0]?.value ?? 0) < 104);
});

test('the piano is modelled: a few ms of attack, an exponential decay, two partials', () => {
  const { mock, engine, song } = setup();
  engine.start();

  const firstPiano = song.notes.find((note) => note.voice === 'piano');
  assert.ok(firstPiano);
  const envelope = mock.gains[FIXED_GAINS];
  assert.ok(envelope);
  assert.deepEqual(envelope.calls, [
    { method: 'setValueAtTime', value: 0, time: 0 },
    { method: 'linearRampToValueAtTime', value: firstPiano.gain, time: 0.006 },
    {
      method: 'exponentialRampToValueAtTime',
      value: firstPiano.gain * 0.0025,
      time: firstPiano.duration,
    },
    { method: 'setValueAtTime', value: 0, time: firstPiano.duration },
  ]);
  assert.ok((envelope.calls[1]?.time ?? 1) <= 0.01, 'ataque de pocos milisegundos');
  assert.equal(
    envelope.calls[2]?.method,
    'exponentialRampToValueAtTime',
    'la cuerda decae, no se sostiene',
  );

  const body = mock.oscillators[0];
  const harmonic = mock.oscillators[1];
  const third = mock.oscillators[2];
  assert.equal(body?.node.type, 'triangle', 'fundamental');
  assert.equal(harmonic?.node.type, 'sine', 'segundo parcial');
  assert.equal(third?.node.type, 'sine', 'tercer parcial');
  const bodyHz = body?.frequency[0]?.value ?? 0;
  const harmonicHz = harmonic?.frequency[0]?.value ?? 0;
  const thirdHz = third?.frequency[0]?.value ?? 0;
  assert.ok(Math.abs(harmonicHz - bodyHz * 2) < 1e-9, 'el parcial está una octava arriba');
  assert.ok(Math.abs(thirdHz - bodyHz * 3) < 1e-9, 'y el tercero, una doceava');

  // Detune: the two partials lean in opposite directions and drift over the
  // decay, so a chord beats instead of buzzing.
  const bodyDetune = body?.detune ?? [];
  assert.equal(bodyDetune.length, 2);
  assert.ok(((bodyDetune[0]?.value ?? 0) as number) <= 2 && ((bodyDetune[0]?.value ?? 0) as number) >= -2);
  assert.equal(bodyDetune[1]?.method, 'linearRampToValueAtTime');
  assert.equal((bodyDetune[1]?.value ?? 0) as number, ((bodyDetune[0]?.value ?? 0) as number) + 3);
  assert.equal((harmonic?.detune[0]?.value ?? 1) as number, -((bodyDetune[0]?.value ?? 0) as number));

  // Both partials die sooner than the fundamental: the brightness fades with
  // the note instead of buzzing to the end.
  for (const partialGain of [mock.gains[FIXED_GAINS + 1], mock.gains[FIXED_GAINS + 2]]) {
    const decay = partialGain?.calls.find(
      (call) => call.method === 'exponentialRampToValueAtTime',
    );
    assert.ok(decay, 'el parcial decae');
    assert.ok((decay.value ?? 1) < (firstPiano.gain * 0.26), 'y decae por debajo del fundamental');
    assert.equal(partialGain?.state.connections.length, 1, 'el parcial entra en el mismo bus');
  }
});

test('the pad lead is filtered, swelled and above the chords', () => {
  const { mock, engine } = setup();
  engine.start();
  mock.advance(1.2);
  engine.pump();

  const saws = mock.oscillators.filter((oscillator) => oscillator.node.type === 'sawtooth');
  assert.equal(saws.length, 2, 'dos sierras por nota de pad');
  assert.ok(
    Math.abs((saws[0]?.frequency[0]?.value ?? 0) - (saws[1]?.frequency[0]?.value ?? 0)) < 1e-9,
    'misma nota',
  );
  assert.deepEqual(
    saws.map((oscillator) => oscillator.detune[0]?.value),
    [-7, 7],
    'siete cents de separación: el pad se abre',
  );

  // The pad's envelope is a swell, not a pluck, and it feeds the lead filter.
  const leadFilter = mock.filters[1]?.node;
  assert.ok(leadFilter);
  const padEnvelope = mock.gains.find(
    (gain) => gain.state.connections[0] === leadFilter,
  );
  assert.ok(padEnvelope, 'el pad pasa por su propio filtro');
  const attack = padEnvelope.calls.find(
    (call) => call.method === 'linearRampToValueAtTime' && (call.value ?? 0) > 0,
  );
  assert.ok(attack && attack.time >= 0.3, 'el pad tarda en aparecer');

  // No pad note is scheduled below the piano: register, not volume, separates them.
  const lead = engine.snapshot().scheduled.filter((event) => event.voice === 'pad');
  assert.ok(lead.length >= 1);
  for (const event of lead) assert.ok(event.midi >= 68);
});

test('the drums are one soft sine thump, never a snare', () => {
  const { mock, engine } = setup();
  engine.start();

  const before = mock.bufferSources.length;
  const drumOscillators = mock.oscillators.filter((oscillator) => oscillator.node.type === 'sine');
  // The piano's second partial is a sine too; the drum is the one whose
  // frequency glides down from 1,35× to its target.
  const gliding = drumOscillators.filter((oscillator) =>
    oscillator.frequency.some((call) => call.method === 'linearRampToValueAtTime'),
  );
  assert.equal(gliding.length, 1, 'un solo pulso por tiempo fuerte');
  const targetHz = gliding[0]?.frequency[1]?.value ?? 0;
  assert.ok((gliding[0]?.frequency[0]?.value ?? 0) > targetHz, 'cae de tono: un golpe sordo');
  assert.ok(targetHz < 70, 'grave, no un tambor de banda');
  assert.equal(mock.bufferSources.length, before, 'los tambores no usan ruido: nada de caja');
});

test('the space decays long and dark without swallowing the lows', () => {
  // The taps are fed in series: 0,29 · 0,72 · 1,39 s from the send.
  const first = SPACE_TAPS[0]?.seconds ?? 0;
  const second = first + (SPACE_TAPS[1]?.seconds ?? 0);
  const third = second + (SPACE_TAPS[2]?.seconds ?? 0);
  assert.ok(Math.abs(second - 0.72) < 1e-9);
  assert.ok(Math.abs(third - 1.39) < 1e-9, 'la cola se aleja en el tiempo');

  // RT60 of the damped loop: ln(0,001) / ln(feedback) passes around the first tap.
  const repeats = Math.log(0.001) / Math.log(SPACE_FEEDBACK);
  const tailSeconds = repeats * first;
  assert.ok(tailSeconds > 1.8 && tailSeconds < 2.4, 'una cola de unos 2 s, ni corta ni infinita');
  assert.ok(SPACE_DAMP_HZ < TONE_LOWPASS_HZ, 'la cola se oscurece en cada repetición');
  assert.ok(SPACE_HIGHPASS_HZ > 200, 'por debajo de 230 Hz no hay cola: sin barro');
});

test('the vinyl bed and its crackles are seeded, quiet and sparse', () => {
  const first = setup();
  const second = setup();
  // Same seed, same noise: two visits hear the same surface, not a new random
  // hiss every load.
  assert.deepEqual(
    Array.from(first.mock.buffers[0]?.data.slice(0, 64) ?? []),
    Array.from(second.mock.buffers[0]?.data.slice(0, 64) ?? []),
  );

  const nextCrackle = first.song.crackles[0];
  assert.ok(nextCrackle);
  first.engine.start();
  first.mock.advance(nextCrackle.at - 0.1);
  first.engine.pump();

  const vinyl = first.engine.snapshot().scheduled.filter((event) => event.voice === 'vinyl');
  assert.deepEqual(
    vinyl.map((event) => event.at),
    [nextCrackle.at],
    'la chispa del score llega a su tiempo',
  );
  // One looped bed plus one source per crackle, read at its seeded offset.
  const crackleSource = first.mock.bufferSources[1];
  assert.deepEqual(crackleSource?.starts, [
    {
      when: nextCrackle.at,
      offset: nextCrackle.offset,
      duration: nextCrackle.duration + 0.01,
    },
  ]);
  assert.equal(crackleSource?.node.buffer, first.mock.buffers[0], 'lee el mismo buffer determinista');
  // It goes through the vinyl filter, so a crackle is a soft tick, not a click.
  assert.equal(first.mock.filters[4]?.node.type, 'lowpass');
  assert.ok((VINYL_LEVEL as number) < 0.05, 'el vinilo apenas se oye');
});

test('the loop repeats at exactly loopSeconds, so the seam is inaudible', () => {
  const { mock, engine } = setup();
  engine.start();

  // Walk to the end of the loop: the scheduler catches up with everything it
  // missed, then the next wake-up reaches past the loop point and schedules the
  // first events of the next cycle.
  mock.advance(MUSIC_LOOP_SECONDS - SCHEDULE_AHEAD_SECONDS - 0.1);
  engine.pump();
  mock.advance(0.2);
  engine.pump();

  const tail = engine.snapshot().scheduled.slice(-4);
  assert.deepEqual(
    tail.map((event) => [event.voice, event.at]),
    [
      ['piano', MUSIC_LOOP_SECONDS],
      ['piano', MUSIC_LOOP_SECONDS],
      ['piano', MUSIC_LOOP_SECONDS],
      ['drums', MUSIC_LOOP_SECONDS],
    ],
    'el siguiente ciclo empieza justo en el punto de bucle',
  );
  // Three oscillators per piano note plus the pulse: the same ten as bar 1.
  const starts = mock.oscillators.slice(-10).map((oscillator) => oscillator.starts[0] ?? -1);
  assert.ok(starts.every((start) => start === MUSIC_LOOP_SECONDS));
});

test('the master gain follows the fade envelope: a short fade in, a 1 s fade out', () => {
  const { mock, engine } = setup();
  engine.start();

  const master = mock.gains[0];
  assert.deepEqual(master?.calls.slice(-3), [
    { method: 'cancelScheduledValues', time: 0 },
    { method: 'setValueAtTime', value: 0, time: 0 },
    { method: 'linearRampToValueAtTime', value: MASTER_LEVEL, time: FADE_IN_SECONDS },
  ]);

  // Halfway through the fade the level is halfway, and stopping starts the fade
  // from there instead of dropping to zero.
  const half = FADE_IN_SECONDS / 2;
  mock.advance(half);
  engine.stop();
  assert.deepEqual(master?.calls.slice(-3), [
    { method: 'cancelScheduledValues', time: half },
    { method: 'setValueAtTime', value: MASTER_LEVEL / 2, time: half },
    { method: 'linearRampToValueAtTime', value: 0, time: half + FADE_OUT_SECONDS },
  ]);
});

test('the bed reaches its level in 0,8 s, so the music never arrives late', () => {
  const { mock, engine } = setup();
  assert.equal(FADE_IN_SECONDS, 0.8, 'el fundido de entrada dura menos de un segundo');
  assert.equal(FADE_OUT_SECONDS, 1, 'la salida sigue durando un segundo');

  // The first gesture happens with the clock already running: the ramp is one
  // 0,8 s line from silence, whatever time the context reports.
  mock.advance(3);
  engine.start();
  assert.deepEqual(mock.gains[0]?.calls.slice(-3), [
    { method: 'cancelScheduledValues', time: 3 },
    { method: 'setValueAtTime', value: 0, time: 3 },
    { method: 'linearRampToValueAtTime', value: MASTER_LEVEL, time: 3.8 },
  ]);
});

test('stopping releases every voice at the end of the fade and suspends the context', async () => {
  const { mock, timers, engine } = setup();
  engine.start();
  assert.equal(engine.snapshot().running, true);

  mock.advance(2);
  engine.stop();
  assert.equal(engine.snapshot().running, false);
  const releaseAt = 2 + FADE_OUT_SECONDS + 0.05;
  for (const oscillator of mock.oscillators) {
    assert.deepEqual(oscillator.stops.slice(-1), [releaseAt], 'ninguna nota se corta antes del fundido');
  }
  // Note envelopes stay connected during the fade: that is the tail.
  const noteGains = mock.gains.slice(FIXED_GAINS);
  assert.equal(noteGains.length, 10, 'tres acordes de tres notas y un pulso, antes de las 2 s');
  assert.ok(noteGains.every((gain) => gain.state.disconnects === 0));
  // The hiss bed is not a note: the master fade is what silences it.
  assert.deepEqual(mock.bufferSources[0]?.stops, []);

  // After the fade the context is parked and the nodes are gone.
  assert.equal(timers.pending(), 1);
  timers.runPending();
  await Promise.resolve();
  assert.deepEqual(
    { suspends: mock.stats().suspends, state: mock.context.state },
    { suspends: 1, state: 'suspended' },
  );
  assert.ok(noteGains.every((gain) => gain.state.disconnects === 1), 'los nodos se desconectan');
  assert.equal(engine.snapshot().live, 0);
});

test('there is never a second graph: start → stop → start reuses the same bus', async () => {
  const { mock, timers, engine } = setup();
  engine.start();
  engine.start();
  assert.equal(mock.oscillators.length, 10, 'el segundo start no añade notas');
  assert.equal(mock.filters.length, 5, 'tono, lead, paso alto, cola y vinilo');
  assert.equal(mock.delays.length, 3);
  assert.equal(mock.panners.length, 3);
  assert.equal(mock.gains.length, FIXED_GAINS + 10, 'master y bus sin notas extra');

  mock.advance(0.2);
  engine.stop();
  timers.runPending();
  await Promise.resolve();
  assert.equal(mock.context.state, 'suspended');

  engine.start();
  assert.equal(mock.context.state, 'running', 'volver a encender reanuda el mismo contexto');
  assert.equal(mock.filters.length, 5, 'sin segundo filtro');
  assert.equal(mock.delays.length, 3, 'sin segundo delay');
  assert.equal(mock.bufferSources.length, 1, 'el lecho de vinilo no se duplica');
  assert.ok(mock.stats().resumes >= 2);
  // The loop starts again from bar 1, and the scheduler's timer is one, not two.
  assert.equal(engine.snapshot().scheduled.length, 4);
  assert.equal(timers.pending(), 1);
});

test('dispose closes the context and disconnects the bus', () => {
  const { mock, engine } = setup();
  engine.start();
  mock.advance(1);
  engine.dispose();
  engine.start();
  engine.dispose();

  assert.equal(mock.stats().closes, 1, 'el contexto se cierra una vez');
  assert.equal(mock.gains[0]?.state.disconnects, 1, 'el master se suelta');
  assert.equal(mock.delays[0]?.state.disconnects, 1);
  assert.equal(mock.bufferSources[0]?.state.disconnects, 1, 'el lecho de vinilo se suelta');
  assert.deepEqual(mock.bufferSources[0]?.stops, [0], 'y se detiene');
  assert.equal(engine.snapshot().running, false);
  assert.equal(mock.oscillators.length, 10, 'nada más suena después de dispose');
});
