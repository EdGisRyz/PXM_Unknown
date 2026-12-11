/**
 * The map drag, proved headlessly.
 *
 * There is no browser in this environment, so the gesture is a pure reducer in
 * `panGesture.ts` and these tests drive exactly the delta maths the native
 * pointer handler runs: a sequence of pointer positions in, a camera out.
 *
 *   node --test src/world/panGesture.test.ts
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { Camera, Point, Size } from './camera.ts';
import type { DragOrigin } from './gestures.ts';
import {
  DRAG_THRESHOLD,
  consumeMoved,
  createPanSession,
  panPointerCount,
  panPress,
  panRelease,
  panTravel,
} from './panGesture.ts';

const WORLD: Size = { width: 3600, height: 1744 };
/** A phone-sized viewport: 390x604 CSS pixels under the header and footer. */
const VIEWPORT: Size = { width: 390, height: 604 };
const CONTEXT = { world: WORLD, viewport: VIEWPORT };

/** Empty sand, or any overlay that passes the pointer through. */
const SAND: DragOrigin = { marker: false, button: false, link: false, card: false, rail: false };
/** A `.poi-marker` button: it is a button, but a drag may still start on it. */
const MARKER: DragOrigin = { marker: true, button: true, link: false, card: false, rail: false };

const START = 1200;
const START_Y = 400;

const cameraAt = (zoom: number): Camera => ({ x: START, y: START_Y, zoom });

const close = (actual: number, expected: number, message: string) => {
  assert.ok(Math.abs(actual - expected) <= 1e-9, `${message}: ${actual} != ${expected}`);
};

/** Press, then feed every following point through the reducer. */
function drag(
  points: readonly Point[],
  zoom: number,
  origin: DragOrigin = SAND,
  markerId: string | null = null,
) {
  const session = createPanSession();
  const first = points[0];
  assert.ok(first, 'la secuencia necesita al menos un punto');
  const accepted = panPress(session, { pointerId: 9, point: first, origin, markerId });
  let camera = cameraAt(zoom);
  for (const point of points.slice(1)) {
    const next = panTravel(session, { pointerId: 9, point }, camera, CONTEXT);
    assert.ok(next, 'un movimiento con el puntero pulsado tiene que devolver cámara');
    camera = next;
  }
  return { session, camera, accepted };
}

test('a drag moves the camera by the whole pointer delta at zoom 1, 2 and 3', () => {
  const trail: Point[] = [
    { x: 200, y: 300 },
    { x: 212, y: 306 },
    { x: 235, y: 298 },
    { x: 180, y: 340 },
  ];
  const last = trail[trail.length - 1] as Point;
  const first = trail[0] as Point;
  const totalX = last.x - first.x;
  const totalY = last.y - first.y;

  for (const zoom of [1, 2, 3]) {
    const { camera, accepted, session } = drag(trail, zoom);
    assert.equal(accepted, true, `la pulsación arranca el arrastre a zoom ${zoom}`);
    close(camera.x, START - totalX / zoom, `x a zoom ${zoom}`);
    close(camera.y, START_Y - totalY / zoom, `y a zoom ${zoom}`);
    assert.equal(camera.zoom, zoom, `el arrastre no cambia el zoom (${zoom})`);
    assert.equal(session.moved, true, `un recorrido de ${Math.hypot(totalX, totalY)} px cuenta como arrastre`);
    assert.equal(panPointerCount(session), 1);
  }
});

test('a drag that starts on a marker pans instead of being swallowed by the button', () => {
  const trail: Point[] = [
    { x: 300, y: 300 },
    { x: 340, y: 360 },
  ];
  for (const zoom of [1, 2, 3]) {
    const { camera, accepted } = drag(trail, zoom, MARKER, 'zicatela');
    assert.equal(accepted, true, `un marcador deja arrastrar a zoom ${zoom}`);
    close(camera.x, START - 40 / zoom, `x a zoom ${zoom}`);
    close(camera.y, START_Y - 60 / zoom, `y a zoom ${zoom}`);
  }
});

test('a drag that starts on a name label pans the map', () => {
  // A chip is `pointer-events: none`, so the press lands on the map itself.
  const trail: Point[] = [
    { x: 120, y: 480 },
    { x: 20, y: 380 },
  ];
  const { camera, accepted } = drag(trail, 2);
  assert.equal(accepted, true, 'un nombre deja arrastrar');
  close(camera.x, START + 50, 'x');
  close(camera.y, START_Y + 50, 'y');
});

test('the card, the rail, a hyperlink and a plain button keep their own semantics', () => {
  const origins: Array<[string, DragOrigin]> = [
    ['la ficha', { ...SAND, card: true }],
    ['el riel', { ...SAND, rail: true }],
    ['un enlace', { ...SAND, link: true }],
    ['un botón que no es marcador', { ...SAND, button: true }],
  ];
  for (const [name, origin] of origins) {
    const session = createPanSession();
    const accepted = panPress(session, { pointerId: 3, point: { x: 10, y: 10 }, origin, markerId: null });
    assert.equal(accepted, false, `${name} no arranca un arrastre`);
    assert.equal(panPointerCount(session), 0, `${name} no registra el puntero`);
    assert.equal(
      panTravel(session, { pointerId: 3, point: { x: 90, y: 90 } }, cameraAt(2), CONTEXT),
      null,
      `${name} no mueve la cámara`,
    );
  }
});

test('a drag of (+120, -80) moves the camera by that delta over the zoom, on both axes', () => {
  for (const zoom of [1, 2, 3]) {
    const { camera } = drag(
      [
        { x: 200, y: 500 },
        { x: 320, y: 420 },
      ],
      zoom,
    );
    close(camera.x, START - 120 / zoom, `x a zoom ${zoom}`);
    close(camera.y, START_Y + 80 / zoom, `y a zoom ${zoom}`);
    assert.equal(camera.zoom, zoom, `el arrastre no cambia el zoom (${zoom})`);
    assert.ok(camera.x >= 0 && camera.x <= WORLD.width - VIEWPORT.width / zoom, `x dentro del mundo (${zoom})`);
    assert.ok(camera.y >= 0 && camera.y <= WORLD.height - VIEWPORT.height / zoom, `y dentro del mundo (${zoom})`);
  }
});

test('repeated vertical drags reach the top and the bottom of the world', () => {
  for (const zoom of [1, 2, 3]) {
    const session = createPanSession();
    let camera = cameraAt(zoom);
    const visibleHeight = VIEWPORT.height / zoom;

    const stroke = (fromY: number, toY: number) => {
      assert.equal(panPress(session, { pointerId: 1, point: { x: 200, y: fromY }, origin: SAND }), true);
      const next = panTravel(session, { pointerId: 1, point: { x: 200, y: toY } }, camera, CONTEXT);
      assert.ok(next, `un trazo vertical devuelve cámara (${zoom})`);
      camera = next;
      panRelease(session, { pointerId: 1, kind: 'up' });
    };

    // Positive dy drags the artwork down, so the camera travels up the coast.
    for (let step = 0; step < 40; step += 1) stroke(100, 880);
    close(camera.y, 0, `el arrastre vertical llega arriba a zoom ${zoom}`);

    // And the other way until the bottom of the world.
    for (let step = 0; step < 40; step += 1) stroke(880, 100);
    close(camera.y, WORLD.height - visibleHeight, `el arrastre vertical llega abajo a zoom ${zoom}`);
  }
});

test('a drag never leaves the world bounds, however far the pointer travels', () => {
  for (const zoom of [1, 2, 3]) {
    const right = drag([{ x: 0, y: 0 }, { x: -90000, y: -90000 }], zoom);
    close(right.camera.x, WORLD.width - VIEWPORT.width / zoom, `borde derecho a zoom ${zoom}`);
    close(right.camera.y, WORLD.height - VIEWPORT.height / zoom, `borde inferior a zoom ${zoom}`);

    const left = drag([{ x: 0, y: 0 }, { x: 90000, y: 90000 }], zoom);
    close(left.camera.x, 0, `borde izquierdo a zoom ${zoom}`);
    close(left.camera.y, 0, `borde superior a zoom ${zoom}`);
  }
});

test('a press without travel still selects the marker, and a real drag does not', () => {
  const still = createPanSession();
  assert.equal(
    panPress(still, { pointerId: 4, point: { x: 50, y: 50 }, origin: MARKER, markerId: 'carrizalillo' }),
    true,
  );
  // Jitter below the threshold is still a press, not a drag.
  const jitter = panTravel(still, { pointerId: 4, point: { x: 50 + DRAG_THRESHOLD - 1, y: 50 } }, cameraAt(2), CONTEXT);
  assert.ok(jitter, 'un temblor por debajo del umbral no cancela la pulsación');
  assert.equal(still.moved, false, 'por debajo del umbral sigue siendo una pulsación');
  const tap = panRelease(still, { pointerId: 4, kind: 'up' });
  assert.equal(tap.selected, 'carrizalillo', 'soltar sin recorrido selecciona el marcador');
  assert.equal(tap.remaining, 0);
  assert.equal(consumeMoved(still), true, 'el clic posterior no vuelve a seleccionar');

  const travelled = drag([{ x: 50, y: 50 }, { x: 120, y: 50 }], 2, MARKER, 'carrizalillo');
  const release = panRelease(travelled.session, { pointerId: 9, kind: 'up' });
  assert.equal(release.selected, null, 'un arrastre de verdad no abre la ficha');
  assert.equal(consumeMoved(travelled.session), true, 'el clic posterior se descarta');
  assert.equal(consumeMoved(travelled.session), false, 'el clic descartado se consume una sola vez');
});

test('cancelling a press never selects a marker', () => {
  const session = createPanSession();
  panPress(session, { pointerId: 5, point: { x: 20, y: 20 }, origin: MARKER, markerId: 'punta' });
  const cancelled = panRelease(session, { pointerId: 5, kind: 'cancel' });
  assert.equal(cancelled.released, true);
  assert.equal(cancelled.selected, null, 'un pointercancel no selecciona');
  assert.equal(panPointerCount(session), 0);
});

test('a second finger pinches and drags the world in the same motion', () => {
  const session = createPanSession();
  let camera = cameraAt(2);
  panPress(session, { pointerId: 1, point: { x: 150, y: 300 }, origin: SAND });
  panPress(session, { pointerId: 2, point: { x: 250, y: 300 }, origin: SAND });
  assert.equal(panPointerCount(session), 2);

  // Fingers 200 px apart at the midpoint, then 260 px apart and 30 px to the right.
  const apart = panTravel(session, { pointerId: 2, point: { x: 280, y: 300 } }, camera, CONTEXT);
  assert.ok(apart, 'el pellizco devuelve cámara');
  camera = apart;
  assert.ok(camera.zoom > 2, `separar los dedos acerca (${camera.zoom})`);

  const moved = panTravel(session, { pointerId: 1, point: { x: 180, y: 300 } }, camera, CONTEXT);
  assert.ok(moved, 'arrastrar el punto medio devuelve cámara');
  assert.ok(moved.x < camera.x, 'llevar los dedos a la derecha mueve la cámara a la izquierda');

  const release = panRelease(session, { pointerId: 1, kind: 'up' });
  assert.equal(release.remaining, 1, 'queda un dedo');
  assert.equal(release.selected, null, 'un pellizco nunca selecciona');
});

test('a release of an unregistered pointer changes nothing', () => {
  const session = createPanSession();
  const release = panRelease(session, { pointerId: 77, kind: 'up' });
  assert.equal(release.released, false);
  assert.equal(release.selected, null);
  assert.equal(release.remaining, 0);
});
