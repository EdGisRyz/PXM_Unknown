/**
 * The native pointer wiring, proved without a DOM.
 *
 * A previous fix attempt trusted React's synthetic pointer events; the owner
 * still could not drag. The drag now rides on native, non-passive listeners
 * attached to the container element, with a `window` fallback when pointer
 * capture is unavailable, so this file pins the attachment contract down with a
 * stub element that only records what it was asked to do.
 *
 *   node --test src/world/pointerListeners.test.ts
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { attachPointerListeners, type PointerListenerHandlers } from './pointerListeners.ts';

interface RecordedListener {
  type: string;
  listener: (event: PointerEvent) => void;
  options: unknown;
}

const POINTER_TYPES = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'];

/** The smallest element that satisfies the adapter: it records, it never runs. */
class StubTarget {
  readonly listeners: RecordedListener[] = [];
  readonly removed: Array<{ type: string; listener: (event: PointerEvent) => void }> = [];
  readonly captures: number[] = [];
  readonly releases: number[] = [];
  failCapture = false;
  missingCapture = false;

  addEventListener(type: string, listener: (event: PointerEvent) => void, options?: unknown): void {
    this.listeners.push({ type, listener, options });
  }

  removeEventListener(type: string, listener: (event: PointerEvent) => void): void {
    const index = this.listeners.findIndex(
      (entry) => entry.type === type && entry.listener === listener,
    );
    if (index !== -1) this.listeners.splice(index, 1);
    this.removed.push({ type, listener });
  }

  setPointerCapture(pointerId: number): void {
    if (this.missingCapture) throw new TypeError('sin setPointerCapture');
    if (this.failCapture) throw new Error('NotFoundError: el puntero no está activo');
    this.captures.push(pointerId);
  }

  releasePointerCapture(pointerId: number): void {
    this.releases.push(pointerId);
  }

  get types(): string[] {
    return this.listeners.map((entry) => entry.type);
  }

  emit(type: string, pointerId = 1): number {
    let delivered = 0;
    for (const entry of [...this.listeners]) {
      if (entry.type !== type) continue;
      entry.listener({ pointerId } as PointerEvent);
      delivered += 1;
    }
    return delivered;
  }
}

function counter() {
  const calls: string[] = [];
  const handlers: PointerListenerHandlers = {
    down: (event) => calls.push(`down:${event.pointerId}`),
    move: (event) => calls.push(`move:${event.pointerId}`),
    end: (kind, event) => calls.push(`${kind}:${event.pointerId}`),
  };
  return { calls, handlers };
}

test('the four pointer listeners are attached to the container, non-passively', () => {
  const target = new StubTarget();
  const { handlers } = counter();
  attachPointerListeners({ target, handlers });

  assert.deepEqual(target.types.sort(), [...POINTER_TYPES].sort(), 'los cuatro eventos de puntero');
  for (const entry of target.listeners) {
    assert.deepEqual(entry.options, { passive: false }, `${entry.type} tiene que ser no pasivo`);
  }
});

test('the handlers receive every event the container dispatches', () => {
  const target = new StubTarget();
  const { calls, handlers } = counter();
  attachPointerListeners({ target, handlers });

  target.emit('pointerdown', 7);
  target.emit('pointermove', 7);
  target.emit('pointerup', 7);
  target.emit('pointercancel', 8);
  assert.deepEqual(calls, ['down:7', 'move:7', 'up:7', 'cancel:8']);
});

test('disposing removes exactly the listeners that were added', () => {
  const target = new StubTarget();
  const { handlers } = counter();
  const handle = attachPointerListeners({ target, handlers });
  const added = target.listeners.map((entry) => ({ type: entry.type, listener: entry.listener }));

  handle.dispose();

  assert.equal(target.listeners.length, 0, 'el contenedor queda limpio');
  assert.deepEqual(
    target.removed.map((entry) => entry.type).sort(),
    [...POINTER_TYPES].sort(),
    'se quitan los cuatro',
  );
  assert.deepEqual(target.removed, added, 'se quita el mismo listener que se añadió');
  assert.equal(target.emit('pointerdown'), 0, 'después de dispose no llega nada');
  handle.dispose();
  assert.equal(target.removed.length, 4, 'dispose es idempotente');
});

test('capture is taken on the container when the browser allows it', () => {
  const target = new StubTarget();
  const fallback = new StubTarget();
  const { handlers } = counter();
  const handle = attachPointerListeners({ target, fallback, handlers });

  assert.equal(handle.capture(11), true);
  assert.deepEqual(target.captures, [11]);
  assert.equal(handle.usingFallback, false);
  assert.equal(fallback.listeners.length, 0, 'sin fallo no se escucha en window');

  handle.release(11);
  assert.deepEqual(target.releases, [11]);
});

test('when capture fails the gesture keeps working through window listeners', () => {
  const target = new StubTarget();
  const fallback = new StubTarget();
  const { calls, handlers } = counter();
  let unavailable = 0;
  const handle = attachPointerListeners({
    target,
    fallback,
    handlers,
    onCaptureUnavailable: () => {
      unavailable += 1;
    },
  });
  target.failCapture = true;

  assert.equal(handle.capture(3), false, 'la captura falla y se avisa');
  assert.equal(unavailable, 1, 'el fallo se puede diagnosticar');
  assert.equal(handle.usingFallback, true);
  assert.deepEqual(
    fallback.types.sort(),
    ['pointercancel', 'pointermove', 'pointerup'],
    'el arrastre sigue por window',
  );

  fallback.emit('pointermove', 3);
  fallback.emit('pointerup', 3);
  assert.deepEqual(calls, ['move:3', 'up:3'], 'window entrega los movimientos');

  handle.release(3);
  assert.equal(fallback.listeners.length, 0, 'al soltar se retiran los listeners de window');
  assert.equal(handle.usingFallback, false);
  assert.equal(fallback.emit('pointermove', 3), 0, 'ya no llega nada por window');
});

test('a target without setPointerCapture falls back instead of throwing', () => {
  const target = new StubTarget();
  target.missingCapture = true;
  const fallback = new StubTarget();
  const { handlers } = counter();
  const handle = attachPointerListeners({ target, fallback, handlers });

  assert.equal(handle.capture(1), false);
  assert.equal(handle.usingFallback, true);
});

test('two fallback pointers share one window listener set', () => {
  const target = new StubTarget();
  const fallback = new StubTarget();
  const { handlers } = counter();
  const handle = attachPointerListeners({ target, fallback, handlers });
  target.failCapture = true;

  handle.capture(1);
  handle.capture(2);
  assert.equal(fallback.listeners.length, 3, 'se escucha una sola vez en window');

  handle.release(1);
  assert.equal(fallback.listeners.length, 3, 'queda un dedo: se sigue escuchando');
  handle.release(2);
  assert.equal(fallback.listeners.length, 0, 'sin dedos se retira todo');
});

test('dispose also removes a fallback listener set that is still in use', () => {
  const target = new StubTarget();
  const fallback = new StubTarget();
  const { handlers } = counter();
  const handle = attachPointerListeners({ target, fallback, handlers });
  target.failCapture = true;
  handle.capture(4);
  assert.equal(fallback.listeners.length, 3);

  handle.dispose();
  assert.equal(fallback.listeners.length, 0, 'el desmontaje no deja listeners en window');
  assert.equal(target.listeners.length, 0);
});

test('without a fallback target a failed capture never throws', () => {
  const target = new StubTarget();
  const { calls, handlers } = counter();
  const handle = attachPointerListeners({ target, handlers });
  target.failCapture = true;

  assert.equal(handle.capture(5), false);
  assert.equal(handle.usingFallback, false);
  target.emit('pointermove', 5);
  assert.deepEqual(calls, ['move:5'], 'el contenedor sigue entregando movimientos');
});
