/**
 * The `?depurar=1` panel, proved without a browser.
 *
 * The owner cannot be reproduced in: there is no browser here, so the point of
 * the panel is that they read it back to us. Everything that decides what it
 * shows is pure and tested here; the panel itself only paints these lines.
 *
 *   node --test src/world/diagnostics.test.ts
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { Camera } from './camera.ts';
import {
  POINTER_WINDOW_MS,
  TARGET_HISTORY,
  countPointers,
  createDebugProbe,
  describeTarget,
  formatSnapshot,
  readDebugFlag,
} from './diagnostics.ts';

/** A stub element: only the shape `describeTarget` needs. */
interface StubNode {
  tagName: string;
  className: string;
  parentElement: StubNode | null;
  getAttribute: (name: string) => string | null;
}

function node(
  tagName: string,
  className = '',
  attributes: Record<string, string> = {},
  parentElement: StubNode | null = null,
): StubNode {
  return {
    tagName,
    className,
    parentElement,
    getAttribute: (name: string) => attributes[name] ?? null,
  };
}

test('the panel is off unless the query says depurar=1', () => {
  assert.equal(readDebugFlag('?depurar=1'), true);
  assert.equal(readDebugFlag('depurar=1'), true);
  assert.equal(readDebugFlag('?modo=noche&depurar=1'), true);
  assert.equal(readDebugFlag('?depurar=1#mapa'), true);

  for (const search of ['', '?', '?depurar=0', '?depurar', '?depurar=', '?depurar=2', '?depurar=si', '?depurars=1', '?depurar=10']) {
    assert.equal(readDebugFlag(search), false, `«${search}» no activa el panel`);
  }
  assert.equal(readDebugFlag(undefined), false, 'sin location el panel está apagado');
});

test('a disabled probe stores nothing at all', () => {
  const probe = createDebugProbe(false);
  assert.equal(probe.enabled, false);
  for (let index = 0; index < 50; index += 1) {
    probe.record('move', 'div.world-map', index);
  }
  assert.deepEqual(probe.events(), [], 'apagado no cuesta memoria');
  assert.deepEqual(probe.targets(), []);
  assert.deepEqual(countPointers(probe.events(), 50), { down: 0, move: 0, up: 0, cancel: 0 });
});

test('an enabled probe counts only the last second, per event kind', () => {
  const probe = createDebugProbe(true);
  const now = 10_000;
  probe.record('down', 'div.world-map', now - 5000);
  probe.record('move', 'div.world-map', now - 400);
  probe.record('move', 'div.world-map', now - 100);
  probe.record('move', 'div.world-map', now);
  probe.record('down', 'button.poi-marker', now - 50);
  probe.record('up', 'div.world-map', now - 900);
  probe.record('cancel', 'div.world-map', now - 1000); // just outside the window

  assert.deepEqual(countPointers(probe.events(), now), { down: 1, move: 3, up: 1, cancel: 0 });
  assert.equal(POINTER_WINDOW_MS, 1000);
  assert.deepEqual(countPointers([], now), { down: 0, move: 0, up: 0, cancel: 0 });
});

test('the probe keeps the last three press targets, newest last', () => {
  const probe = createDebugProbe(true);
  for (const target of ['uno', 'dos', 'tres', 'cuatro']) probe.record('down', target, 1);
  assert.deepEqual(probe.targets(), ['dos', 'tres', 'cuatro']);
  assert.equal(TARGET_HISTORY, 3);
});

test('a target becomes a short CSS selector path', () => {
  const map = node('div', 'world-map');
  const poi = node('div', 'poi', { 'data-kind': 'destino' }, map);
  const marker = node('button', 'poi-marker', { 'data-poi': 'zicatela' }, poi);

  assert.equal(
    describeTarget(marker),
    'div.world-map › div.poi › button.poi-marker[data-poi="zicatela"]',
  );
  assert.equal(describeTarget(map), 'div.world-map');
  assert.equal(describeTarget(null), 'desconocido');
  assert.equal(describeTarget(undefined), 'desconocido');
  assert.equal(describeTarget('no soy un nodo'), 'desconocido');
  assert.equal(describeTarget({ className: { baseVal: 'svg' }, tagName: 'svg' }), 'svg');
  assert.equal(describeTarget({ tagName: 'div', getAttribute: () => { throw new Error('no'); } }), 'div');
});

test('the snapshot reads like a sentence the owner can dictate', () => {
  const camera: Camera = { x: 1234.4, y: 567.25, zoom: 2 };
  const lines = formatSnapshot({
    counts: { down: 3, move: 42, up: 2, cancel: 0 },
    dragMoved: true,
    camera,
    viewport: { width: 390, height: 604 },
    pointers: 1,
    captureFallback: false,
    targets: ['div.world-map', 'button.poi-marker[data-poi="zicatela"]'],
    lastWrite: 'gesture',
    railFraction: 0.5,
  });
  const text = lines.join('\n');

  assert.match(text, /↧ 3/);
  assert.match(text, /↔ 42/);
  assert.match(text, /↥ 2/);
  assert.match(text, /arrastre: sí/);
  assert.match(text, /x 1234,4/);
  assert.match(text, /y 567,3/);
  assert.match(text, /zoom 2/);
  assert.match(text, /390 × 604/);
  assert.match(text, /última escritura de cámara: gesture/);
  assert.match(text, /button\.poi-marker\[data-poi="zicatela"\]/);
  assert.match(text, /riel: 50 %/);
});

test('the snapshot survives an empty probe', () => {
  const lines = formatSnapshot({
    counts: { down: 0, move: 0, up: 0, cancel: 0 },
    dragMoved: false,
    camera: { x: 0, y: 0, zoom: 1 },
    viewport: { width: 0, height: 0 },
    pointers: 0,
    captureFallback: true,
    targets: [],
    lastWrite: null,
    railFraction: 0,
  });
  const text = lines.join('\n');
  assert.match(text, /arrastre: no/);
  assert.match(text, /captura: window/);
  assert.match(text, /última escritura de cámara: ninguna/);
  assert.match(text, /últimos objetivos: ninguno/);
  assert.ok(lines.length >= 5);
});
