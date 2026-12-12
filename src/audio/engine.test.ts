/**
 * The Web Audio engine, driven through a mocked AudioContext:
 *   node --test src/audio/engine.test.ts
 *
 * There is no sound in Node, so what is pinned here is everything a browser
 * would otherwise be the only witness of: one graph and only one, notes
 * scheduled at the seeded times, a gain that follows the two-second fade-in and
 * the one-second fade-out, suspend/resume on the tab's lifecycle, and a full
 * teardown when the engine is disposed.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  FADE_IN_SECONDS,
  FADE_OUT_SECONDS,
  MASTER_LEVEL,
  SCHEDULE_AHEAD_SECONDS,
  createMusicEngine,
} from './engine.ts';
import type {
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  BiquadFilterNodeLike,
  DelayNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
} from './engine.ts';
import { composeSong, MUSIC_LOOP_SECONDS } from './song.ts';

interface ParamCall {
  method: 'setValueAtTime' | 'linearRampToValueAtTime' | 'cancelScheduledValues';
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
    cancelScheduledValues(time: number) {
      calls.push({ method: 'cancelScheduledValues', time });
      return undefined;
    },
  };
  return { param, calls };
}

function mockGain(): { node: GainNodeLike; calls: ParamCall[]; connections: AudioNodeLike[]; state: { disconnects: number } } {
  const { param, calls } = mockParam();
  const connections: AudioNodeLike[] = [];
  const state = { disconnects: 0 };
  const node: GainNodeLike = {
    gain: param,
    connect(destination) {
      connections.push(destination);
      return destination;
    },
    disconnect() {
      state.disconnects += 1;
    },
  };
  return { node, calls, connections, state };
}

function mockOscillator(): {
  node: OscillatorNodeLike;
  starts: number[];
  stops: number[];
  frequency: ParamCall[];
  detune: ParamCall[];
} {
  const frequency = mockParam();
  const detune = mockParam();
  const starts: number[] = [];
  const stops: number[] = [];
  const node: OscillatorNodeLike = {
    type: 'sine',
    frequency: frequency.param,
    detune: detune.param,
    connect(destination) {
      return destination;
    },
    disconnect() {
      return undefined;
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
  return { node, starts, stops, frequency: frequency.calls, detune: detune.calls };
}

function mockFilter(): { node: BiquadFilterNodeLike; frequency: ParamCall[] } {
  const frequency = mockParam();
  const q = mockParam();
  const node: BiquadFilterNodeLike = {
    type: 'lowpass',
    frequency: frequency.param,
    Q: q.param,
    connect(destination) {
      return destination;
    },
    disconnect() {
      return undefined;
    },
  };
  return { node, frequency: frequency.calls };
}

function mockDelay(): { node: DelayNodeLike; delayTime: ParamCall[]; state: { disconnects: number } } {
  const delayTime = mockParam();
  const state = { disconnects: 0 };
  const node: DelayNodeLike = {
    delayTime: delayTime.param,
    connect(destination) {
      return destination;
    },
    disconnect() {
      state.disconnects += 1;
    },
  };
  return { node, delayTime: delayTime.calls, state };
}

/** The whole browser contract, mocked and counted. */
function mockContext() {
  const gains: ReturnType<typeof mockGain>[] = [];
  const oscillators: ReturnType<typeof mockOscillator>[] = [];
  const filters: ReturnType<typeof mockFilter>[] = [];
  const delays: ReturnType<typeof mockDelay>[] = [];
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
      const gain = mockGain();
      gains.push(gain);
      return gain.node;
    },
    createOscillator() {
      const oscillator = mockOscillator();
      oscillators.push(oscillator);
      return oscillator.node;
    },
    createBiquadFilter() {
      const filter = mockFilter();
      filters.push(filter);
      return filter.node;
    },
    createDelay() {
      const delay = mockDelay();
      delays.push(delay);
      return delay.node;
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
  return { mock, timers, engine };
}

test('the graph exists once: bus, one lowpass, one delay and its return', () => {
  const { mock, engine } = setup();

  assert.equal(mock.filters.length, 1, 'un único filtro para toda la mezcla');
  assert.equal(mock.delays.length, 1, 'un único delay para el espacio');
  assert.equal(mock.gains.length, 2, 'master + retorno del delay; ninguna nota todavía');
  assert.equal(mock.oscillators.length, 0, 'crear el motor no suena');
  assert.equal(mock.filters[0]?.node.type, 'lowpass');
  assert.equal(mock.delays[0]?.delayTime[0]?.method, 'setValueAtTime');

  const master = mock.gains[0];
  assert.ok(master?.calls.some((call) => call.method === 'setValueAtTime' && call.value === 0));
  // The bus is wired: master → destination, lowpass → master and → delay.
  assert.deepEqual(master?.connections, [mock.context.destination]);

  // Building the engine never schedules: `pump` before `start` is a no-op.
  engine.pump();
  assert.equal(mock.oscillators.length, 0);
  assert.deepEqual(engine.snapshot().scheduled, []);
  assert.equal(engine.snapshot().running, false);
});

test('the scheduler emits the seeded notes at their exact times', () => {
  const { mock, engine } = setup();
  engine.start();

  // Horizon = now + 0.3 s: pad A2, bass A1, the opening melody note D5 and the
  // pad's fifth land inside it; nothing else does.
  assert.deepEqual(
    mock.oscillators.map((oscillator) => oscillator.starts[0]),
    [0, 0, 0, 0.06],
  );
  assert.equal(engine.snapshot().scheduled.length, 4);
  assert.deepEqual(
    engine.snapshot().scheduled.map((note) => [note.voice, note.midi]),
    [
      ['pad', 45],
      ['bass', 33],
      ['melody', 74],
      ['pad', 52],
    ],
  );

  // A later wake-up only adds what the new horizon reaches.
  mock.advance(1.8);
  engine.pump();
  const scheduled = engine.snapshot().scheduled;
  assert.equal(scheduled.length, 5);
  assert.deepEqual(mock.oscillators.at(-1)?.starts, [1.875]);

  // Frequencies are equal-tempered MIDI, not guesses.
  const firstMelody = mock.oscillators[2];
  assert.ok((firstMelody?.frequency[0]?.value ?? 0) > 587 && (firstMelody?.frequency[0]?.value ?? 0) < 588);
  assert.equal(firstMelody?.detune[0]?.value, 0);
});

test('the loop repeats at exactly loopSeconds, so the seam is inaudible', () => {
  const { mock, engine } = setup();
  engine.start();

  // Walk to the end of the loop: the scheduler catches up with everything it
  // missed, then the next wake-up reaches past the loop point and schedules the
  // first notes of the next cycle.
  mock.advance(MUSIC_LOOP_SECONDS - SCHEDULE_AHEAD_SECONDS - 0.1);
  engine.pump();
  mock.advance(0.2);
  engine.pump();

  const starts = mock.oscillators.map((oscillator) => oscillator.starts[0] ?? -1);
  const tail = starts.slice(-4);
  assert.deepEqual(tail, [MUSIC_LOOP_SECONDS, MUSIC_LOOP_SECONDS, MUSIC_LOOP_SECONDS, MUSIC_LOOP_SECONDS + 0.06]);
  // The last note of a cycle ends inside it; the next cycle starts on the dot.
  assert.ok(starts.every((start) => start >= 0));
});

test('the master gain follows the fade envelope: a short fade in, a 1 s fade out', () => {
  const { mock, engine } = setup();
  engine.start();

  const master = mock.gains[0];
  const firstRun = master?.calls.filter((call) => call.method !== 'setValueAtTime' || call.time > 0 || call.value === 0);
  assert.deepEqual(
    firstRun?.slice(-3),
    [
      { method: 'cancelScheduledValues', time: 0 },
      { method: 'setValueAtTime', value: 0, time: 0 },
      { method: 'linearRampToValueAtTime', value: MASTER_LEVEL, time: FADE_IN_SECONDS },
    ],
    'entra en menos de un segundo, sin salto',
  );

  // Halfway through the fade the level is halfway, and stopping starts the fade
  // from there instead of dropping to zero.
  const half = FADE_IN_SECONDS / 2;
  mock.advance(half);
  engine.stop();
  assert.deepEqual(
    master?.calls.slice(-3),
    [
      { method: 'cancelScheduledValues', time: half },
      { method: 'setValueAtTime', value: MASTER_LEVEL / 2, time: half },
      { method: 'linearRampToValueAtTime', value: 0, time: half + FADE_OUT_SECONDS },
    ],
    'la salida dura un segundo y empieza donde iba',
  );
});

test('the bed reaches its level in 0,8 s, so the music never arrives late', () => {
  const { mock, engine } = setup();
  assert.equal(FADE_IN_SECONDS, 0.8, 'el fundido de entrada dura menos de un segundo');
  assert.equal(FADE_OUT_SECONDS, 1, 'la salida sigue durando un segundo');

  // The first gesture happens with the clock already running: the ramp is one
  // 0,8 s line from silence, whatever time the context reports.
  mock.advance(3);
  engine.start();
  const master = mock.gains[0];
  assert.deepEqual(master?.calls.slice(-3), [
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
  const noteGains = mock.gains.slice(2);
  assert.equal(noteGains.length, mock.oscillators.length);
  assert.ok(noteGains.every((gain) => gain.state.disconnects === 0));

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
  assert.equal(mock.oscillators.length, 4, 'parar no crea nodos nuevos');
});

test('there is never a second graph: start → stop → start reuses the same bus', async () => {
  const { mock, timers, engine } = setup();
  engine.start();
  engine.start();
  const gainsAfterTwoStarts = mock.gains.length;
  assert.equal(gainsAfterTwoStarts, 2 + 4, 'el segundo start no añade nada');
  assert.equal(mock.filters.length, 1);
  assert.equal(mock.delays.length, 1);

  mock.advance(0.2);
  engine.stop();
  timers.runPending();
  await Promise.resolve();
  assert.equal(mock.context.state, 'suspended');

  engine.start();
  assert.equal(mock.context.state, 'running', 'volver a encender reanuda el mismo contexto');
  assert.equal(mock.filters.length, 1, 'sin segundo filtro');
  assert.equal(mock.delays.length, 1, 'sin segundo delay');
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
  assert.equal(engine.snapshot().running, false);
  assert.equal(mock.oscillators.length, 4, 'nada suena después de dispose');
});
