#!/usr/bin/env node
/**
 * Sync the baked map package into the app's public assets.
 *
 * The world map is baked by the design stage and is a read-only input:
 *   design/zicatela-world/.build/world/{manifest.json,lod0,lod1,lod2}
 *
 * It is NOT copied into the repository by hand. This script copies the package
 * (manifest plus the compact `-p8` chunks only) into `public/world/`, which
 * `.gitignore` keeps out of version control, so `design/…` stays the single
 * source of truth and the repo never holds two copies of the artwork.
 *
 * It runs automatically through the npm `predev` and `prebuild` hooks, and can
 * be run directly with: node src/world/sync-map-package.mjs
 *
 * The script only ever writes inside `public/world/`; it never deletes files.
 */
import { copyFile, mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');
const SOURCE_DIR = path.join(REPO_ROOT, 'design/zicatela-world/.build/world');
const TARGET_DIR = path.join(REPO_ROOT, 'public/world');
const EXPECTED_FORMAT = 'pxm-world-package/1';

/** @param {string} sourcePath @param {string} targetPath */
async function copyIfChanged(sourcePath, targetPath) {
  const [source, target] = await Promise.all([
    stat(sourcePath),
    stat(targetPath).catch(() => null),
  ]);
  if (target && target.size === source.size && target.mtimeMs >= source.mtimeMs) {
    return { bytes: source.size, copied: false };
  }
  await mkdir(path.dirname(targetPath), { recursive: true });
  await copyFile(sourcePath, targetPath);
  return { bytes: source.size, copied: true };
}

async function main() {
  let manifest;
  try {
    manifest = JSON.parse(await readFile(path.join(SOURCE_DIR, 'manifest.json'), 'utf8'));
  } catch (error) {
    throw new Error(
      `No se pudo leer el paquete de mapa en ${path.relative(REPO_ROOT, SOURCE_DIR)}/manifest.json: ${error.message}`,
    );
  }

  if (manifest.format !== EXPECTED_FORMAT) {
    throw new Error(`Formato de paquete inesperado: ${String(manifest.format)} (se esperaba ${EXPECTED_FORMAT}).`);
  }
  if (!Array.isArray(manifest.lod) || manifest.lod.length === 0) {
    throw new Error('El manifiesto no declara ningún LOD.');
  }

  let copied = 0;
  let reused = 0;
  let bytes = 0;
  let chunks = 0;
  let missingP8 = 0;

  const result = await copyIfChanged(path.join(SOURCE_DIR, 'manifest.json'), path.join(TARGET_DIR, 'manifest.json'));
  bytes += result.bytes;
  copied += result.copied ? 1 : 0;
  reused += result.copied ? 0 : 1;

  for (const lod of manifest.lod) {
    if (!Array.isArray(lod.chunks)) {
      throw new Error(`El LOD ${String(lod.name)} no declara chunks.`);
    }
    for (const chunk of lod.chunks) {
      // Prefer the palette-compressed chunk: 1.18 MiB against 2.75 MiB.
      const relativePath = chunk.p8?.path ?? chunk.path;
      if (!chunk.p8) missingP8 += 1;
      const outcome = await copyIfChanged(
        path.join(SOURCE_DIR, relativePath),
        path.join(TARGET_DIR, relativePath),
      );
      bytes += outcome.bytes;
      copied += outcome.copied ? 1 : 0;
      reused += outcome.copied ? 0 : 1;
      chunks += 1;
    }
  }

  const kib = (value) => `${(value / 1024).toFixed(1)} KiB`;
  const lodNames = manifest.lod.map((lod) => lod.name).join('/');
  console.log(
    `[world] paquete ${lodNames}: ${chunks} chunks (${reused} sin cambios, ${copied} copiados) · ` +
      `${kib(bytes)} → public/world/`,
  );
  if (missingP8 > 0) {
    console.warn(`[world] aviso: ${missingP8} chunks sin variante -p8, se usó el PNG completo.`);
  }
}

await main();
