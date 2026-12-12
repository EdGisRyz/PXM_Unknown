/**
 * The owner's definitive location list for the Zicatela corridor.
 *
 * Names, categories, cautions and links are reproduced verbatim from the
 * owner's table; they are editorial facts and must not be rewritten. World
 * pixels are never typed here: each surveyed coordinate is projected through
 * the baked package's `georef.pixel_from_latlon` affine, so the map marker is
 * the projection of a real coordinate (with the corridor georef's documented
 * tens-of-metres margin), not a hand-placed art offset.
 *
 * The world now draws the bay west of the old corridor origin, so every one of
 * the eleven entries projects inside the drawn world and is a map destination.
 * The `crossZone` split is kept for packages that do not cover a place yet: an
 * entry that projected outside the world rect would land there, never clamped
 * onto an edge.
 */
import type { Point, Size } from './camera.ts';
import type { Destination, DestinationKind, DestinationZone } from './destinations.ts';
import type { WorldPackageGeoref } from './types.ts';

export interface OwnerLocation {
  id: string;
  /** Exact owner name. */
  name: string;
  kind: DestinationKind;
  /** What the place is, one or two words: playa, mirador, bar, fotografía. */
  typeLabel: string;
  /** The card body: the owner's facts as prose, no caution and no route. */
  description: string;
  /** Short warning split out of the owner's parenthetical, as an instruction. */
  caution?: string;
  /** How you get there, when the owner said it. */
  access?: string;
  /** Exact Google Maps URL from the owner's table. */
  link: string;
  lat: number;
  lon: number;
  zone: DestinationZone;
}

/**
 * The eleven final entries, in the owner's order, each fact in the field that
 * owns it: the type says what the place is, the description carries the prose,
 * the caution and the access note are split out of the owner's parentheticals,
 * and the position note stays technical. The facts are the owner's; only the
 * prose is rewritten.
 */
export const OWNER_LOCATIONS: readonly OwnerLocation[] = Object.freeze([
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
    zone: 'bahia',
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
    zone: 'bahia',
  },
  {
    id: 'puerto-piedra',
    name: 'Puerto Piedra',
    kind: 'hito',
    typeLabel: 'Fotografía',
    description:
      'Una bahía rocosa. Alrededor hay un pasaje entre piedras, junto a donde las olas rompen.',
    caution: 'Ve con precaución: el oleaje revienta contra las rocas.',
    link: 'https://maps.app.goo.gl/eRzSUJNGn8uvj8CL6',
    lat: 15.8586562,
    lon: -97.0658331,
    zone: 'corredor',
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
    zone: 'corredor',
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
    zone: 'corredor',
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
    zone: 'corredor',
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
    zone: 'corredor',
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
    zone: 'corredor',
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
    zone: 'corredor',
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
    zone: 'corredor',
  },
  {
    id: 'arco-piedra',
    name: 'Arco de Piedra',
    kind: 'destino',
    typeLabel: 'Fotografía',
    description:
      'Se sube por las piedras y se camina por los senderos que han abierto los que pasan.',
    caution: 'Mejor con marea baja: hay un camino más rápido y otro que rodea la zona.',
    link: 'https://maps.app.goo.gl/1M4bdoDsj2VAPFhS9',
    lat: 15.8283929,
    lon: -97.0487457,
    zone: 'corredor',
  },
]);

/** Stable filter tokens; the prose lives in `description`, never here. */
const CATEGORY_TOKENS: Readonly<Record<string, readonly string[]>> = {
  'bahia-poetas': ['bahia', 'destino'],
  'playa-carrizalillo': ['playa', 'surf', 'destino'],
  'puerto-piedra': ['fotografia', 'hito'],
  'mirador-romance-verano': ['mirador', 'fotografia', 'destino'],
  'las-manos': ['fotografia', 'playa', 'destino'],
  'columpio-zicatela': ['fotografia', 'playa', 'destino'],
  heladeria: ['comida', 'helados', 'hito'],
  'letras-zicatela': ['fotografia', 'hito'],
  'piedra-iguana': ['vida-nocturna', 'musica-electronica', 'destino'],
  'cactus-beach-club': ['restaurante', 'vida-nocturna', 'musica-electronica', 'destino'],
  'arco-piedra': ['fotografia', 'naturaleza', 'destino'],
};

export interface CrossZoneLocation extends OwnerLocation {
  point: Point;
}

export interface Catalogue {
  /** The entries whose projected point lies inside the drawn world (all eleven today). */
  destinations: Destination[];
  /** Entries the drawn world does not cover (none today: the bay is painted). */
  crossZone: CrossZoneLocation[];
}

/** Surveyed lat/lon -> LOD-0 world pixels, through the manifest affine. */
export function projectLatLon(georef: WorldPackageGeoref, lat: number, lon: number): Point {
  const { a, b, c, d, e, f } = georef.pixel_from_latlon;
  return { x: a * lat + b * lon + c, y: d * lat + e * lon + f };
}

/** Whether a projected point can be drawn inside the drawn world rect. */
export function isInsideWorld(point: Point, world: Size): boolean {
  return point.x >= 0 && point.x <= world.width && point.y >= 0 && point.y <= world.height;
}

/**
 * Along-shore metres of a world point. The manifest's s_m and the affine share
 * one scale: 1.164144 m per LOD-0 pixel, measured from the `north` control
 * point of the manifest, which is `s = 0` (the north end of the open beach).
 * This is georef parity, not a rail pixel span; the axis itself interpolates
 * through the points it is given.
 */
export function alongshoreMetres(georef: WorldPackageGeoref, point: Point): number {
  const north = georef.control_points.find((control) => control.name === 'north');
  const originX = north?.x ?? 0;
  return (point.x - originX) * georef.nominal_pixel_size_m.x;
}

function toDestination(
  location: OwnerLocation,
  point: Point,
  georef: WorldPackageGeoref,
): Destination {
  const category = CATEGORY_TOKENS[location.id] ?? [location.kind];
  return {
    id: location.id,
    name: location.name,
    category,
    typeLabel: location.typeLabel,
    description: location.description,
    kind: location.kind,
    link: location.link,
    ...(location.caution ? { caution: location.caution } : {}),
    ...(location.access ? { access: location.access } : {}),
    zone: location.zone,
    point,
    shore: { x: point.x, y: point.y },
    lat: location.lat,
    lon: location.lon,
    sM: alongshoreMetres(georef, point),
    positionNote: 'Posición proyectada de la coordenada levantada; el mapa puede desviarse algunas decenas de metros.',
    verification: {
      status: 'verificada',
      source: 'coordenada levantada + lista definitiva del dueño',
    },
  };
}

/**
 * Project the owner's list into the two render surfaces: map destinations
 * (inside the drawn world) and cross-zone entries (outside it, never clamped).
 */
export function buildCatalogue(georef: WorldPackageGeoref, world: Size): Catalogue {
  const destinations: Destination[] = [];
  const crossZone: CrossZoneLocation[] = [];
  for (const location of OWNER_LOCATIONS) {
    const point = projectLatLon(georef, location.lat, location.lon);
    if (isInsideWorld(point, world)) {
      destinations.push(toDestination(location, point, georef));
    } else {
      crossZone.push({ ...location, point });
    }
  }
  return { destinations, crossZone };
}

/** Destinations that are numbered stops on the beach rail (hitos are not). */
export function railDestinations(destinations: readonly Destination[]): Destination[] {
  return destinations.filter((destination) => destination.kind === 'destino');
}
