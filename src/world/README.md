# `src/world` — illustrated map runtime

The map is drawn from the baked package in
`design/zicatela-world/.build/world/` (read-only input). Nothing under
`design/` is imported by the app bundle.

## Asset pipeline (single source of truth)

`sync-map-package.mjs` copies `manifest.json` plus the palette-compressed
`*-p8.png` chunks (1.19 MiB for all three LODs, against 2.87 MiB for the
truecolour PNGs) into `public/world/`, which `.gitignore` keeps out of version
control. The copy is therefore never duplicated by hand into the repository.

It runs automatically before the dev server and before a build:

```
npm run dev     # predev  → sync-map-package.mjs
npm run build   # prebuild → sync-map-package.mjs
npm run sync:world   # explicit re-sync
```

`vite.config.ts` sets `base` to `/PXM_Unknown/` for builds and for
`vite preview`, and keeps `/` for `npm run dev`. Chunk URLs are resolved from
`import.meta.env.BASE_URL`, so the built app never points outside its base.

## Modules

| Module | Responsibility |
|---|---|
| `types.ts` | Types for the package manifest (`pxm-world-package/1`). |
| `worldPackage.ts` | Fetches and validates `world/manifest.json`; exposes the package base URL. |
| `camera.ts` | Pure `world ↔ screen` transform: pan, anchored zoom (1..3), bounds clamping, integral device-pixel snapping at rest, keyboard zoom steps, LOD choice. |
| `chunks.ts` | Pure chunk selection: visible chunks plus a one-chunk preload ring, eviction ring, byte accounting. |
| `renderer.ts` | Streams chunk `<img>`s into a layer, positions them from the camera, caches decoded images and evicts them far outside the viewport. |
| `destinations.ts` | Spanish editorial layer over the manifest anchors; Google Maps links use the stored latitude/longitude, never the inverse georef. |
| `WorldMap.tsx` | Gestures (pointer drag, two-pointer pinch, wheel, ctrl+wheel, keyboard), viewport measurement, POI buttons and selection state. |
| `PoiCard.tsx` | Destination card: name, category, verification note, coordinates, external link. |

## Rendering rules

- `image-rendering: pixelated`, one art pixel per CSS pixel at zoom 1; the
  artwork is never resampled with smoothing.
- Zoom is continuous during a gesture and snapped when it settles so the scale
  is an integral number of device pixels per art pixel (`zoom * dpr` is an
  integer) and the pan offset falls on whole art pixels.
- The camera never recentres on zoom: the point under the cursor, the pinch
  midpoint or the viewport centre stays anchored.
- LOD is chosen from the display scale (`selectLod`: the coarsest level whose
  pixel is not finer than one CSS pixel). With the current 1..3 zoom range this
  is always `lod0`; `lod1`/`lod2` become useful once the camera can zoom out
  past 1:1.

## Tests

Pure modules are covered by Node's test runner (no browser required):

```
npm test
```
