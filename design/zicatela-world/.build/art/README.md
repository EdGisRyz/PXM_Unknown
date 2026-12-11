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

## Fauna kit

Fifteen native cut-outs on the same palette, dither and top-down projection as
the tiles and props: nine beach animals and six farm and village animals for the
inland belt. Both halves are drawn, indexed, previewed and checked by the same
run — `python3 .build/art/fauna.py` — and both travel on the one placement table
`build.py` inlines and `bake.py` projects.

### Beach fauna

Nine native cut-outs of the animals that punctuate the coast, on the same palette, dither and top-down projection as the tiles and props: the brown pelican perched (two poses) and in flight (three frames), the gull perched and in flight (three frames), the iguana on its rock, the ghost crab (two frames), a standing and a lying dog, and the sea turtle.
Every animal is drawn as its back seen from above — wings and folded wings for the pelicans, a grey mantle for the gull, a spiny dorsal ridge for the iguana, a shell with legs radiating for the crab, a shell with four flippers for the turtle — with no outline stroke and no cast shadow.
`python3 .build/art/fauna.py` regenerates:

- `out/fauna.png` — atlas of fixed cells (the widest entry's frame strip by the
  tallest entry's height), 1 px gutter, RGBA;
- `out/fauna.json` — `{"props":[{id,x,y,w,h,anchorX,anchorY,tags,frames,animated}]}`. An entry's `w`×`h` is **one frame**; the frames sit side by side from `x` on a stride of `w`, sharing the same frame-local anchor, so frame *i* is `[x + i*w, y, w, h]`;
- `out/fauna-preview.png` — every sprite at 4× on a sand checkerboard with a legend, each animation's frames side by side, and the same frames again as flat black silhouettes (the read has to survive the blob);
- `out/fauna-placements.json` — where each animal stands in the painter's `(s, d)` metres, with its generated pose, phase and animated flag, plus the `kindFrameMs` map for the kinds that keep a frame period of their own.

The placements are the single source of truth for both consumers: `build.py` inlines the atlas, index and placement table into the three boards, whose painter bakes every static animal into the world; `bake.py` projects the animated ones into `src/world/fauna.ts`, the committed table the app draws at runtime.
The static animals are y-sorted with the props on their anchor; the four animated families (pelican in flight, gull in flight, crab, hen) are never baked, so the app can cycle them over the world.
The run also prints the atlas checks (count, off-palette pixels, overlaps, anchors, a 1 px gutter, one connected silhouette per frame) and the placement counts. Never hand-edit a rendered file — change `fauna.py` and regenerate.

### Inland fauna

Six farm and village animals for the fields north of the coastal strip, drawn on
the same plan-view rules: a cow is a long barrel back with a hip and a shoulder
seam and a pair of horns at the far end (two poses, grazing and head up, one
picked per placement); a horse is longer and narrower, with the mane lying along
its neck and a dark switch of a tail (standing and head down); a goat is
compact, with a stubby tail and horns swept back; a donkey carries a pair of long
ears and the dark shoulder cross of its kind; a hen is a small round body with a
fan of tail feathers and a beak, pecking in three frames; and the ranch dog lies
flat by a wall with its head on its paws, its folded ear and a two-pixel collar.
Every one is drawn silhouette first in a single flat coat and only then lit,
column by column from the north (two lit pixels under the north edge, one dark
pixel under the south flank), so the light matches the roofs and the ground and
no animal carries an outline stroke. The coats are the palette's earth and warm
tones on purpose: an animal has to sit in a field, not stand on it.

The inland rows are absolute `s` with no bay anchor (they all lie on the
Zicatela corridor) and they hang off the six farmsteads the painter draws:
cattle and horses in twos and threes around the wells, sheds and corrals, goats
far up the scrubby slope, the donkey on the centre line of an inland track, hens
in the farmyards and on the town's back patios, and the dog on a shed's fence.

Only the hen moves. It is the one animated inland kind and it carries its own
frame period: the run writes `"kindFrameMs": {"inland.gallina": 600}` beside the
placement table, `bake.py` copies it onto the kind, and the app's scheduler paces
it from there — 600 ms per peck instead of the animals' 280 ms.

## People and beach kit

Eight figures and five beach objects on the same palette, dither and top-down
projection, drawn by the same atlas/preview/check pipeline as the fauna (the
people kit imports it from `fauna.py`, which imports it from `props.py` and
`tiles.py`): the sunbather on a towel, someone standing at the waterline, a
couple walking the shore (two frames), a surfer carrying a board (two frames),
the vendor with a cooler, someone seated at a terrace, two children playing
(two frames) and a bather chest-deep in the shorebreak; then the cooler, a
towel laid flat, a bucket with its spade, a beached panga and a board stood up
in the sand.

A person seen from directly overhead is shoulders, a head and the cast of their
posture, never a face: the head is the top of the head (hair or a straw hat) and
no eyes or mouth are drawn at any size. Each figure carries one flat clothing
colour and one warm skin tone, and the silhouettes are what tell them apart —
arms clear of the body for the person standing, legs out behind for the couple
and the surfer (who carry the board beside them, the couple with hands clasped so
the pair is one blob), knees forward for the person seated, a collar of foam for
the bather, and a long splayed body past the towel for the sunbather.
`python3 .build/art/people.py` regenerates:

- `out/people.png` — atlas of cut-outs in one shared cell, 1 px gutter, RGBA;
- `out/people.json` — the same `{"props":[...]}` contract as the fauna (one
  frame rect per id, frames side by side on a stride of `w`, frame-local
  anchor);
- `out/people-preview.png` — every sprite at 4x on a sand checkerboard, each
  animation's frames side by side, and the same frames again as flat black
  silhouettes;
- `out/people-placements.json` — where each one stands in the painter's `(s, d)`
  metres, with its generated pose, phase and animated flag. A Zicatela row is an
  absolute `s`; a bay row carries `place` (a bay anchor) and `s` as the offset
  from it, because each board lays the bay out in its own along-shore frame.

The run prints the same atlas checks as the fauna (count, off-palette pixels,
overlaps, anchors, a 1 px gutter, one connected silhouette per frame) and the
placement counts. The painter bakes the static figures and objects with the
props; the three animated families are drawn by the app, from the table
`bake.py` writes. The bake also refuses a placement set where any two sprites
overlap in world pixels. Never hand-edit a rendered file — change `people.py`
and regenerate.
