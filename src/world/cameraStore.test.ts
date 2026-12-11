/**
 * What is allowed to move the camera, and what may only read it.
 *
 * The owner's map would not drag while the rail kept moving it, which means the
 * camera was being written from more than one place. The camera now lives in one
 * store that records *why* every write happened, and the along-shore readout is
 * published by a frame-coalescing publisher that cannot touch it. These tests
 * pin both halves:
 *
 *   node --test src/world/cameraStore.test.ts
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import type { Camera } from './camera.ts';
import {
  CAMERA_WRITE_REASONS,
  RENDER_TRIGGERED_REASONS,
  createCameraStore,
  isRenderTriggered,
  type CameraWriteReason,
} from './cameraStore.ts';
import { createRailPublisher } from './railSync.ts';

const CAMERA: Camera = { x: 1234, y: 567, zoom: 2 };

const sameCamera = (actual: Camera, expected: Camera) => {
  assert.deepEqual(
    { x: actual.x, y: actual.y, zoom: actual.zoom },
    { x: expected.x, y: expected.y, zoom: expected.zoom },
  );
};

/** A frame scheduler that only runs when the test says so. */
function frames() {
  const queued: Array<{ id: number; callback: () => void }> = [];
  let nextId = 1;
  return {
    pending: () => queued.length,
    schedule(callback: () => void): number {
      const id = nextId;
      nextId += 1;
      queued.push({ id, callback });
      return id;
    },
    cancel(id: number): void {
      const index = queued.findIndex((entry) => entry.id === id);
      if (index !== -1) queued.splice(index, 1);
    },
    flush(): void {
      const batch = queued.splice(0, queued.length);
      for (const entry of batch) entry.callback();
    },
  };
}

test('the camera store records the reason of every write, newest last', () => {
  let now = 0;
  const store = createCameraStore(CAMERA, () => {
    now += 1;
    return now;
  });
  sameCamera(store.read(), CAMERA);
  assert.equal(store.last(), null);

  store.write({ x: 10, y: 20, zoom: 1 }, 'init');
  store.write({ x: 11, y: 20, zoom: 1 }, 'gesture');
  sameCamera(store.read(), { x: 11, y: 20, zoom: 1 });
  assert.equal(store.last()?.reason, 'gesture');
  assert.deepEqual(
    store.writes().map((write) => write.reason),
    ['init', 'gesture'],
  );
});

test('the write ledger is bounded and never loses the newest entry', () => {
  const store = createCameraStore(CAMERA);
  for (let index = 0; index < 40; index += 1) store.write(CAMERA, 'gesture');
  assert.ok(store.writes().length <= 8, `el historial no crece sin límite (${store.writes().length})`);
  assert.equal(store.last()?.reason, 'gesture');
});

test('only initialisation and resize are render-triggered writes', () => {
  const renderTriggered: CameraWriteReason[] = CAMERA_WRITE_REASONS.filter(isRenderTriggered);
  assert.deepEqual(renderTriggered, ['init', 'resize']);
  assert.deepEqual([...RENDER_TRIGGERED_REASONS], ['init', 'resize']);
  for (const reason of ['gesture', 'rail', 'keyboard', 'settle'] as const) {
    assert.equal(isRenderTriggered(reason), false, `${reason} no lo dispara un render`);
  }
});

test('publishing the along-shore fraction can never reset the camera', () => {
  const store = createCameraStore(CAMERA);
  const clock = frames();
  const published: number[] = [];
  const publisher = createRailPublisher({
    setFraction: (fraction) => published.push(fraction),
    schedule: (callback) => clock.schedule(callback),
    cancel: (id) => clock.cancel(id),
  });

  // A whole drag: sixty frames of a moving readout.
  for (let frame = 0; frame < 60; frame += 1) {
    publisher.publish(frame / 60);
    clock.flush();
  }
  publisher.publish(0.999);
  clock.flush();

  sameCamera(store.read(), CAMERA);
  assert.deepEqual(store.writes(), [], 'publicar el riel no escribe la cámara');
  assert.ok(published.length > 0, 'el riel sí recibe la posición');
  assert.ok(
    published.every((fraction) => fraction >= 0 && fraction <= 1),
    'la posición publicada está en 0..1',
  );
});

test('the readout is published at most once per animation frame', () => {
  const clock = frames();
  const published: number[] = [];
  const publisher = createRailPublisher({
    setFraction: (fraction) => published.push(fraction),
    schedule: (callback) => clock.schedule(callback),
    cancel: (id) => clock.cancel(id),
  });

  // draw() can run several times inside one frame (resize + hero + pointer).
  for (let index = 0; index < 12; index += 1) publisher.publish(index / 12);
  assert.equal(published.length, 0, 'nada se publica dentro del mismo frame');
  assert.equal(clock.pending(), 1, 'se pide un solo frame');

  clock.flush();
  assert.equal(published.length, 1, 'una sola actualización por frame');
  assert.equal(published[0], 11 / 12, 'se publica el último valor');
});

test('a readout that did not move is not republished', () => {
  const clock = frames();
  const published: number[] = [];
  const publisher = createRailPublisher({
    setFraction: (fraction) => published.push(fraction),
    schedule: (callback) => clock.schedule(callback),
    cancel: (id) => clock.cancel(id),
  });

  publisher.publish(0.5);
  clock.flush();
  publisher.publish(0.50001);
  clock.flush();
  assert.equal(published.length, 1, 'una diferencia por debajo del epsilon no repinta');

  publisher.publish(0.62);
  clock.flush();
  assert.deepEqual(published, [0.5, 0.62]);
});

test('cancelling the publisher drops the pending frame', () => {
  const clock = frames();
  const published: number[] = [];
  const publisher = createRailPublisher({
    setFraction: (fraction) => published.push(fraction),
    schedule: (callback) => clock.schedule(callback),
    cancel: (id) => clock.cancel(id),
  });
  publisher.publish(0.4);
  assert.equal(clock.pending(), 1);
  publisher.cancel();
  assert.equal(clock.pending(), 0, 'el frame pendiente se cancela');
  clock.flush();
  assert.deepEqual(published, [], 'desmontar no publica nada');
});

test('the map component writes the camera only through the store, with a reason', () => {
  const source = readFileSync(new URL('./WorldMap.tsx', import.meta.url), 'utf8');

  assert.equal(
    /cameraRef/.test(source),
    false,
    'WorldMap no puede tener una cámara suelta: solo el store la escribe',
  );
  assert.equal(
    /setRailFraction\(/.test(source),
    false,
    'el arrastre no puede publicar el riel con un setState directo',
  );

  const writes = [...source.matchAll(/\.write\([\s\S]{0,200}?'([a-z]+)'/g)].map((match) => match[1]);
  assert.ok(writes.length >= 5, `se esperan las escrituras de gesto, riel, teclado y reposo (${writes.length})`);
  for (const reason of writes) {
    assert.ok(
      (CAMERA_WRITE_REASONS as readonly string[]).includes(reason as string),
      `motivo de escritura desconocido: ${reason}`,
    );
  }
  for (const reason of ['gesture', 'rail', 'keyboard', 'settle']) {
    assert.ok(writes.includes(reason), `falta la escritura con motivo ${reason}`);
  }

  // `draw` is referentially stable and published into a ref, so at most one
  // effect may depend on it (the one that hands over the newest closure). Any
  // other dependency would re-subscribe on every render again.
  const drawDependencies = [...source.matchAll(/\[draw,/g)].length;
  assert.equal(drawDependencies, 1, 'solo el efecto del último draw depende de draw');
  assert.ok(
    (source.match(/drawRef\.current/g) ?? []).length >= 5,
    'los efectos dibujan a través de drawRef, no de draw',
  );

  // Exactly one call site may be render-triggered, and it is the resize observer.
  const renderWrites = writes.filter((reason) => reason === 'init' || reason === 'resize');
  assert.equal(renderWrites.length, 1, 'init/resize solo desde la medición del viewport');
  assert.match(
    source,
    /new ResizeObserver[\s\S]{0,700}?'(init|resize)'/,
    'la única escritura de render es la del ResizeObserver',
  );
});
