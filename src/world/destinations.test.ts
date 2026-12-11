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

import { centralDestination, destinationsFromAnchors, googleMapsUrl } from './destinations.ts';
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
    assert.ok(destination.typeLabel.length > 0, `etiqueta de tipo vacía en ${destination.id}`);
    assert.ok(destination.description.length > 0, `descripción vacía en ${destination.id}`);
  }
});

test('the editorial layer marks the approximations "por verificar"', () => {
  const destinations = destinationsFromAnchors(anchors);
  const byId = new Map(destinations.map((destination) => [destination.id, destination]));

  const swing = byId.get('swing');
  assert.ok(swing);
  assert.equal(swing.verification.status, 'pendiente');
  assert.match(swing.positionNote, /por verificar/i);
  assert.equal(swing.typeLabel, 'Fotografía');

  const arch = byId.get('arch');
  assert.ok(arch);
  assert.equal(arch.verification.status, 'pendiente');
  assert.match(arch.positionNote, /Punta de Zicatela/);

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
  assert.equal(unknown.typeLabel, 'Destino');
  assert.equal(unknown.verification.status, 'pendiente');
  assert.match(unknown.positionNote, /por verificar/i);
  assert.equal(unknown.verification.source, 'sin ficha editorial');
});

test('the manifest shoreline travels with the destination and falls back to the marker', () => {
  const [withShore] = destinationsFromAnchors([
    {
      id: 'swing',
      name: 'Columpios Zicatela',
      lat: 15.85337,
      lon: -97.05599,
      s_m: 616.11,
      d_m: 44.313,
      x: 865.238,
      y: 1155.695,
      shore: { x: 865.238, y: 1192.918 },
    },
  ]);
  assert.ok(withShore);
  assert.deepEqual(withShore.shore, { x: 865.238, y: 1192.918 }, 'la orilla es la del manifiesto');
  assert.deepEqual(withShore.point, { x: 865.238, y: 1155.695 }, 'la ficha sigue anclada al marcador');

  // Packages baked before the shoreline field existed still work: the explorer
  // simply stands on the marker.
  const [withoutShore] = destinationsFromAnchors([
    { id: 'rock', name: 'Piedra de la Iguana', lat: 15.84997, lon: -97.05386, s_m: 1061.923, d_m: 53.682, x: 1248.192, y: 1140.274 },
  ]);
  assert.ok(withoutShore);
  assert.deepEqual(withoutShore.shore, withoutShore.point, 'sin orilla, de pie sobre el ancla');
});

test('the first camera frames the destination nearest the corridor centre', () => {
  const destinations = destinationsFromAnchors(anchors);
  const central = centralDestination(destinations);
  assert.ok(central);
  assert.equal(central.id, 'club', 'el centro del corredor no puede quedarse sin destinos');

  const mean = destinations.reduce(
    (accumulator, destination) => ({
      x: accumulator.x + destination.point.x / destinations.length,
      y: accumulator.y + destination.point.y / destinations.length,
    }),
    { x: 0, y: 0 },
  );
  for (const destination of destinations) {
    assert.ok(
      Math.hypot(central.point.x - mean.x, central.point.y - mean.y) <=
        Math.hypot(destination.point.x - mean.x, destination.point.y - mean.y) + 1e-9,
      `${destination.id} está más cerca del centro que ${central.id}`,
    );
  }

  assert.equal(centralDestination([]), null);
});
