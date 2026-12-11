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
}

export interface WorldPackageManifest {
  format: string;
  generator: string;
  world: { width: number; height: number; chunk_size: number; tile_size: number; origin: string };
  lod: WorldPackageLod[];
  anchors: { frame: string; source: string; points: WorldPackageAnchor[] };
  notes: string[];
}

export interface WorldPackage {
  manifest: WorldPackageManifest;
  /** Absolute base URL of the chunk files, always ending with a slash. */
  baseUrl: string;
}
