`src/common.js` shared painter (byte-identical in all boards); `src/b01..b03.js` file-specific tails; `build.py` assembles them into each board's single `<script>`.
`python3 .build/build.py` previews into `.build/preview/`; `python3 .build/build.py --write` updates the three repo boards.
Verify: `python3 .build/build.py --write && git status --short` (only these boards change) and `node .build/verify/dump.js <board>` (op counts unchanged).
`verify/dump.js` records the artboard's canvas ops as JSON; `verify/raster.py` draws them to a PNG.

## World package (`.build/world/`)

`python3 .build/bake.py` bakes the native board-01 render (`art/out/world-01.png`, 3600×1744) into a streamable package; `python3 .build/bake.py --verify [--stitch-dir DIR]` re-derives and re-checks every chunk and can write the LODs back out.
Three exact LODs, integer box averages of LOD 0: `lod0` 3600×1744 (8×4 chunks), `lod1` 1800×872 (4×2), `lod2` 900×436 (2×1); chunks are 512×512, edge tiles clipped smaller, never padded.
Addressing: `lod<N>/<cx>_<cy>.png`, the chunk whose top-left pixel is `(cx*512, cy*512)` at that LOD; `<cx>_<cy>-p8.png` is the same chunk as PNG-8, 32 colours shared by every chunk of that LOD (lossy: see `lod[].quantisation` in the manifest).
Pick the LOD from display scale — 1 lod0 px per screen px = `lod0`, ½ = `lod1`, ¼ or coarser = `lod2` — and stream only the chunks under the viewport plus one ring; draw with nearest-neighbour.
`manifest.json` lists every chunk (path, pixel size, sha256), the four POI anchors in lod0 pixels, the lon/lat affine with its measured error, and the byte budget per LOD and per variant; paths are relative to `.build/world/`.
`bake.py` is stdlib-only and deterministic: the same source PNG reproduces every chunk and the manifest byte for byte (~20 s), and it refuses to run if the geography tables in `src/common.js` no longer match.
