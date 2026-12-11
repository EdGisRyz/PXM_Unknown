#!/usr/bin/env python3
"""Zicatela beach fauna kit (PXM Adventure World).

    python3 design/zicatela-world/.build/art/fauna.py [--stats]

Writes out/fauna.png (one atlas of cut-out animals, 1 px gutter, RGBA),
out/fauna.json (the index), out/fauna-preview.png (every sprite at 4x on a sand
checkerboard with a legend, each animation's frames side by side, and the same
frames again as flat black silhouettes) and out/fauna-placements.json (where
the animals stand in along-shore metres, shared by the painter and the bake).

Standard library only and seeded, so two runs are byte-identical. The palette,
the PRNG, the dither and the PNG writer come from the terrain kit (tiles.py)
and the cut-out/atlas/preview machinery from the coastal prop kit (props.py),
which keeps terrain, props and fauna drawn by the same hand. Every opaque pixel
is one of the 32 board colours; nothing is anti-aliased and no prop carries a
cast shadow (the map paints those).

The map is a strict top-down (zenithal) view, so an animal is drawn as the back
of the animal: a pelican is wings and back seen from above, an iguana is a
spiny back with a tail, a crab is a shell with legs radiating, a perched gull is
a small white back with a grey mantle and a dot of beak. There is no outline
stroke: the silhouette has to carry the read on its own, which is why every
frame is also checked for a single connected blob.

Frame contract
--------------
An entry's `w` x `h` is ONE frame, not the whole animation. The frames of an
entry sit side by side in the atlas starting at `x`, on a stride of exactly
`w`, and all frames share the same anchor offset: frame i's atlas rect is
`[x + i*w, y, w, h]` and its anchor is `[anchorX + i*w, anchorY]`. The atlas
keeps a 1 px transparent gutter between entries, never between frames.
"""

import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True      # never drop a __pycache__ into the art dir
from tiles import COL, PALETTE_RGB, Rand                      # noqa: E402
from props import Prop, Sheet, write_png_rgba                 # noqa: E402

HERE = Path(__file__).resolve().parent
OUT = HERE / "out"
GUTTER = 1                # px between atlas entries
GRID_COLS = 3             # entries per atlas row
FRAME_MS = 280            # one animation frame, in the app and in the boards
PLACE_SEED = 0x1FA0A11    # pose + phase stream: the positions are authored


# ---------------------------------------------------------------- helpers --
def ell(p, cx, cy, rx, ry, colour):
    """Hard-edged ellipse: no dither, so a 12 px animal keeps a clean edge."""
    p.discs(cx, cy, rx, ry, colour, 0.0)


def blob(p, cx, cy, r, colour):
    ell(p, cx, cy, r, r, colour)


def limb(p, x0, y0, x1, y1, colour, tip=None):
    p.line(int(round(x0)), int(round(y0)), int(round(x1)), int(round(y1)), colour)
    if tip is not None:
        p.set(int(round(x1)), int(round(y1)), tip)


# --------------------------------------------------------------- pelicans --
def pelican_perched(frame):
    """16x22, a brown pelican perched, from above.

    Read from directly overhead a perched pelican is a small compact body with
    one unmistakable cue: the long bill, which it holds out in front of the
    head. So the bill is drawn as a thin spike that clears the body silhouette
    entirely and points away from it, the folded wings are a grey-brown mass
    with a single dark seam, and the head is a small white patch with no eyes
    at all: two dots at this size read as a face, which is exactly what the
    first version looked like. Frame 0 looks one way, frame 1 the other.
    """
    p = Prop(16, 22)

    # tail, tucked at the inland end
    p.rect(6, 1, 4, 2, "rockL")
    p.set(6, 1, "rock")
    p.set(9, 1, "rock")
    p.rect(6, 3, 4, 1, "rockD")

    # body: compact, wider at the shoulders than at the tail
    ell(p, 8.0, 7.5, 4.8, 5.4, "rock")
    ell(p, 8.0, 6.4, 3.4, 2.6, "rockL")

    # folded wings: one lit covert per flank, closed by a dark seam
    ell(p, 4.3, 7.4, 1.7, 4.4, "rockL")
    ell(p, 11.7, 7.4, 1.7, 4.4, "rockL")
    p.line(5, 4, 4, 9, "rockD")
    p.line(4, 9, 5, 12, "rockD")
    p.line(11, 4, 12, 9, "rockD")
    p.line(12, 9, 11, 12, "rockD")

    # black primaries: two short streaks converging on the tail root
    p.line(6, 3, 7, 2, "rockD")
    p.line(10, 3, 9, 2, "night")

    # the white neck and head, small, sitting at the front of the body
    if frame == 0:
        p.rect(7, 12, 3, 2, "white")
        ell(p, 7.5, 14.0, 2.2, 1.8, "white")
        p.set(6, 13, "foam")
        # the bill: a long thin spike clearing the body to the lower left
        p.line(6, 15, 3, 18, "gold")
        p.line(3, 18, 1, 20, "gold")
        p.set(5, 16, "warm")
        p.set(1, 20, "warm")
    else:
        p.rect(7, 12, 3, 2, "white")
        ell(p, 8.5, 14.0, 2.2, 1.8, "white")
        p.set(10, 13, "foam")
        p.line(10, 15, 12, 18, "gold")
        p.line(12, 18, 14, 20, "gold")
        p.set(11, 16, "warm")
        p.set(14, 20, "warm")

    p.anchor = (8, 12)
    return p


def pelican_flight(frame):
    """32x20, seen from above: long white wings, black primaries, bill forward.

    The three frames are the flap read in plan: full span, swept forward and
    foreshortened, then a straighter upstroke. No frame is a mirror of another.
    """
    p = Prop(32, 20)
    span, sweep, droop = ((13.8, -3.0, 4.3),
                          (9.4, 3.2, 3.5),
                          (12.4, 1.0, 4.5))[frame]

    # tail, ahead of the body: short and square, with a dark edge
    p.rect(14, 2, 5, 3, "rockL")
    p.rect(14, 2, 5, 1, "rockD")

    # wings: a tapered chain of discs from the shoulder out to the tip, with a
    # second, shorter feather row behind it
    for side in (-1, 1):
        for i in range(15):
            t = i / 14.0
            cx = 16 + side * (2.4 + span * t)
            cy = 10 + sweep * t
            r = droop * (1 - t) + 0.8
            if t < 0.58:
                colour = "rockL"
            elif t < 0.82:
                colour = "rock"
            else:
                colour = "rockD"
            blob(p, cx, cy, r, colour)
        for i in range(9):
            t = i / 8.0
            cx = 16 + side * (3.0 + span * 0.72 * t)
            cy = 11.4 + sweep * 0.72 * t
            r = (droop - 0.9) * (1 - t) + 0.7
            blob(p, cx, cy, r, "rock" if t < 0.6 else "rockD")

    # body and head, over the wing roots: grey back, white neck and head
    ell(p, 16.0, 10.5, 3.2, 5.6, "rock")
    ell(p, 16.0, 9.4, 1.9, 3.2, "rockL")
    ell(p, 16.0, 15.8, 2.8, 2.4, "white")
    p.rect(14, 15, 4, 1, "foam")
    p.set(13, 16, "night")
    p.set(19, 16, "night")
    p.rect(15, 17, 2, 3, "gold")
    p.set(15, 19, "warm")
    p.set(16, 19, "warm")
    p.anchor = (16, 10)
    return p


# ------------------------------------------------------------------ gulls --
def gull_perched(frame):
    """14x14: a small white back, a grey mantle, a dot of gold beak."""
    p = Prop(14, 14)

    # tail, inland: two grey points
    p.rect(5, 1, 4, 2, "rockL")
    p.set(6, 0, "rock")
    p.set(7, 0, "rockL")
    p.rect(5, 3, 4, 1, "white")

    # body, then the grey mantle over the folded wings
    ell(p, 7.0, 8.0, 4.2, 4.5, "white")
    ell(p, 7.0, 6.3, 3.7, 3.2, "rockL")
    ell(p, 7.0, 5.6, 2.4, 1.8, "rock")
    p.rect(2, 5, 2, 2, "rockL")
    p.rect(10, 5, 2, 2, "rockL")
    p.set(2, 7, "rock")
    p.set(11, 7, "rock")

    # head and beak
    ell(p, 7.0, 11.0, 2.7, 2.5, "white")
    p.set(5, 11, "night")
    p.set(9, 11, "night")
    p.rect(6, 13, 2, 1, "gold")
    p.anchor = (7, 8)
    return p


def gull_flight(frame):
    """18x12: the shorebreak gull. Three flap frames, dark wing tips, forked tail."""
    p = Prop(18, 12)
    span, sweep, droop = ((6.8, -1.6, 2.7),
                          (4.6, 1.6, 2.2),
                          (6.2, 0.4, 2.8))[frame]

    # forked tail: two grey points with the notch between them
    p.rect(7, 1, 1, 2, "rockL")
    p.rect(10, 1, 1, 2, "rockL")
    p.set(8, 1, "white")
    p.set(9, 1, "white")
    p.set(8, 2, "white")
    p.set(9, 2, "white")
    p.rect(7, 3, 4, 1, "rockL")       # tail root, joins the body

    for side in (-1, 1):
        for i in range(9):
            t = i / 8.0
            cx = 9 + side * (1.8 + span * t)
            cy = 6 + sweep * t
            r = droop * (1 - t) + 0.6
            if t < 0.48:
                colour = "white"
            elif t < 0.78:
                colour = "foam"
            elif t < 0.92:
                colour = "rockL"
            else:
                colour = "rock"
            blob(p, cx, cy, r, colour)

    ell(p, 9.0, 6.4, 2.2, 3.0, "white")
    ell(p, 9.0, 5.5, 1.3, 1.7, "rockL")
    ell(p, 9.0, 9.4, 1.8, 1.6, "white")
    p.set(8, 9, "night")
    p.set(10, 9, "night")
    p.rect(9, 10, 1, 2, "gold")
    p.anchor = (9, 6)
    return p


# ---------------------------------------------------------------- iguanas --
def iguana_rock(frame):
    """22x12, lying across the rock: spiny back, splayed legs, long tail."""
    p = Prop(22, 12)

    # tail, right: tapered, lighter on top and dark underneath
    for i, x in enumerate(range(16, 22)):
        half = 1 if i < 2 else 0
        for y in range(6 - half, 7 + half + 1):
            p.set(x, y, "veg")
        p.set(x, 7 + half, "vegD")
    p.set(21, 6, "vegM")

    # four splayed limbs with pale two-toed feet
    for x0, y0, x1, y1 in ((7, 4, 4, 1), (7, 8, 4, 11),
                           (14, 4, 17, 1), (14, 8, 17, 11)):
        p.line(x0, y0, x1, y1, "vegD")
        p.set(x1, y1, "sandDk")
        p.set(x1 + (1 if x1 < 11 else -1), y1, "sandDk")

    # body: a shaded flank under a lit back
    ell(p, 10.5, 6.0, 6.0, 2.9, "vegD")
    ell(p, 10.5, 5.8, 5.4, 2.4, "veg")
    ell(p, 9.8, 5.2, 3.8, 1.4, "vegM")

    # head: a blunt snout, a jaw seam, a dewlap and one eye
    ell(p, 3.8, 6.0, 2.6, 2.2, "vegM")
    p.rect(1, 5, 2, 3, "vegM")
    p.rect(1, 8, 3, 1, "vegDD")
    p.set(3, 5, "night")
    p.set(2, 4, "vegL")

    # the dorsal crest, the signature: a zigzag ridge of spikes on the spine
    for x in range(6, 17):
        if x % 2:
            p.set(x, 3, "vegH")
            p.set(x, 4, "vegL")
        else:
            p.set(x, 5, "vegH")
            p.set(x, 6, "vegD")
    p.anchor = (11, 6)
    return p


# ------------------------------------------------------------------ crabs --
def crab(frame):
    """12x10: a pale ghost crab, shell and legs radiating. Two frames."""
    p = Prop(12, 10)
    tucked = 1 if frame else 0

    # shell: shadowed edge, then the pale carapace and an off-centre highlight
    ell(p, 6.0, 4.6, 3.4, 2.5, "dirt")
    ell(p, 6.0, 4.2, 3.1, 2.2, "sandDk")
    ell(p, 5.4, 3.5, 1.9, 1.0, "sandMid")

    # six walking legs, three a side, angular and radiating out from the shell
    legs = (((3, 3), (2, 2), (0, 2)), ((3, 4), (1, 4), (0, 6)),
            ((3, 5), (2, 7), (1, 8)))
    for points in legs:
        for side in (-1, 1):
            pts = [(11 - x if side > 0 else x, y) for x, y in points]
            for i in range(len(pts) - 1):
                (ax, ay), (bx, by) = pts[i], pts[i + 1]
                p.line(ax, ay, bx, by - tucked, "dirtD")
            p.set(pts[-1][0], pts[-1][1] - tucked, "dirt")

    # claws, forward, raised on the second frame
    claw_y = 8 - tucked
    p.line(3, 6, 1, claw_y, "dirt")
    p.rect(0, claw_y, 2, 1, "wall")
    p.line(8, 6, 10, claw_y, "dirt")
    p.rect(10, claw_y, 2, 1, "wall")

    # eye stalks, on the front margin of the shell
    p.set(4, 5, "dirtD")
    p.set(7, 5, "dirtD")
    p.set(4, 6, "night")
    p.set(7, 6, "night")
    p.anchor = (6, 5)
    return p


# ------------------------------------------------------------------- dogs --
def dog_standing(frame):
    """16x16: a brown dog on its feet, seen from above, facing the water."""
    p = Prop(16, 16)

    # tail, up and out to the left
    p.rect(7, 2, 2, 2, "dirtD")
    limb(p, 7, 3, 5, 1, "dirtD")
    limb(p, 5, 1, 4, 0, "dirtD")
    p.set(4, 0, "dirt")

    # rear paws, out from under the haunches
    p.rect(4, 5, 2, 2, "dirtD")
    p.rect(10, 5, 2, 2, "dirtD")

    # body: narrow and long, shaded flank under a lit saddle
    ell(p, 8.0, 7.0, 2.9, 4.3, "dirtD")
    ell(p, 8.0, 6.6, 2.3, 3.5, "dirt")
    ell(p, 8.0, 5.8, 1.5, 2.1, "sandDk")

    # neck, head, pointed ears and a dark muzzle
    p.rect(7, 10, 2, 3, "dirt")
    ell(p, 8.0, 13.0, 2.6, 2.4, "dirt")
    p.set(5, 9, "rockD")
    p.set(5, 10, "rockD")
    p.set(5, 11, "rockD")
    p.set(6, 8, "rockD")
    p.set(10, 9, "rockD")
    p.set(10, 10, "rockD")
    p.set(10, 11, "rockD")
    p.set(9, 8, "rockD")
    p.rect(6, 15, 4, 1, "rockD")
    p.set(7, 15, "rockD")
    p.set(9, 15, "rockD")
    p.set(6, 13, "night")
    p.set(10, 13, "night")

    # front paws, at the shoulders
    p.rect(4, 11, 2, 2, "dirtD")
    p.rect(10, 11, 2, 2, "dirtD")
    p.anchor = (8, 8)
    return p


def dog_lying(frame):
    """18x10: a dog curled on the sand, head on its paws."""
    p = Prop(18, 10)

    # tail, curled round the haunch
    for x, y in ((4, 3), (3, 4), (2, 5), (2, 6), (3, 7), (4, 7)):
        p.set(x, y, "dirtD")

    # body: a long sausage with a rounded haunch at the inland end
    ell(p, 8.6, 5.0, 6.6, 3.1, "dirtD")
    ell(p, 8.6, 4.6, 5.7, 2.5, "dirt")
    ell(p, 4.0, 5.0, 3.0, 2.8, "dirt")

    # head resting at the seaward end, on a narrow neck
    ell(p, 14.6, 5.4, 2.6, 2.4, "dirt")
    p.rect(12, 4, 2, 2, "dirt")
    p.rect(13, 3, 2, 2, "rockD")      # ear
    p.rect(16, 5, 2, 2, "rockD")      # muzzle
    p.set(17, 5, "night")
    p.rect(13, 5, 2, 1, "rockD")      # closed eye

    # front paws tucked under the chin
    p.rect(12, 7, 2, 2, "dirtD")
    p.rect(15, 7, 2, 2, "dirtD")
    p.anchor = (9, 5)
    return p


# ---------------------------------------------------------------- turtles --
def turtle(frame):
    """20x16: a sea turtle from above, grey-olive shell scutes and four flippers."""
    p = Prop(20, 16)

    # rear flippers, small, at the inland end
    limb(p, 7, 4, 3, 1, "rock", "rockD")
    p.set(4, 2, "rock")
    limb(p, 13, 4, 17, 1, "rock", "rockD")
    p.set(16, 2, "rock")

    # front flippers, long and swept seaward
    for x0, y0, x1, y1 in ((4, 10, 1, 13), (16, 10, 19, 13)):
        for i in range(4):
            t = i / 3.0
            cx = x0 + (x1 - x0) * t
            cy = y0 + (y1 - y0) * t
            r = 1.9 - 0.5 * t
            blob(p, cx, cy, r, "rock")
        p.set(x1, y1, "rockD")

    # head, at the seaward end
    ell(p, 10.0, 14.0, 2.4, 2.1, "rockL")
    p.set(8, 14, "night")
    p.set(12, 14, "night")
    p.rect(9, 15, 2, 1, "rockD")

    # shell: dark rim, grey-olive bed, lit scutes with the bed showing as seams
    ell(p, 10.0, 8.0, 6.4, 5.6, "rockD")
    ell(p, 10.0, 8.0, 5.6, 4.8, "rock")
    for cx, cy, rx, ry in ((10.0, 5.4, 1.7, 1.1), (10.0, 10.6, 1.7, 1.1),
                           (10.0, 8.0, 1.7, 1.2),
                           (6.9, 6.6, 1.5, 1.2), (13.1, 6.6, 1.5, 1.2),
                           (6.9, 9.4, 1.5, 1.2), (13.1, 9.4, 1.5, 1.2)):
        ell(p, cx, cy, rx, ry, "rockL")
    p.rect(6, 4, 2, 1, "wall")
    p.rect(6, 5, 1, 1, "wall")
    p.set(9, 4, "vegL")
    p.set(14, 9, "vegD")
    p.anchor = (10, 8)
    return p


# ------------------------------------------------------------------ specs --
SPECS = [
    ("fauna.pelicano.posado", ["fauna", "bird", "pelican", "perched"],
     16, 22, 2, False, pelican_perched),
    ("fauna.pelicano.vuelo", ["fauna", "bird", "pelican", "flying", "water"],
     32, 20, 3, True, pelican_flight),
    ("fauna.gaviota.posada", ["fauna", "bird", "gull", "perched"],
     14, 14, 1, False, gull_perched),
    ("fauna.gaviota.vuelo", ["fauna", "bird", "gull", "flying", "shorebreak"],
     18, 12, 3, True, gull_flight),
    ("fauna.iguana.roca", ["fauna", "reptile", "iguana", "rock"],
     22, 12, 1, False, iguana_rock),
    ("fauna.cangrejo", ["fauna", "crab", "tideline"],
     12, 10, 2, True, crab),
    ("fauna.perro.pie", ["fauna", "dog", "standing", "sand"],
     16, 16, 1, False, dog_standing),
    ("fauna.perro.echado", ["fauna", "dog", "lying", "shade"],
     18, 10, 1, False, dog_lying),
    ("fauna.tortuga", ["fauna", "turtle", "upper-beach"],
     20, 16, 1, False, turtle),
]


# ------------------------------------------------------------- placements --
# Where the animals stand, in the painter's (s, d) metres: s runs along the
# waterline from the north end of Zicatela to Punta Zicatela (and negative west
# into the bay), d is metres inland from the drawn waterline. Positions are
# hand-picked art direction, clustered where the animals belong and absent for
# long stretches: these are punctuation, not a zoo. Both the painter (baked into
# the world) and bake.py (the app's runtime table) read this one list, so a
# static pelican and a flying one can never drift apart.
PLACEMENTS = [
    # pelicans: the rocks of the Punta, Piedra de la Iguana, the north end
    ("fauna.pelicano.posado", 3496, 9),
    ("fauna.pelicano.posado", 3556, 12),
    ("fauna.pelicano.posado", 1066, 8),
    # ...and two riding the swell off the middle and the river side
    ("fauna.pelicano.vuelo", 2864, -51),
    ("fauna.pelicano.vuelo", 3652, -85),
    # gulls: on the dry sand and the rocks
    ("fauna.gaviota.posada", 742, 36),
    ("fauna.gaviota.posada", 1518, 58),
    ("fauna.gaviota.posada", 2436, 44),
    ("fauna.gaviota.posada", 3258, 30),
    ("fauna.gaviota.posada", 940, 42),
    ("fauna.gaviota.posada", 3552, 22),
    # ...and three over the shorebreak
    ("fauna.gaviota.vuelo", 408, -28),
    ("fauna.gaviota.vuelo", 1244, -42),
    ("fauna.gaviota.vuelo", 2976, -32),
    # iguanas: the rocks at Piedra de la Iguana and the Punta shoulders
    ("fauna.iguana.roca", 1042, 54),
    ("fauna.iguana.roca", 3436, 32),
    ("fauna.iguana.roca", 3496, 30),
    # crabs: the tide line, where the swash leaves them
    ("fauna.cangrejo", 486, 9),
    ("fauna.cangrejo", 1348, 7),
    ("fauna.cangrejo", 2094, 11),
    ("fauna.cangrejo", 2926, 8),
    ("fauna.cangrejo", 3484, 10),
    # dogs: one on the sand, one in an alley
    ("fauna.perro.pie", 842, 42),
    ("fauna.perro.pie", 1602, 266),
    # ...and two lying: the club palapa's shade, and under the dune
    ("fauna.perro.echado", 1168, 113),
    ("fauna.perro.echado", 2004, 63),
    # turtles: upper beach, rare on purpose
    ("fauna.tortuga", 1396, 68),
    ("fauna.tortuga", 2788, 62),
]


def placements_from(rows, specs, seed):
    """A kit's placement table with its generated pose, phase and flags.

    `rows` is the hand-authored list and `specs` says which ids are animated
    and how many frames each has. A row is either `(id, s, d)` — `s` is an
    absolute along-shore metre — or `(id, place, ds, d)`, where `place` is one
    of the bay anchors (`GEO.bay` in the painter, `BAY_S` in bake.py) and `ds`
    is the offset in metres from that anchor. The bay is laid out in each
    board's own along-shore frame, so a bay placement can only be pinned to an
    anchor; an absolute `s` is the Zicatela corridor's own axis. The stream is
    seeded, so the poses and phases are stable across runs; both the painter
    and bake.py read the result, and the people kit reuses this function.
    """
    rnd = Rand(seed)
    animated = {pid: anim for pid, _t, _w, _h, _f, anim, _p in specs}
    frames = {pid: fr for pid, _t, _w, _h, fr, _a, _p in specs}
    out = []
    for row in rows:
        if len(row) == 3:
            pid, s, d = row
            place = ""
        else:
            pid, place, s, d = row
        is_animated = animated[pid]
        count = frames[pid]
        # one pose per placement for a static multi-pose sprite; the animated
        # frames are driven at runtime, so they always start on frame 0
        frame = 0 if is_animated else rnd.below(count)
        phase = round(rnd.rand(), 4) if is_animated else 0.0
        out.append({"id": pid, "place": place, "s": s, "d": d,
                    "frame": frame, "phase": phase, "animated": is_animated})
    return out


def placements():
    """The placement table with its generated pose, phase and flags."""
    return placements_from(PLACEMENTS, SPECS, PLACE_SEED)


# ------------------------------------------------------------------ atlas --
def build_atlas(built):
    cell_w = max(w * frames for _pid, _t, w, _h, frames, _a, _p in built)
    cell_h = max(h for _pid, _t, _w, h, _f, _a, _p in built)
    rows_n = (len(built) + GRID_COLS - 1) // GRID_COLS
    at_w = GRID_COLS * cell_w + (GRID_COLS - 1) * GUTTER
    at_h = rows_n * cell_h + (rows_n - 1) * GUTTER
    grid = [[(0, 0, 0, 0)] * at_w for _ in range(at_h)]
    index = []

    for i, (pid, tags, w, h, frames, animated, paint) in enumerate(built):
        cx = (i % GRID_COLS) * (cell_w + GUTTER)
        cy = (i // GRID_COLS) * (cell_h + GUTTER)
        ox = cx + (cell_w - w * frames) // 2
        oy = cy + (cell_h - h) // 2
        first = paint(0)
        ax, ay = first.anchor
        for f in range(frames):
            frame_prop = paint(f)
            assert (frame_prop.w, frame_prop.h) == (w, h), \
                "%s frame %d is not %dx%d" % (pid, f, w, h)
            for y in range(h):
                for x in range(w):
                    colour = frame_prop.px[y][x]
                    if colour is not None:
                        grid[oy + y][ox + f * w + x] = COL[colour] + (255,)
        index.append({"id": pid, "x": ox, "y": oy, "w": w, "h": h,
                      "anchorX": ox + ax, "anchorY": oy + ay,
                      "tags": list(tags), "frames": frames,
                      "animated": bool(animated)})
    return at_w, at_h, cell_w, cell_h, grid, index


# ---------------------------------------------------------------- preview --
def build_preview(built, index, title="FAUNA 4X  FRAMES + SILHOUETTES",
                  label_w=214):
    scale = 4
    margin = 10
    group_gap = 18
    row_gap = 10
    widest = max(w * frames * scale for _p, _t, w, _h, frames, _a, _q in built)
    width = margin * 2 + label_w + widest + group_gap + widest
    height = margin * 2 + 14
    for _pid, _t, _w, h, frames, _a, _p in built:
        height += max(h * scale, 34) + row_gap
    sh = Sheet(width, height, "night")
    sh.text(margin, margin, title, 2, "white")

    y = margin + 14
    for i, (pid, _tags, w, h, frames, animated, paint) in enumerate(built):
        sh.text(margin, y + 2, pid.upper(), 2, "white")
        kind = "ANIM" if animated else "STATIC"
        sh.text(margin, y + 13, "%dX%d  %d FRAME%s  %s" % (
            w, h, frames, "" if frames == 1 else "S", kind), 1, "gold")
        x = margin + label_w
        for f in range(frames):
            sh.checker(x, y, w * scale, h * scale, "sandMid", "sand", step=9)
            sh.prop(x, y, paint(f), scale)
            x += w * scale + 4
        # the same frames as flat silhouettes: the read must survive the blob
        x += group_gap
        for f in range(frames):
            frame_prop = paint(f)
            flat = Prop(w, h)
            for fy in range(h):
                for fx in range(w):
                    if frame_prop.px[fy][fx] is not None:
                        flat.px[fy][fx] = "night"
            sh.checker(x, y, w * scale, h * scale, "sandMid", "sand", step=9)
            sh.prop(x, y, flat, scale)
            x += w * scale + 4
        y += max(h * scale, 34) + row_gap
    return sh


# ------------------------------------------------------------- silhouette --
def silhouette_components(p):
    """8-connected components of the opaque pixels of one frame.

    Diagonal contact is how pixel art joins a one-pixel limb to a body, so 8
    connectivity is the honest reading of "one black blob" here."""
    seen = [[False] * p.w for _ in range(p.h)]
    count = 0
    for y in range(p.h):
        for x in range(p.w):
            if p.px[y][x] is None or seen[y][x]:
                continue
            count += 1
            stack = [(x, y)]
            seen[y][x] = True
            while stack:
                cx, cy = stack.pop()
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1),
                               (1, 1), (1, -1), (-1, 1), (-1, -1)):
                    nx, ny = cx + dx, cy + dy
                    if (0 <= nx < p.w and 0 <= ny < p.h
                            and not seen[ny][nx] and p.px[ny][nx] is not None):
                        seen[ny][nx] = True
                        stack.append((nx, ny))
    return count


# ------------------------------------------------------------------- main --
def run_kit(prefix, title, built, placed, frame_ms=FRAME_MS, stats=False,
            label_w=214):
    """Build one cut-out kit: atlas, index, preview, placement table, checks.

    Shared by the fauna kit and the people kit, so both are drawn, indexed,
    previewed and validated by the same pipeline and cannot drift apart in
    conventions. Returns 0 when every check passes (it raises otherwise).
    """
    OUT.mkdir(parents=True, exist_ok=True)

    at_w, at_h, cell_w, cell_h, grid, index = build_atlas(built)
    write_png_rgba(OUT / (prefix + ".png"), at_w, at_h, grid)
    (OUT / (prefix + ".json")).write_text(
        json.dumps({"props": index}, indent=1) + "\n", encoding="utf-8")
    sh = build_preview(built, index, title, label_w)
    write_png_rgba(OUT / (prefix + "-preview.png"), sh.w, sh.h,
                   [[c + (255,) for c in row] for row in sh.rows])
    table = {"frameMs": frame_ms, "placements": placed}
    (OUT / (prefix + "-placements.json")).write_text(
        json.dumps(table, indent=1) + "\n", encoding="utf-8")

    ids = [e["id"] for e in index]
    assert len(ids) == len(set(ids)), "duplicate %s id" % prefix
    owned = [[0] * at_w for _ in range(at_h)]
    for i, entry in enumerate(index):
        strip_w = entry["w"] * entry["frames"]
        for y in range(entry["y"], entry["y"] + entry["h"]):
            for x in range(entry["x"], entry["x"] + strip_w):
                owned[y][x] += 1
    overlap = sum(1 for row in owned for n in row if n > 1)
    filled = sum(1 for row in owned for n in row if n == 1)
    off_pal = sum(1 for row in grid for c in row
                  if c[3] and c[:3] not in PALETTE_RGB)
    anchors_ok = all(e["x"] <= e["anchorX"] < e["x"] + e["w"] and
                     e["y"] <= e["anchorY"] < e["y"] + e["h"] for e in index)
    gap_ok = True
    for i, a in enumerate(index):
        aw = a["w"] * a["frames"]
        for b in index[i + 1:]:
            bw = b["w"] * b["frames"]
            if (a["x"] - 1 < b["x"] + bw and b["x"] < a["x"] + aw + 1 and
                    a["y"] - 1 < b["y"] + b["h"] and b["y"] < a["y"] + a["h"] + 1):
                gap_ok = False
    assert overlap == 0, "atlas entries overlap"
    assert off_pal == 0, "off-palette pixel"
    assert anchors_ok, "anchor outside its own frame rect"
    assert gap_ok, "entries closer than a 1 px gutter"
    assert len(index) == len(built)

    # every frame must read as one black blob: the silhouette carries the art
    for i, (pid, _t, _w, _h, frames, _a, paint) in enumerate(built):
        for f in range(frames):
            comps = silhouette_components(paint(f))
            assert comps == 1, "%s frame %d has %d silhouette pieces" % (
                pid, f, comps)

    anim = sum(1 for e in index if e["animated"])
    print("%s: %d sprites (%d animated)  atlas: %dx%d px  "
          "(cell %dx%dpx, %dpx gutter, %d per row)"
          % (prefix, len(index), anim, at_w, at_h, cell_w, cell_h, GUTTER,
             GRID_COLS))
    print("palette: %d board colours, off-palette px: %d" % (len(PALETTE_RGB), off_pal))
    print("index: %d ids, %d unique; %d filled px, %d overlaps, 1px gutter: %s, "
          "anchors inside: %s" % (len(ids), len(set(ids)), filled, overlap,
                                  gap_ok, anchors_ok))
    for i, e in enumerate(index):
        px = 0
        for f in range(e["frames"]):
            frame_prop = built[i][6](f)
            px += sum(1 for row in frame_prop.px for c in row if c is not None)
        print("  %-24s %2dx%-2d %dx%d frame(s) %-6s anchor %3d,%3d  %4d px"
              % (e["id"], e["w"], e["h"], e["frames"], e["w"] * e["frames"],
                 "anim" if e["animated"] else "static",
                 e["anchorX"], e["anchorY"], px))
    print("placements: %d (%d static, %d animated) · frame %d ms"
          % (len(placed),
             sum(1 for x in placed if not x["animated"]),
             sum(1 for x in placed if x["animated"]), frame_ms))
    if stats:
        for x in placed:
            print("  %-24s s %7.1f  d %6.1f  frame %d  phase %.3f"
                  % (x["id"], x["s"], x["d"], x["frame"], x["phase"]))
    return 0


def main(argv):
    stats = "--stats" in argv[1:]
    built = [(pid, tags, w, h, frames, animated, paint)
             for pid, tags, w, h, frames, animated, paint in SPECS]
    return run_kit("fauna", "FAUNA 4X  FRAMES + SILHOUETTES", built,
                   placements(), stats=stats)


if __name__ == "__main__":
    sys.exit(main(sys.argv))
