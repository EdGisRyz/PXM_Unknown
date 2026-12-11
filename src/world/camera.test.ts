/**
 * Camera contract tests. Pure math, run outside the browser:
 *   node --test src/world/camera.test.ts
 *
 * The world and viewport come from the baked package:
 * 3600x1744 LOD-0 pixels, 1440x836 map viewport (a 1440x900 screen under the
 * header).
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  MAX_ZOOM,
  MIN_ZOOM,
  clampZoom,
  panBy,
  screenToWorld,
  selectLod,
  snapCamera,
  snapZoom,
  visibleWorldRect,
  worldToScreen,
  zoomAt,
  zoomByDeviceSteps,
  type Camera,
  type Size,
} from './camera.ts';

const world: Size = { width: 3600, height: 1744 };
const viewport: Size = { width: 1440, height: 836 };
const camera: Camera = { x: 972, y: 787, zoom: 1 };

const close = (actual: number, expected: number, message: string, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} != ${expected}`);
};

const isIntegral = (value: number, tolerance = 1e-9) =>
  Math.abs(value - Math.round(value)) <= tolerance;

test('zoom clamps to the 1..3 range, NaN and Infinity included', () => {
  close(clampZoom(-4), MIN_ZOOM, 'zoom por debajo del mínimo');
  close(clampZoom(0), MIN_ZOOM, 'zoom 0');
  close(clampZoom(1), 1, 'zoom mínimo');
  close(clampZoom(2.25), 2.25, 'zoom intermedio');
  close(clampZoom(3), MAX_ZOOM, 'zoom máximo');
  close(clampZoom(7), MAX_ZOOM, 'zoom por encima del máximo');
  close(clampZoom(Number.NaN), MIN_ZOOM, 'zoom NaN');
  close(clampZoom(Number.POSITIVE_INFINITY), MAX_ZOOM, 'zoom infinito');
});

test('zoom keeps the point under the cursor fixed and never recentres', () => {
  const focal = { x: 300, y: 200 };
  const anchored = screenToWorld(camera, focal);

  for (const zoom of [1.5, 2, 2.4, 3]) {
    const next = zoomAt(camera, focal, zoom, world, viewport);
    const after = screenToWorld(next, focal);
    close(after.x, anchored.x, `punto anclado en x para zoom ${zoom}`, 1e-9);
    close(after.y, anchored.y, `punto anclado en y para zoom ${zoom}`, 1e-9);
    close(next.zoom, zoom, `zoom aplicado para ${zoom}`);
    // The camera must move: zooming around a non-centre cursor is not recentring.
    assert.notEqual(next.x, camera.x);
  }

  // Zooming on the viewport centre keeps the world point at the centre fixed too.
  const centre = { x: viewport.width / 2, y: viewport.height / 2 };
  const before = screenToWorld(camera, centre);
  const zoomed = zoomAt(camera, centre, 2.8, world, viewport);
  const after = screenToWorld(zoomed, centre);
  close(after.x, before.x, 'centro fijo en x');
  close(after.y, before.y, 'centro fijo en y');
});

test('pan clamps at the world bounds at every zoom', () => {
  const cases = [
    { zoom: 1, maxX: 3600 - 1440, maxY: 1744 - 836 },
    { zoom: 2, maxX: 3600 - 720, maxY: 1744 - 418 },
    { zoom: 3, maxX: 3600 - 480, maxY: 1744 - 836 / 3 },
  ];

  for (const { zoom, maxX, maxY } of cases) {
    const start: Camera = { x: 100, y: 100, zoom };
    const topLeft = panBy(start, { x: 100_000, y: 100_000 }, world, viewport);
    close(topLeft.x, 0, `x mínima con zoom ${zoom}`);
    close(topLeft.y, 0, `y mínima con zoom ${zoom}`);

    const bottomRight = panBy(start, { x: -100_000, y: -100_000 }, world, viewport);
    close(bottomRight.x, maxX, `x máxima con zoom ${zoom}`);
    close(bottomRight.y, maxY, `y máxima con zoom ${zoom}`);

    // Gestures stay continuous: a small drag is not snapped mid-gesture.
    const dragged = panBy(start, { x: 13.5, y: -7.25 }, world, viewport);
    close(dragged.x, 100 - 13.5 / zoom, `arrastre continuo x con zoom ${zoom}`);
    close(dragged.y, 100 + 7.25 / zoom, `arrastre continuo y con zoom ${zoom}`);
  }
});

test('at rest the device-pixel scaling stays integral', () => {
  const devicePixelRatios = [1, 1.25, 1.5, 2, 2.5, 3];
  const rawZooms = [0.2, 1, 1.05, 1.4, 1.9, 2.2, 2.7, 3, 7];

  for (const dpr of devicePixelRatios) {
    for (const raw of rawZooms) {
      const zoom = snapZoom(raw, dpr);
      assert.ok(zoom >= MIN_ZOOM && zoom <= MAX_ZOOM, `zoom ${zoom} fuera de rango (dpr ${dpr})`);
      assert.ok(
        isIntegral(zoom * dpr),
        `dpr ${dpr}: el zoom ${zoom} da una escala de ${zoom * dpr} px de dispositivo por píxel de arte`,
      );

      const snapped = snapCamera({ x: 1013.4, y: 861.7, zoom: raw }, world, viewport, dpr);
      close(snapped.zoom, zoom, `el snap de cámara conserva el zoom (dpr ${dpr})`);
      assert.ok(Number.isInteger(snapped.x), `x entera en reposo (dpr ${dpr}): ${snapped.x}`);
      assert.ok(Number.isInteger(snapped.y), `y entera en reposo (dpr ${dpr}): ${snapped.y}`);
      assert.ok(isIntegral(snapped.x * zoom * dpr), `desplazamiento x en píxeles de dispositivo (dpr ${dpr})`);
      assert.ok(isIntegral(snapped.y * zoom * dpr), `desplazamiento y en píxeles de dispositivo (dpr ${dpr})`);
      assert.ok(snapped.x >= 0 && snapped.x <= Math.floor(world.width - viewport.width / zoom));
      assert.ok(snapped.y >= 0 && snapped.y <= Math.floor(world.height - viewport.height / zoom));
    }
  }

  // dpr 2 allows half steps; dpr 1 keeps whole ones.
  close(snapZoom(1.5, 2), 1.5, 'dpr 2 permite medios pasos');
  close(snapZoom(1.5, 1), 2, 'dpr 1 redondea al paso entero');
  close(snapZoom(1.0, 1.5), 4 / 3, 'dpr 1.5 usa la escala de dispositivo más pequeña');
});

test('keyboard zoom steps land on the same integral scale', () => {
  const centre = { x: viewport.width / 2, y: viewport.height / 2 };
  const base: Camera = { x: 972, y: 787, zoom: 1 };

  close(zoomByDeviceSteps(base, 1, 1, centre, world, viewport).zoom, 2, 'dpr 1: 1 → 2');
  close(zoomByDeviceSteps(base, 2, 1, centre, world, viewport).zoom, 3, 'dpr 1: 1 → 3');
  close(zoomByDeviceSteps(base, 9, 1, centre, world, viewport).zoom, MAX_ZOOM, 'el zoom satura en 3');
  close(zoomByDeviceSteps(base, -1, 1, centre, world, viewport).zoom, MIN_ZOOM, 'el zoom satura en 1');
  close(zoomByDeviceSteps(base, 1, 2, centre, world, viewport).zoom, 1.5, 'dpr 2: 1 → 1.5');
  close(zoomByDeviceSteps({ ...base, zoom: 3 }, 1, 1, centre, world, viewport).zoom, 3, 'sin salir de 3');
});

test('the LOD follows the display scale (generic, exercised past zoom 1)', () => {
  const levels = [
    { name: 'lod0', scale: 1 },
    { name: 'lod1', scale: 2 },
    { name: 'lod2', scale: 4 },
  ];

  assert.equal(selectLod(levels, 1).name, 'lod0', '1:1 usa el LOD nativo');
  assert.equal(selectLod(levels, 2).name, 'lod0', 'ampliar nunca baja de resolución');
  assert.equal(selectLod(levels, 3).name, 'lod0', 'máximo zoom usa el LOD nativo');
  assert.equal(selectLod(levels, 0.5).name, 'lod1', '1/2 usa lod1');
  assert.equal(selectLod(levels, 0.25).name, 'lod2', '1/4 usa lod2');
  assert.equal(selectLod(levels, 0.1).name, 'lod2', 'más pequeño que 1/4 usa lod2');
});

test('world and screen transforms are inverse and match the visible rect', () => {
  const screen = worldToScreen(camera, { x: 1272, y: 987 });
  close(screen.x, 300, 'proyección x');
  close(screen.y, 200, 'proyección y');

  const back = screenToWorld(camera, screen);
  close(back.x, 1272, 'inversa x');
  close(back.y, 987, 'inversa y');

  const rect = visibleWorldRect(camera, viewport);
  close(rect.width, 1440, 'ancho visible a 1:1');
  close(rect.height, 836, 'alto visible a 1:1');
});
