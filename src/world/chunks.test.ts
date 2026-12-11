/**
 * Streaming rule contract tests:
 *   node --test src/world/chunks.test.ts
 *
 * The selection rule is size-agnostic, so the fixture is a 3600x1744 frame with
 * 512 px chunks whose last row and column are clipped, which is the shape the
 * shipped package has at any size (its current grids are 9x4, 5x2 and 3x1).
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { EVICT_RINGS, PRELOAD_RINGS, chunkWorldRect, chunksInView, chunkWorldSize, padRect } from './chunks.ts';
import type { WorldPackageChunk, WorldPackageLod } from './types.ts';

function makeChunk(cx: number, cy: number, w: number, h: number): WorldPackageChunk {
  return {
    cx,
    cy,
    x: cx * 512,
    y: cy * 512,
    w,
    h,
    path: `lod0/${cx}_${cy}.png`,
    bytes: 10,
    sha256: `${cx}_${cy}`,
    p8: { path: `lod0/${cx}_${cy}-p8.png`, bytes: 5, sha256: `p8_${cx}_${cy}` },
  };
}

function makeLod(): WorldPackageLod {
  const chunks: WorldPackageChunk[] = [];
  for (let cy = 0; cy < 4; cy += 1) {
    for (let cx = 0; cx < 8; cx += 1) {
      const width = cx === 7 ? 16 : 512;
      const height = cy === 3 ? 208 : 512;
      chunks.push(makeChunk(cx, cy, width, height));
    }
  }
  return {
    name: 'lod0',
    scale: 1,
    width: 3600,
    height: 1744,
    grid: { cols: 8, rows: 4, chunk_size: 512, chunks: 32 },
    chunks,
  };
}

const lod0 = makeLod();
const viewport = { x: 972, y: 787, width: 1440, height: 836 };

const keys = (chunks: readonly WorldPackageChunk[]) => chunks.map((chunk) => `${chunk.cx}_${chunk.cy}`);

test('the visible viewport selects the chunks under it plus one preload ring', () => {
  const chunks = chunksInView(lod0, viewport, chunkWorldSize(lod0) * PRELOAD_RINGS);
  const wanted = padRect(viewport, 512);

  assert.equal(chunks.length, 24, 'columnas 0..5 x filas 0..3');
  assert.deepEqual(
    [...new Set(keys(chunks))].sort(),
    ['0_0', '0_1', '0_2', '0_3', '1_0', '1_1', '1_2', '1_3', '2_0', '2_1', '2_2', '2_3', '3_0', '3_1', '3_2', '3_3', '4_0', '4_1', '4_2', '4_3', '5_0', '5_1', '5_2', '5_3'],
  );
  const include = (chunk: WorldPackageChunk) => {
    const rect = chunkWorldRect(chunk, lod0.scale);
    return (
      rect.x < wanted.x + wanted.width &&
      wanted.x < rect.x + rect.width &&
      rect.y < wanted.y + wanted.height &&
      wanted.y < rect.y + rect.height
    );
  };
  // Both directions: every selected chunk touches the padded rect, and no
  // manifest chunk that touches it is missing.
  assert.deepEqual(
    [...keys(lod0.chunks.filter(include))].sort(),
    [...keys(chunks)].sort(),
    'la selección es exactamente lo que toca el rectángulo con margen',
  );
});

test('magnifying keeps lod0 and streams fewer chunks than at 1:1', () => {
  const zoomed = { x: 972, y: 787, width: 720, height: 418 };
  const chunks = chunksInView(lod0, zoomed, 512);
  assert.equal(chunks.length, 20, '5 columnas x 4 filas con el margen de 512');
  assert.ok(chunks.length < 24);
});

test('the clipped 16 px edge column is only streamed when the view reaches the edge', () => {
  const middle = chunksInView(lod0, viewport, 512);
  assert.ok(!middle.some((chunk) => chunk.cx === 7), 'sin chunks del borde derecho en el centro');

  const east = chunksInView(lod0, { x: 2160, y: 787, width: 1440, height: 836 }, 512);
  const edgeColumn = east.filter((chunk) => chunk.cx === 7);
  assert.equal(edgeColumn.length, 4, 'la columna de 16 px se sirve completa');
  assert.ok(edgeColumn.every((chunk) => chunk.w === 16 && (chunk.h === 512 || chunk.h === 208)));
});

test('eviction keeps a wider ring than the preload ring', () => {
  const preload = padRect(viewport, 512 * PRELOAD_RINGS);
  const keep = padRect(viewport, 512 * EVICT_RINGS);
  assert.ok(keep.x < preload.x && keep.width > preload.width);
  assert.ok(keep.y < preload.y && keep.height > preload.height);

  const preloadChunks = chunksInView(lod0, viewport, 512 * PRELOAD_RINGS);
  const cachedChunks = chunksInView(lod0, viewport, 512 * EVICT_RINGS);
  assert.equal(cachedChunks.length, 32, 'con 2,5 anillos todo el mundo cabe en caché');
  for (const chunk of preloadChunks) {
    assert.ok(
      cachedChunks.includes(chunk),
      `el chunk precargado ${chunk.cx}_${chunk.cy} también debe sobrevivir a la evicción`,
    );
  }
});

test('chunk rectangles are expressed in the LOD-0 camera frame', () => {
  const lod1: WorldPackageLod = {
    name: 'lod1',
    scale: 2,
    width: 1800,
    height: 872,
    grid: { cols: 4, rows: 2, chunk_size: 512, chunks: 8 },
    chunks: [
      {
        cx: 0,
        cy: 0,
        x: 0,
        y: 0,
        w: 512,
        h: 512,
        path: 'lod1/0_0.png',
        bytes: 1,
        sha256: 'lod1_0_0',
      },
    ],
  };
  const chunk = lod1.chunks[0];
  assert.ok(chunk);
  assert.deepEqual(chunkWorldRect(chunk, lod1.scale), { x: 0, y: 0, width: 1024, height: 1024 });
  assert.equal(chunkWorldSize(lod1), 1024);
  assert.equal(chunksInView(lod1, { x: 1000, y: 1000, width: 10, height: 10 }, 0).length, 1);
});
