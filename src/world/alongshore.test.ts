/**
 * Along-shore axis contract tests. Pure math, no browser:
 *   node --test src/world/alongshore.test.ts
 *
 * The rail is the signature navigation element of the corridor board: it shows
 * the whole drawn coast, where the camera is on it, and every destination as a
 * stop. The axis is derived from the baked anchors (metres along the waterline
 * plus the world pixel of each anchor), never from a hardcoded pixel span, so
 * the rail keeps working when the destination list grows.
 *
 * The frame is not `[0, length)`: the drawn world starts at the bay, whose
 * anchors sit at negative metres, so the axis spans `[minM, minM + lengthM]`.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  cameraCentre,
  centreOn,
  createCamera,
  snapCamera,
  worldToScreen,
  type Size,
} from './camera.ts';
import {
  DRAWN_COAST_LENGTH_M,
  DRAWN_COAST_START_M,
  alongshoreFractionAtCamera,
  createAlongshoreAxis,
  type AlongshoreAnchor,
} from './alongshore.ts';
import { parseWorldManifest } from './worldPackage.ts';

const manifest = parseWorldManifest(
  JSON.parse(
    readFileSync(
      new URL('../../design/zicatela-world/.build/world/manifest.json', import.meta.url),
      'utf8',
    ),
  ),
);
const world: Size = { width: manifest.world.width, height: manifest.world.height };
const anchors: AlongshoreAnchor[] = manifest.anchors.points.map((point) => ({
  id: point.id,
  sM: point.s_m,
  point: { x: point.x, y: point.y },
}));
const axis = createAlongshoreAxis(anchors, DRAWN_COAST_START_M, DRAWN_COAST_LENGTH_M);

/** One art pixel at home scale, in metres along the waterline. */
const METRES_PER_ART_PX = (axis.stops[1]!.sM - axis.stops[0]!.sM) / (axis.stops[1]!.point.x - axis.stops[0]!.point.x);

const close = (actual: number, expected: number, message: string, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} != ${expected}`);
};

test('every destination is a stop, at its own along-shore metre and world point', () => {
  assert.equal(axis.minM, DRAWN_COAST_START_M, 'el eje arranca en la bahía, en metros negativos');
  assert.equal(
    axis.lengthM,
    DRAWN_COAST_LENGTH_M,
    'el eje mide la costa dibujada, de la bahía a la Punta',
  );
  assert.equal(axis.stops.length, anchors.length, 'el riel tiene una parada por destino');

  let previousS = -Infinity;
  let previousX = -Infinity;
  for (const stop of axis.stops) {
    const point = axis.pointAt(stop.sM);
    assert.ok(
      Math.hypot(point.x - stop.point.x, point.y - stop.point.y) < 1e-9,
      `${stop.id}: la parada no cae sobre su propio punto del mundo`,
    );
    close(
      stop.fraction,
      (stop.sM - DRAWN_COAST_START_M) / DRAWN_COAST_LENGTH_M,
      `${stop.id}: fracción del riel`,
    );
    assert.ok(stop.sM > previousS, `${stop.id}: las paradas no están ordenadas por metro`);
    assert.ok(stop.point.x > previousX, `${stop.id}: las paradas no avanzan hacia el sureste`);
    previousS = stop.sM;
    previousX = stop.point.x;
  }
});

test('a stop position maps to a camera that centres that destination', () => {
  const viewports: Size[] = [
    { width: 390, height: 700 },
    { width: 480, height: 640 },
  ];

  for (const viewport of viewports) {
    for (const zoom of [1, 2, 3]) {
      const start = createCamera(world, viewport, { x: 1000, y: 800 }, zoom, 1);
      for (const stop of axis.stops) {
        const target = axis.pointAt(stop.sM);        const centred = centreOn(start, target, world, viewport);

        // Before the at-rest snap the destination is exactly under the centre.
        const exact = worldToScreen(centred, stop.point);
        close(exact.x, viewport.width / 2, `${stop.id}@${zoom}x: centro x exacto`);
        close(exact.y, viewport.height / 2, `${stop.id}@${zoom}x: centro y exacto`);

        // At 1:1 the settle keeps it inside a pixel, which is the contract.
        const settled = snapCamera(centred, world, viewport, 1);
        const screen = worldToScreen(settled, stop.point);
        const tolerance = zoom === 1 ? 1 : zoom / 2 + 1e-9;
        assert.ok(
          Math.abs(screen.x - viewport.width / 2) <= tolerance,
          `${stop.id}@${zoom}x: la parada queda a ${Math.abs(screen.x - viewport.width / 2).toFixed(3)} px del centro en x`,
        );
        assert.ok(
          Math.abs(screen.y - viewport.height / 2) <= tolerance,
          `${stop.id}@${zoom}x: la parada queda a ${Math.abs(screen.y - viewport.height / 2).toFixed(3)} px del centro en y`,
        );
      }
    }
  }
});

test('the rail reads back the along-shore position of a camera', () => {
  const viewport: Size = { width: 390, height: 700 };

  for (const zoom of [1, 2, 3]) {
    const start = createCamera(world, viewport, { x: 1000, y: 800 }, zoom, 1);
    for (const stop of axis.stops) {
      const centred = centreOn(start, stop.point, world, viewport);
      close(
        alongshoreFractionAtCamera(axis, centred, viewport),
        stop.fraction,
        `${stop.id}@${zoom}x: el cursor del riel cae sobre su parada`,
      );

      // The camera the map settles on may move by half an art pixel; the cursor
      // is allowed the same slack along the beach.
      const settled = snapCamera(centred, world, viewport, 1);
      const metres =
        Math.abs(alongshoreFractionAtCamera(axis, settled, viewport) - stop.fraction) *
        axis.lengthM;
      assert.ok(
        metres <= METRES_PER_ART_PX,
        `${stop.id}@${zoom}x: el cursor se aleja ${metres.toFixed(2)} m de su parada`,
      );
    }
  }
});

test('the axis covers the whole drawn coast, from the bay to the Punta', () => {
  const northWest = axis.pointAt(axis.minM);
  const southEast = axis.pointAt(axis.minM + axis.lengthM);
  const first = axis.stops[0]!;
  const last = axis.stops[axis.stops.length - 1]!;
  const report = [
    `NO s=${axis.minM} (${northWest.x.toFixed(1)}, ${northWest.y.toFixed(1)})`,
    `SE s=${axis.minM + axis.lengthM} (${southEast.x.toFixed(1)}, ${southEast.y.toFixed(1)})`,
    `paradas ${first.sM.toFixed(0)}…${last.sM.toFixed(0)} m`,
  ];

  // The drawn coast starts at the bay, so the western-most stop is the west end
  // itself; only the Punta end is extrapolated past its last stop.
  close(northWest.x, first.point.x, 'el extremo noroeste es la primera parada');
  assert.ok(southEast.x > last.point.x, 'el extremo sureste está después de la última parada');
  assert.ok(northWest.x >= 0 && southEast.x <= world.width, 'el eje se queda dentro del mundo');
  close(axis.fractionAt(northWest), 0, 'el extremo noroeste marca 0');
  close(axis.fractionAt(southEast), 1, 'el extremo sureste marca 1');

  // Outside the axis the cursor pins to the ends instead of running away.
  close(axis.fractionAt({ x: -500, y: 900 }), 0, 'a la izquierda del eje');
  close(axis.fractionAt({ x: 9000, y: 900 }), 1, 'a la derecha del eje');

  console.log(`eje del corredor:\n  ${report.join('\n  ')}`);
});

test('the axis advances monotonically, so the rail never reverses', () => {
  const west = axis.minM;
  const east = axis.minM + axis.lengthM;
  let previous = axis.pointAt(west);
  for (let metres = west + 25; metres < east; metres += 25) {
    const point = axis.pointAt(metres);
    assert.ok(point.x > previous.x, `s=${metres.toFixed(0)}: el eje retrocede en x`);
    assert.ok(
      point.y >= 0 && point.y <= world.height,
      `s=${metres.toFixed(0)}: el eje sale del mundo en y`,
    );
    previous = point;
  }

  // The camera centre of a mid-axis camera lands in the middle of the rail.
  const viewport: Size = { width: 390, height: 700 };
  const camera = createCamera(world, viewport, axis.pointAt(west + axis.lengthM / 2), 1, 1);
  const centre = cameraCentre(camera, viewport);
  const fraction = axis.fractionAt(centre);
  assert.ok(Math.abs(fraction - 0.5) <= 0.01, `mitad del eje: fracción ${fraction.toFixed(3)}`);
});

test('the axis spans [minM, minM + lengthM], so negative metres stay on it', () => {
  // A bay anchor belongs at negative metres: clamping it to 0 would collapse
  // the two western stops onto the first one and break their cameras.
  const bayAxis = createAlongshoreAxis(
    [
      { id: 'bahia', sM: -1000, point: { x: 100, y: 1000 } },
      { id: 'puerto', sM: -400, point: { x: 700, y: 1200 } },
      { id: 'playa', sM: 0, point: { x: 1100, y: 1150 } },
    ],
    -1000,
    3000,
  );

  assert.equal(bayAxis.minM, -1000, 'el eje arranca donde el llama el que lo construye');
  assert.equal(bayAxis.lengthM, 3000);
  assert.deepEqual(bayAxis.stops.map((stop) => stop.id), ['bahia', 'puerto', 'playa']);
  close(bayAxis.stops[1]!.fraction, 0.2, 'la fracción se mide desde minM, no desde 0');
  close(bayAxis.stops[2]!.fraction, 1 / 3, 'la tercera parada se mide desde minM');

  // Exact at every stop, including the negative one.
  assert.deepEqual(bayAxis.pointAt(-400), { x: 700, y: 1200 });
  close(bayAxis.sAt({ x: 700, y: 1200 }), -400, 'sAt devuelve el metro absoluto, no un 0..length');
  close(bayAxis.fractionAt({ x: 700, y: 1200 }), 0.2, 'fracción de un metro negativo');
  close(bayAxis.fractionAt({ x: 100, y: 1000 }), 0, 'el extremo oeste marca 0');

  // The extrapolated ends are relative to minM too, and clamp outside it.
  close(bayAxis.fractionAt(bayAxis.pointAt(-1000)), 0, 'el extremo oeste marca 0');
  close(bayAxis.fractionAt(bayAxis.pointAt(2000)), 1, 'el extremo este marca 1');
  assert.deepEqual(bayAxis.pointAt(-5000), { x: 100, y: 1000 }, 'por debajo de minM se recorta');
  assert.deepEqual(
    bayAxis.pointAt(9000),
    bayAxis.pointAt(-1000 + 3000),
    'por encima del final se recorta',
  );

  // The km readout is `fraction * lengthM`, measured from minM: this axis is
  // 3 km long and the puerto stop sits 600 m east of its western end.
  close(bayAxis.stops[1]!.fraction * bayAxis.lengthM, 600, 'la parada de puerto está a 600 m');
  close(bayAxis.pointAtFraction(0.5).x, bayAxis.pointAt(500).x, 'pointAtFraction es relativa a minM');
});

test('one anchor is still a valid axis, an empty list is not', () => {
  // A world with a single destination collapses the axis onto that point: the
  // rail must still work (finite ends, a finite fraction), never divide by zero.
  const single = createAlongshoreAxis([{ id: 'solo', sM: 1000, point: { x: 1200, y: 1150 } }]);
  assert.equal(single.stops.length, 1);
  assert.equal(single.minM, 0, 'sin minM el eje arranca en 0, como el corredor de antes');
  assert.equal(single.lengthM, DRAWN_COAST_LENGTH_M, 'sin longitud, la de la costa dibujada');
  close(single.pointAt(single.minM).x, 1200, 'un solo ancla define el extremo noroeste');
  close(
    single.pointAt(single.minM + single.lengthM).x,
    1200,
    'un solo ancla define el extremo sureste',
  );
  close(single.pointAt(1000).y, 1150, 'su propio punto sigue estando en el eje');
  const fraction = single.fractionAt({ x: 1200, y: 0 });
  assert.ok(
    Number.isFinite(fraction) && fraction >= 0 && fraction <= 1,
    `la fracción de un eje degenerado es ${fraction}`,
  );

  assert.throws(
    () => createAlongshoreAxis([]),
    /al menos un ancla/,
    'sin anclas no hay eje',
  );
});
