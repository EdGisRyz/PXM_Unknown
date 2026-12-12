/**
 * Navigation contract tests for the owner's pan regression:
 *   node --test src/world/navigation.test.ts
 *
 * The full-viewport layers over the art must never intercept a drag, and a
 * press on a destination marker must start a pan instead of being swallowed by
 * the button (a press without travel still selects on release). The origin rule
 * is exercised here on stub elements, because there is no DOM to dispatch into.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { asDragTarget, beginsPan, gestureOrigin, pressedMarkerId, type DragOrigin } from './gestures.ts';

const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');

function rule(selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  assert.notEqual(start, -1, `falta la regla ${selector}`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  assert.ok(open !== -1 && close !== -1, `regla ${selector} incompleta`);
  return css.slice(open + 1, close);
}

test('every full-viewport overlay layer passes the pointer through to the map', () => {
  for (const selector of ['.world-chunks', '.world-grade', '.world-hero', '.poi-label', '.beach-rail__stops']) {
    assert.match(
      rule(selector),
      /pointer-events:\s*none/,
      `${selector} no puede tragarse el arrastre`,
    );
  }
});

test('no full-size layer can become the touch target either', () => {
  // `touch-action` is not inherited and the used value is resolved on the element
  // that is actually hit. A full-size layer that is neither `pointer-events: none`
  // nor `touch-action: none` becomes the target and lets the browser claim the
  // touch gesture, which cancels the pointer stream: the drag then dies with a
  // clean console, exactly as it did for the owner.
  for (const selector of ['.world-chunks', '.world-grade', '.world-hero', '.poi-label', '.beach-rail__stops']) {
    assert.match(rule(selector), /touch-action:\s*none/, `${selector} no puede quedarse el gesto`);
  }
  const map = rule('.world-map');
  assert.match(map, /touch-action:\s*none/, 'el contenedor posee el gesto');
  assert.match(map, /overscroll-behavior:\s*contain/, 'la página no rueda por debajo');
  assert.match(map, /user-select:\s*none/, 'arrastrar no selecciona texto');

  // The only children of the map that may receive a pointer are the marker
  // buttons, the rail track (its own pointer semantics) and the card.
  for (const selector of ['.poi-marker', '.beach-rail__track']) {
    assert.match(rule(selector), /touch-action:\s*none/, `${selector} mantiene su propio gesto`);
  }
});

test('the diagnostic panel is inert and never intercepts the press', () => {
  const panel = rule('.world-debug');
  assert.match(panel, /pointer-events:\s*none/);
  assert.match(panel, /touch-action:\s*none/);
  assert.match(panel, /position:\s*fixed/);
  assert.doesNotMatch(panel, /cursor:\s*pointer/);
});

const origin = (overrides: Partial<DragOrigin>): DragOrigin => ({
  marker: false,
  button: false,
  link: false,
  card: false,
  rail: false,
  ...overrides,
});

test('a drag starts on empty sand, a name, an overlay and a marker', () => {
  assert.equal(beginsPan(origin({})), true, 'arena vacía');
  assert.equal(beginsPan(origin({ marker: true, button: true })), true, 'marcador de destino');
  assert.equal(beginsPan(origin({ button: false })), true, 'nombre u overlay');
});

test('real controls keep their own pointer semantics', () => {
  assert.equal(beginsPan(origin({ button: true })), false, 'botón que no es marcador');
  assert.equal(beginsPan(origin({ link: true })), false, 'enlace');
  assert.equal(beginsPan(origin({ card: true })), false, 'ficha');
  assert.equal(beginsPan(origin({ rail: true })), false, 'riel');
  assert.equal(beginsPan(origin({ rail: true, link: true })), false, 'riel con enlace');
});

/** A stub element: `closest` answers from a fixed set of selectors. */
interface StubNode {
  closest(selector: string): StubNode | null;
  getAttribute(name: string): string | null;
}

function stubNode(selectors: Record<string, string> = {}): StubNode {
  const node: StubNode = {
    closest: (selector: string): StubNode | null => (selector in selectors ? node : null),
    getAttribute: (name: string): string | null => selectors[`@${name}`] ?? null,
  };
  return node;
}

test('the press target is classified from the element it lands on', () => {
  const leaf = stubNode();
  const marker = stubNode({ '.poi-marker': '', button: '' });
  const card = stubNode({ '.poi-card': '' });
  const rail = stubNode({ '.beach-rail': '', a: '' });
  const plainButton = stubNode({ button: '' });

  assert.deepEqual(gestureOrigin(asDragTarget(leaf)), origin({}));
  assert.deepEqual(gestureOrigin(asDragTarget(marker)), origin({ marker: true, button: true }));
  assert.equal(beginsPan(gestureOrigin(asDragTarget(marker))), true, 'un marcador deja arrastrar');
  assert.equal(beginsPan(gestureOrigin(asDragTarget(leaf))), true, 'la arena deja arrastrar');
  assert.equal(beginsPan(gestureOrigin(asDragTarget(card))), false, 'la ficha no');
  assert.equal(beginsPan(gestureOrigin(asDragTarget(rail))), false, 'el riel no');
  assert.equal(beginsPan(gestureOrigin(asDragTarget(plainButton))), false, 'otro botón no');
  assert.equal(beginsPan(gestureOrigin(null)), true, 'un objetivo que no es un elemento deja arrastrar');
});

test('the marker under the press is identified for a tap without travel', () => {
  assert.equal(pressedMarkerId(asDragTarget(stubNode({ '.poi-marker': '', '@data-poi': 'carrizalillo' }))), 'carrizalillo');
  assert.equal(pressedMarkerId(asDragTarget(stubNode())), null, 'sin marcador no hay selección');
  assert.equal(pressedMarkerId(null), null);
  assert.equal(pressedMarkerId(asDragTarget(stubNode({ '@data-poi': '' }))), null, 'un id vacío no selecciona');
});
