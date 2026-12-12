#!/usr/bin/env python3
"""Zicatela people kit (PXM Adventure World).

    python3 design/zicatela-world/.build/art/people.py [--stats]

Writes out/people.png (one atlas of cut-out figures and their beach objects,
1 px gutter, RGBA), out/people.json (the index), out/people-preview.png (every
sprite at 4x on a sand checkerboard with a legend, each animation's frames side
by side, and the same frames again as flat black silhouettes) and
out/people-placements.json (where each one stands in along-shore metres,
shared by the painter and the bake).

The palette, the PRNG, the cut-out/atlas/preview machinery and every check come
from the fauna kit (fauna.py), which takes them from the prop kit (props.py) and
the terrain kit (tiles.py): terrain, props, animals, people and their kit are
drawn, indexed and previewed by one pipeline.

A person seen from directly overhead is shoulders, a head and the cast of their
posture: the width of the shoulders, where the head sits over them, where the
arms are, and whether the legs show in front (seated), behind (walking) or not
at all (standing). There is no face, ever: the head is the top of the head, so
it is hair or a hat, and no eyes or mouth are drawn at any size. Each figure
carries one flat clothing colour and one warm skin tone; the hats are straw
because a hat is the clearest "this is a person" shape from above.
"""

import sys
from pathlib import Path

sys.dont_write_bytecode = True      # never drop a __pycache__ into the art dir
from fauna import (FRAME_MS, OUT, Prop, Rand, ell, blob, limb,   # noqa: E402
                   run_kit, placements_from)

HERE = Path(__file__).resolve().parent
PLACE_SEED = 0x9E0F1E5   # pose + phase stream: the positions are authored
SLOW_MS = 900            # people walk slower than birds flap

SKIN = "dirt"            # the one warm skin tone, never a gradient
HAIR = "night"
STRAW = "gold"
STRAW_DK = "sandWet"


def dilate(p, colour):
    """Grow the opaque silhouette one pixel along the four axes.

    A hand-walked ellipse ring breaks into isolated pixels at this size, so the
    foam collars and the water line are grown from the body itself: every new
    pixel is four-adjacent to a body pixel, which keeps the splash one piece
    and makes it hug the figure instead of floating around it.
    """
    grown = []
    for y in range(p.h):
        for x in range(p.w):
            if p.px[y][x] is None:
                continue
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < p.w and 0 <= ny < p.h and p.px[ny][nx] is None:
                    grown.append((nx, ny))
    for x, y in grown:
        p.px[y][x] = colour


# ------------------------------------------------------------- the figures --
def tumbado(frame):
    """26x12, someone asleep on a towel, their hat pulled over their face.

    A person lying still is the longest silhouettes a beach has: the hat is the
    wide end, the shoulders and back the middle, the legs and the two arms
    splayed past the towel onto the sand. The towel is shorter than the person
    on purpose, so the black blob reads as a body on a cloth and not as a rug.
    """
    p = Prop(26, 12)

    # the towel: soft ends, a turquoise border along the long edges and a
    # stripe at each end, so the cloth reads on sand this pale
    ell(p, 9.0, 5.8, 2.4, 4.6, "white")
    ell(p, 18.0, 5.8, 2.4, 4.6, "white")
    p.rect(9, 1, 9, 10, "white")
    p.hline(8, 1, 11, "turq")
    p.hline(8, 10, 11, "turq")
    p.vline(9, 2, 8, "wallS")
    p.vline(17, 2, 8, "wallS")
    p.vline(9, 1, 1, "turq")
    p.vline(9, 10, 1, "turq")

    # the person, face down, head to the inland end
    limb(p, 6.2, 3.4, 3.4, 1.6, SKIN)              # the arms, out on the sand
    p.set(3, 1, SKIN)
    limb(p, 6.2, 8.2, 3.4, 9.8, SKIN)
    p.set(3, 10, SKIN)
    p.rect(14, 3, 7, 2, SKIN)                      # the legs, off the towel
    p.rect(21, 3, 2, 2, SKIN)
    p.rect(14, 6, 7, 2, SKIN)
    p.rect(21, 6, 2, 2, SKIN)
    ell(p, 5.6, 5.8, 2.5, 2.6, "roof")             # shoulders and back
    ell(p, 9.4, 5.8, 2.4, 2.2, "roof")
    ell(p, 12.4, 5.8, 2.0, 2.2, "roof")            # the hips, same flat colour

    # the hat, over the head: no face is ever drawn, and none is needed
    ell(p, 3.8, 5.8, 2.5, 2.1, STRAW)
    p.set(1, 6, STRAW_DK)
    p.set(6, 7, STRAW_DK)
    ell(p, 3.8, 5.6, 1.2, 0.9, "warm")
    p.anchor = (12, 6)
    return p


def orilla(frame):
    """12x14, someone standing at the waterline looking at the sea.

    Standing still, seen from above, is the most compact a person gets: a wide
    shoulder mass, the head just forward of it and the two arms hanging. The
    arms bow out to the edges of the cell so there is a pixel of sand between
    each arm and the torso: that negative space is what reads as "someone
    standing" at 1:1, where a solid blob would read as a stone.
    """
    p = Prop(12, 14)

    ell(p, 6.0, 5.4, 3.3, 2.9, "turq")             # shoulders, one flat colour
    limb(p, 3.4, 3.4, 1.2, 6.4, SKIN)              # the arms, clear of the body
    limb(p, 1.2, 6.4, 1.2, 9.9, SKIN)
    limb(p, 8.6, 3.4, 10.8, 6.4, SKIN)
    limb(p, 10.8, 6.4, 10.8, 9.9, SKIN)
    ell(p, 6.0, 10.2, 2.0, 2.0, HAIR)              # the head, facing the water
    p.anchor = (6, 6)
    return p


def pareja(frame):
    """24x12, a couple walking the shore, hands clasped, two frames.

    They walk one half a step behind the other, arms at full stretch to the
    clasped hands in the middle: those hands are what keeps the pair one
    silhouette, so a black blob says "two people together" instead of two blobs
    that happen to be close. One wears terracotta and one blue so the two read
    apart at 1:1; the trailing legs swap between frames.
    """
    p = Prop(24, 12)
    swap = 1 if frame == 0 else -1

    def walker(cx, cy, cloth, swing):
        # the legs trail behind the walker, inland of them
        for i, (x0, y0, x1, y1) in enumerate((
                (cx - 2.0, cy - 1.4, cx - 4.4, cy - 2.2),
                (cx - 2.0, cy + 1.4, cx - 3.8, cy + 2.4))):
            reach = swap * 0.8 if (i == 0) else -swap * 0.8
            limb(p, x0, y0, x1 + reach * swing, y1, SKIN)
            p.set(int(round(x1 + reach * swing)), int(round(y1)), SKIN)
        ell(p, cx, cy, 2.7, 3.2, cloth)              # shoulders and back
        ell(p, cx + 2.6, cy, 1.8, 1.9, HAIR)         # the head, walking forward
        limb(p, cx + 1.0, cy - 2.2, cx + 3.2, cy - 2.8 - swap * 0.6, SKIN)
        p.set(int(round(cx + 3.2)), int(round(cy - 2.8 - swap * 0.6)), SKIN)

    walker(5.0, 6.0, "roof", 1)
    walker(16.6, 6.0, "ocMid", -1)

    # the clasped hands, one warm pixel each, meeting in the middle
    limb(p, 7.6, 8.2, 11.0, 8.6, SKIN)
    p.set(11, 9, SKIN)
    limb(p, 14.2, 8.2, 12.0, 8.6, SKIN)
    p.set(12, 9, SKIN)
    p.anchor = (11, 6)
    return p


def tablista(frame):
    """12x20, a surfer walking to the water with a board under one arm.

    The board is the long pale shape along the walking axis; the surfer walks
    beside it with a hand on the rail, so the pair is unmistakeable from above.
    The legs trail inland and swap between frames; the board barely moves,
    which is how someone carries one.
    """
    p = Prop(12, 20)

    # the board: nose inland, tail to the sea, one pale deck and a stringer
    ell(p, 3.4, 4.2, 2.4, 3.0, "foam")
    p.rect(1, 6, 5, 10, "foam")
    ell(p, 3.4, 16.6, 2.0, 2.2, "foam")
    p.vline(1, 6, 10, "wallS")
    p.vline(5, 6, 10, "wallS")
    p.vline(3, 3, 12, STRAW)                        # the stringer
    p.set(2, 2, "turq")                             # the nose
    p.set(3, 2, "turq")
    p.set(2, 3, "ocSh")
    p.set(3, 18, "wallS")
    p.set(2, 18, HAIR)                              # the leash string

    # the surfer
    swap = 0.9 if frame else 0.0
    for i, (x0, y0, x1, y1) in enumerate(((8.4, 9.6, 8.0, 6.8),
                                          (10.6, 9.6, 10.8, 7.2))):
        reach = swap if i == 0 else -swap
        limb(p, x0, y0, x1 + reach, y1, SKIN)
        p.set(int(round(x1 + reach)), int(round(y1)), SKIN)
    ell(p, 9.0, 11.8, 2.5, 2.8, "sun")              # shoulders
    ell(p, 9.2, 15.2, 1.9, 1.8, HAIR)               # the head, walking seaward
    limb(p, 6.8, 12.6, 5.2, 12.4, SKIN)             # the arm on the board
    p.set(5, 12, SKIN)
    limb(p, 11.2, 11.6, 11.4, 9.0, SKIN)            # the free arm
    p.set(11, 8, SKIN)
    p.anchor = (6, 12)
    return p

def vendedor(frame):
    """14x16, the vendor: a straw hat, one arm out, a cooler at their feet."""
    p = Prop(14, 16)

    ell(p, 5.6, 5.0, 3.0, 3.2, "ocMid")             # shoulders
    limb(p, 2.8, 5.6, 1.8, 8.6, SKIN)               # the arm holding the strap
    p.set(1, 9, SKIN)
    limb(p, 8.4, 5.8, 9.6, 9.2, SKIN)               # the arm out over the cooler
    p.set(10, 9, SKIN)
    ell(p, 5.6, 8.6, 3.2, 2.6, STRAW)               # the sombrero
    p.set(2, 10, STRAW_DK)
    p.set(8, 10, STRAW_DK)
    ell(p, 5.6, 8.4, 1.5, 1.1, "warm")

    # the cooler, in front of them, lid up: the vendor's cue
    p.rect(7, 10, 6, 2, "turq")
    p.hline(7, 10, 6, "foam")
    p.rect(7, 11, 6, 3, "wall")
    p.hline(7, 13, 6, "wallS")
    p.rect(9, 12, 2, 1, HAIR)                       # the latch
    p.set(6, 11, "rockD")                           # a moulded handle
    p.set(13, 11, "rockD")
    p.anchor = (6, 10)
    return p


def sentado(frame):
    """12x12, someone seated at a terrace: a plastic chair and their knees.

    A seated person is the one figure whose legs point at the water from under
    the chair; that, plus the chair's backrest behind them and the armrests at
    their elbows, is the whole read. The hat is on, because a terrace in the sun
    is why they are sitting down.
    """
    p = Prop(12, 12)

    p.rect(2, 0, 8, 2, "ocSh")                       # the chair's backrest
    p.hline(2, 0, 8, "foam")
    p.vline(1, 2, 6, "ocMid")                        # the armrests
    p.vline(10, 2, 6, "ocMid")
    p.set(2, 8, "ocMid")
    p.set(9, 8, "ocMid")

    limb(p, 3.4, 3.6, 2.4, 6.0, SKIN)                # arms on the armrests
    p.set(2, 6, SKIN)
    limb(p, 8.6, 3.6, 9.6, 6.0, SKIN)
    p.set(10, 6, SKIN)
    p.rect(4, 6, 2, 3, SKIN)                         # thighs forward, under the seat
    p.rect(7, 6, 2, 3, SKIN)
    p.set(4, 9, SKIN)                                # feet on the sand
    p.set(5, 9, SKIN)
    p.set(7, 9, SKIN)
    p.set(8, 9, SKIN)
    ell(p, 6.0, 4.0, 2.9, 2.5, "roof")               # shoulders
    ell(p, 6.0, 3.4, 2.4, 1.9, STRAW)                # the straw hat, on
    p.hline(4, 5, 4, STRAW_DK)                     # its brim in shade, one line
    ell(p, 6.0, 3.2, 1.2, 0.9, "warm")
    p.anchor = (6, 6)
    return p


def ninos(frame):
    """18x12, two children: one chasing, one running, two frames.

    The chaser's outstretched arm touches the runner's back, so the pair is one
    silhouette and reads as a pursuit; both are smaller than the adults, with
    the legs out behind them. The frames swap the legs and bob the heads.
    """
    p = Prop(18, 12)
    swap = 1 if frame else -1
    bob = 0 if frame else 1

    # the chaser
    for i, (x0, y0, x1, y1) in enumerate((
            (3.2, 4.8, 1.0, 4.2 + swap * 0.4), (3.2, 7.2, 1.2, 7.8 - swap * 0.4))):
        limb(p, x0, y0, x1 + (swap if i else -swap) * 0.4, y1, SKIN)
        p.set(int(round(x1)), int(round(y1)), SKIN)
    ell(p, 4.4, 6.0, 2.0, 2.1, "sun")
    ell(p, 6.6, 6.0 + bob * 0.2, 1.5, 1.5, HAIR)
    limb(p, 5.6, 6.2, 8.8, 6.4, SKIN)                # the arm reaching out
    p.set(9, 6, SKIN)

    # the runner, just ahead of that hand
    for i, (x0, y0, x1, y1) in enumerate((
            (11.4, 4.6, 9.4, 4.0 - swap * 0.4), (11.4, 7.4, 9.6, 8.0 + swap * 0.4))):
        limb(p, x0, y0, x1 - (swap if i else -swap) * 0.4, y1, SKIN)
        p.set(int(round(x1)), int(round(y1)), SKIN)
    ell(p, 11.2, 6.0, 2.0, 2.1, "ocSh")
    ell(p, 13.4, 6.0 - bob * 0.2, 1.5, 1.5, HAIR)
    limb(p, 12.4, 4.4, 14.2, 3.8, SKIN)              # the leading arm, thrown out
    p.set(15, 4, SKIN)
    p.anchor = (9, 6)
    return p


def banista(frame):
    """12x16, a bather chest-deep in the shorebreak, foam breaking at the chest.

    Only the head, the shoulders and the hands are above water, so the read of
    "in the water and not on it" comes from the thin collar of foam where the
    swell breaks against them: the collar is the body dilated by one pixel, so
    it touches the figure everywhere and the splash is one piece with them.
    """
    p = Prop(12, 16)

    def body():
        ell(p, 6.0, 9.2, 3.2, 2.4, SKIN)            # the shoulders, bare
        limb(p, 3.2, 9.0, 1.8, 11.0, SKIN)          # arms out at the surface
        p.set(1, 11, SKIN)
        limb(p, 8.8, 9.0, 10.2, 11.0, SKIN)
        p.set(10, 11, SKIN)
        ell(p, 6.0, 12.2, 2.1, 2.0, HAIR)           # wet hair

    body()
    dilate(p, "foam")                               # the collar of broken water
    body()
    p.set(6, 15, "white")                           # the crest, brightest seaward
    p.set(7, 15, "foam")
    p.set(1, 12, "white")
    p.set(10, 12, "white")
    p.anchor = (6, 9)
    return p


# ------------------------------------------------------------ the beach kit --
def nevera(frame):
    """12x10, a cooler seen from above: a turquoise lid in a pale body."""
    p = Prop(12, 10)
    p.rect(1, 1, 10, 8, "wall")
    p.hline(1, 1, 10, "white")                      # the lit north edge
    p.hline(1, 8, 10, "wallS")                      # the south side in shade
    p.rect(2, 2, 8, 6, "turq")
    p.hline(2, 2, 8, "foam")
    p.hline(2, 7, 8, "ocSh")
    p.rect(5, 7, 2, 1, HAIR)                        # the latch
    p.set(1, 4, "rockD")                            # moulded handles
    p.set(10, 4, "rockD")
    p.anchor = (6, 5)
    return p


def toalla(frame):
    """22x14, a beach towel laid flat, stripes at both ends.

    A towel left on the sand is a colour block or it is nothing: at map scale a
    white cloth on this pale sand disappears, so the towel is the turquoise one
    and its ends are woven in cream.
    """
    p = Prop(22, 14)
    ell(p, 3.5, 7.0, 2.6, 5.4, "turq")
    ell(p, 18.5, 7.0, 2.6, 5.4, "turq")
    p.rect(3, 2, 16, 11, "turq")
    p.hline(3, 2, 16, "ocSh")                       # the woven edges, in shade
    p.hline(3, 12, 16, "ocSh")
    p.vline(3, 3, 9, "wall")                        # the stripes at both ends
    p.vline(4, 3, 9, "wall")
    p.vline(17, 3, 9, "wall")
    p.vline(18, 3, 9, "wall")
    p.vline(10, 3, 9, "foam")                       # a third stripe down the middle
    p.set(10, 7, "ocSh")                            # the fold
    p.set(11, 7, "ocSh")
    p.set(11, 8, "ocSh")
    p.anchor = (11, 7)
    return p


def cubo(frame):
    """10x8, a bucket with its handle up and a spade stuck in the sand."""
    p = Prop(10, 8)
    ell(p, 3.4, 4.4, 2.7, 2.5, "sun")               # the bucket's rim, from above
    ell(p, 3.4, 4.4, 1.7, 1.5, "roofS")             # the dark water inside
    p.set(1, 3, "warm")                             # the lit rim
    p.set(2, 2, "warm")
    p.set(3, 2, "warm")
    p.set(4, 3, "warm")
    p.line(1, 2, 6, 6, "wall")                      # the handle, flipped up and over
    p.set(6, 6, "wallS")
    p.rect(6, 3, 3, 3, "foam")                      # the spade's blade
    p.set(8, 5, "wallS")
    limb(p, 7.4, 2.6, 8.2, 0.6, "gold")             # its shaft
    p.rect(8, 0, 2, 1, "rockD")                     # the D handle
    p.anchor = (4, 4)
    return p


def lancha(frame):
    """40x18, a panga beached stern-inland, bow to the sand: top-down hull."""
    w, h = 40, 18
    p = Prop(w, h)

    half = []
    for x in range(w):
        if x < 3 or x > 38:
            half.append(None)
        elif x <= 29:
            half.append(6.2 if x >= 5 else 5.6)
        else:
            t = (x - 29) / 9.0
            half.append(6.2 * (1.0 - 0.955 * t * t))
    for x, half_w in enumerate(half):
        if half_w is None:
            continue
        top = int(round(8.5 - half_w))
        bot = int(round(8.5 + half_w))
        for y in range(top, bot + 1):
            p.set(x, y, "wall")
        p.set(x, top, "white")                      # the lit gunwale
        p.set(x, bot, "wallS")                      # the one in shade
    # the transom, squared off, and the fine bow entry
    p.vline(3, 3, 12, "wallS")
    p.set(39, 8, "wall")
    p.set(38, 8, "white")

    # the floorboards: dark bilge, then a lit strake down the middle
    for x in range(5, 33):
        half_w = 6.2 if x <= 29 else 6.2 * (1.0 - 0.955 * ((x - 29) / 9.0) ** 2)
        top = int(round(8.5 - half_w)) + 2
        bot = int(round(8.5 + half_w)) - 2
        for y in range(top, bot + 1):
            p.set(x, y, "ocMid" if y < 9 else "night")
    p.hline(6, 8, 24, "ocSh")                       # the lit strake
    # the foredeck, closed at the bow
    for x in range(33, 39):
        half_w = 6.2 * (1.0 - 0.955 * ((x - 29) / 9.0) ** 2)
        top = int(round(8.5 - half_w)) + 1
        if top <= 8:
            p.rect(x, top, 1, 9 - top, "wallS")
    # three thwarts across
    for tx in (11, 19, 27):
        p.rect(tx, 5, 2, 8, "dirt")
        p.vline(tx + 1, 5, 8, "dirtD")
        p.set(tx, 4, "sandWet")
    # an oar along the inland gunwale and a fuel tank under the stern thwart
    p.line(7, 4, 17, 3, "sandWet")
    p.set(8, 3, "sandWet")
    p.rect(7, 12, 2, 2, "sun")
    # the outboard on the transom: cowling, leg and tiller
    p.rect(0, 6, 3, 5, HAIR)
    p.set(1, 6, "rockL")
    p.set(1, 7, "rockL")
    p.rect(0, 9, 2, 2, "rockD")
    p.line(3, 7, 5, 7, "rockL")
    p.set(5, 8, "rockD")
    p.anchor = (20, 9)
    return p


def tabla(frame):
    """8x22, a board stood on its tail in the sand, nose inland."""
    p = Prop(8, 22)
    ell(p, 3.4, 3.6, 2.2, 3.0, "foam")              # the nose
    p.rect(1, 5, 5, 11, "foam")
    p.vline(1, 5, 11, "wallS")                      # the rails
    p.vline(5, 5, 11, "wallS")
    p.vline(3, 3, 13, STRAW)                        # the stringer
    p.set(2, 1, "turq")                             # the nose tip
    p.set(3, 1, "turq")
    p.set(2, 2, "ocSh")
    p.set(2, 15, HAIR)                              # the leash string
    # the tail, buried in the sand it was stood in
    p.rect(1, 16, 5, 2, "wallS")
    p.rect(0, 18, 7, 2, "sandWet")
    p.set(1, 17, "sandWet")
    p.set(5, 17, "sandWet")
    p.set(1, 19, "sandMid")
    p.set(2, 20, "sandMid")
    p.set(4, 19, "sandMid")
    p.set(5, 20, "sandMid")
    p.set(6, 19, "sandWet")
    p.set(3, 18, "sandDk")
    p.set(4, 18, "sandDk")
    p.anchor = (3, 18)
    return p


# ------------------------------------------------------------------ specs --
SPECS = [
    ("people.tumbado", ["people", "lying", "towel", "sunbathing"],
     26, 12, 1, False, tumbado),
    ("people.orilla", ["people", "standing", "waterline"],
     12, 14, 1, False, orilla),
    ("people.pareja", ["people", "couple", "walking", "shore"],
     24, 12, 2, True, pareja),
    ("people.tablista", ["people", "surfer", "walking", "board", "water"],
     12, 20, 2, True, tablista),
    ("people.vendedor", ["people", "vendor", "cooler", "access"],
     14, 16, 1, False, vendedor),
    ("people.sentado", ["people", "seated", "chair", "terrace"],
     12, 12, 1, False, sentado),
    ("people.ninos", ["people", "children", "playing", "palapa"],
     18, 12, 2, True, ninos),
    ("people.banista", ["people", "bather", "shorebreak", "water"],
     12, 16, 1, False, banista),
    ("object.nevera", ["object", "cooler", "beach"],
     12, 10, 1, False, nevera),
    ("object.toalla", ["object", "towel", "flat", "beach"],
     22, 14, 1, False, toalla),
    ("object.cubo", ["object", "bucket", "spade", "children"],
     10, 8, 1, False, cubo),
    ("object.lancha", ["object", "boat", "panga", "beached"],
     40, 18, 1, False, lancha),
    ("object.tabla", ["object", "board", "standing", "sand"],
     8, 22, 1, False, tabla),
]


# ------------------------------------------------------------- placements --
# Where the people and their kit stand, in the painter's (s, d) metres. A row
# is (id, s, d) on the Zicatela corridor's own axis, or (id, place, ds, d) for
# the bay, whose along-shore frame differs per board: there the row hangs off
# a named anchor (the painter's GEO.bay / bake.py's BAY_S) by `ds` metres.
# d is metres inland from the waterline, so a bather sits just on the dry side
# (+d a few metres above the swash) or in the shorebreak (-d), and the
# sunbathers sit up the beach where the palapas are.
#
# The positions are hand-picked art direction: clusters where the palapas and
# the accesses are (the town front on Zicatela, the two town beaches in the
# bay), single figures on the long empty stretches, and the bay busier than
# Zicatela, which is wilder. Nothing is placed within 20 m of anything else in
# the same family unless the group is the point (a couple, a game, a terrace).
PLACEMENTS = [
    # ---- Zicatela: the north access and the Columpios corner ----
    ("people.orilla", 580, 7),          # standing at the swash
    ("people.banista", 622, -15),       # in the shorebreak, off the access
    ("people.vendedor", 986, 30),       # the vendor at the Columpios access
    ("object.nevera", 1014, 44),        # ... and the cooler at their elbow
    ("people.pareja", 880, 14),         # walking the shore, north of the club

    # ---- the club corner: the crowded bit, and still only a handful ----
    ("people.orilla", 1180, 7),
    ("people.tumbado", 1172, 36),       # on a towel above the club
    ("object.toalla", 1206, 54),        # the spare towel, laid out uphill
    ("people.ninos", 1216, 33),         # the children of the palapa row
    ("object.cubo", 1250, 44),          # their bucket, half a screen away
    ("people.sentado", 1172, 124),      # the club terrace, behind the dune
    ("people.sentado", 1194, 127),
    ("people.tablista", 1476, 21),      # heading down to the water at the access

    # ---- the north-of-mid access and the second palapa corner ----
    ("people.orilla", 1560, 6),
    ("people.banista", 1512, -15),
    ("object.tabla", 1440, 30),         # a board stood up in the sand
    ("object.nevera", 1462, 34),
    ("people.tumbado", 1706, 40),
    ("object.toalla", 1740, 54),

    # ---- the empty middle: one bather, one couple, the one panga ----
    ("people.orilla", 2280, 6),
    ("people.banista", 2252, -16),
    ("people.pareja", 2420, 13),
    ("object.lancha", 2360, 27),        # the only beached panga, on the empty sand

    # ---- the barrio at the Punta: a bather and a surfer, and that is all ----
    ("people.orilla", 3100, 7),
    ("people.tablista", 3308, 18),
    ("object.tabla", 3330, 26),

    # ---- the bay: Playa Marinero, busier than Zicatela ----
    ("people.orilla", "marinero", 18, 7),
    ("people.orilla", "marinero", -16, 7),
    ("people.orilla", "marinero", 50, 6),
    ("people.banista", "marinero", 20, -16),
    ("people.banista", "marinero", -40, -15),
    ("people.pareja", "marinero", -64, 14),
    ("people.tumbado", "marinero", -20, 32),
    ("object.toalla", "marinero", 8, 50),
    ("people.ninos", "marinero", -58, 33),
    ("object.cubo", "marinero", -96, 46),
    ("people.vendedor", "marinero", 34, 29),
    ("object.nevera", "marinero", 62, 42),
    ("people.sentado", "marinero", 34, 90),      # the Marinero terrace
    ("people.sentado", "marinero", 18, 92),
    ("people.tablista", "marinero", -96, 20),
    ("object.tabla", "marinero", -78, 32),

    # ---- the bay: Playa Principal ----
    ("people.orilla", "principal", 20, 7),
    ("people.orilla", "principal", -14, 7),
    ("people.orilla", "principal", 52, 6),
    ("people.banista", "principal", 24, -16),
    ("people.pareja", "principal", 82, 14),
    ("people.tumbado", "principal", 72, 36),
    ("object.toalla", "principal", 104, 50),
    ("people.ninos", "principal", -20, 33),
    ("people.vendedor", "principal", -50, 29),
    ("object.nevera", "principal", -78, 42),
    ("people.sentado", "principal", -28, 92),    # the Principal palapa terrace
    ("people.sentado", "principal", -44, 94),

    # ---- the quiet coves: one figure each, and half the beach unused ----
    ("people.tumbado", "angelito", 2, 26),
    ("object.cubo", "angelito", -26, 42),
    ("object.tabla", "carrizalillo", 4, 28),     # one board, no one around
]


def placements():
    """The placement table with its generated pose, phase and flags."""
    return placements_from(PLACEMENTS, SPECS, PLACE_SEED)


# ------------------------------------------------------------------- main --
def main(argv):
    stats = "--stats" in argv[1:]
    built = [(pid, tags, w, h, frames, animated, paint)
             for pid, tags, w, h, frames, animated, paint in SPECS]
    return run_kit("people", "PEOPLE 4X  FRAMES + SILHOUETTES", built,
                   placements(), frame_ms=SLOW_MS, stats=stats, label_w=252)


if __name__ == "__main__":
    sys.exit(main(sys.argv))
