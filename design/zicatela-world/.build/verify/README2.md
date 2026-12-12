`dump2.js` + `raster2.py` are a second verification renderer for boards that inline two PNG atlases: the 32 px terrain tiles (RGB) and the coastal prop kit (RGBA with transparency).
The original `dump.js` + `raster.py` decode only the first atlas and blit it as `bpp == 3`, so every prop blit is silently dropped; this pair decodes both, tags each blit with its atlas index, and alpha-blends the RGBA props.
It exists alongside the original — not as a replacement — because the owner chose duplication over touching a harness that is already trusted: zero risk to that path.
`node dump2.js <artboard.html> [--crop x,y,w,h] > ops.json` then `python3 raster2.py ops.json out.png`.
`dump2.js` fails loudly (non-zero exit) if a declared `ATLAS_URI`/`PROPS_URI` never decodes, so a broken prop payload cannot pass verification silently.
`dump.js`, `raster.py`, `README.md`, `build.py`, `src/**`, `art/**` and the three boards are frozen: never edit them to fix this pair.
