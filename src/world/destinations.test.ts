/**
 * Destination layer contract tests:
 *   node --test src/world/destinations.test.ts
 *
 * The four destinations come from the baked manifest `anchors.points`; the
 * editorial fields (Spanish category, verification state) live in the app and
 * must never invent coordinates.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { destinationsFromAnchors, googleMapsUrl } from './destinations.ts';
import type { WorldPackageAnchor } from './types.ts';

const anchors: WorldPackageAnchor[] = [
  { id: 'swing', name: 'Columpios Zicatela', lat: 15.85337, lon: -97.05599, s_m: 616, d_m: 44.142, x: 865.144, y: 1155.84 },
  { id: 'rock', name: 'Piedra de la Iguana', lat: 15.84997, lon: -97.05386, s_m: 1052, d_m: 22.92, x: 1239.668, y: 1165.852 },
  { id: 'club', name: 'Cactus Beach Club', lat: 15.84942, lon: -97.05385, s_m: 1166, d_m: 118, x: 1337.594, y: 1087.604 },
  { id: 'arch', name: 'Arco de Piedra', lat: 15.8283929, lon: -97.0487457, s_m: 3480, d_m: -259.153, x: 3325.32, y: 1413.933 },
];

test('every manifest anchor becomes one keyboard-reachable destination, in order', () => {
  const destinations = destinationsFromAnchors(anchors);

  assert.equal(destinations.length, anchors.length);
  assert.deepEqual(
    destinations.map((destination) => destination.id),
    ['swing', 'rock', 'club', 'arch'],
  );
  for (const [index, destination] of destinations.entries()) {
    const anchor = anchors[index];
    assert.ok(anchor, `ancla ${index} ausente`);
    assert.equal(destination.name, anchor.name, 'el nombre no se reescribe');
    assert.deepEqual(destination.point, { x: anchor.x, y: anchor.y }, 'la posición es el ancla del manifiesto');
    assert.equal(destination.lat, anchor.lat, 'la latitud es el ancla del manifiesto');
    assert.equal(destination.lon, anchor.lon, 'la longitud es el ancla del manifiesto');
    assert.ok(destination.category.length > 0, `categoría vacía en ${destination.id}`);
    assert.ok(destination.categoryLabel.length > 0, `etiqueta de categoría vacía en ${destination.id}`);
  }
});

test('the editorial layer marks the approximations "por verificar"', () => {
  const destinations = destinationsFromAnchors(anchors);
  const byId = new Map(destinations.map((destination) => [destination.id, destination]));

  const swing = byId.get('swing');
  assert.ok(swing);
  assert.equal(swing.verification.status, 'pendiente');
  assert.match(swing.verification.note, /por verificar/i);
  assert.equal(swing.categoryLabel, 'Fotografía · Playa');

  const arch = byId.get('arch');
  assert.ok(arch);
  assert.equal(arch.verification.status, 'pendiente');
  assert.match(arch.verification.note, /Punta de Zicatela/);

  // Nothing in the catalog claims to be verified: the baked package is an
  // approximation for the Zicatela corridor and was never surveyed.
  for (const destination of destinations) {
    assert.equal(destination.verification.status, 'pendiente');
  }
});

test('Google Maps URLs use the stored latitude and longitude, never the inverse georef', () => {
  const [swing] = destinationsFromAnchors(anchors);
  assert.ok(swing);

  assert.equal(
    googleMapsUrl(swing),
    'https://www.google.com/maps/search/?api=1&query=15.853370%2C-97.055990',
    'la URL usa las coordenadas almacenadas con seis decimales',
  );

  // Moving the art anchor in the world must not change the real-world link.
  const moved = destinationsFromAnchors([
    { id: 'swing', name: 'Columpios Zicatela', lat: 15.85337, lon: -97.05599, s_m: 616, d_m: 44.142, x: 1, y: 2 },
  ]);
  assert.ok(moved[0]);
  assert.equal(googleMapsUrl(moved[0]), googleMapsUrl(swing));
});

test('an anchor without an editorial entry still renders with neutral copy', () => {
  const [unknown] = destinationsFromAnchors([
    { id: 'nuevo', name: 'Rincón sin catalogar', lat: 15.84, lon: -97.05, s_m: 0, d_m: 0, x: 10, y: 20 },
  ]);
  assert.ok(unknown);
  assert.equal(unknown.name, 'Rincón sin catalogar');
  assert.equal(unknown.categoryLabel, 'Destino');
  assert.equal(unknown.verification.status, 'pendiente');
  assert.match(unknown.verification.note, /por verificar/i);
  assert.equal(unknown.verification.source, 'sin ficha editorial');
});
