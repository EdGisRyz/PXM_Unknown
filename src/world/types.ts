/**
 * Types for the baked world package (`design/zicatela-world/.build/world/manifest.json`,
 * format `pxm-world-package/1`). Only the fields the app reads are modelled; the
 * manifest carries more metadata (palette, quantisation, georef validation).
 */

export interface WorldPackageChunkVariant {
  path: string;
  bytes: number;
  sha256: string;
}

export interface WorldPackageChunk {
  cx: number;
  cy: number;
  x: number;
  y: number;
  w: number;
  h: number;
  path: string;
  bytes: number;
  sha256: string;
  /** Palette-compressed variant (`-p8.png`), the one the app streams. */
  p8?: WorldPackageChunkVariant;
}

export interface WorldPackageLod {
  name: string;
  scale: number;
  width: number;
  height: number;
  grid: { cols: number; rows: number; chunk_size: number; chunks: number };
  chunks: WorldPackageChunk[];
}

export interface WorldPackageAnchor {
  id: string;
  name: string;
  lat: number;
  lon: number;
  s_m: number;
  d_m: number;
  /** LOD-0 world pixels, the camera frame. */
  x: number;
  y: number;
  /**
   * Drawn waterline at this anchor's along-shore position (cross-shore offset
   * d = 0): where the 2D explorer stands. Absent in older packages, in which
   * case the app falls back to the anchor itself.
   */
  shore?: { x: number; y: number };
  /** Why a point is where it is; the Arco's offshore nature is documented here. */
  note?: string;
}

export interface WorldPackageAffine {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

export interface WorldPackageControlPoint {
  name: string;
  lat: number;
  lon: number;
  x: number;
  y: number;
}

/**
 * Surveyed lat/lon -> LOD-0 pixel affine from the baked package. The owner's
 * final location list is projected through this, never through a hand-written
 * pixel offset.
 */
export interface WorldPackageGeoref {
  pixel_from_latlon: WorldPackageAffine;
  /** Board scale: metres per LOD-0 pixel along each axis. */
  nominal_pixel_size_m: { x: number; y: number };
  control_points: WorldPackageControlPoint[];
  validity: string;
}

export interface WorldPackageManifest {
  format: string;
  generator: string;
  world: { width: number; height: number; chunk_size: number; tile_size: number; origin: string };
  lod: WorldPackageLod[];
  anchors: { frame: string; source: string; points: WorldPackageAnchor[] };
  georef?: WorldPackageGeoref;
  notes: string[];
}

export interface WorldPackage {
  manifest: WorldPackageManifest;
  /** Absolute base URL of the chunk files, always ending with a slash. */
  baseUrl: string;
}
