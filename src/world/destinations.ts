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

export interface DestinationVerification {
  status: VerificationStatus;
  /** Sentence shown in the destination card. */
  note: string;
  /** Where the editorial claim comes from. */
  source: string;
}

export interface Destination {
  id: string;
  name: string;
  /** Stable tokens for later category filters. */
  category: readonly string[];
  /** Spanish label rendered in the card. */
  categoryLabel: string;
  /** LOD-0 world pixels, the camera frame. */
  point: { x: number; y: number };
  /** Stored coordinates from the manifest anchor. */
  lat: number;
  lon: number;
  verification: DestinationVerification;
}

interface EditorialEntry {
  categories: readonly string[];
  categoryLabel: string;
  note: string;
  source: string;
}

const EDITORIAL: Readonly<Record<string, EditorialEntry>> = {
  swing: {
    categories: ['fotografia', 'playa'],
    categoryLabel: 'Fotografía · Playa',
    note:
      'Por verificar: la ubicación exacta del columpio con el cartel de Zicatela está pendiente de confirmación; el paquete de mapa la aproxima a unas decenas de metros.',
    source: 'especificación de producto, DEST-001',
  },
  rock: {
    categories: ['naturaleza', 'fotografia'],
    categoryLabel: 'Naturaleza · Fotografía',
    note:
      'Por verificar: el georreferenciado del mapa es una aproximación de la playa dibujada; el margen de error es de decenas de metros.',
    source: 'nota de validez del georreferenciado',
  },
  club: {
    categories: ['vida-nocturna', 'musica-electronica', 'beach-club'],
    categoryLabel: 'Vida nocturna · Música electrónica',
    note:
      'Por verificar: la posición es aproximada y aún no hay cartelera ni horarios verificados que mostrar.',
    source: 'especificación de producto, DEST-002',
  },
  arch: {
    categories: ['naturaleza', 'fotografia'],
    categoryLabel: 'Naturaleza · Fotografía',
    note:
      'Por verificar: cerca de la Punta de Zicatela el error del georreferenciado crece a cientos de metros, así que la posición es orientativa.',
    source: 'nota de validez del georreferenciado',
  },
};

const NEUTRAL_ENTRY: EditorialEntry = {
  categories: ['destino'],
  categoryLabel: 'Destino',
  note: 'Por verificar: este ancla todavía no tiene ficha editorial, así que su ubicación es aproximada.',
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
      categoryLabel: entry.categoryLabel,
      point: { x: anchor.x, y: anchor.y },
      lat: anchor.lat,
      lon: anchor.lon,
      verification: { status: 'pendiente', note: entry.note, source: entry.source },
    };
  });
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
