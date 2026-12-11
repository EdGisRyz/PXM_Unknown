# Zicatela terrain tile kit — PXM Adventure World

32 native 32×32 tiles (water depth ramp, surf, sand, rock, ground, paths) drawn only with the boards' 32-colour palette; every feature wraps, so each tile repeats seamlessly on its own and against its ramp neighbours.

`python3 .build/art/tiles.py` regenerates `out/tiles.png` (8 per row, 1 px gutter), `out/tiles.json` (index) and `out/preview.png` (4× grid, 3×3 tiling tests, ramp strips).

The atlas is the source of truth: the map samples `out/tiles.png` through the rects in `out/tiles.json`. Never hand-edit a rendered file — change `tiles.py` and regenerate.

## Coastal props and building kit

26 native cut-out props on the same palette and dither as the tiles: palms, shrubs and agave, boulders, driftwood and shells, the town's houses, shop and palapa, the restaurant terrace, lamina/brick/fence pieces, car, moto, board rack, umbrella, loungers, lifeguard tower, bin and surf sign.
Alpha is the sky — no cast shadows are painted into a prop, the map owns those; the proof scene draws its own.
Buildings follow the map's strict top-down projection: the roof is the building (ridge line, lit north plane, shaded south plane, ridge caps, eaves, ribs or tile courses) and at most 4 px of south wall show under the eave — a dark eave line, the wall in its own shade and the doorway gap. Never a facade, never shutters. `palapa.roof` is a hipped thatch roof seen from above (radiating straw courses, lit hip caps, dark eave shadow, four post heads at the corners), `restaurant.terrace` is a sand-floor platform under a partial palapa, `wall.brick` is a thin double-line wall run with a lit top edge, and `moto.parked`/`shell.group` are drawn as objects from above.
`python3 .build/art/props.py` regenerates `out/props.png` (one atlas of fixed 48×56 cells, 1 px gutter), `out/props.json` (`{"props":[{id,x,y,w,h,anchorX,anchorY,tags}]}`; the anchor is the pixel that meets the ground — base centre when standing, centre when flat), `out/props-preview.png` (every prop at 4× on a sand checkerboard, labelled by row and column) and `out/props-scene.png` (a 320×240 composite proof: a real terrain region sampled from `out/tiles.png`, 25 props on their ground anchors, a compositor drop shadow per prop, y-sorted on `anchorY`).
The run also prints the atlas checks (prop count, off-palette pixels, overlaps, anchors) and the measured south-wall height per building prop; the asserted limit is 4 px.
The map samples `out/props.png` through those rects and y-sorts on `anchorY`. Never hand-edit a rendered file — change `props.py` and regenerate.
