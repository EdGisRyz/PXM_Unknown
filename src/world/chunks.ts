/**
 * Chunk selection for the world renderer.
 *
 * Pure math on the manifest so the streaming rule (visible chunks + a preload
 * ring, edge chunks clipped) can be tested outside the browser and reasoned
 * about for the first-load budget.
 */
import type { WorldRect } from './camera.ts';
import type { WorldPackageChunk, WorldPackageLod } from './types.ts';

/** Extra rings of chunks kept loaded around the viewport, as in the manifest notes. */
export const PRELOAD_RINGS = 1;
/** Rings around the viewport after which a decoded chunk is dropped from memory. */
export const EVICT_RINGS = 2.5;

/** World-pixel rectangle (LOD 0) covered by a chunk of `level`. */
export function chunkWorldRect(chunk: WorldPackageChunk, scale: number): WorldRect {
  return { x: chunk.x * scale, y: chunk.y * scale, width: chunk.w * scale, height: chunk.h * scale };
}

/** World-pixel size of one chunk of `level`. */
export function chunkWorldSize(level: WorldPackageLod): number {
  return level.grid.chunk_size * level.scale;
}

export function padRect(rect: WorldRect, amount: number): WorldRect {
  return {
    x: rect.x - amount,
    y: rect.y - amount,
    width: rect.width + amount * 2,
    height: rect.height + amount * 2,
  };
}

export function intersects(a: WorldRect, b: WorldRect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** Chunks of `level` that touch the viewport plus `margin` world pixels. */
export function chunksInView(
  level: WorldPackageLod,
  viewport: WorldRect,
  margin: number,
): WorldPackageChunk[] {
  const wanted = padRect(viewport, margin);
  return level.chunks.filter((chunk) => intersects(chunkWorldRect(chunk, level.scale), wanted));
}

/** Bytes a chunk costs on the wire: the palette variant when the package has it. */
export function chunkBytes(chunk: WorldPackageChunk): number {
  return chunk.p8?.bytes ?? chunk.bytes;
}

/** Bytes the first paint of `chunks` downloads. */
export function chunksBytes(chunks: readonly WorldPackageChunk[]): number {
  return chunks.reduce((total, chunk) => total + chunkBytes(chunk), 0);
}
