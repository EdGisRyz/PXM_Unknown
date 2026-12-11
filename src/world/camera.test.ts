/**
 * Camera contract tests. Pure math, run outside the browser:
 *   node --test src/world/camera.test.ts
 *
 * The camera maths is size-agnostic, so these use a fixed fixture frame
 * (3600x1744 LOD-0 pixels) and a 1440x836 viewport (a 1440x900 screen under the
 * header); the package's own size is read from the manifest where it matters.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  MAX_ZOOM,
  MIN_ZOOM,
  ZOOM_LADDER,
  clampCamera,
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

test('at rest every dpr snaps to the same CSS ladder and stays on whole world pixels', () => {
  const devicePixelRatios = [1, 1.25, 1.5, 2, 2.5, 3];
  const rawZooms = [0.2, 1, 1.05, 1.1, 1.4, 1.6, 1.9, 2.2, 2.7, 3, 7];

  // The fixed ladder, with both endpoints present on every device.
  assert.deepEqual(ZOOM_LADDER, [1, 1.5, 2, 2.5, 3], 'la escalera es fija en píxeles CSS');

  for (const dpr of devicePixelRatios) {
    for (const raw of rawZooms) {
      const zoom = snapZoom(raw, dpr);
      assert.ok(zoom >= MIN_ZOOM && zoom <= MAX_ZOOM, `zoom ${zoom} fuera de rango (dpr ${dpr})`);
      assert.ok(
        ZOOM_LADDER.some((step) => Math.abs(step - zoom) <= 1e-9),
        `dpr ${dpr}: el zoom ${zoom} no está en la escalera CSS`,
      );

      const snapped = snapCamera({ x: 1013.4, y: 861.7, zoom: raw }, world, viewport, dpr);
      close(snapped.zoom, zoom, `el snap de cámara conserva el zoom (dpr ${dpr})`);
      assert.ok(Number.isInteger(snapped.x), `x entera en reposo (dpr ${dpr}): ${snapped.x}`);
      assert.ok(Number.isInteger(snapped.y), `y entera en reposo (dpr ${dpr}): ${snapped.y}`);
      // Integral device placement is only possible when the ladder factor
      // itself is an integral number of device pixels per art pixel.
      if (isIntegral(zoom * dpr)) {
        assert.ok(isIntegral(snapped.x * zoom * dpr), `desplazamiento x en píxeles de dispositivo (dpr ${dpr})`);
        assert.ok(isIntegral(snapped.y * zoom * dpr), `desplazamiento y en píxeles de dispositivo (dpr ${dpr})`);
      }
      assert.ok(snapped.x >= 0 && snapped.x <= Math.floor(world.width - viewport.width / zoom));
      assert.ok(snapped.y >= 0 && snapped.y <= Math.floor(world.height - viewport.height / zoom));
    }
  }

  // The owner's regression: on a fractional dpr, zooming out from 1.6/2.4 must
  // reach exactly 1, not snap straight back to the narrowest device scale.
  close(snapZoom(1.1, 1.25), 1, 'dpr 1.25: 1,1 se asienta en 1');
  close(snapZoom(1.5, 1.5), 1.5, 'dpr 1.5: 1,5 es un reposo válido');
  close(snapZoom(2.9, 1.5), 3, 'dpr 1.5: 2,9 se asienta en 3');
});

test('repeated zoom-out reaches 1 and repeated zoom-in reaches 3 on every dpr', () => {
  const focal = { x: viewport.width / 3, y: viewport.height / 2 };
  const devicePixelRatios = [1, 1.25, 1.5, 2, 3];

  for (const dpr of devicePixelRatios) {
    let camera: Camera = { x: 900, y: 300, zoom: MAX_ZOOM };
    for (let step = 0; step < 24; step += 1) {
      camera = snapCamera(
        zoomAt(camera, focal, camera.zoom * 0.8, world, viewport),
        world,
        viewport,
        dpr,
      );
    }
    close(camera.zoom, MIN_ZOOM, `dpr ${dpr}: la rueda hacia fuera llega a 1`);

    camera = { x: 900, y: 300, zoom: MIN_ZOOM };
    for (let step = 0; step < 24; step += 1) {
      camera = snapCamera(
        zoomAt(camera, focal, camera.zoom * 1.3, world, viewport),
        world,
        viewport,
        dpr,
      );
    }
    close(camera.zoom, MAX_ZOOM, `dpr ${dpr}: la rueda hacia dentro llega a 3`);
  }
});

test('from any camera at any zoom, every corner of the world is reachable and in bounds', () => {
  const starts = [
    { x: 0, y: 0 },
    { x: 3599, y: 1743 },
    { x: 1800, y: 872 },
    { x: 0, y: 1743 },
  ];

  for (const zoom of ZOOM_LADDER) {
    const maxX = Math.max(0, world.width - viewport.width / zoom);
    const maxY = Math.max(0, world.height - viewport.height / zoom);
    for (const start of starts) {
      const base = clampCamera({ ...start, zoom }, world, viewport);

      const topLeft = panBy(base, { x: 1_000_000, y: 1_000_000 }, world, viewport);
      close(topLeft.x, 0, `zoom ${zoom}: esquina noroeste x`);
      close(topLeft.y, 0, `zoom ${zoom}: esquina noroeste y`);

      const bottomRight = panBy(base, { x: -1_000_000, y: -1_000_000 }, world, viewport);
      close(bottomRight.x, maxX, `zoom ${zoom}: esquina sureste x`);
      close(bottomRight.y, maxY, `zoom ${zoom}: esquina sureste y`);

      for (const camera of [topLeft, bottomRight]) {
        assert.ok(camera.x >= 0 && camera.x <= maxX, `zoom ${zoom}: cámara x fuera de límites`);
        assert.ok(camera.y >= 0 && camera.y <= maxY, `zoom ${zoom}: cámara y fuera de límites`);
        close(camera.zoom, zoom, `zoom ${zoom}: el arrastre no cambia el zoom`);
      }
    }
  }
});

test('the coast band stays reachable at every zoom and zoom-out never re-frames the view', () => {
  const coast = { minY: 1140, maxY: 1215 };

  for (const zoom of ZOOM_LADDER) {
    const visibleHeight = viewport.height / zoom;
    const maxY = Math.max(0, world.height - visibleHeight);

    // The clamp leaves a window in which the coast is visible: it can never
    // pin the camera on an inland-only range.
    const lowest = Math.min(coast.maxY, maxY);
    const highest = Math.max(0, coast.minY - visibleHeight);
    assert.ok(lowest >= highest, `zoom ${zoom}: clampAxis no deja ver la costa`);

    // Panning from the inland top-left corner down to the coast works.
    const inland = clampCamera({ x: 0, y: 0, zoom }, world, viewport);
    const targetY = Math.min(coast.maxY, maxY);
    const panned = panBy(inland, { x: 0, y: (inland.y - targetY) * zoom }, world, viewport);
    assert.ok(panned.y <= coast.maxY, `zoom ${zoom}: la cámara quedó por debajo de la costa`);
    assert.ok(
      panned.y + visibleHeight >= coast.minY,
      `zoom ${zoom}: panear a la costa no la deja en pantalla`,
    );

    // Zooming out must never re-frame the view by itself: what you are
    // looking at stays where it is. The inland point below keeps its centre.
    const midInland = clampCamera({ x: 1800, y: 400, zoom }, world, viewport);
    const inlandZoomOut = zoomAt(midInland, { x: viewport.width / 2, y: viewport.height / 2 }, midInland.zoom / 2, world, viewport);
    const before = screenToWorld(midInland, { x: viewport.width / 2, y: viewport.height / 2 });
    const after = screenToWorld(inlandZoomOut, { x: viewport.width / 2, y: viewport.height / 2 });
    close(after.x, before.x, `zoom ${zoom}: alejar movió el centro en x`);
    close(after.y, before.y, `zoom ${zoom}: alejar movió el centro en y`);
  }
});

test('keyboard zoom steps land on the same CSS ladder', () => {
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
