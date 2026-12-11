/**
 * Baked anchor contract tests. Reads the package the app ships:
 *   node --test src/world/anchors.test.ts
 *
 * The owner's report: "las posiciones no son las de verdad". The manifest used
 * to carry anchors nudged for looks (Cactus +58 m along-shore, Arco 200 m
 * offshore, Piedra de la Iguana 22 m). An anchor is now the manifest georef's
 * own projection of the surveyed latitude/longitude, so projecting it back
 * must land on that coordinate, not on an art offset.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { parseWorldManifest } from './worldPackage.ts';

interface Affine {
  a?: unknown;
  b?: unknown;
  c?: unknown;
  d?: unknown;
  e?: unknown;
  f?: unknown;
  det?: unknown;
}

interface RawManifest {
  georef: {
    pixel_from_latlon: Affine;
    latlon_from_pixel: Affine;
    validity?: string;
    validation_summary?: { max_m_on_drawn_beach?: number | null };
  };
  anchors: { points: Array<{ id: string; note?: string; d_m: number; x: number; y: number }> };
}

const raw = JSON.parse(
  readFileSync(
    new URL('../../design/zicatela-world/.build/world/manifest.json', import.meta.url),
    'utf8',
  ),
) as RawManifest;
const manifest = parseWorldManifest(raw);
const forward = raw.georef.pixel_from_latlon;
const inverse = raw.georef.latlon_from_pixel;

const number = (value: unknown, field: string): number => {
  assert.equal(typeof value, 'number', `${field} no es un número en el manifiesto`);
  return value as number;
};

const A = number(forward.a, 'pixel_from_latlon.a');
const B = number(forward.b, 'pixel_from_latlon.b');
const C = number(forward.c, 'pixel_from_latlon.c');
const D = number(forward.d, 'pixel_from_latlon.d');
const E = number(forward.e, 'pixel_from_latlon.e');
const F = number(forward.f, 'pixel_from_latlon.f');

// Local degrees -> metres scale used by the bake (`BOARD.mLat`/`mLon`); the
// manifest publishes pixels, not degrees, so the residual is converted here.
const METRES_PER_DEG_LAT = 110574;
const METRES_PER_DEG_LON = 107100;

test('every anchor is the georef projection of its own latitude and longitude', () => {
  const accuracy = raw.georef.validation_summary?.max_m_on_drawn_beach ?? 50;
  const report: string[] = [];

  for (const anchor of raw.anchors.points) {
    const stored = manifest.anchors.points.find((point) => point.id === anchor.id);
    assert.ok(stored, `el ancla ${anchor.id} no está en el manifiesto parseado`);

    // Forward: the published affine must reproduce the anchored pixel.
    const x = A * stored.lat + B * stored.lon + C;
    const y = D * stored.lat + E * stored.lon + F;
    assert.ok(
      Math.abs(x - stored.x) <= 2e-3,
      `${anchor.id}: x=${stored.x} no es la proyección del georreferenciado (${x.toFixed(3)})`,
    );
    assert.ok(
      Math.abs(y - stored.y) <= 2e-3,
      `${anchor.id}: y=${stored.y} no es la proyección del georreferenciado (${y.toFixed(3)})`,
    );

    // Back: projecting the anchor through the manifest's inverse georef must
    // return the surveyed coordinate, not an art offset.
    const det = number(inverse.det, 'latlon_from_pixel.det');
    const backLat = (E * (stored.x - C) - B * (stored.y - F)) / det;
    const backLon = (-D * (stored.x - C) + A * (stored.y - F)) / det;
    const residualM = Math.hypot(
      (stored.lat - backLat) * METRES_PER_DEG_LAT,
      (stored.lon - backLon) * METRES_PER_DEG_LON,
    );
    assert.ok(
      residualM <= accuracy,
      `${anchor.id}: el ancla vuelve a ${residualM.toFixed(2)} m de su coordenada real`,
    );
    // The affine round-trip is exact by construction; a nudged anchor shows up
    // here as tens of metres, which is exactly what this test is for.
    assert.ok(residualM < 1, `${anchor.id}: ida y vuelta de ${residualM.toFixed(3)} m`);

    report.push(
      `${anchor.id}: (${stored.x.toFixed(2)}, ${stored.y.toFixed(2)}) lat=${stored.lat.toFixed(7)} ` +
        `lon=${stored.lon.toFixed(7)} ida-vuelta=${residualM.toFixed(4)} m`,
    );
  }

  console.log(`anclas contra el georreferenciado del manifiesto:\n  ${report.join('\n  ')}`);
});

test('every anchor carries the drawn shoreline it stands on', () => {
  const world = manifest.world;
  const report: string[] = [];

  for (const point of manifest.anchors.points) {
    assert.ok(point.shore, `${point.id}: falta el punto de orilla (anchors.points[].shore)`);
    const shore = point.shore;
    assert.ok(Number.isFinite(shore.x) && Number.isFinite(shore.y), `${point.id}: orilla no numérica`);
    assert.ok(shore.x >= 0 && shore.x <= world.width, `${point.id}: orilla fuera del mundo en x`);
    assert.ok(shore.y >= 0 && shore.y <= world.height, `${point.id}: orilla fuera del mundo en y`);

    // `shore` is the waterline (d = 0) of the same along-shore position: its
    // distance to the anchor is the anchor's own recorded cross-shore offset.
    // The board scale is KX = 0.859 and KY = 0.84 pixels per metre.
    const metres = Math.hypot((shore.x - point.x) / 0.859, (shore.y - point.y) / 0.84);
    assert.ok(
      Math.abs(metres - Math.abs(point.d_m)) <= 0.5,
      `${point.id}: la orilla está a ${metres.toFixed(2)} m del ancla, d_m dice ${point.d_m} m`,
    );

    assert.ok(point.x >= 0 && point.x <= world.width, `${point.id}: ancla fuera del mundo en x`);
    assert.ok(point.y >= 0 && point.y <= world.height, `${point.id}: ancla fuera del mundo en y`);

    report.push(
      `${point.id}: ancla=(${point.x.toFixed(2)}, ${point.y.toFixed(2)}) ` +
        `orilla=(${shore.x.toFixed(2)}, ${shore.y.toFixed(2)}) d=${point.d_m} m`,
    );
  }

  console.log(`orillas dibujadas:\n  ${report.join('\n  ')}`);
});

test('the sea stack stays in the water and the manifest says why', () => {
  const point = manifest.anchors.points.find((anchor) => anchor.id === 'arco-piedra');
  assert.ok(point, 'el Arco de Piedra debe estar en el manifiesto');
  assert.ok(point.d_m < 0, `el Arco es un peñasco: debe quedar mar adentro, no en d=${point.d_m}`);
  assert.match(
    point.note ?? '',
    /peñasco|mar adentro|sea stack|offshore/i,
    'falta la nota que explica por qué el Arco sigue en el agua',
  );
});
