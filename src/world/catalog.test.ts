/**
 * Owner catalogue contract tests. Reads the package the app ships and asserts
 * the owner's definitive list exactly:
 *   node --test src/world/catalog.test.ts
 *
 * The eleven names, kinds, type labels, descriptions, cautions, access notes
 * and links are editorial facts.
 * All eleven points are inside the drawn world now (the world grew west over
 * the bay), so every one must be the georef projection of the surveyed
 * coordinate within a pixel, and none is a cross-zone entry.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  DRAWN_COAST_LENGTH_M,
  DRAWN_COAST_START_M,
  createAlongshoreAxis,
} from './alongshore.ts';
import type { Size } from './camera.ts';
import {
  OWNER_LOCATIONS,
  buildCatalogue,
  projectLatLon,
  railDestinations,
} from './catalog.ts';
import { MARKER_RADIUS, labelRect, layoutLabels } from './labels.ts';
import { parseWorldManifest } from './worldPackage.ts';

const manifest = parseWorldManifest(
  JSON.parse(
    readFileSync(
      new URL('../../design/zicatela-world/.build/world/manifest.json', import.meta.url),
      'utf8',
    ),
  ),
);
assert.ok(manifest.georef, 'el manifiesto debe publicar georef.pixel_from_latlon');
const georef = manifest.georef;
const world: Size = { width: manifest.world.width, height: manifest.world.height };
const catalogue = buildCatalogue(georef, world);

interface Expected {
  id: string;
  name: string;
  kind: 'destino' | 'hito';
  typeLabel: string;
  description: string;
  caution?: string;
  access?: string;
  link: string;
  lat: number;
  lon: number;
  x: number;
  y: number;
  inside: boolean;
}

const expected: Expected[] = [
  {
    id: 'bahia-poetas',
    name: 'Bahía de los Poetas',
    kind: 'destino',
    typeLabel: 'Bahía',
    description: 'Una bahía pequeña a la derecha de Carrizalillo.',
    access: 'Se baja por las escaleras y se sube cerca del pozo de agua.',
    caution: 'Cuida la subida.',
    link: 'https://maps.app.goo.gl/uhq3WcNR6Q2HnwV17',
    lat: 15.8598785,
    lon: -97.0795358,
    x: 338.9,
    y: 1584.2,
    inside: true,
  },
  {
    id: 'playa-carrizalillo',
    name: 'Playa Carrizalillo',
    kind: 'destino',
    typeLabel: 'Playa',
    description: 'Una playa tranquila. Ideal para practicar surf o para ver el atardecer.',
    access: 'Se baja por las escaleras de siempre.',
    link: 'https://maps.app.goo.gl/3MRCiTw55n1vDJXK7',
    lat: 15.8597512,
    lon: -97.0786841,
    x: 385.0,
    y: 1567.8,
    inside: true,
  },
  {
    id: 'puerto-piedra',
    name: 'Puerto Piedra',
    kind: 'hito',
    typeLabel: 'Fotografía',
    description: 'Una bahía rocosa. Alrededor hay un pasaje entre piedras, junto a donde las olas rompen.',
    caution: 'Ve con precaución: el oleaje revienta contra las rocas.',
    link: 'https://maps.app.goo.gl/eRzSUJNGn8uvj8CL6',
    lat: 15.8586562,
    lon: -97.0658331,
    x: 1009.0,
    y: 1313.5,
    inside: true,
  },
  {
    id: 'mirador-romance-verano',
    name: 'Mirador Romance de Verano',
    kind: 'destino',
    typeLabel: 'Mirador',
    description:
      'El atardecer se fotografía desde aquí. No está dentro de un hotel, aunque enfrente, al otro lado de la calle, los hay.',
    access: 'Se sube por unas escaleras pequeñas.',
    link: 'https://maps.app.goo.gl/2o6LM9Dubq7nLXiu9',
    lat: 15.8577821,
    lon: -97.0595386,
    x: 1344.0,
    y: 1191.8,
    inside: true,
  },
  {
    id: 'las-manos',
    name: 'Las Manos',
    kind: 'destino',
    typeLabel: 'Fotografía',
    description: 'Tiene historia, aunque no lo parezca.',
    caution:
      'Aquí empieza Zicatela y la marea no perdona: hay bandera roja y gente haciendo body surf. Ten cuidado aunque solo vayas a mojarte los pies.',
    link: 'https://maps.app.goo.gl/PEZjydu28Ew8YaiD9',
    lat: 15.8572767,
    lon: -97.059553,
    x: 1387.3,
    y: 1196.3,
    inside: true,
  },
  {
    id: 'columpio-zicatela',
    name: 'Columpio de Zicatela',
    kind: 'destino',
    typeLabel: 'Fotografía',
    description:
      'Un columpio de madera clavado en la arena, con el mar detrás. Conviene llegar pasadas las cuatro: se evita el sol del mediodía y el atardecer se disfruta ahí mismo.',
    link: 'https://maps.app.goo.gl/PxWPLWW5ttrDw8fy9',
    lat: 15.8533717,
    lon: -97.0559887,
    x: 1873.1,
    y: 1155.7,
    inside: true,
  },
  {
    id: 'heladeria',
    name: 'Heladería',
    kind: 'hito',
    typeLabel: 'Comida',
    description: 'Comida y helados naturales.',
    access:
      'Está arriba de la tienda. Desde el estacionamiento se ve la entrada: sube las escaleras y ahí está.',
    link: 'https://maps.app.goo.gl/1nnxxkWjPddVKXQ49',
    lat: 15.8525319,
    lon: -97.055129,
    x: 1981.5,
    y: 1145.0,
    inside: true,
  },
  {
    id: 'letras-zicatela',
    name: 'Letras de Zicatela',
    kind: 'hito',
    typeLabel: 'Fotografía',
    description: 'Las letras, para fotografiar. Al lado hay una estatua.',
    link: 'https://maps.app.goo.gl/6dVac89WUMj1GUVg8',
    lat: 15.8511685,
    lon: -97.0547257,
    x: 2116.5,
    y: 1148.1,
    inside: true,
  },
  {
    id: 'piedra-iguana',
    name: 'Piedra de la Iguana',
    kind: 'destino',
    typeLabel: 'Bar',
    description:
      'De noche, antro. Suelen pinchar house, techno, disco, acid e indie dance, con DJs invitados nacionales e internacionales.',
    link: 'https://maps.app.goo.gl/ngjBUzyPJyn2Wn1g7',
    lat: 15.8499732,
    lon: -97.0538616,
    x: 2255.8,
    y: 1140.3,
    inside: true,
  },
  {
    id: 'cactus-beach-club',
    name: 'Cactus Beach Club',
    kind: 'destino',
    typeLabel: 'Restaurante',
    description:
      'Restaurante a mediodía. De noche, bar y antro, con música parecida a la de Piedra de la Iguana.',
    caution: 'Revisa la programación en redes.',
    link: 'https://maps.app.goo.gl/f8bx7vi2Qhfp8KvR6',
    lat: 15.8494209,
    lon: -97.053849,
    x: 2304.3,
    y: 1144.6,
    inside: true,
  },
  {
    id: 'arco-piedra',
    name: 'Arco de Piedra',
    kind: 'destino',
    typeLabel: 'Fotografía',
    description: 'Se sube por las piedras y se camina por los senderos que han abierto los que pasan.',
    caution: 'Mejor con marea baja: hay un camino más rápido y otro que rodea la zona.',
    link: 'https://maps.app.goo.gl/1M4bdoDsj2VAPFhS9',
    lat: 15.8283929,
    lon: -97.0487457,
    x: 4340.7,
    y: 1214.6,
    inside: true,
  },
];

const close = (actual: number, wanted: number, message: string, tolerance = 1) => {
  assert.ok(Math.abs(actual - wanted) <= tolerance, `${message}: ${actual} != ${wanted}`);
};

test('the catalogue is the owner\'s eleven entries with exact names, kinds and links', () => {
  assert.equal(OWNER_LOCATIONS.length, 11, 'la lista del dueño tiene once entradas');
  assert.equal(catalogue.destinations.length + catalogue.crossZone.length, 11);

  const all = new Map(
    [...catalogue.destinations, ...catalogue.crossZone].map((entry) => [entry.id, entry]),
  );
  assert.deepEqual(
    OWNER_LOCATIONS.map((entry) => entry.name),
    expected.map((entry) => entry.name),
    'los nombres y el orden son los del dueño',
  );

  for (const wanted of expected) {
    const entry = all.get(wanted.id);
    assert.ok(entry, `falta ${wanted.id}`);
    assert.equal(entry.name, wanted.name, `${wanted.id}: nombre exacto`);
    assert.equal(entry.kind, wanted.kind, `${wanted.id}: tipo exacto`);
    assert.equal(entry.link, wanted.link, `${wanted.id}: enlace exacto del dueño`);
    assert.equal(entry.typeLabel, wanted.typeLabel, `${wanted.id}: etiqueta de tipo exacta`);
    assert.equal(entry.description, wanted.description, `${wanted.id}: descripción exacta`);
    assert.equal(entry.caution, wanted.caution, `${wanted.id}: aviso exacto`);
    assert.equal(entry.access, wanted.access, `${wanted.id}: acceso exacto`);
  }
});

test('the eleven map points are the georef projection of the surveyed coordinates', () => {
  assert.equal(
    catalogue.destinations.length,
    manifest.anchors.points.length,
    'cada ancla del manifiesto es un destino dibujado',
  );
  assert.equal(manifest.anchors.points.length, 11, 'el manifiesto trae las once anclas');
  assert.equal(catalogue.destinations.length, 11, 'once entradas caen dentro del mundo dibujado');
  assert.equal(catalogue.crossZone.length, 0, 'ninguna entrada queda fuera del mundo');

  for (const wanted of expected) {
    const destination = catalogue.destinations.find((entry) => entry.id === wanted.id);
    assert.ok(destination, `falta el destino ${wanted.id}`);
    close(destination.point.x, wanted.x, `${wanted.id}: x proyectada`);
    close(destination.point.y, wanted.y, `${wanted.id}: y proyectada`);
    assert.equal(destination.lat, wanted.lat, `${wanted.id}: latitud levantada`);
    assert.equal(destination.lon, wanted.lon, `${wanted.id}: longitud levantada`);

    // The same projection is the one published by the manifest affine.
    const direct = projectLatLon(georef, wanted.lat, wanted.lon);
    close(destination.point.x, direct.x, `${wanted.id}: el catálogo no reescribe la proyección`, 1e-9);
    close(destination.point.y, direct.y, `${wanted.id}: el catálogo no reescribe la proyección`, 1e-9);

    assert.ok(
      destination.point.x >= 0 && destination.point.x <= world.width,
      `${wanted.id}: x dentro del mundo`,
    );
    assert.ok(
      destination.point.y >= 0 && destination.point.y <= world.height,
      `${wanted.id}: y dentro del mundo`,
    );
    assert.equal(destination.verification.status, 'verificada', `${wanted.id}: el dueño confirmó la ficha`);
    assert.match(destination.positionNote, /proyectada/i, `${wanted.id}: dice que es una proyección`);
  }
});

test('the bay places are drawn markers now, with no cross-zone entries left', () => {
  const outside = expected.filter((entry) => !entry.inside);
  assert.deepEqual(
    outside.map((entry) => entry.id),
    [],
    'ninguna entrada queda fuera del mundo: la bahía ya se dibuja',
  );
  assert.deepEqual(
    catalogue.crossZone.map((entry) => entry.id),
    [],
    'sin entradas de otra zona: se proyectan todas dentro del mundo',
  );

  const mapIds = new Set(catalogue.destinations.map((entry) => entry.id));
  for (const id of ['bahia-poetas', 'playa-carrizalillo']) {
    const wanted = expected.find((entry) => entry.id === id);
    assert.ok(wanted, `falta ${id} en la tabla`);
    const destination = catalogue.destinations.find((entry) => entry.id === id);
    assert.ok(destination, `${id}: debe ser un destino dibujado, no una entrada de otra zona`);
    assert.equal(destination.zone, 'bahia', `${id}: marcada como zona de bahía`);
    assert.equal(mapIds.has(id), true, `${id}: se dibuja como marcador`);
    close(destination.point.x, wanted.x, `${id}: x proyectada`);
    close(destination.point.y, wanted.y, `${id}: y proyectada`);
    assert.ok(
      destination.point.x > 0 && destination.point.x < world.width,
      `${id}: se dibuja dentro del mundo, no al oeste de él`,
    );
  }
});

test('every destino has a rail stop and no hito is numbered as one', () => {
  const numbered = railDestinations(catalogue.destinations);
  // The rail axis is built from destinos only, so a hito can never become a
  // numbered stop even though it still has a marker and a card on the map.
  const axis = createAlongshoreAxis(
    numbered.map((destination) => ({
      id: destination.id,
      sM: destination.sM ?? 0,
      point: destination.point,
    })),
    DRAWN_COAST_START_M,
    DRAWN_COAST_LENGTH_M,
  );
  const stops = new Set(axis.stops.map((stop) => stop.id));

  assert.equal(
    numbered.length,
    catalogue.destinations.filter((entry) => entry.kind === 'destino').length,
    'una parada por cada destino',
  );
  assert.equal(numbered.length, 8, 'ocho destinos con parada');
  assert.equal(
    catalogue.destinations.filter((entry) => entry.kind === 'hito').length,
    3,
    'tres hitos sin parada',
  );
  assert.equal(axis.stops.length, 8, 'el riel dibuja ocho paradas, no once');

  for (const destination of catalogue.destinations) {
    assert.equal(
      stops.has(destination.id),
      destination.kind === 'destino',
      `${destination.id}: parada solo si es destino`,
    );
  }
  for (const stop of axis.stops) {
    assert.ok(stop.fraction >= 0 && stop.fraction <= 1, `${stop.id}: fracción fuera del riel`);
  }
});

test('hito cards stay compact while destino cards carry the full stop data', () => {
  for (const destination of catalogue.destinations) {
    if (destination.kind === 'hito') {
      assert.ok(destination.link.startsWith('https://maps.app.goo.gl/'), `${destination.id}: enlace verbatim`);
    } else {
      assert.match(
        destination.positionNote,
        /coordenada levantada/i,
        `${destination.id}: el destino explica de dónde sale su posición`,
      );
    }
  }
});

test('every card field does one job', () => {
  for (const destination of catalogue.destinations) {
    assert.ok(
      destination.typeLabel.trim().length > 0,
      `${destination.id}: toda ficha dice qué es el lugar`,
    );
    assert.ok(
      destination.typeLabel.split(/\s+/).length <= 2,
      `${destination.id}: la etiqueta de tipo son una o dos palabras`,
    );
    assert.ok(
      destination.description.trim().length > 0,
      `${destination.id}: toda ficha trae descripción`,
    );
    assert.ok(
      destination.positionNote.trim().length > 0,
      `${destination.id}: toda ficha trae nota técnica de posición`,
    );

    if (destination.caution) {
      assert.ok(
        !destination.description.toLowerCase().includes(destination.caution.toLowerCase()),
        `${destination.id}: el aviso no se repite dentro de la descripción`,
      );
      assert.ok(
        !/cuidado|cuidar|cuida la marea/i.test(destination.description),
        `${destination.id}: la descripción no carga el aviso`,
      );
    }
    if (destination.access) {
      assert.ok(
        !destination.description.toLowerCase().includes(destination.access.toLowerCase()),
        `${destination.id}: el acceso no se repite dentro de la descripción`,
      );
    }
  }
});

test('every Google Maps link is byte-identical to the owner\'s list', () => {
  const ownerLinks = [
    'https://maps.app.goo.gl/uhq3WcNR6Q2HnwV17',
    'https://maps.app.goo.gl/3MRCiTw55n1vDJXK7',
    'https://maps.app.goo.gl/eRzSUJNGn8uvj8CL6',
    'https://maps.app.goo.gl/2o6LM9Dubq7nLXiu9',
    'https://maps.app.goo.gl/PEZjydu28Ew8YaiD9',
    'https://maps.app.goo.gl/PxWPLWW5ttrDw8fy9',
    'https://maps.app.goo.gl/1nnxxkWjPddVKXQ49',
    'https://maps.app.goo.gl/6dVac89WUMj1GUVg8',
    'https://maps.app.goo.gl/ngjBUzyPJyn2Wn1g7',
    'https://maps.app.goo.gl/f8bx7vi2Qhfp8KvR6',
    'https://maps.app.goo.gl/1M4bdoDsj2VAPFhS9',
  ];
  assert.deepEqual(
    OWNER_LOCATIONS.map((entry) => entry.link),
    ownerLinks,
    'los enlaces del dueño no cambian ni un byte',
  );
  assert.deepEqual(
    catalogue.destinations.map((entry) => entry.link),
    ownerLinks,
    'el catálogo proyecta los mismos enlaces',
  );
  for (const destination of catalogue.destinations) {
    assert.equal(destination.link.includes(' '), false, `${destination.id}: enlace sin espacios`);
  }
});

test('Puerto Piedra stays visible, labelled and clickable on the west edge', () => {
  const viewport = { width: 1440, height: 836 };
  // The west edge of the world, the only place where Puerto Piedra can sit.
  const camera = { x: 0, y: 900, zoom: 1 };
  const placements = layoutLabels({
    camera,
    viewport,
    targets: catalogue.destinations.map((destination) => ({
      id: destination.id,
      name: destination.name,
      point: destination.point,
    })),
  });
  const puerto = placements.find((placement) => placement.id === 'puerto-piedra');
  assert.ok(puerto, 'Puerto Piedra debe tener marcador aunque esté en x=1');
  assert.equal(puerto.visible, true, 'el marcador se dibuja dentro del viewport');
  assert.ok(puerto.marker.x >= 0, 'el centro del marcador no se sale por la izquierda');
  assert.ok(puerto.marker.x + MARKER_RADIUS > 0, 'queda mitad del marcador dentro: se puede pulsar');
  assert.equal(puerto.showLabel, true, 'su nombre se dibuja');
  assert.equal(puerto.side, 'right', 'la etiqueta se abre hacia dentro, no se recorta');
  const rect = labelRect(puerto);
  assert.ok(rect.x >= 0 && rect.x + rect.width <= viewport.width, 'la etiqueta cabe en el borde oeste');
});
