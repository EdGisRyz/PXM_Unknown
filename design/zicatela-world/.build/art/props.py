#!/usr/bin/env python3
"""Zicatela coastal props and building kit (PXM Adventure World).

    python3 design/zicatela-world/.build/art/props.py [--stats]

Writes out/props.png (one atlas of cut-out props), out/props.json (index with
ground anchors), out/props-preview.png (every prop at 4x on a checkerboard,
with a legend) and out/props-scene.png (a 320x240 proof: real terrain sampled
from out/tiles.png, every prop on its ground anchor, compositor drop shadows,
near props drawn over far ones).

Standard library only and seeded, so two runs are byte-identical. The palette,
the mulberry32 clone, the ordered dither and the PNG writer all come from the
terrain kit (tiles.py), which keeps props and terrain drawn by the same hand.
Every pixel is a palette entry or transparent — intermediate tones are ordered
dither between two palette entries, never a blend. No cast shadows are painted
into a prop (the map owns those): only each object's own lit top and shaded
underside. The proof scene adds those shadows itself.

The map is a strict top-down (zenithal) view, so every building is drawn from
directly above with the 16-bit convention: the roof is the building, with a
ridge, a lit north plane and a shaded south plane, and at most four pixels of
south wall show under the eave (a dark eave line, the wall in its own shade and
the doorway gap). A front elevation is never drawn.
"""

import json
import math
import struct
import sys
import zlib
from pathlib import Path

sys.dont_write_bytecode = True      # never drop a __pycache__ into the art dir
from tiles import COL, DIGITS, PALETTE_RGB, Rand, bay8, lattice  # noqa: E402

HERE = Path(__file__).resolve().parent
OUT = HERE / "out"
GUTTER = 1                # px between atlas entries
GRID_COLS = 6             # props per atlas row


# ------------------------------------------------------------- dithering --
def _smooth(t):
    return t * t * (3.0 - 2.0 * t)


def sample_area(lat, x, y, w, h):
    """Smooth bilinear sample of a value lattice stretched over w x h px."""
    n = len(lat)
    fx, fy = x * n / w, y * n / h
    ix, iy = int(fx), int(fy)
    tx, ty = _smooth(fx - ix), _smooth(fy - iy)
    x0, y0 = ix % n, iy % n
    x1, y1 = (x0 + 1) % n, (y0 + 1) % n
    a = lat[y0][x0] * (1 - tx) + lat[y0][x1] * tx
    b = lat[y1][x0] * (1 - tx) + lat[y1][x1] * tx
    return a * (1 - ty) + b * ty


# ------------------------------------------------------------------ prop --
class Prop:
    """A native-resolution cut-out: a w x h grid of palette names or None."""

    def __init__(self, w, h):
        self.w, self.h = w, h
        self.px = [[None] * w for _ in range(h)]
        self.anchor = (w // 2, h - 1)
        self.wall_bands = []        # the south wall strips this prop may show

    def set(self, x, y, c):
        x, y = int(round(x)), int(round(y))
        if 0 <= x < self.w and 0 <= y < self.h:
            self.px[y][x] = c

    def get(self, x, y):
        if 0 <= x < self.w and 0 <= y < self.h:
            return self.px[y][x]
        return None

    def solid(self, x, y):
        return self.get(x, y) is not None

    def rect(self, x, y, w, h, c):
        for j in range(h):
            for i in range(w):
                self.set(x + i, y + j, c)

    def hline(self, x, y, n, c):
        self.rect(x, y, n, 1, c)

    def vline(self, x, y, n, c):
        self.rect(x, y, 1, n, c)

    def line(self, x0, y0, x1, y1, c):
        x0, y0, x1, y1 = int(x0), int(y0), int(x1), int(y1)
        dx, dy = abs(x1 - x0), -abs(y1 - y0)
        sx = 1 if x0 < x1 else -1
        sy = 1 if y0 < y1 else -1
        err = dx + dy
        while True:
            self.set(x0, y0, c)
            if x0 == x1 and y0 == y1:
                return
            e2 = 2 * err
            if e2 >= dy:
                err += dy
                x0 += sx
            if e2 <= dx:
                err += dx
                y0 += sy

    def discs(self, cx, cy, rx, ry, c, rag=0.10):
        for y in range(self.h):
            for x in range(self.w):
                d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2
                if d <= 1.0 + (rag if bay8(x, y) < 0.4 else 0.0):
                    self.set(x, y, c)



def dith(x, y, k):
    return bay8(int(x), int(y)) < k


# --------------------------------------------------------------- foliage --
def foliage_paint(seed, w, h, lumps, base="veg", light="vegM", hi="vegL",
                  dk="vegD", deep="vegDD", rag=0.12, sparkle=6):
    """A union of ellipses shaded like the terrain's moss: lit north crown,
    dithered tonal maps inside, a dark mat of an underside."""
    p = Prop(w, h)
    mask = [[False] * w for _ in range(h)]
    for cx, cy, rx, ry in lumps:
        for y in range(h):
            for x in range(w):
                d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2
                if d <= 1.0 + (rag if bay8(x + 3, y + 5) < 0.34 else 0.0):
                    mask[y][x] = True
    lat = lattice(seed, 8)
    lat2 = lattice(seed ^ 0x77, 4)
    for y in range(h):
        for x in range(w):
            if not mask[y][x]:
                continue
            up = y > 0 and mask[y - 1][x]
            dn = y + 1 < h and mask[y + 1][x]
            if not up:
                p.set(x, y, light if bay8(x, y) < 0.70 else hi)
                continue
            if not dn:
                p.set(x, y, deep)
                continue
            if y + 2 >= h or not mask[y + 2][x]:
                p.set(x, y, dk if bay8(x, y) < 0.7 else base)
                continue
            v = sample_area(lat, x, y, w, h) * 0.8 + sample_area(lat2, x, y, w, h) * 0.4
            if v > 0.70 and bay8(x, y) < 0.5:
                p.set(x, y, hi if v > 0.92 else light)
            elif v < 0.33 and bay8(x, y) < 0.62:
                p.set(x, y, dk)
            else:
                p.set(x, y, base)
    r = Rand(seed ^ 0x31)
    for _ in range(sparkle):                  # leaf dashes on lit shoulders
        x, y = r.below(w), 1 + r.below(h - 1)
        if mask[y][x] and not mask[y - 1][x]:
            p.set(x, y, hi)
            if r.below(2):
                p.set(x + 1, y, light)
    for _ in range(sparkle // 2):             # shadow pockets in the mass
        x, y = r.below(w), 1 + r.below(h - 1)
        if mask[y][x] and mask[y - 1][x] and r.below(2):
            p.set(x, y, deep)
    return p, mask


def paint_shrub_round(seed):
    p, _ = foliage_paint(seed, 20, 18, [(10, 12, 7.8, 5.6), (5.2, 12.6, 4.4, 3.8),
                                       (14.8, 12.6, 4.4, 3.8), (10, 8.6, 5.4, 4.0)],
                         sparkle=7)
    p.anchor = (10, 17)
    return p


def paint_bush_dense(seed):
    p, _ = foliage_paint(seed, 28, 22, [(13, 14, 8.6, 6.0), (6.0, 15, 5.0, 4.6),
                                       (20.5, 15, 5.2, 4.6), (9.5, 10, 5.0, 4.2),
                                       (18, 9.6, 5.2, 4.2), (14, 8.8, 5.4, 3.8)],
                         sparkle=10)
    p.anchor = (14, 21)
    return p


def paint_shrub_spiky(seed):
    """Agave rosette: broad tapering blades, lit edges, dark leaf spines."""
    w, h = 26, 22
    p = Prop(w, h)
    cx, cy = 13, 20
    r = Rand(seed)
    blades = []
    for k in range(9):
        a = -1.5 * math.pi + k * 2 * math.pi / 9 + (r.rand() - 0.5) * 0.30
        blades.append((a, 10 + r.below(6)))
    blades.sort(key=lambda b: math.sin(b[0]))
    for a, L in blades:
        ca, sa = math.cos(a), math.sin(a)
        for i in range(L):
            f = i / L
            half = max(0, int(round(1.8 * (1.0 - f) ** 0.55)))
            for k in range(-half, half + 1):
                x = cx + ca * i - sa * k
                y = cy + sa * i + ca * k
                lat = ca * k                      # lateral step, +y is south
                if i >= L - 2 and lat <= 0:
                    c = "vegL" if i >= L - 1 else "vegM"
                elif lat < -0.25:
                    c = "vegM" if bay8(int(x), int(y)) < 0.7 else "vegL"
                elif lat > 0.25:
                    c = "vegD"
                else:
                    c = "veg" if dith(x, y, 0.7) else "vegM"
                p.set(x, y, c)
            if half == 0:
                x = int(round(cx + ca * i))
                y = int(round(cy + sa * i))
                p.set(x, y, "vegH" if i == L - 1 else "vegL")
                if i == L - 1:
                    p.set(x, y + 1, "vegD")
    for k in range(4):                            # dark heart of the rosette
        p.set(cx - 1 + (k % 2), cy - k // 2, "vegDD")
    p.set(cx - 2, cy, "vegDD")
    p.set(cx + 1, cy - 1, "vegDD")
    p.set(cx - 1, cy - 2, "vegD")
    p.set(cx, cy - 3, "vegD")
    p.anchor = (cx, h - 1)
    return p


# ----------------------------------------------------------------- palms --
def palm_trunk(p, bx, by, cx, cy, seed):
    r = Rand(seed)
    span = max(1, by - cy)
    for y in range(cy, by + 1):
        t = (by - y) / span
        x = bx + (cx - bx) * (t ** 1.8)
        half = 1.7 - 0.7 * t
        if by - y <= 2:                    # root flare
            half += 1.2
        x0 = int(round(x - half))
        x1 = int(round(x + half))
        for xx in range(x0, x1 + 1):
            c = "rock"
            if xx == x0:
                c = "rockL"
            elif xx == x1:
                c = "rockD"
            if y % 3 == 0 and xx != x0 and dith(xx, y, 0.6):
                c = "rockD"               # ring scars up the stem
            p.set(xx, y, c)
        if by - y <= 1:                    # boots spreading at the foot
            p.set(x0 - 1, y, "dirtD")
            p.set(x1 + 1, y, "dirtD")
    for k in range(3):                     # dead-frond boots on the upper stem
        ty = cy + 3 + r.below(max(1, span - 6))
        t = (by - ty) / span
        x = bx + (cx - bx) * (t ** 1.8)
        side = -1 if r.below(2) else 1
        p.set(round(x) + side * 2, ty, "dirtD")
        p.set(round(x) + side, ty + (1 if r.below(2) else 0), "dirtD")


def palm_frond(p, cx, cy, ang, length, droop, seed):
    """One frond: a solid tapering blade, lit along its upper edge, edged with
    feather teeth that read as leaflets at native size."""
    ca, sa = math.cos(ang), math.sin(ang)
    vs = 0.88                              # slight elevation squash
    nx, ny = -sa, ca * vs                  # across the blade
    for i in range(1, length + 1):
        t = i / length
        x = cx + ca * i
        y = cy + sa * i * vs + droop * (t ** 2.2) * length
        hw = int(round(1.85 * math.sin(math.pi * min(1.0, t * 0.9 + 0.10))))
        if t < 0.16:
            hw = max(hw, 1)
        for k in range(-hw, hw + 1):
            qx = int(round(x + nx * k))
            qy = int(round(y + ny * k))
            if k == 0:
                c = "vegD"
            elif k == -hw:
                c = "vegL"
            elif k == hw:
                c = "vegD"
            else:
                c = "vegM"
            p.set(qx, qy, c)
        tooth = hw + 1                    # feather teeth on both edges
        p.set(int(round(x + nx * -tooth)), int(round(y + ny * -tooth)),
              "vegL" if (i % 3) else "vegM")
        p.set(int(round(x + nx * tooth)), int(round(y + ny * tooth)),
              "vegD" if (i % 3) else "vegM")


# (angle, droop, length scale) — north first, drooping southern fronds last
FRONDS_TALL = (
    (-1.57, 0.20, 0.86), ( -1.95, 0.22, 1.00), (-1.18, 0.22, 1.00),
    (-2.62, 0.42, 1.16), (-0.52, 0.42, 1.16),
    (2.75, 0.52, 1.08), (0.38, 0.52, 1.08),
)
FRONDS_SHORT = (
    (-1.57, 0.20, 0.92), (-1.98, 0.24, 1.06), (-1.14, 0.24, 1.06),
    (-2.60, 0.44, 1.20), (-0.55, 0.44, 1.20), (0.45, 0.52, 1.02),
)


def paint_palm(seed, w, h, base_x, trunk_h, lean, crown_r, fronds):
    p = Prop(w, h)
    r = Rand(seed ^ 0x7A1)
    by = h - 1
    cy = by - trunk_h
    cx = base_x + lean
    palm_trunk(p, base_x, by, cx, cy, seed)
    for a, droop, scale in fronds:
        a += (r.rand() - 0.5) * 0.10
        length = max(6, int(round(crown_r * scale * (0.94 + 0.12 * r.rand()))))
        palm_frond(p, cx, cy, a, length, droop, seed + int(a * 131))
    core = max(2, int(round(crown_r * 0.22)))
    for dy in range(-core, core + 1):
        for dx in range(-core, core + 1):
            if dx * dx + dy * dy <= core * core:
                p.set(cx + dx, cy + dy,
                      "vegDD" if bay8(cx + dx, cy + dy) < 0.62 else "vegD")
    for k in range(3):                     # coconuts under the crown
        x = cx - 2 + 2 * k + r.below(2)
        y = cy + 2 + r.below(2) + (k % 2)
        p.set(x, y + 1, "dirtD")
        p.set(x, y, "dirt")
        p.set(x + 1, y, "dirtD")
    p.anchor = (base_x, by)
    return p


def paint_palm_tall(seed):
    return paint_palm(seed, 38, 56, 9, 44, 10, 13.5, FRONDS_TALL)


def paint_palm_short(seed):
    return paint_palm(seed, 32, 38, 8, 22, 6, 10.0, FRONDS_SHORT)


# ----------------------------------------------------------------- rocks --
def rock_mask(w, h, lumps, rag=0.12):
    m = [[False] * w for _ in range(h)]
    for cx, cy, rx, ry in lumps:
        for y in range(h):
            for x in range(w):
                d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2
                if d <= 1.0 + (rag if bay8(x + 1, y + 2) < 0.38 else 0.0):
                    m[y][x] = True
    return m


def paint_rock(seed, w, h, lumps, ncells, base="rock", lit="rockL",
               dk="rockD", deep="rockD", crack="rockD", moss=None, rag=0.12,
               p=None, ox=0, oy=0):
    """Boulders built like the terrain's rock plates: flat facets, 1 px fault
    lines with a lit lip on their north side. Paints into `p` at (ox, oy) when
    one is given, so a cluster can be several separate boulders."""
    own = p is None
    if own:
        p = Prop(w, h)

    def put(x, y, c):
        p.set(x + ox, y + oy, c)

    mask = rock_mask(w, h, lumps, rag)
    r = Rand(seed)
    cs = []
    for _ in range(ncells):
        cx = 1.0 + r.rand() * (w - 2)
        cy = 1.0 + r.rand() * (h - 2)
        pick = r.rand()
        tone = base if pick < 0.72 else lit if pick < 0.95 else dk
        cs.append((cx, cy, 3.6 + r.rand() * 3.4, 2.8 + r.rand() * 2.6, tone))
    lat = lattice(seed ^ 0x51, 8)
    cell = [[-1] * w for _ in range(h)]
    fault = [[False] * w for _ in range(h)]
    for y in range(h):
        for x in range(w):
            if not mask[y][x]:
                continue
            best, sec, bi = 9.0, 9.0, 0
            for ci, (cx, cy, rx, ry, _) in enumerate(cs):
                d = math.hypot((x - cx) / rx, (y - cy) / ry)
                if d < best:
                    sec, best, bi = best, d, ci
                elif d < sec:
                    sec = d
            cell[y][x] = bi
            v = sample_area(lat, x, y, w, h)
            fault[y][x] = (sec - best) < 0.11 + (v - 0.5) * 0.06
    for y in range(h):
        for x in range(w):
            if not mask[y][x]:
                continue
            v = sample_area(lat, x, y, w, h)
            if fault[y][x]:
                put(x, y, crack)
            elif y + 1 < h and fault[y + 1][x]:
                put(x, y, lit)                    # lit lip above a fissure
            else:
                c = cs[cell[y][x]][4]
                if v > 0.84 and dith(x, y, 0.30):
                    c = lit
                elif v < 0.20 and dith(x, y, 0.26):
                    c = dk
                put(x, y, c)
    for y in range(h):                            # rim: lit north, dark south
        for x in range(w):
            if not mask[y][x]:
                continue
            n = not (y > 0 and mask[y - 1][x])
            s = not (y + 1 < h and mask[y + 1][x])
            e = not (x + 1 < w and mask[y][x + 1])
            if n:
                put(x, y, lit)
            elif s:
                put(x, y, deep)
            elif e and dith(x, y, 0.5):
                put(x, y, dk)
    if moss:
        x0, y0, x1, y1, mseed = moss
        lat2 = lattice(mseed, 4)
        mm = [[False] * w for _ in range(h)]
        for y in range(max(0, y0), min(h, y1 + 1)):
            for x in range(max(0, x0), min(w, x1 + 1)):
                if mask[y][x] and sample_area(lat2, x, y, w, h) > 0.60:
                    mm[y][x] = True
                    put(x, y, "vegD")
        for y in range(max(0, y0), min(h, y1 + 1)):
            for x in range(max(0, x0), min(w, x1 + 1)):
                if not mm[y][x]:
                    continue
                if not (y > 0 and mm[y - 1][x]):
                    put(x, y, "vegL" if bay8(x, y) < 0.7 else "vegM")
                elif y + 1 >= h or not mm[y + 1][x]:
                    put(x, y, "vegDD")
                elif bay8(x, y) < 0.18:
                    put(x, y, "vegM")
        for k in range(3):
            put(x0 + 2 + k * 2, y0 + 1 + (k % 2), "vegL")
    if own:
        p.anchor = (w // 2, h - 1)
    return p


def paint_rock_small(seed):
    return paint_rock(seed, 13, 12, [(6.2, 7.8, 5.2, 4.6)], 2)


def paint_rock_medium(seed):
    return paint_rock(seed, 19, 15, [(6.5, 10.0, 5.6, 4.6),
                                     (12.6, 11.6, 4.6, 3.4)], 3)


def paint_rock_outcrop(seed):
    """Three boulders leaning together, each one its own little mass."""
    p = Prop(32, 22)
    paint_rock(seed, 12, 12, [(5.4, 7.4, 5.0, 4.0)], 2, p=p, ox=0, oy=9)
    paint_rock(seed ^ 0x11, 14, 15, [(7.0, 8.6, 6.0, 5.4)], 3, p=p, ox=10, oy=5)
    paint_rock(seed ^ 0x22, 11, 11, [(5.4, 6.6, 4.8, 4.0)], 2, p=p, ox=20, oy=10,
               moss=(2, 2, 7, 7, seed ^ 0x33))
    p.anchor = (16, 21)
    return p


def paint_driftwood(seed):
    """A bleached log: split, gnarled ends, bark grain along the length."""
    w, h = 28, 11
    p = Prop(w, h)
    r = Rand(seed)
    for i in range(w - 2):
        t = i / (w - 3)
        x = 1 + i
        yc = 5.0 + 1.1 * math.sin(t * 3.1) - 1.2 * t
        th = 2.5 - 0.8 * t
        y0 = int(round(yc - th))
        y1 = int(round(yc + th))
        for y in range(y0, y1 + 1):
            if y == y0:
                c = "wallS" if dith(x, y, 0.5) else "rockL"
            elif y == y1:
                c = "rockD"
            elif y == y0 + 1:
                c = "wallS" if dith(x, y, 0.7) else "rockL"
            else:
                c = "rockL" if dith(x, y, 0.6) else "rock"
            p.set(x, y, c)
        if dith(x, y0 + 1, 0.30):                     # grain along the log
            p.set(x, y0 + 1, "rock")
        if dith(x, y1 - 1, 0.30):
            p.set(x, y1 - 1, "rock")
    for j in range(-2, 3):                            # cut/split west end
        for i in range(1, 4):
            p.set(i, 5 + j, "dirtD" if (i + abs(j)) % 2 else "dirt")
    p.set(1, 3, "wallS")
    p.set(1, 7, "dirtD")
    p.line(23, 3, 26, 1, "rockD")                     # a broken splinter
    p.line(22, 4, 26, 2, "rockL")
    p.set(26, 1, "wallS")
    p.set(27, 2, "rockL")
    p.line(9, 3, 11, 1, "rockD")                      # a stub branch
    p.set(11, 1, "rockL")
    for k in range(4):                                # knots
        x = 6 + r.below(14)
        p.set(x, 4 + r.below(3), "dirtD")
    p.anchor = (w // 2, h // 2)
    return p


def paint_shell_group(seed):
    """Three shells on their own patch of sand and a pair of bare footprints:
    each shell keeps its own outline instead of smearing into the others."""
    w, h = 24, 14
    p = Prop(w, h)
    r = Rand(seed)

    def footprint(x, y):
        p.hline(x, y, 2, "dirtD")
        p.set(x, y + 1, "sandDk")
        p.set(x + 1, y + 1, "dirtD")
        p.set(x + 1, y + 2, "dirtD")
        p.hline(x + 1, y + 3, 2, "dirtD")
        p.set(x + 2, y + 3, "sandDk")

    footprint(1, 5)
    footprint(5, 9)

    def scallop(cx, cy, rad):
        """A scallop fan, hinge south, five ribs lit from the north."""
        for y in range(cy - rad, cy + 1):
            for x in range(cx - rad, cx + rad + 1):
                d = math.hypot(x - cx, y - cy)
                if d > rad + 0.30 or y > cy:
                    continue
                if d > rad - 0.80:
                    p.set(x, y, "sandDk")                   # the rim
                else:
                    ang = math.atan2(cy - y, x - cx)
                    rib = int(ang / (math.pi / 5.0))
                    if rib % 2:
                        p.set(x, y, "wallS")
                    else:
                        p.set(x, y,
                              "white" if y < cy - rad * 0.45 else "wall")
        p.set(cx, cy - rad + 1, "white")
        p.set(cx - 2, cy - rad + 2, "white")
        p.set(cx, cy, "dirtD")                              # the hinge
        p.set(cx - 1, cy, "dirtD")
        p.set(cx + 1, cy, "dirtD")
    scallop(11, 10, 4)

    for y in range(0, 5):                                   # a pointed conch
        for x in range(16, 23):
            d = math.hypot(x - 19, y - 2)
            if d > 2.6 or (x > 20 and y > 3):
                continue
            if d > 1.9:
                p.set(x, y, "sandDk")
            elif d > 0.9:
                p.set(x, y, "warm" if y < 2 else "sun")
            else:
                p.set(x, y, "gold")
    p.set(21, 2, "sun")                                     # the pointed tip
    p.set(22, 2, "warm")
    p.set(18, 0, "white")                                   # the lip
    p.set(17, 1, "white")
    p.set(19, 2, "roofS")                                   # spiral eye
    p.hline(17, 10, 4, "sandDk")                            # a small ribbed clam
    p.set(17, 11, "sandDk")
    p.set(20, 11, "sandDk")
    p.hline(18, 10, 2, "wall")
    p.set(19, 10, "white")
    p.set(18, 11, "wallS")
    p.set(19, 11, "wallS")
    for _ in range(3):                                      # a little grit
        x, y = r.below(w), r.below(h)
        p.set(x, y, "sandDk" if r.below(2) else "wallS")
    p.anchor = (w // 2, h // 2)
    return p

# ------------------------------------------------------------- buildings --
WALL_TONES = ("wall", "wallS")             # the only tones a south wall may show
MAX_WALL_ROWS = 4                          # the convention: the roof is the building


def roof_tiles(p, x, y, w, h, ridge, seed):
    """A clay-tile gable seen from directly above: the ridge caps the top, the
    long north plane takes the light, the short south plane sits in shade and
    every third row is a course with a shadow under its lip. Continuous barrel
    ribs, not brickwork; the roof is the whole mass of the building."""
    r = Rand(seed)
    lat = lattice(seed ^ 0x3C, 8)
    for j in range(h):
        yy = y + j
        south = yy > ridge
        for i in range(w):
            xx = x + i
            v = sample_area(lat, xx, yy, w, h)
            rib = i % 4
            if south:
                c = "roofS"
                if rib == 0:
                    c = "roof"                      # crest still turns up
                elif rib == 3 and bay8(xx, yy) < 0.22:
                    c = "night"
                if v > 0.84 and rib in (1, 2) and bay8(xx, yy) < 0.30:
                    c = "roof"
            else:
                if rib == 0:
                    c = "warm"
                elif rib == 3:
                    c = "roofS" if bay8(xx, yy) < 0.70 else "roof"
                else:
                    c = "roof"
                    if v > 0.80 and bay8(xx, yy) < 0.35:
                        c = "warm"
            p.set(xx, yy, c)
    for yy in range(y + 3, y + h - 1, 3):            # courses of barrel tiles
        if abs(yy - ridge) <= 1:
            continue
        for i in range(w):
            xx = x + i
            if yy <= ridge:
                p.set(xx, yy, "roofS" if bay8(xx, yy) < 0.85 else "roof")
                p.set(xx, yy - 1, "warm" if bay8(xx, yy) < 0.60 else "roof")
            else:
                p.set(xx, yy, "night" if bay8(xx, yy) < 0.30 else "roofS")
                p.set(xx, yy + 1, "roof" if bay8(xx, yy + 1) < 0.30 else "roofS")
    for i in range(w):                               # ridge caps, lit from the north
        xx = x + i
        p.set(xx, ridge - 1, "sandMid" if bay8(xx, ridge) < 0.75 else "warm")
        p.set(xx, ridge, "warm" if bay8(xx, ridge) < 0.65 else "sandMid")
        p.set(xx, ridge + 1, "roofS")
    for i in range(w):                               # eaves: lit north, dark south
        xx = x + i
        p.set(xx, y, "warm" if bay8(xx, y) < 0.70 else "sandMid")
        p.set(xx, y + h - 1, "roofS")
        if h > 4:
            p.set(xx, y + h - 2, "roofS" if bay8(xx, y + h - 2) < 0.55 else "night")
    for j in range(h):                               # gable ends, in their own shade
        p.set(x, y + j, "roofS")
        p.set(x + w - 1, y + j, "roofS")
    for _ in range(max(1, w // 12)):                 # a few patched tiles
        px = x + 2 + r.below(max(1, w - 4))
        py = y + 3 + r.below(max(1, h - 6))
        p.set(px, py, "rockD")
        p.set(px + 1, py, "roofS")
        p.set(px, py + 1, "roofS")

def lamina_roof(p, x, y, w, h, seed, rust=0.24, ridge=None):
    """Corrugated sheet from above: ribs running down-slope, a lit fold at the
    ridge, lapped seams, rust bleeding south from the fixings and a dark south
    eave. Zinc greys, so a cream wall never reads as part of a roof."""
    lat = lattice(seed ^ 0x44, 4)
    fold = y if ridge is None else max(y, min(y + h - 1, ridge))
    for j in range(h):
        yy = y + j
        for i in range(w):
            xx = x + i
            v = sample_area(lat, xx, yy, w, h)
            rib = i % 4
            if rib in (0, 1):
                c = "rockL"                             # crest catches the light
            elif rib == 2:
                c = "rock"
            else:
                c = "rockD"
            if i % 8 == 7:
                c = "rock"                              # lap between two sheets
            if v < rust and bay8(xx, yy) < 0.85:
                c = "roofS" if v < rust * 0.60 else "roof"
            elif v > 0.90 and bay8(xx, yy) < 0.22:
                c = "white" if rib == 0 else "rockL"
            p.set(xx, yy, c)
    for i in range(w):
        xx = x + i
        p.set(xx, fold, "white" if dith(xx, fold, 0.35) else "rockL")
        if fold != y:
            p.set(xx, fold + 1, "rockD")
        p.set(xx, y + h - 1, "rockD")
        if h > 5:
            p.set(xx, y + h - 2, "rockD" if dith(xx, y + h - 2, 0.45) else "rock")
        if i % 8 in (2, 3):
            p.set(xx, y + 1, "night")                   # fixing screws
            p.set(xx, y + h - 2, "night")
    for j in range(h):
        p.set(x, y + j, "rockD")
        p.set(x + w - 1, y + j, "rockD")

def roof_tank(p, cx, cy, rad):
    """A tinaco from above: a dark drum, its lit north face, a rim and a pipe
    running down the roof. A disc, not a blob."""
    for yy in range(cy - rad, cy + rad + 1):
        for xx in range(cx - rad, cx + rad + 1):
            d = math.hypot(xx - cx, yy - cy)
            if d > rad + 0.30:
                continue
            if d > rad - 0.85:
                p.set(xx, yy, "rockD")
            elif d > rad - 1.9:
                p.set(xx, yy, "rockL" if yy <= cy else "rock")
            elif yy < cy:
                p.set(xx, yy, "rockD" if bay8(xx, yy) < 0.55 else "night")
            else:
                p.set(xx, yy, "night")
    p.set(cx - 1, cy - rad + 1, "white")
    p.set(cx + rad, cy, "rockD")
    for j in range(1, 4):
        p.set(cx + rad, cy + j, "rockD")
    p.set(cx + rad, cy + 4, "rock")


def roof_vent(p, x, y, w, h):
    """A box vent on the roof: lit lid, slatted mouth, shaded south face."""
    for j in range(h):
        for i in range(w):
            if j == 0:
                c = "white" if dith(x + i, y, 0.4) else "rockL"
            elif j == h - 1:
                c = "rockD"
            else:
                c = "night" if i % 2 else "rock"
            p.set(x + i, y + j, c)


def awning_strip(p, x, y, w, h=2):
    """The shop awning seen from above: a narrow striped band projecting south
    of the roof, its valance in shade. No wall is ever visible behind it."""
    for j in range(h):
        for i in range(w):
            stripe = (i // 3) % 2
            c = "roof" if stripe else "sandMid"
            if j == h - 1:
                c = "roofS" if stripe else "sandDk"
            p.set(x + i, y + j, c)


def south_wall(p, x, y, w, rows, seed, door=None):
    """The thin south wall under the eave: a dark eave line on top, then wall
    in its own shade, lightest at the threshold, with the doorway gap. Never
    more than four rows, never a window, never a facade."""
    assert 1 <= rows <= MAX_WALL_ROWS, "south wall strip over 4 px"
    assert x >= 0 and x + w <= p.w and y >= 0 and y + rows <= p.h, \
        "south wall strip outside the sprite"
    p.wall_bands.append((x, x + w - 1, y, y + rows - 1))
    for j in range(rows):
        yy = y + j
        for i in range(w):
            xx = x + i
            if j == 0:
                c = "night"                       # the eave line, in shadow
            elif i == 0 or i == w - 1:
                c = "sandDk"                      # corner post, in its own shade
            elif j in (1, 2) and (i % 7 == 3):
                c = "sandDk"                      # a stain running down the wall
            else:
                c = "wallS"
            p.set(xx, yy, c)
    if door:
        dx, dw = door
        assert 1 <= dx and dx + dw < w, "door gap outside the wall strip"
        for j in range(1, rows):
            for i in range(dw):
                p.set(x + dx + i, y + j, "night")
        for j in (1, rows - 1):
            p.set(x + dx - 1, y + j, "dirtD")         # frame, still in shade
            p.set(x + dx + dw, y + j, "dirtD")

def post_head(p, x, y):
    """A palapa post head from above: a lit cut end, the wood side, a dark
    underside. It has to read as a post, not as a knot in the thatch."""
    p.rect(x, y, 3, 3, "dirtD")
    p.hline(x, y, 3, "sandMid")
    p.hline(x, y + 1, 3, "dirt")
    p.set(x + 1, y + 2, "night")
    p.set(x + 2, y + 2, "night")


def thatch_hip(p, x0, y0, x1, y1, seed, posts=True, chamfer=3):
    """A hipped palapa roof from directly above: a short ridge beam across the
    middle, straw courses radiating down-slope from it to every eave, four lit
    hip caps falling to the corners, a dark eave shadow all round and the post
    heads peeking out of the chamfered corners. Straw, never a woven mat."""
    r = Rand(seed)
    w, h = x1 - x0 + 1, y1 - y0 + 1
    cy = y0 + int(round((y1 - y0) * 0.42))
    cx = (x0 + x1) / 2.0
    rw = max(2, int(round(w * 0.22)))
    rx0, rx1 = int(round(cx - rw)), int(round(cx + rw))
    hw, hh = (x1 - x0) / 2.0, max(1.0, (y1 - y0) / 2.0)

    def inside(xx, yy):
        if not (x0 <= xx <= x1 and y0 <= yy <= y1):
            return False
        if (xx - x0) + (yy - y0) < chamfer:
            return False
        if (x1 - xx) + (yy - y0) < chamfer:
            return False
        if (xx - x0) + (y1 - yy) < chamfer:
            return False
        if (x1 - xx) + (y1 - yy) < chamfer:
            return False
        return True

    for yy in range(y0, y1 + 1):
        for xx in range(x0, x1 + 1):
            if not inside(xx, yy):
                continue
            t_x = abs(xx - cx) / hw
            t_y = abs(yy - cy) / hh
            if t_y >= t_x:                             # north or south plane
                s = (xx - x0) % 3                      # one straw every 3 px
                if yy < cy:                            # sunlit north plane
                    c = ("sandMid", "dirt", "dirtD")[s]
                else:                                  # south plane, in shade
                    c = ("dirt", "dirtD", "dirtD")[s]
            else:                                      # west or east hip, half-lit
                s = (yy - y0) % 3
                c = ("dirt", "dirtD", "dirtD")[s] if xx < cx else                     ("dirtD", "dirtD", "dirt")[s]
            p.set(xx, yy, c)
    for yy in range(y0 + 2, y1 - 1, 4):                # straws bound in courses
        for xx in range(x0, x1 + 1):
            if not inside(xx, yy):
                continue
            if yy < cy:
                if bay8(xx, yy) < 0.58:
                    p.set(xx, yy, "dirtD")
                p.set(xx, yy - 1, "sandMid" if (xx - x0) % 3 == 1 else "dirt")
            else:
                p.set(xx, yy, "dirtD" if bay8(xx, yy) < 0.55 else "night")
                p.set(xx, yy - 1, "dirt")

    for tx in range(x0 + 2, x1 - 1, 3):                # straws radiate from the
        near = min(max(tx, rx0), rx1)                  # ridge beam to the eaves
        p.line(near, cy, tx, y0, "dirtD")
        p.line(near, cy, tx, y1, "dirtD")
    for ty in range(y0 + 2, y1 - 1, 3):
        p.line(rx0, cy, x0, ty, "dirtD")
        p.line(rx1, cy, x1, ty, "dirtD")

    hips = ((rx0, cy, x0 + 1, y0 + 1), (rx0, cy, x0 + 1, y1 - 1),
            (rx1, cy, x1 - 1, y0 + 1), (rx1, cy, x1 - 1, y1 - 1))
    for ax, ay, bx, by in hips:                        # shade south of each hip
        p.line(ax, ay + 1, bx, by + 1, "dirtD")
    for ax, ay, bx, by in hips:                        # then the lit hip cap
        p.line(ax, ay, bx, by, "sandMid")
    for xx in range(rx0 - 1, rx1 + 2):                 # ridge beam, catching light
        p.set(xx, cy - 1, "sandMid" if bay8(xx, cy) < 0.62 else "dirt")
        p.set(xx, cy, "dirt" if bay8(xx, cy) < 0.60 else "sandMid")
        p.set(xx, cy + 1, "dirtD")
    for yy in range(y0, y1 + 1):                       # eave line and its shadow
        for xx in range(x0, x1 + 1):
            if not inside(xx, yy):
                continue
            depth = min(xx - x0, x1 - xx, yy - y0, y1 - yy)
            if depth == 0:
                if yy < cy:
                    p.set(xx, yy, "sandMid" if bay8(xx, yy) < 0.50 else "dirt")
                else:
                    p.set(xx, yy, "dirtD" if bay8(xx, yy) < 0.60 else "night")
            elif depth == 1 and yy > cy:
                p.set(xx, yy, "dirtD")
    for xx in range(x0 + 1, x1):                       # straw tips past the eave
        if r.below(5) == 0:
            p.set(xx, y1 + 1, "dirtD")
        elif r.below(9) == 0:
            p.set(xx, y1 + 1, "dirt")
            p.set(xx, y1 + 2, "dirtD")
    if posts:
        for px, py in ((x0, y0), (x1 - 2, y0), (x0, y1 - 2), (x1 - 2, y1 - 2)):
            post_head(p, px, py)

def paint_house_small(seed):
    """One tiled volume: the roof is the whole building, and only the dark eave
    line and a 4 px strip of shaded south wall with the door gap show."""
    w, h = 26, 26
    p = Prop(w, h)
    roof_tiles(p, 1, 1, 24, 21, 10, seed)
    south_wall(p, 3, 22, 20, 4, seed ^ 0x11, door=(8, 3))
    p.anchor = (w // 2, h - 1)
    return p


def paint_house_mid(seed):
    """Two volumes: a tiled house behind and a lower lamina annex in front and
    offset east, so the depth reads from the roofs alone."""
    w, h = 38, 32
    p = Prop(w, h)
    roof_tiles(p, 1, 1, 24, 18, 7, seed)
    south_wall(p, 3, 19, 20, 4, seed ^ 0x11, door=(6, 3))
    lamina_roof(p, 18, 21, 17, 8, seed ^ 0x22, rust=0.26)
    south_wall(p, 19, 29, 15, 3, seed ^ 0x23, door=(5, 2))
    p.anchor = (w // 2, h - 1)
    return p


def paint_shop_front(seed):
    """A single-storey shop read from above: a wide ribbed lamina roof with its
    water tank and vent, a short striped awning over the door and a 4 px shaded
    south wall with the doorway gap. No shopfront, no shutters."""
    w, h = 44, 28
    p = Prop(w, h)
    lamina_roof(p, 1, 1, 42, 20, seed, rust=0.24)
    roof_tank(p, 34, 7, 4)
    roof_vent(p, 9, 5, 6, 5)
    awning_strip(p, 14, 21, 15, 2)
    south_wall(p, 2, 23, 40, 4, seed ^ 0x31, door=(15, 3))
    p.anchor = (w // 2, h - 1)
    return p


def paint_palapa(seed):
    """Thatch on four posts, no walls: a hipped straw roof from above with a
    ridge beam, radiating courses and the post heads at the corners."""
    w, h = 40, 39
    p = Prop(w, h)
    thatch_hip(p, 2, 2, 37, 35, seed)
    p.anchor = (19, 36)
    return p


def restaurant_table(p, cx, cy, rad):
    """A round table from above: wooden top, lit north rim, and its chairs
    kept a clear pixel away so the group reads as a table and not as a blob."""
    for y in range(cy - rad, cy + rad + 1):
        for x in range(cx - rad, cx + rad + 1):
            d = math.hypot(x - cx, y - cy)
            if d > rad + 0.35:
                continue
            if d > rad - 0.85:
                p.set(x, y, "dirtD" if y >= cy else "sandMid")
            elif y < cy and d > rad - 1.9 and bay8(x, y) < 0.55:
                p.set(x, y, "sandMid")                   # lit rim of the top
            else:
                p.set(x, y, "dirt" if bay8(x, y) < 0.72 else "sandDk")
    for ox, oy in ((0, rad + 2), (-rad - 2, 0), (rad + 2, 0)):
        bx, by = cx + ox, cy + oy
        if not (2 <= bx - 1 and bx + 1 <= 45 and 3 <= by and by + 1 <= 33):
            if oy > 0:                                   # room on the north side?
                by = cy - oy
            else:
                continue
            if not (2 <= bx - 1 and bx + 1 <= 45 and 3 <= by and by + 1 <= 33):
                continue
        p.rect(bx - 1, by, 2, 2, "sandMid")
        p.rect(bx - 1, by + 1, 2, 1, "dirtD")
        p.set(bx, by, "dirt")


def paint_restaurant(seed):
    """A sand-floor terrace from above: a palapa roof covers the north half,
    round tables and chairs sit in the uncovered strip and the eave casts its
    shade straight across the packed sand."""
    w, h = 48, 36
    p = Prop(w, h)
    for y in range(2, 34):                               # raked sand floor
        for x in range(1, 47):
            c = "sand"
            if bay8(x, y) < 0.34:
                c = "sandMid"
            if (y - 2) % 6 == 5 and bay8(x, y) < 0.45:
                c = "sandDk"                             # rake line
            if x in (2, 45) or y in (3, 32):
                if bay8(x, y) < 0.30:
                    c = "sandDk"                         # swept border
            p.set(x, y, c)
    for x in range(1, 47):                               # low edge, in shade
        p.set(x, 2, "sand" if dith(x, 2, 0.5) else "sandMid")
        p.set(x, 33, "sandDk")
        p.set(x, 34, "dirtD")
    for y in range(2, 35):
        p.set(1, y, "sandDk" if dith(1, y, 0.5) else "dirt")
        p.set(46, y, "sandDk" if dith(46, y, 0.5) else "dirt")
    for x in range(2, 46):                               # the eave's own shade
        p.set(x, 21, "sandDk" if dith(x, 21, 0.60) else "dirt")
        p.set(x, 22, "sandDk" if dith(x, 22, 0.30) else "sandMid")
    for cx, cy, rad in ((17, 17, 3), (31, 16, 3), (10, 27, 3), (24, 29, 3),
                        (38, 26, 3)):
        restaurant_table(p, cx, cy, rad)
    thatch_hip(p, 2, 1, 45, 20, seed ^ 0x71, chamfer=3)
    p.anchor = (24, 34)
    return p

def paint_roof_lamina(seed):
    """One corrugated sheet piece from above: ribs, seams, rust, folded corner."""
    w, h = 26, 16
    p = Prop(w, h)
    lamina_roof(p, 1, 2, 24, 13, seed, rust=0.30)
    p.set(23, 13, "night")                               # a folded corner
    p.set(22, 14, "night")
    p.set(23, 14, "rockD")
    p.anchor = (w // 2, h - 1)
    return p


def paint_wall_brick(seed):
    """A boundary wall from directly above: two long lines — a lit north edge
    and a shaded south edge — with the coping and its joints between them."""
    w, h = 26, 5
    p = Prop(w, h)
    r = Rand(seed)
    for x in range(w):
        p.set(x, 0, "white" if bay8(x, 0) < 0.45 else "wall")   # lit top edge
        c = "wall" if bay8(x, 1) < 0.70 else "wallS"
        if (x + 1) % 6 == 0:
            c = "wallS" if bay8(x, 1) < 0.50 else "dirtD"       # coping joint
        p.set(x, 1, c)
        p.set(x, 2, "wallS" if bay8(x, 2) < 0.62 else "dirtD")
        p.set(x, 3, "dirtD" if bay8(x, 3) < 0.62 else "night")  # shaded edge
        p.set(x, 4, "wallS" if bay8(x, 4) < 0.55 else "dirtD")  # 1 px south face
    for x in (0, w - 1):
        p.set(x, 0, "wallS")
        p.set(x, 2, "dirtD")
        p.set(x, 4, "dirtD")
    for _ in range(3):                                          # chipped coping
        x = 2 + r.below(w - 4)
        p.set(x, 1 + r.below(2), "wallS" if r.below(2) else "dirtD")
    p.anchor = (w // 2, h - 1)
    return p

def paint_fence(seed):
    """Split stakes and two sagging wires; the wire passes behind each stake."""
    w, h = 32, 9
    p = Prop(w, h)
    stakes = [1, 7, 13, 19, 25, 30]
    for wy in (3, 6):
        for k in range(len(stakes) - 1):
            x0, x1 = stakes[k] + 1, stakes[k + 1] - 1
            for x in range(x0, x1 + 1):
                t = (x - x0) / max(1, x1 - x0)
                y = wy + (1 if 0.25 < t < 0.75 else 0)
                p.set(x, y, "rockL" if dith(x, y, 0.7) else "wallS")
    for sx in stakes:
        for j, c in enumerate(("dirtD", "sandWet", "dirt", "dirt", "dirtD",
                               "dirt", "dirt", "night")):
            y = 1 + j
            if j == 0:
                p.set(sx, y, "dirtD")
                p.set(sx + 1, y, "dirt")
            else:
                p.set(sx, y, c)
                p.set(sx + 1, y, "dirtD")
    p.anchor = (w // 2, h - 1)
    return p


def paint_car(seed):
    """A small beach runabout, nose south so a sliver of bonnet shows."""
    w, h = 16, 23
    p = Prop(w, h)
    for y in range(2, 22):                              # hull
        for x in range(3, 13):
            if y in (2, 21) and (x < 5 or x > 10):
                continue
            p.set(x, y, "turq")
    for y in range(2, 22):                              # body shading
        for x in range(3, 13):
            if not p.solid(x, y):
                continue
            if y > 12 and dith(x, y, 0.45):
                p.set(x, y, "ocSh")
            if x == 3:
                p.set(x, y, "foam" if dith(x, y, 0.6) else "turq")
            if x == 12 or y == 21:
                p.set(x, y, "ocSh")
            if x == 12 and y == 21:
                p.set(x, y, "ocMid")
    for y in range(6, 10):                              # windscreen
        for x in range(4, 12):
            if y == 6:
                p.set(x, y, "foam" if dith(x, y, 0.6) else "ocMid")
            elif y == 9:
                p.set(x, y, "ocMid")
            else:
                p.set(x, y, "ocMid" if dith(x, y, 0.7) else "night")
    p.set(4, 7, "white")
    p.set(5, 7, "foam")
    for y in range(11, 17):                             # roof
        for x in range(4, 12):
            p.set(x, y, "turq" if dith(x, y, 0.72) else "ocSh")
    p.hline(4, 17, 8, "ocMid")
    for y in range(18, 21):                             # rear window
        for x in range(5, 11):
            p.set(x, y, "night" if y == 20 else "ocMid")
    p.set(5, 18, "foam")
    p.set(4, 21, "gold")                                # headlights, grille
    p.set(11, 21, "gold")
    p.hline(6, 22, 4, "night")
    p.set(7, 22, "wallS")
    p.set(8, 22, "wallS")
    for wy in (5, 15):                                  # wheels
        for j in range(4):
            for i in range(2):
                p.set(1 + i, wy + j, "night")
                p.set(12 + i, wy + j, "night")
        p.set(1, wy + 1, "rockD")
        p.set(12, wy + 1, "rockD")
        p.set(1, wy + 3, "rockD")
        p.set(12, wy + 3, "rockD")
    p.set(2, 10, "ocMid")
    p.set(13, 10, "ocMid")
    p.anchor = (w // 2, 22)
    return p


def paint_moto(seed):
    """A parked 125 seen from above: front tyre and fender, a wide handlebar
    with its mirrors, the tank, the saddle, engine cases and exhaust either
    side, then the tail light and the rear wheel under the rack."""
    w, h = 12, 23
    p = Prop(w, h)
    for y in range(0, 3):                               # front tyre, ahead
        for x in (4, 5, 6):
            p.set(x, y, "night" if dith(x, y, 0.60) else "rockD")
    p.set(4, 1, "rockL")
    for y in range(3, 6):                               # front fender
        for x in (4, 5, 6):
            p.set(x, y, "roof" if y < 5 else "roofS")
    p.set(4, 3, "warm")
    p.set(5, 3, "sun")
    p.set(6, 4, "roofS")
    p.set(2, 6, "rockL")                                # mirrors on their stalks
    p.set(9, 6, "rockL")
    p.set(2, 7, "wallS")
    p.set(9, 7, "wallS")
    p.hline(2, 8, 8, "wallS")                           # handlebar, grips out wide
    p.set(2, 8, "night")
    p.set(9, 8, "night")
    p.hline(4, 9, 3, "rockD")                           # top yoke
    for y in range(10, 15):                             # tank, lit from the north
        for x in range(3, 9):
            c = "roof"
            if x == 3 or y == 10:
                c = "warm"
            elif x == 8 or y == 14:
                c = "roofS"
            if bay8(x, y) < 0.12:
                c = "sun"
            p.set(x, y, c)
    p.set(5, 11, "white")
    p.vline(6, 11, 2, "roofS")
    for y in range(12, 17):                             # engine cases
        p.set(2, y, "rockD")
        p.set(9, y, "rock")
    p.set(2, 15, "wallS")
    p.set(9, 13, "rockL")
    for y in range(15, 21):                             # exhaust along the west
        p.set(1, y, "wallS" if y < 20 else "rockL")
    p.set(1, 15, "white")
    p.set(1, 20, "rockD")
    for y in range(15, 20):                             # saddle, nose lit
        for x in range(3, 9):
            c = "night"
            if y == 15:
                c = "dirtD"
            elif bay8(x, y) < 0.16:
                c = "rockD"
            p.set(x, y, c)
    p.set(3, 16, "rockD")
    p.hline(3, 18, 6, "rockD")
    p.hline(4, 20, 3, "sun")                            # tail light
    p.set(5, 20, "gold")
    p.hline(4, 21, 3, "roof")                           # rack over the rear wheel
    p.set(4, 21, "roofS")
    p.set(6, 21, "roofS")
    for y in range(21, 23):                             # rear tyre
        for x in (4, 5, 6):
            p.set(x, y, "night" if dith(x, y, 0.55) else "rockD")
    p.set(4, 22, "rockL")
    p.line(9, 16, 10, 20, "rockL")                      # kickstand
    p.set(10, 20, "rockD")
    p.anchor = (5, 22)
    return p

def paint_board_rack(seed):
    """Three boards leaning in a wooden A-frame, tips fanned at the top."""
    w, h = 24, 20
    p = Prop(w, h)
    for bx, face, stripe in ((4, "wall", "turq"), (9, "foam", "ocSh"),
                             (14, "gold", "roofS")):
        for y in range(3, 18):
            t = (y - 3) / 14.0
            half = 0 if y == 3 else 1
            off = 1 if t > 0.55 else 0
            for i in range(-half, half + 1):
                x = bx + 1 + i + off
                if abs(i) == half:
                    p.set(x, y, stripe)
                else:
                    p.set(x, y, face if dith(x, y, 0.8) else stripe)
        p.set(bx + 1, 3, stripe)
        p.set(bx + 1 + 1, 3, "white" if bx == 9 else stripe)
    for px in (1, 21):                                  # A-frame uprights
        for y in range(4, 20):
            p.set(px, y, "dirt" if y % 5 else "sandWet")
            p.set(px + 1, y, "dirtD")
        p.set(px, 4, "sandWet")
    p.hline(1, 5, 22, "sandWet")
    p.hline(1, 6, 22, "dirtD")
    p.hline(2, 19, 20, "dirtD")
    p.anchor = (w // 2, h - 1)
    return p


def paint_umbrella(seed):
    """Top-down beach umbrella: eight stripes, scalloped valance, finial."""
    w, h = 28, 24
    p = Prop(w, h)
    cx, cy, rx, ry = 13.4, 11.4, 12.3, 9.8
    for y in range(h):
        for x in range(w):
            d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2
            if d > 1.0:
                continue
            ang = math.atan2((y - cy) / ry, (x - cx) / rx)
            seg = int((ang + math.pi) / (2 * math.pi / 8)) % 2
            c = "roof" if seg else "wall"
            if y > cy:
                if dith(x, y, 0.42):
                    c = "roofS" if seg else "wallS"
            elif dith(x, y, 0.14):
                c = "white"
            if d > 0.90:
                c = "roofS" if seg else "wallS"
            p.set(x, y, c)
    for x in range(w):                                  # scalloped valance
        d = ((x - cx) / rx) ** 2
        if d > 1.0:
            continue
        edge = int(round(cy + ry * math.sqrt(1.0 - d)))
        seg = 1 if (x - int(cx)) % 6 >= 3 else 0
        c = "roofS" if seg else "wallS"
        p.set(x, edge, c)
        if (x - int(cx)) % 6 in (1, 2, 4):
            p.set(x, edge + 1, c)
    p.set(int(cx), int(cy), "wallS")                     # finial over the pole
    p.set(int(cx) + 1, int(cy), "dirtD")
    p.set(int(cx), int(cy) + 1, "dirtD")
    p.anchor = (int(cx), h - 1)
    return p


def paint_chairs(seed):
    """A pair of striped sun loungers, side by side, head end north."""
    w, h = 21, 15
    p = Prop(w, h)
    for bx in (1, 12):
        for y in range(1, 14):
            for x in range(bx, bx + 9):
                if y == 1 and (x == bx or x == bx + 8):
                    continue
                if y < 5:
                    c = "wall" if dith(x, y, 0.7) else "wallS"
                else:
                    band = (y - 5) // 2
                    c = "turq" if band % 2 == 0 else "wall"
                    if y > 11 and dith(x, y, 0.35):
                        c = "ocSh" if band % 2 == 0 else "wallS"
                p.set(x, y, c)
        p.hline(bx, 1, 9, "wallS")
        p.hline(bx, 5, 9, "ocSh")
        p.hline(bx, 4, 9, "wallS")
        p.set(bx + 1, 3, "white")
        p.set(bx + 2, 3, "white")
        p.set(bx + 7, 3, "white")
        for x in (bx + 1, bx + 7):
            p.set(x, 13, "dirtD")
            p.set(x, 14, "night")
    p.anchor = (w // 2, h - 1)
    return p


def paint_lifeguard(seed):
    """A small wooden tower: lamina roof, railed deck, legs, ladder, ring."""
    w, h = 20, 30
    p = Prop(w, h)
    lamina_roof(p, 2, 1, 16, 9, seed, ridge=1, rust=0.18)
    for y in range(10, 17):                             # deck
        for x in range(2, 18):
            c = "dirt" if y % 3 else "sandWet"
            if y % 3 == 0 and dith(x, y, 0.5):
                c = "dirtD"
            p.set(x, y, c)
        p.set(2, y, "dirtD")
        p.set(17, y, "dirtD")
    for x in (2, 17, 9):                                # rail posts
        p.vline(x, 13, 5, "dirtD")
        p.set(x, 13, "sandWet")
    p.hline(2, 13, 16, "sandWet" if dith(4, 13, 0.6) else "dirt")
    for y in range(17, 19):                             # deck edge in shade
        for x in range(2, 18):
            p.set(x, y, "dirtD" if dith(x, y, 0.5) else "dirt")
    p.set(13, 11, "sun")                                # life ring
    p.set(14, 11, "wall")
    p.set(15, 11, "sun")
    p.set(13, 12, "wall")
    p.set(15, 12, "wall")
    p.set(14, 12, "night")
    for lx in (3, 16):                                  # legs and braces
        for y in range(19, 30):
            p.set(lx, y, "dirt" if not dith(lx, y, 0.25) else "sandWet")
            p.set(lx - 1, y, "dirtD")
        p.set(lx, 19, "sandWet")
    p.hline(4, 23, 12, "dirtD")                         # horizontal brace
    p.hline(4, 27, 12, "dirtD")
    for y in range(19, 30):                             # ladder, front and centre
        p.set(8, y, "sandWet" if y % 2 else "dirt")
        p.set(10, y, "sandWet" if y % 2 else "dirt")
        p.set(9, y, "night" if y % 2 else "dirtD")
    p.set(8, 29, "dirtD")
    p.set(10, 29, "dirtD")
    p.anchor = (10, h - 1)
    return p


def paint_bin(seed):
    """A steel drum: lit rim, dark mouth, ribbed body in the south face."""
    w, h = 10, 14
    p = Prop(w, h)
    for y in range(3, 13):
        for x in range(1, 9):
            d = ((x - 4.5) / 3.6) ** 2 + ((y - 4.0) / 3.0) ** 2
            if d <= 1.0 or (y > 5 and 1 <= x <= 8):
                p.set(x, y, "night")
    for y in range(4, 12):                              # body shell
        for x in range(1, 9):
            c = "rockL"
            if x == 1:
                c = "wallS"
            elif x == 8:
                c = "rock"
            elif x in (3, 6) and dith(x, y, 0.6):
                c = "rock"
            p.set(x, y, c)
    for x in range(w):                                  # rim above, base below
        if ((x - 4.5) / 3.4) ** 2 <= 1.0:
            p.set(x, 2, "rockL" if dith(x, 2, 0.7) else "wallS")
        p.set(x, 11, "rockD" if dith(x, 11, 0.6) else "night")
        p.set(x, 12, "night")
    for y in range(4, 9):                               # a bag poking out
        for x in range(3, 7):
            d = ((x - 4.5) / 2.6) ** 2 + ((y - 5.5) / 2.2) ** 2
            if d <= 1.0 and dith(x, y, 0.55):
                p.set(x, y, "wallS")
    p.set(4, 5, "wall")
    p.set(5, 5, "wall")
    p.anchor = (4, h - 1)
    return p


def paint_sign_surf(seed):
    """A hand-painted wooden surf-spot sign on a post."""
    w, h = 16, 21
    p = Prop(w, h)
    for y in range(10, 21):                             # post
        p.set(7, y, "sandWet" if y % 4 else "dirt")
        p.set(8, y, "dirtD")
    p.set(7, 20, "dirtD")
    p.set(8, 20, "night")
    for y in range(2, 10):                              # board
        for x in range(1, 15):
            c = "wall" if y < 7 else "wallS"
            if y == 2:
                c = "wall" if dith(x, y, 0.6) else "white"
            p.set(x, y, c)
    p.hline(1, 2, 14, "dirtD")                          # frame
    p.hline(1, 9, 14, "dirtD")
    p.vline(1, 2, 8, "dirtD")
    p.vline(14, 2, 8, "dirtD")
    for x, y in ((1, 2), (14, 2), (1, 9), (14, 9)):
        p.set(x, y, "rockD")
    p.line(3, 7, 5, 5, "turq")                          # painted wave
    p.line(5, 5, 7, 6, "turq")
    p.line(7, 6, 9, 5, "turq")
    p.line(9, 5, 11, 7, "turq")
    p.set(11, 7, "foam")
    p.set(3, 8, "ocSh")
    p.set(4, 5, "sun")                                  # the sun, over the sea
    p.set(4, 4, "gold")
    p.set(5, 4, "gold")
    p.anchor = (7, 20)
    return p


# ------------------------------------------------------------------ table --
PROP_SPECS = [
    ("palm.tall", ["vegetation", "palm", "tall", "canopy"], paint_palm_tall),
    ("palm.short", ["vegetation", "palm", "short"], paint_palm_short),
    ("shrub.round", ["vegetation", "shrub", "round"], paint_shrub_round),
    ("shrub.spiky", ["vegetation", "agave", "spiky"], paint_shrub_spiky),
    ("bush.dense", ["vegetation", "bush", "canopy"], paint_bush_dense),
    ("rock.small", ["rock", "shore"], paint_rock_small),
    ("rock.medium", ["rock", "shore"], paint_rock_medium),
    ("rock.outcrop", ["rock", "shore", "cluster"], paint_rock_outcrop),
    ("driftwood.log", ["rock", "shore", "wood", "flat"], paint_driftwood),
    ("shell.group", ["shore", "flat", "detail"], paint_shell_group),
    ("house.small", ["building", "house", "tile-roof"], paint_house_small),
    ("house.mid", ["building", "house", "tile-roof", "lamina"], paint_house_mid),
    ("shop.front", ["building", "shop", "awning"], paint_shop_front),
    ("palapa.roof", ["building", "palapa", "thatch", "open"], paint_palapa),
    ("restaurant.terrace", ["building", "restaurant", "deck"], paint_restaurant),
    ("roof.lamina", ["building", "roof", "piece"], paint_roof_lamina),
    ("wall.brick", ["building", "wall", "piece"], paint_wall_brick),
    ("fence.wood", ["building", "fence", "piece"], paint_fence),
    ("car.parked", ["street", "vehicle", "parked"], paint_car),
    ("moto.parked", ["street", "vehicle", "parked"], paint_moto),
    ("surfboard.rack", ["street", "surf", "rack"], paint_board_rack),
    ("umbrella.beach", ["street", "beach", "overhead"], paint_umbrella),
    ("chair.beach", ["street", "beach", "pair", "flat"], paint_chairs),
    ("lifeguard.tower", ["street", "tower", "wood"], paint_lifeguard),
    ("bin.street", ["street", "bin", "small"], paint_bin),
    ("sign.surf", ["street", "sign", "wood"], paint_sign_surf),
]


def build_props():
    out = []
    for i, (pid, tags, paint) in enumerate(PROP_SPECS):
        p = paint(0x4000 + i * 0x1F)
        out.append((pid, list(tags), p))
    return out



# ------------------------------------------------------------------ scene --
SCENE_W, SCENE_H = 320, 240
SCENE_OFFSET = (2, 2)          # sun stands north-west: shadows fall south-east

# 10 x 8 cells of the real terrain atlas: sea in the north-west, then the
# tideline, the wet and dry beach, a dirt track and the grass inland.
SCENE_GROUND = (
    ("water.mid", "water.mid", "water.mid2", "water.shallow", "water.shoal",
     "surf.foamThin", "sand.dry", "sand.dry", "sand.dry", "sand.dry"),
    ("water.shallow", "water.shoal", "surf.foamThin", "surf.foamThick",
     "sand.wetDark", "sand.wet", "sand.tideline", "sand.dry", "sand.dry",
     "sand.dry"),
    ("sand.wet", "sand.wet", "sand.tideline", "sand.dry", "sand.dry",
     "sand.dry", "sand.dry", "sand.dry", "sand.dry", "sand.dry"),
    ("sand.dry",) * 10,
    ("sand.dry",) * 10,
    ("path.dirt", "path.dirt", "path.dirt", "path.dirt", "path.dirt",
     "path.dirt", "path.roadEdge", "ground.grassA", "ground.grassB",
     "ground.grassC"),
    ("sand.dry", "sand.dry", "sand.dry", "sand.dry", "ground.earth",
     "ground.plot", "ground.grassA", "ground.grassB", "ground.grassC",
     "ground.grassA"),
    ("sand.dry", "sand.dry", "ground.earth", "ground.plot", "ground.grassA",
     "ground.grassB", "ground.grassC", "ground.grassA", "ground.grassB",
     "ground.grassC"),
)

# ground anchor of every prop put into the proof scene, sorted by the map
SCENE_PLACEMENTS = (
    ("driftwood.log", 140, 66),
    ("shell.group", 80, 86),
    ("rock.medium", 196, 92),
    ("lifeguard.tower", 96, 110),
    ("umbrella.beach", 222, 100),
    ("chair.beach", 250, 104),
    ("palm.tall", 34, 110),                    # canopy hangs over the surf
    ("palm.short", 70, 118),
    ("restaurant.terrace", 40, 150),
    ("palapa.roof", 142, 130),
    ("palm.short", 134, 154),                  # nearer: its crown crosses the roof
    ("shop.front", 112, 178),
    ("moto.parked", 140, 186),
    ("bin.street", 84, 186),
    ("sign.surf", 74, 164),
    ("house.small", 208, 214),
    ("house.mid", 264, 182),
    ("fence.wood", 300, 160),
    ("car.parked", 180, 190),
    ("bush.dense", 298, 204),
    ("shrub.spiky", 280, 220),
    ("wall.brick", 306, 232),
    ("surfboard.rack", 44, 232),
    ("palm.short", 156, 232),
    ("palm.tall", 286, 140),
)


def read_png_rgb(path):
    """Decode the 8-bit PNG that tiles.py writes. The props kit reads the real
    terrain atlas back instead of repainting ground: the proof scene has to
    stand on the exact pixels the map samples."""
    data = path.read_bytes()
    assert data[:8] == b"\x89PNG\r\n\x1a\n", "not a PNG: %s" % path
    pos, idat, w, h, bpp = 8, bytearray(), 0, 0, 3
    while pos < len(data):
        (n,) = struct.unpack(">I", data[pos:pos + 4])
        tag = data[pos + 4:pos + 8]
        body = data[pos + 8:pos + 8 + n]
        pos += 12 + n
        if tag == b"IHDR":
            w, h, depth, ctype, _, _, interlace = struct.unpack(">IIBBBBB", body)
            assert depth == 8 and ctype in (2, 6) and interlace == 0
            bpp = 4 if ctype == 6 else 3
        elif tag == b"IDAT":
            idat += body
        elif tag == b"IEND":
            break
    raw = zlib.decompress(bytes(idat))
    stride = w * bpp
    rows, prev, i = [], bytearray(stride), 0
    for _ in range(h):
        ft, i2 = raw[i], i + 1
        line = bytearray(raw[i2:i2 + stride])
        i = i2 + stride
        if ft == 1:
            for k in range(bpp, stride):
                line[k] = (line[k] + line[k - bpp]) & 0xFF
        elif ft == 2:
            for k in range(stride):
                line[k] = (line[k] + prev[k]) & 0xFF
        elif ft == 3:
            for k in range(stride):
                left = line[k - bpp] if k >= bpp else 0
                line[k] = (line[k] + ((left + prev[k]) >> 1)) & 0xFF
        elif ft == 4:
            for k in range(stride):
                a = line[k - bpp] if k >= bpp else 0
                b = prev[k]
                c = prev[k - bpp] if k >= bpp else 0
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                line[k] = (line[k] + pr) & 0xFF
        rows.append([tuple(line[k:k + bpp]) for k in range(0, stride, bpp)])
        prev = line
    return w, h, rows


NAME_RGB = {rgb: name for name, rgb in COL.items()}


def shadow_tone(name, deep=False):
    """The palette entry that reads as this same ground in shadow: the shades
    stay inside the family, so a shadow on sand never turns blue."""
    if name in ("sand", "sandMid", "sandDk"):
        return "dirtD" if deep else "sandDk"
    if name in ("sandWet", "dirt"):
        return "dirtD" if not deep else "rockD"
    if name == "dirtD":
        return "rockD"
    if name.startswith("veg"):
        return "vegDD" if name in ("vegD", "vegDD") else "vegD"
    if name.startswith("rock"):
        return "rockD" if (name != "rockD" and not deep) else "night"
    if name in ("white", "foam", "shal", "turq", "ocSh", "ocHi"):
        return "ocMid" if not deep else "oc"
    if name in ("ocMid", "oc"):
        return "deep" if deep else "oc"
    return "night"


def build_ground():
    """One 320 x 240 crop of the terrain atlas, sampled tile by tile."""
    _, _, atlas = read_png_rgb(OUT / "tiles.png")
    index = {e["id"]: e for e in
             json.loads((OUT / "tiles.json").read_text(encoding="utf-8"))["tiles"]}
    ground = [[(23, 35, 51)] * SCENE_W for _ in range(SCENE_H)]
    for row, ids in enumerate(SCENE_GROUND):
        for col, tid in enumerate(ids):
            e = index[tid]
            for j in range(32):
                gy = row * 32 + j
                if gy >= SCENE_H:
                    break
                src = atlas[e["y"] + j]
                dst = ground[gy]
                for i in range(32):
                    dst[col * 32 + i] = src[e["x"] + i]
    return ground


def shadow_layers(p):
    """Compositor shadows: the prop's own silhouette pushed off the sun line,
    a dense core and a soft edge. Nothing here is baked into a prop."""
    solid = [[p.px[y][x] is not None for x in range(p.w)] for y in range(p.h)]
    core, soft = set(), set()
    for y in range(p.h):
        row = solid[y]
        for x in range(p.w):
            if not row[x]:
                continue
            core.add((x + SCENE_OFFSET[0], y + SCENE_OFFSET[1]))
            soft.add((x + SCENE_OFFSET[0] + 1, y + SCENE_OFFSET[1]))
            soft.add((x + SCENE_OFFSET[0], y + SCENE_OFFSET[1] + 1))
            soft.add((x + SCENE_OFFSET[0] + 1, y + SCENE_OFFSET[1] + 1))
            soft.add((x + SCENE_OFFSET[0] - 1, y + SCENE_OFFSET[1]))
    return core, soft - core


def build_scene(props, report=None):
    """A 320 x 240 proof: real terrain, every prop on its own ground anchor,
    compositor drop shadows, near props drawn over far ones."""
    ground = build_ground()
    by_id = {pid: p for pid, _, p in props}
    placed = []
    for pid, gx, gy in SCENE_PLACEMENTS:
        p = by_id[pid]
        placed.append((gy, gx, pid, p, gx - p.anchor[0], gy - p.anchor[1]))
    placed.sort(key=lambda t: (t[0], t[1]))          # y-sorted on the anchor
    assert len(placed) >= 12, "the proof scene needs at least 12 props"
    assert all(placed[i][:2] <= placed[i + 1][:2]
               for i in range(len(placed) - 1)), "scene is not y-sorted"
    clipped = 0
    for gy, gx, pid, p, ox, oy in placed:
        core, soft = shadow_layers(p)
        for layer, strength, deep in ((soft, 0.36, False), (core, 0.72, True)):
            for (x, y) in layer:
                px, py = ox + x, oy + y
                if not (0 <= px < SCENE_W and 0 <= py < SCENE_H):
                    continue
                if bay8(px, py) < strength:
                    ground[py][px] = COL[shadow_tone(
                        NAME_RGB.get(ground[py][px]), deep)]
        for y in range(p.h):
            for x in range(p.w):
                c = p.px[y][x]
                if c is None:
                    continue
                px, py = ox + x, oy + y
                if 0 <= px < SCENE_W and 0 <= py < SCENE_H:
                    ground[py][px] = COL[c]
                else:
                    clipped += 1
    if report is not None:
        report["props"] = len(placed)
        report["clipped"] = clipped
        report["order"] = [pid for _, _, pid, _, _, _ in placed]
    return ground

# -------------------------------------------------------------------- png --
def write_png_rgba(path, width, height, rows):
    """The same chunking as tiles.write_png, with alpha for the cut-outs."""
    raw = bytearray()
    for row in rows:
        raw.append(0)
        for c in row:
            raw += bytes(c)

    def chunk(tag, payload):
        return (struct.pack(">I", len(payload)) + tag + payload
                + struct.pack(">I", zlib.crc32(tag + payload) & 0xFFFFFFFF))

    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(bytes(raw), 9))
    png += chunk(b"IEND", b"")
    path.write_bytes(png)


CLEAR = (0, 0, 0, 0)


# ------------------------------------------------------------------ atlas --
def build_atlas(props):
    cell_w = max(p.w for _, _, p in props)
    cell_h = max(p.h for _, _, p in props)
    rows_n = (len(props) + GRID_COLS - 1) // GRID_COLS
    w = GRID_COLS * cell_w + (GRID_COLS - 1) * GUTTER
    h = rows_n * cell_h + (rows_n - 1) * GUTTER
    grid = [[CLEAR] * w for _ in range(h)]
    index = []
    for i, (pid, tags, p) in enumerate(props):
        cx = (i % GRID_COLS) * (cell_w + GUTTER)
        cy = (i // GRID_COLS) * (cell_h + GUTTER)
        ox = cx + (cell_w - p.w) // 2
        oy = cy + cell_h - p.h
        for y in range(p.h):
            for x in range(p.w):
                c = p.px[y][x]
                if c is not None:
                    grid[oy + y][ox + x] = COL[c] + (255,)
        index.append({"id": pid, "x": ox, "y": oy, "w": p.w, "h": p.h,
                      "anchorX": ox + p.anchor[0],
                      "anchorY": oy + p.anchor[1], "tags": tags})
    return w, h, cell_w, cell_h, grid, index


# ---------------------------------------------------------------- preview --
LETTERS = {
    "A": ("010", "101", "111", "101", "101"),
    "B": ("110", "101", "110", "101", "110"),
    "C": ("011", "100", "100", "100", "011"),
    "D": ("110", "101", "101", "101", "110"),
    "E": ("111", "100", "110", "100", "111"),
    "F": ("111", "100", "110", "100", "100"),
    "G": ("011", "100", "101", "101", "011"),
    "H": ("101", "101", "111", "101", "101"),
    "I": ("111", "010", "010", "010", "111"),
    "J": ("001", "001", "001", "101", "010"),
    "K": ("101", "101", "110", "101", "101"),
    "L": ("100", "100", "100", "100", "111"),
    "M": ("101", "111", "111", "101", "101"),
    "N": ("110", "101", "101", "101", "101"),
    "O": ("010", "101", "101", "101", "010"),
    "P": ("110", "101", "110", "100", "100"),
    "Q": ("010", "101", "101", "111", "011"),
    "R": ("110", "101", "110", "101", "101"),
    "S": ("011", "100", "010", "001", "110"),
    "T": ("111", "010", "010", "010", "010"),
    "U": ("101", "101", "101", "101", "011"),
    "V": ("101", "101", "101", "101", "010"),
    "W": ("101", "101", "111", "111", "101"),
    "X": ("101", "101", "010", "101", "101"),
    "Y": ("101", "101", "010", "010", "010"),
    "Z": ("111", "001", "010", "100", "111"),
    ".": ("000", "000", "000", "000", "010"),
    "/": ("001", "001", "010", "100", "100"),
    "-": ("000", "000", "111", "000", "000"),
    " ": ("000", "000", "000", "000", "000"),
}
GLYPH = dict(DIGITS)
GLYPH.update(LETTERS)


class Sheet:
    """An opaque palette-colour canvas for the preview."""

    def __init__(self, w, h, fill):
        self.w, self.h = w, h
        self.rows = [[COL[fill]] * w for _ in range(h)]

    def px(self, x, y, c):
        if 0 <= x < self.w and 0 <= y < self.h:
            self.rows[y][x] = COL[c]

    def rect(self, x, y, w, h, c):
        for j in range(max(0, y), min(self.h, y + h)):
            for i in range(max(0, x), min(self.w, x + w)):
                self.rows[j][i] = COL[c]

    def checker(self, x, y, w, h, a, b, step=4):
        for j in range(max(0, y), min(self.h, y + h)):
            for i in range(max(0, x), min(self.w, x + w)):
                self.rows[j][i] = COL[a if ((i // step) + (j // step)) % 2 else b]

    def prop(self, x, y, p, scale):
        for j in range(p.h):
            for i in range(p.w):
                c = p.px[j][i]
                if c is None:
                    continue
                for sj in range(scale):
                    for si in range(scale):
                        self.px(x + i * scale + si, y + j * scale + sj, c)

    def text(self, x, y, s, scale=1, fg="white"):
        cx = x
        for ch in s.upper():
            g = GLYPH.get(ch)
            if g is None:
                cx += 4 * scale
                continue
            for j, row in enumerate(g):
                for i, bit in enumerate(row):
                    if bit == "1":
                        self.rect(cx + i * scale, y + j * scale, scale, scale, fg)
            cx += 4 * scale
        return cx


def build_preview(props, cell_w, cell_h):
    scale = 4
    cw, ch = cell_w * scale, cell_h * scale
    cols = GRID_COLS
    rows_n = (len(props) + cols - 1) // cols
    margin = 8
    line_h = 5 * 2 + 6
    w = cols * (cw + GUTTER) + GUTTER + 2 * margin
    gh = rows_n * (ch + GUTTER) + GUTTER
    h = margin + gh + margin + rows_n * line_h + margin
    sh = Sheet(w, h, "night")
    for i, (pid, _, p) in enumerate(props):
        cx = margin + GUTTER + (i % cols) * (cw + GUTTER)
        cy = margin + GUTTER + (i // cols) * (ch + GUTTER)
        sh.checker(cx, cy, cw, ch, "sandWet", "sandDk", step=8)
        ox = cx + ((cell_w - p.w) // 2) * scale
        oy = cy + (cell_h - p.h) * scale
        sh.prop(ox, oy, p, scale)
    ly = margin + gh + margin
    for rr in range(rows_n):
        for c in range(cols):
            i = rr * cols + c
            if i >= len(props):
                continue
            label = "%s%d %s" % ("ABCDEFG"[rr], c + 1, props[i][0])
            sh.text(margin + GUTTER + c * (cw + GUTTER) + 4, ly + rr * line_h,
                    label, 2, "white")
    return sh


# ------------------------------------------------------------------- main --
def south_wall_height(p):
    """Measure the wall that is actually visible under the eave: the longest
    run of wall tones up from the bottom of a column, plus the dark eave line
    that caps it. Read off the rendered sprite, never off a number the painter
    claims, so a facade cannot hide behind a comment."""
    best = 0
    for x in range(p.w):
        y = p.h - 1
        while y >= 0 and p.px[y][x] is None:
            y -= 1
        rows = 0
        while y >= 0 and p.px[y][x] in WALL_TONES:
            rows += 1
            y -= 1
        if rows and y >= 0 and p.px[y][x] == "night":
            rows += 1                      # the eave line belongs to the strip
        best = max(best, rows)
    return best


def main(argv):
    stats = "--stats" in argv[1:]
    props = build_props()
    OUT.mkdir(parents=True, exist_ok=True)

    at_w, at_h, cell_w, cell_h, grid, index = build_atlas(props)
    write_png_rgba(OUT / "props.png", at_w, at_h, grid)
    (OUT / "props.json").write_text(
        json.dumps({"props": index}, indent=1) + "\n", encoding="utf-8")
    sh = build_preview(props, cell_w, cell_h)
    write_png_rgba(OUT / "props-preview.png", sh.w, sh.h,
                   [[c + (255,) for c in row] for row in sh.rows])
    scene_report = {}
    scene = build_scene(props, scene_report)
    write_png_rgba(OUT / "props-scene.png", SCENE_W, SCENE_H,
                   [[c + (255,) for c in row] for row in scene])

    ids = [e["id"] for e in index]
    assert len(ids) == len(set(ids)), "duplicate prop id"
    owned = [[0] * at_w for _ in range(at_h)]
    for e in index:
        for y in range(e["y"], e["y"] + e["h"]):
            for x in range(e["x"], e["x"] + e["w"]):
                owned[y][x] += 1
    overlap = sum(1 for row in owned for n in row if n > 1)
    filled = sum(1 for row in owned for n in row if n == 1)
    off_pal = sum(1 for row in grid for c in row
                  if c[3] and c[:3] not in PALETTE_RGB)
    anchors_ok = all(e["x"] <= e["anchorX"] < e["x"] + e["w"] and
                     e["y"] <= e["anchorY"] < e["y"] + e["h"] for e in index)
    gap_ok = True
    for a in index:
        for b in index:
            if a is b:
                continue
            if (a["x"] - 1 < b["x"] + b["w"] and b["x"] < a["x"] + a["w"] + 1 and
                    a["y"] - 1 < b["y"] + b["h"] and b["y"] < a["y"] + a["h"] + 1):
                gap_ok = False
    assert overlap == 0, "atlas entries overlap"
    assert off_pal == 0, "off-palette pixel"
    assert anchors_ok, "anchor outside its own rect"
    assert gap_ok, "entries closer than a 1 px gutter"
    assert len(index) == len(PROP_SPECS)

    walls, roof_only = {}, []
    for pid, tags, p in props:
        if "building" not in tags:
            continue
        measured = south_wall_height(p)
        assert measured <= MAX_WALL_ROWS, \
            "%s shows %d px of south wall" % (pid, measured)
        declared = 0
        for (bx0, bx1, by0, by1) in p.wall_bands:
            assert 0 <= bx0 <= bx1 < p.w and 0 <= by0 <= by1 < p.h, \
                "%s: wall strip outside the sprite" % pid
            declared = max(declared, by1 - by0 + 1)
        assert declared <= MAX_WALL_ROWS
        if declared:
            assert measured == declared, \
                "%s paints %d rows of wall but shows %d" % (
                    pid, declared, measured)
            walls[pid] = measured
        elif "wall" in pid:
            walls[pid] = measured
        else:
            roof_only.append(pid)
    scene_off = sum(1 for row in scene for c in row if c not in PALETTE_RGB)
    assert scene_off == 0, "off-palette pixel in the proof scene"
    assert scene_report["clipped"] == 0, "a prop left the proof scene"

    print(f"props: {len(index)}  atlas: {at_w}x{at_h} px  "
          f"(cell {cell_w}x{cell_h}px, {GUTTER}px gutter, {GRID_COLS} per row)")
    print(f"palette: {len(PALETTE_RGB)} board colours, off-palette px: {off_pal}")
    print(f"index: {len(ids)} ids, {len(set(ids))} unique; {filled} filled px, "
          f"{overlap} overlaps, 1px gutter: {gap_ok}, anchors inside: {anchors_ok}")
    print("south wall under the eave (px, max %d): %s" % (
        MAX_WALL_ROWS, ", ".join("%s %d" % (pid, walls[pid]) for pid in walls)))
    print("roof-only building props (0 px of wall): " + ", ".join(roof_only))
    print(f"scene: {SCENE_W}x{SCENE_H} px on {len(SCENE_GROUND) * 10} real "
          f"terrain tiles, {scene_report['props']} props y-sorted on anchorY, "
          f"compositor shadows, {scene_report['clipped']} px clipped, "
          f"off-palette px: {scene_off}")
    if stats:
        for e in index:
            print(f"  {e['id']:<20} {e['w']:>2}x{e['h']:<2} "
                  f"at {e['x']:>3},{e['y']:>3} "
                  f"anchor {e['anchorX']:>3},{e['anchorY']:>3}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))

