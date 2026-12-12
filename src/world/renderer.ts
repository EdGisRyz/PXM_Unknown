/**
 * Streams the world's PNG chunks into the DOM and keeps them pixel-crisp.
 *
 * One absolutely positioned `<img>` per chunk, positioned in CSS pixels from
 * the shared camera transform, with `image-rendering: pixelated` (see
 * `styles.css`). Sizes are multiplied by the zoom factor rather than applied as
 * a CSS `scale()`, so the nearest-neighbour sampling always happens at an exact
 * integer scale when the camera is at rest.
 *
 * Loading is asynchronous and cached in memory; chunks farther than
 * `EVICT_RINGS` from the viewport are detached and dropped so decoded bitmaps
 * do not accumulate while panning across the world.
 */
import { selectLod, visibleWorldRect, type Camera, type Size } from './camera.ts';
import {
  EVICT_RINGS,
  PRELOAD_RINGS,
  chunkWorldRect,
  chunkWorldSize,
  chunksInView,
  intersects,
  padRect,
} from './chunks.ts';
import type { WorldPackageChunk, WorldPackageLod, WorldPackageManifest } from './types.ts';

/** Upper bound on decoded chunks held in memory (the whole lod0 set is 32). */
const MAX_CACHED_CHUNKS = 24;

interface CachedChunk {
  readonly key: string;
  readonly rect: { x: number; y: number; width: number; height: number };
  readonly element: HTMLImageElement;
  loaded: boolean;
  attached: boolean;
}

export interface ChunkRendererOptions {
  manifest: WorldPackageManifest;
  /** Directory of the package, ending in a slash. */
  baseUrl: string;
  /** Called when a chunk fails to download; the map keeps working without it. */
  onChunkError?: (chunk: WorldPackageChunk) => void;
}

function chunkUrl(chunk: WorldPackageChunk): string {
  // Prefer the 32-colour palette variant: 1.19 MiB against 2.87 MiB per LOD set.
  return chunk.p8?.path ?? chunk.path;
}

export class ChunkRenderer {
  private readonly layer: HTMLDivElement;
  private readonly manifest: WorldPackageManifest;
  private readonly baseUrl: string;
  private readonly onChunkError: ((chunk: WorldPackageChunk) => void) | undefined;
  private readonly cache = new Map<string, CachedChunk>();
  private destroyed = false;

  constructor(host: HTMLElement, options: ChunkRendererOptions) {
    this.manifest = options.manifest;
    this.baseUrl = options.baseUrl;
    this.onChunkError = options.onChunkError;
    this.layer = document.createElement('div');
    this.layer.className = 'world-chunks';
    this.layer.setAttribute('aria-hidden', 'true');
    host.append(this.layer);
  }

  render(camera: Camera, viewport: Size): void {
    if (this.destroyed || viewport.width <= 0 || viewport.height <= 0) return;

    const level: WorldPackageLod = selectLod(this.manifest.lod, camera.zoom);
    const view = visibleWorldRect(camera, viewport);
    const chunkSize = chunkWorldSize(level);
    const keep = padRect(view, chunkSize * EVICT_RINGS);

    const active = new Set<string>();
    for (const chunk of chunksInView(level, view, chunkSize * PRELOAD_RINGS)) {
      const entry = this.ensure(chunk, level);
      active.add(entry.key);
      if (!entry.attached) {
        this.layer.append(entry.element);
        entry.attached = true;
      }
      this.place(entry, camera);
    }

    for (const [key, entry] of this.cache) {
      if (!entry.attached || active.has(key)) continue;
      entry.element.remove();
      entry.attached = false;
      // Far outside the viewport: release the decoded bitmap as well.
      if (!intersects(entry.rect, keep)) this.cache.delete(key);
    }

    this.trim();
  }

  destroy(): void {
    this.destroyed = true;
    for (const entry of this.cache.values()) entry.element.remove();
    this.cache.clear();
    this.layer.remove();
  }

  private ensure(chunk: WorldPackageChunk, level: WorldPackageLod): CachedChunk {
    const key = `${level.name}:${chunk.cx}_${chunk.cy}`;
    const existing = this.cache.get(key);
    if (existing) return existing;

    const element = document.createElement('img');
    element.className = 'world-chunk';
    element.alt = '';
    element.draggable = false;
    element.decoding = 'async';
    element.style.opacity = '0';

    const entry: CachedChunk = {
      key,
      rect: chunkWorldRect(chunk, level.scale),
      element,
      loaded: false,
      attached: false,
    };

    element.addEventListener(
      'load',
      () => {
        entry.loaded = true;
        element.style.opacity = '1';
      },
      { once: true },
    );
    element.addEventListener(
      'error',
      () => {
        element.style.opacity = '0';
        this.onChunkError?.(chunk);
      },
      { once: true },
    );

    element.src = `${this.baseUrl}${chunkUrl(chunk)}`;
    this.cache.set(key, entry);
    return entry;
  }

  private place(entry: CachedChunk, camera: Camera): void {
    const { element, rect } = entry;
    const zoom = camera.zoom;
    element.style.transform =
      `translate3d(${(rect.x - camera.x) * zoom}px, ${(rect.y - camera.y) * zoom}px, 0)`;
    element.style.width = `${rect.width * zoom}px`;
    element.style.height = `${rect.height * zoom}px`;
  }

  /** Cap the cache, dropping detached chunks first (never the ones on screen). */
  private trim(): void {
    if (this.cache.size <= MAX_CACHED_CHUNKS) return;
    for (const [key, entry] of this.cache) {
      if (this.cache.size <= MAX_CACHED_CHUNKS) break;
      if (!entry.attached) {
        entry.element.remove();
        this.cache.delete(key);
      }
    }
  }
}
