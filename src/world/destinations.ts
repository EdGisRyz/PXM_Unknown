/**
 * Destinations shown on the illustrated map.
 *
 * Positions come from the baked package (`manifest.anchors.points`): world
 * pixels for the camera and the stored latitude/longitude for external links.
 * The editorial layer here only adds Spanish copy and verification state; it
 * never derives geographic data. The map package is an approximation (see its
 * georef validity note), so every destination is marked "por verificar" until a
 * human confirms it.
 */
import type { WorldPackageAnchor } from './types.ts';

export type VerificationStatus = 'pendiente' | 'verificada';

/** Destino: numbered stop on the beach rail. Hito: lighter landmark, no stop. */
export type DestinationKind = 'destino' | 'hito';

/** The corridor map covers Zicatela; the bay zone is a cross-zone entry. */
export type DestinationZone = 'corredor' | 'bahia';

export interface DestinationVerification {
  status: VerificationStatus;
  /** Where the editorial claim comes from. */
  source: string;
}

export interface Destination {
  id: string;
  name: string;
  /** Stable tokens for later category filters. */
  category: readonly string[];
  /** What the place is, one or two words, read at a glance. */
  typeLabel: string;
  /** The card body: the owner's facts as prose, never a caution or a route. */
  description: string;
  kind: DestinationKind;
  /** The owner's exact Google Maps URL, opened verbatim. */
  link: string;
  /** Short warning split out of the owner's parenthetical, as an instruction. */
  caution?: string;
  /** How you get there, when the owner said it. Its own practical line. */
  access?: string;
  zone: DestinationZone;
  /** Metres along the waterline, when the catalogue projected the anchor. */
  sM?: number;
  /** LOD-0 world pixels, the camera frame. */
  point: { x: number; y: number };
  /**
   * Drawn waterline at the destination's along-shore position: the world point
   * the 2D explorer stands on. Falls back to the marker itself in packages
   * that predate `anchors[].shore`.
   */
  shore: { x: number; y: number };
  /** Stored coordinates from the manifest anchor. */
  lat: number;
  lon: number;
  /** Technical footnote at the bottom of the card, outside the editorial voice. */
  positionNote: string;
  verification: DestinationVerification;
}

interface EditorialEntry {
  categories: readonly string[];
  typeLabel: string;
  description: string;
  /** Technical footnote: why the drawn position is an approximation. */
  positionNote: string;
  source: string;
}

const EDITORIAL: Readonly<Record<string, EditorialEntry>> = {
  swing: {
    categories: ['fotografia', 'playa'],
    typeLabel: 'Fotografía',
    description: 'Un columpio para fotografiar.',
    positionNote:
      'Por verificar: la ubicación exacta del columpio con el cartel de Zicatela está pendiente de confirmación; el paquete de mapa la aproxima a unas decenas de metros.',
    source: 'especificación de producto, DEST-001',
  },
  rock: {
    categories: ['naturaleza', 'fotografia'],
    typeLabel: 'Fotografía',
    description: 'Un lugar para fotografiar.',
    positionNote:
      'Por verificar: el georreferenciado del mapa es una aproximación de la playa dibujada; el margen de error es de decenas de metros.',
    source: 'nota de validez del georreferenciado',
  },
  club: {
    categories: ['vida-nocturna', 'musica-electronica', 'beach-club'],
    typeLabel: 'Restaurante',
    description: 'Restaurante de día y bar de noche.',
    positionNote:
      'Por verificar: la posición es aproximada y aún no hay cartelera ni horarios verificados que mostrar.',
    source: 'especificación de producto, DEST-002',
  },
  arch: {
    categories: ['naturaleza', 'fotografia'],
    typeLabel: 'Fotografía',
    description: 'Un arco de piedra para fotografiar.',
    positionNote:
      'Por verificar: cerca de la Punta de Zicatela el error del georreferenciado crece a cientos de metros, así que la posición es orientativa.',
    source: 'nota de validez del georreferenciado',
  },
};

const NEUTRAL_ENTRY: EditorialEntry = {
  categories: ['destino'],
  typeLabel: 'Destino',
  description: 'Un punto del mapa sin ficha editorial todavía.',
  positionNote:
    'Por verificar: este ancla todavía no tiene ficha editorial, así que su ubicación es aproximada.',
  source: 'sin ficha editorial',
};

/** Build the map's destination list from the manifest anchors, order preserved. */
export function destinationsFromAnchors(anchors: readonly WorldPackageAnchor[]): Destination[] {
  return anchors.map((anchor) => {
    const entry = EDITORIAL[anchor.id] ?? NEUTRAL_ENTRY;
    return {
      id: anchor.id,
      name: anchor.name,
      category: entry.categories,
      typeLabel: entry.typeLabel,
      description: entry.description,
      kind: 'destino',
      link: googleMapsUrl({ lat: anchor.lat, lon: anchor.lon }),
      zone: 'corredor',
      sM: anchor.s_m,
      point: { x: anchor.x, y: anchor.y },
      shore: anchor.shore ? { x: anchor.shore.x, y: anchor.shore.y } : { x: anchor.x, y: anchor.y },
      lat: anchor.lat,
      lon: anchor.lon,
      positionNote: entry.positionNote,
      verification: { status: 'pendiente', source: entry.source },
    };
  });
}

/**
 * Destination closest to the centre of the corridor. The first camera centres on
 * it: at zoom 1 a phone is only 390 world pixels wide, and the arithmetic mean
 * of the anchors lands on empty sand there, so a visitor would still open the
 * map with no name in sight.
 */
export function centralDestination(destinations: readonly Destination[]): Destination | null {
  const [first, ...rest] = destinations;
  if (!first) return null;
  const count = destinations.length;
  const mean = destinations.reduce(
    (accumulator, destination) => ({
      x: accumulator.x + destination.point.x / count,
      y: accumulator.y + destination.point.y / count,
    }),
    { x: 0, y: 0 },
  );
  let best = first;
  let bestDistance = Math.hypot(best.point.x - mean.x, best.point.y - mean.y);
  for (const destination of rest) {
    const distance = Math.hypot(destination.point.x - mean.x, destination.point.y - mean.y);
    if (distance < bestDistance) {
      best = destination;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * External link for the real place. Uses the stored latitude/longitude from the
 * manifest anchor, never the inverse georef (the inverse would inherit the
 * affine's error and is only valid inside the drawn beach).
 */
export function googleMapsUrl(destination: Pick<Destination, 'lat' | 'lon'>): string {
  const query = encodeURIComponent(`${destination.lat.toFixed(6)},${destination.lon.toFixed(6)}`);
  return `https://www.google.com/maps/search/?api=1&query=${query}`;
}

/** Human-readable coordinates, Spanish decimal separator kept as a point. */
export function coordinatesLabel(destination: Pick<Destination, 'lat' | 'lon'>): string {
  return `${destination.lat.toFixed(6)}, ${destination.lon.toFixed(6)}`;
}
