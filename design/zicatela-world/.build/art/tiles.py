#!/usr/bin/env python3
"""Zicatela terrain tile kit (PXM Adventure World) — deterministic generator.

    python3 design/zicatela-world/.build/art/tiles.py [--stats]

Writes out/tiles.png (atlas), out/tiles.json (index) and out/preview.png.

Standard library only. Every pixel takes a colour from PALETTE: intermediate
shades are ordered-dither mixes of two palette entries, never blends. Every
feature is drawn wrapped in x and y, so each tile repeats seamlessly with
itself and with its ramp neighbours. Features snap to the 8/16 px sub-rhythm;
base surfaces keep within two palette steps of their base colour (foam is the
only loud element). All randomness comes from a seeded mulberry32 clone, so
two runs produce byte-identical output.
"""

import json
import math
import struct
import sys
import zlib
from pathlib import Path

TILE = 32          # native tile edge, in pixels
COLS = 8           # tiles per atlas row
PAD = 1            # gutter between tiles (px), prevents mip bleeding
HERE = Path(__file__).resolve().parent
OUT = HERE / "out"

# ---------------------------------------------------------------- palette --
# The 32 entries of the Zicatela boards (src/common.js PAL), same names.
PALETTE = {
    "deep": "#0A2530", "oc": "#123B4A", "ocMid": "#14576A", "ocHi": "#176B87",
    "ocSh": "#1F8B9A", "shal": "#2A9FAE", "turq": "#36B8AD", "foam": "#BFEDE6",
    "white": "#FAF8F2", "sandDk": "#B79A6E", "sandWet": "#C9A87A",
    "sandMid": "#EBCB91", "sand": "#F1E4CB", "vegDD": "#17382E",
    "vegD": "#1E4034", "veg": "#285B46", "vegM": "#3E7A52", "vegL": "#79A95A",
    "vegH": "#A8C96C", "rockD": "#4A4238", "rock": "#6E6355", "rockL": "#9A8F7D",
    "dirtD": "#8E6A47", "dirt": "#B88B60", "wall": "#EDE2CF", "wallS": "#C9BBA2",
    "roof": "#C4703F", "roofS": "#8E4A2C", "night": "#172333",
    "sun": "#F28C59", "warm": "#F2A65A", "gold": "#F6C877",
}
COL = {k: (int(v[1:3], 16), int(v[3:5], 16), int(v[5:7], 16))
       for k, v in PALETTE.items()}
PALETTE_RGB = set(COL.values())


class Rand:
    """mulberry32 — the same PRNG the artboards paint with."""

    def __init__(self, seed):
        self.s = seed & 0xFFFFFFFF

    def rand(self):
        self.s = (self.s + 0x6D2B79F5) & 0xFFFFFFFF
        t = self.s
        t = ((t ^ (t >> 15)) * (1 | t)) & 0xFFFFFFFF
        t = (((t ^ (t >> 7)) * 61) & 0xFFFFFFFF) ^ t
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296.0

    def below(self, n):
        return int(self.rand() * n)


# -------------------------------------------------- ordered dithering -----
B4 = ((0, 8, 2, 10), (12, 4, 14, 6), (3, 11, 1, 9), (15, 7, 13, 5))
B8 = ((0, 32, 8, 40, 2, 34, 10, 42), (48, 16, 56, 24, 50, 18, 58, 26),
      (12, 44, 4, 36, 14, 46, 6, 38), (60, 28, 52, 20, 62, 30, 54, 22),
      (3, 35, 11, 43, 1, 33, 9, 41), (51, 19, 59, 27, 49, 17, 57, 25),
      (15, 47, 7, 39, 13, 45, 5, 37), (63, 31, 55, 23, 61, 29, 53, 21))


def bay8(x, y):
    return (B8[y & 7][x & 7] + 0.5) / 64.0


# A 32x32 blue-noise threshold matrix (void-and-cluster, generated once from
# the art seed). Ordered dithering with this matrix has the density of Bayer
# but no dot lattice: at a quarter or three quarters of the mix the minority
# pixels are scattered like grain, so a sea tiled from these does not read as
# woven cloth. It is one full tile wide, so the painter can sample it
# phase-locked and the whole sea shares one continuous field.
BLUE32 = (
    ( 423,  210,  955,  123,  401,  899,  601,  981,  188,  833,  230,  988,   83,  545,  808,  454,  573,  942,   34,  872,  480,  640,  262,  989,   74,  205,  961,  118,  537,   62,  299,  677),
    ( 825,  575,  732,  504,  258,  542,  133,  383,  758,   63,  578,  354,  755,  286,   33,  990,  110,  303,  448,  167,  756,  202,  853,  428,  790,  479,  596,  762,  379,  711,  912,  131),
    ( 322,  174,  859,   48,  991,  773,  311,  875,  662,  492,  947,  128,  881,  600,  716,  364,  629,  817,  695,  978,  565,  341,   32,  655,  149,  888,  236,   31,  987,  191,  481,  614),
    ( 992,  458,  667,  386,  198,  653,   30,  522,  170,  272,  411,  672,  199,  503,  240,  885,  171,  509,  235,  397,  122,  902,  775,  535,  356,  690,  316,  839,  633,  416,  869,   29),
    ( 770,   94,  274,  907,  572,  836,  444,  982,  738,  896,   39,  828,  437,  983,   55,  777,  412,  958,   38,  827,  624,  446,  246,  933,   72,  984,  447,  551,   85,  247,  687,  346),
    ( 588,  940,  519,  779,   61,  365,  234,  107,  605,  319,  528,  725,  137,  366,  663,  554,  125,  724,  590,  283,  993,   59,  717,  409,  606,  223,  805,  285,  939,  763,  501,  150),
    ( 419,  237,  702,  154,  496,  923,  691,  862,  473,   78,  994,  250,  584,  920,  271,  855,  305,  908,  340,  136,  694,  502,  184,  847,  141,  731,   50,  658,  391,  187,  922,  824),
    ( 668,   28,  331,  979,  255,  617,  333,  162,  789,  390,  644,  837,   27,  749,  181,  507,   26,  645,  440,  552,  809,  357,  946,  563,  338,  895,  482,  985,  119,  607,  309,  100),
    ( 485,  874,  742,  466,  813,   98,  995,  540,  270,  928,  192,  453,  337,  526,  977,  394,  781,  953,  159,  861,   70,  231,  768,   37,  679,  431,  239,  549,  848,  456,  733,  996),
    ( 197,  570,  368,   54,  591,  410,  703,   25,  744,  574,  101,  726,  905,  138,  685,  105,  592,  259,  371,  669,  997,  425,  534,  284,  998,  148,  760,   24,  673,  251,   66,  355),
    ( 935,  806,  144,  964,  224,  857,  182,  460,  843,  362,  999,  282,  567,  823,  222,  464,  883,   51,  764,  490,  194,  623,  917,  106,  593,  829,  317,  950,  388,  892,  778,  637),
    (  36,  261,  544,  647,  759,  335,  927,  631,  238,   76,  477,  654,   23,  376, 1000,  310,  648,  517,  968,  277,   22,  780,  313,  712,  382,  499,  185,  615,   84,  532,  156,  413),
    ( 740,  465,  898,  289,  109,  511,   60,  378,  969,  689,  877,  186,  803,  495,  729,   87,  791,  169,  351,  660,  865,  403,  161,  882,   47,  971,  739,  438,  801,  290, 1001,  582),
    ( 312,  164,  793,  421, 1002,  714,  581,  794,  132,  547,  269,  415,  951,  142,  248,  597,  930,  445,  834,   86,  524,  986,  604,  474,  278,  642,  108,  324,  914,  675,  215,  835),
    ( 924,  641,  530,   21,  208,  348,  936,  203,  443,  838,   58,  752,  579,  676,  873,  342,   45,  264,  583,  748,  318,  211,  722,  135,  792,  543,  867,  204,  488,   41,  434,  114),
    ( 358,   79,  965,  700,  849,  486,   49,  766,  307,  634, 1003,  375,  288,   20,  424,  741,  520, 1004,  134,  897,  468,   35,  845,  374, 1005,   19,  404,  765,  974,  626,  799,  556),
    ( 723,  457,  233,  369,  594,  273,  682,  539,  893,  218,  505,  129,  904,  491,  975,  179,  826,  619,  402,  227,  636,  954,  561,  260,  467,  699,  300,  576,  145,  344,  226, 1006),
    ( 294,  886,  787,  146,  929,  104,  980,  168,  422,   18,  713,  812,  553,  245,  698,  377,  103,  279,  798,  707,   99,  345,  680,   81,  889,  176,  941,   73,  721,  887,  475,   17),
    ( 585,   91,  518,  671,  418,  757,  315,  608,  784,  948,  361,  616,  163,  851,   75,  632,  957,  478,   16,  944,  531,  815,  200,  771,  515,  618,  800,  506,  408,  195,  811,  693),
    ( 860,  193,  972,  252,   15,  487,  842,   89,  254,  455,  113,  298, 1007,  407,  772,  538,  321,  844,  599,  297,  155,  420, 1008,  291,  381,   44,  242,  330,  976,  630,  127,  320),
    ( 400,  639,  350,  747,  911,  656,  360, 1009,  536,  638,  879,  728,  483,   14,  256,  891,  117,  196,  750,  442,  903,  611,   13,  560,  841,  967,  659,  822,   64,  525,  925,  498),
    (1010,  783,   65,  459,  571,  267,   56,  705,  157,  802,   53,  228,  587,  943,  681,  461,  718,  396, 1011,   68,  684,  257,  876,  697,  175,  433,  111,  562,  216,  737,  275,   12),
    ( 173,  529,  219,  960,  140,  871,  432,  919,  472,  323,  932,  395,  832,  172,  326,   88,  931,  586,  225,  516,  821,  392,  112,  494,  332,  754,  913,  352, 1012,  427,  850,  683),
    ( 603,  884,  314,  628,  373,  761,  213,  598,  249,  745,  569,  130,  661,  493,  786,  609,  353,   11,  866,  296,  139,  557,  949,  788,   71,  533,  201,  670,   42,  595,  116,  336),
    ( 399,   95,  819,  720,   10,  508,  840,   96, 1013,    9,  435,  966,  266,    8, 1014,  214,  810,  452,  743,  622,  918,  730,  209,  293, 1015,  620,  870,  441,  831,  253,  938,  753),
    (1016,  484,  232,  548, 1017,  183,  652,  380,  797,  621,  301,  710,  858,  372,  692,  527,  147,  963,  102,  417,  328,    7,  476,  665,  384,    6,  308,  143,  734,  541,  449,  178),
    (   5,  686,  906,   82,  329,  450,  880,  281,  523,  207,  916,   69,  550,  177,  439,  894,  343,  657,  546,  217, 1018,  696,  854,  158,  900,  512,  796,  970,  367,   57,  868,  625),
    ( 807,  287,  405,  602,  795,  706,   40,  959,  126,  736,  470,  363,  643,  814,   90,  769,  241,    4,  878,  785,  471,   93,  580,  406,  751,  190,  650,  263,  589,  709,  220,  325),
    ( 566,  973,  160,  864,  121,  268,  577,  414,  664,  852,   97, 1019,  229,  921,  387,  564, 1020,  735,  398,  180,  649,  265,  962,  124,  339, 1021,  436,   80,  910,  115,  956,  429),
    (  92,  244,  514,  678,  462, 1022,  820,  152,  334,  555,  295,  767,  500,    3,  715,  189,  469,  280,  610,   67,  926,  426,  804,  521,  688,   43,  568,  782,  389,  497,  776,  646),
    ( 846,  719,  915,   52,  349,  206,  510,  746,  937,   46,  890,  153,  612,  304,  952,  651,   77,  909,  513,  818,  302,  708,    2,  212,  901,  276,  856,  165,  666,  243,  151,  359),
    (   1,  489,  306,  627,  830,  701,    0,  292,  463,  635,  393,  704,  430,  863,  166,  347,  774,  221,  674,  370,  120,  945,  558,  385,  613,  727,  451,  327,  934,  816,  559, 1023),
)

def dither(x, y, f):
    """Ordered dither of two tones at fraction `f` (the lighter when True)."""
    return (BLUE32[y & 31][x & 31] + 0.5) / 1024.0 < f


def lattice(seed, n):
    """n x n wrapped value lattice."""
    r = Rand(seed)
    return [[r.rand() for _ in range(n)] for _ in range(n)]


def _smooth(t):
    return t * t * (3.0 - 2.0 * t)


def sample(lat, x, y):
    """Smooth wrapped sample of a lattice over the tile (0..1)."""
    n = len(lat)
    fx, fy = x * n / TILE, y * n / TILE
    ix, iy = int(fx), int(fy)
    tx, ty = _smooth(fx - ix), _smooth(fy - iy)
    x0, y0 = ix % n, iy % n
    x1, y1 = (x0 + 1) % n, (y0 + 1) % n
    a = lat[y0][x0] * (1 - tx) + lat[y0][x1] * tx
    b = lat[y1][x0] * (1 - tx) + lat[y1][x1] * tx
    return a * (1 - ty) + b * ty


class Tile:
    """A wrapped 32x32 colour grid."""

    def __init__(self, base):
        self.px = [[COL[base]] * TILE for _ in range(TILE)]

    def set(self, x, y, c):
        self.px[y % TILE][x % TILE] = COL[c] if isinstance(c, str) else c

    def block(self, x, y, w, h, c):
        for j in range(h):
            for i in range(w):
                self.set(x + i, y + j, c)

    def coverage(self, names=None):
        counts = {}
        for row in self.px:
            for c in row:
                counts[c] = counts.get(c, 0) + 1
        total = TILE * TILE
        names = names or {v: k for k, v in COL.items()}
        out = [(n / total, names[c]) for c, n in counts.items()]
        out.sort(reverse=True)
        return out


def patch(t, seed, count, colour, wmin, wmax, hmin, hmax, edge=0.45):
    """Chunky rounded patches with ragged dithered edges."""
    r = Rand(seed)
    for _ in range(count):
        w = wmin + r.below(wmax - wmin + 1)
        h = hmin + r.below(hmax - hmin + 1)
        x0, y0 = r.below(TILE), r.below(TILE)
        for j in range(h):
            for i in range(w):
                if (i in (0, w - 1) or j in (0, h - 1)) and bay8(x0 + i, y0 + j) < edge:
                    continue
                t.set(x0 + i, y0 + j, colour)


def each_px():
    for y in range(TILE):
        for x in range(TILE):
            yield x, y


def cells(seed, count, rx, ry, jitter=0.3):
    r = Rand(seed)
    out = []
    for _ in range(count):
        out.append((r.rand() * TILE, r.rand() * TILE,
                    rx * (1.0 - jitter / 2 + r.rand() * jitter),
                    ry * (1.0 - jitter / 2 + r.rand() * jitter)))
    return out


def voronoi(cs, x, y):
    """(nearest, second nearest) as (normalised distance, nx, ny)."""
    first = second = None
    for cx, cy, rx, ry in cs:
        dx = x - cx
        dx -= TILE * round(dx / TILE)
        dy = y - cy
        dy -= TILE * round(dy / TILE)
        nx, ny = dx / rx, dy / ry
        d = math.hypot(nx, ny)
        if first is None or d < first[0]:
            second = first
            first = (d, nx, ny)
        elif second is None or d < second[0]:
            second = (d, nx, ny)
    return first, second


def warp_wave(x, amp, period, phase):
    return amp * math.sin(2 * math.pi * x / period + phase)


# ------------------------------------------------------------------ water --
# Ten depth steps across the six palette tones the old six-tile ramp spanned.
# The palette has no entry between two adjacent tones, so a step halfway
# between them is an ordered-dither mix of the two: each tile's base is a
# Bayer-thresholded mix, never a flat colour, and the ten steps sit at the
# quarter points of the five palette intervals (0.25 / 0.75). Consecutive
# steps therefore differ by half a palette entry, and a hand-over between
# them is a change of dither density rather than a whole-tone jump. A smooth
# two-octave mottle pushes the mix fraction a little either way, so the base
# of one tile already drifts towards its neighbours and no area is flat.
#
# Every step ships three variants: calm (the dithered base alone), ripple
# (short wind dashes, no full-width swell line anywhere) and glint (a few
# specular marks: many faint, one or two bright). The painter mixes the three
# by area, so a depth never repeats one identical tile across a wide sea.
WATER_ANCHORS = ("deep", "oc", "ocMid", "ocHi", "ocSh", "shal")
WATER_STEPS = 10
WATER_VARIANTS = ("calm", "ripple", "glint")


def water_mix(level):
    """(dark, light, fraction) for a depth step, level 0..9.

    Steps sit at the midpoint of each palette interval, so no tile is a flat
    palette entry: step 0 mixes one quarter of `oc` into `deep`, step 9 mixes
    three quarters of `shal` into `ocSh`. The average tone therefore advances
    by half a palette entry per step, across exactly the old ramp's range."""
    p = (level + 0.5) * (len(WATER_ANCHORS) - 1) / WATER_STEPS
    i = int(p)
    if i >= len(WATER_ANCHORS) - 1:
        i = len(WATER_ANCHORS) - 2
    return WATER_ANCHORS[i], WATER_ANCHORS[i + 1], p - i


def water_tone(level):
    """The palette entry a step reads as at a glance (its majority tone)."""
    dark, light, f = water_mix(level)
    return light if f >= 0.5 else dark


def water_crest(level, up):
    """A palette tone `up` entries lighter than the step, clamped."""
    dark, light, f = water_mix(level)
    i = WATER_ANCHORS.index(light if f >= 0.5 else dark)
    return WATER_ANCHORS[min(len(WATER_ANCHORS) - 1, i + up)]


def paint_water_base(t, level):
    """Ordered blue-noise dither of the step, and nothing else.

    The painter samples a calm tile phase-locked to the destination, so the
    pattern under the whole sea is one continuous field; the base must
    therefore be a pure function of the tile-local coordinate (the painter's
    slow wobble is what makes it drift, not the tile). The fraction is clamped
    just short of 0/1 so even the extreme step keeps a few pixels of its
    neighbour, which is what stops a straight flat run in open water."""
    dark, light, f = water_mix(level)
    f = min(0.97, max(0.03, f))
    for x, y in each_px():
        t.set(x, y, light if dither(x, y, f) else dark)


def paint_water_ripple(t, seed, level):
    """Short wind dashes on a jittered 8 px sub-grid, wrapped.

    A dash is three to six pixels long and one pixel high, with a lit head and
    an occasional shaded trough. Nothing spans the tile, so no ripple course
    can be followed across the sea; the jitter and the seeded placement keep
    them off any fixed lattice."""
    r = Rand(seed)
    base = water_tone(level)
    lit = water_crest(level, 1)
    crest = water_crest(level, 2)
    trough = water_crest(level, -1)
    n = 4 + (level * 3) // (WATER_STEPS - 1)      # shallower water is busier
    for _ in range(n):
        x0 = 4 * r.below(8) + r.below(4) - 1
        y0 = 4 * r.below(8) + r.below(4) - 1
        ln = 3 + r.below(4)
        for i in range(ln):
            c = lit
            if i == 0 or (i == ln - 1 and r.below(2)):
                c = crest
            t.set(x0 + i, y0, c)
        if r.below(3) == 0:
            t.set(x0 + r.below(ln), y0 + 1, trough)
        elif r.below(4) == 0:
            t.set(x0 + r.below(ln), y0 - 1, "foam" if level >= 8 else lit)
    return base


def paint_water_glint(t, seed, level):
    """Scattered specular marks: many faint, one or two bright.

    Positions come from the seeded stream, so there is no lattice to read.
    Faint marks are a step or two above the water; the bright ones are foam
    (and, in the shallows, white). The deep sea keeps its glints sparse and
    dimmer than the shelf, which is where most of the light catches."""
    r = Rand(seed)
    faint = water_crest(level, 3 if level < 6 else 2)
    bright = "foam" if level < 6 else "white"
    nf = 5 + r.below(4) + (level // 3)         # more faint specks on the shelf
    for _ in range(nf):
        x, y = r.below(TILE), r.below(TILE)
        t.set(x, y, faint)
        if r.below(5) == 0:
            t.set(x + 1, y, faint)
        if r.below(9) == 0:
            t.set(x, y + 1, faint)
    for _ in range(1 + (r.below(4) == 0)):     # a couple of brighter ones
        x, y = r.below(TILE), r.below(TILE)
        t.set(x, y, bright)
        if r.below(3) == 0:
            t.set(x + 1, y, bright)
    return faint


def paint_water(seed, level, variant):
    """One water tile: a dithered depth step plus its calm/ripple/glint marks."""
    t = Tile(water_tone(level))
    paint_water_base(t, level)
    if variant == "ripple":
        paint_water_ripple(t, seed, level)
    elif variant == "glint":
        paint_water_glint(t, seed, level)
    return t


# ------------------------------------------------------------------- surf --
def foam_band(t, seed, y0, amp, period, phase, tlo, thi, presence=0.85):
    """One horizontal foam filament: lit top, lacy body, turquoise underside.
    Thickness breathes along x and the filament breaks up where presence runs
    high, so a row of them reads as lace, not stripes."""
    lat = lattice(seed, 16)
    r = Rand(seed ^ 0x2B)
    for x in range(TILE):
        y = y0 + round(warp_wave(x, amp, period, phase))
        th = tlo + round((thi - tlo) * (0.5 + 0.5 * math.sin(
            2 * math.pi * x / 16.0 + phase * 1.7)))
        if th < 2 or sample(lat, x, y) > presence:
            continue
        for i in range(th):
            yy = y + i
            if i == 0:
                t.set(x, yy, "white" if bay8(x, yy) < 0.7 else "foam")
            elif i == th - 1:
                t.set(x, yy, "turq" if bay8(x, yy) < 0.62 else "foam")
            else:
                t.set(x, yy, "foam" if bay8(x, yy) < 0.6 else "white")
        if r.below(8) == 0:                 # a tongue thrown up off the crest
            for j in range(1, 2 + r.below(3)):
                t.set(x, y - j, "white" if j == 1 else "foam")
            t.set(x, y - 1, "white")
        if r.below(10) == 0:                # and a drip falling off the back
            t.set(x, y + th, "foam")
            t.set(x, y + th + 1, "turq")


def foam_holes(t, seed, count, size=2):
    """Punch dark water pockets out of a foam mass, with a turquoise rim."""
    r = Rand(seed)
    for _ in range(count):
        x, y = r.below(TILE), r.below(TILE)
        w = 1 + r.below(size)
        h = 1 + r.below(size)
        for j in range(h):
            for i in range(w):
                t.set(x + i, y + j, "shal" if bay8(x + i, y + j) < 0.55 else "ocSh")
        t.set(x, y - 1, "turq")
        t.set(x + w - 1, y + h, "turq")


def paint_foam_thin():
    t = Tile("shal")
    for x in range(TILE):
        y = 21 + round(warp_wave(x, 1.0, 32.0, 0.7))
        if bay8(x, y) < 0.6:
            t.set(x, y, "turq")
    for k, (y0, amp, per, ph, lo, hi) in enumerate(
            ((6, 1.5, 32, 0.8, 2, 4), (15, 1.0, 16, 2.6, 2, 4),
             (25, 1.6, 32, 4.4, 1, 3))):
        foam_band(t, 0x5101 + k, y0, amp, per, ph, lo, hi, presence=0.92)
    foam_holes(t, 0x5109, 5, 2)
    patch(t, 0x510A, 4, "foam", 2, 3, 1, 2, edge=0.6)
    return t


def paint_foam_thick():
    t = Tile("shal")
    for x in range(TILE):
        y = 21 + round(warp_wave(x, 1.0, 32.0, 2.3))
        if bay8(x, y) < 0.5:
            t.set(x, y, "ocSh")
    for k, (y0, amp, per, ph, lo, hi) in enumerate(
            ((4, 1.2, 32, 0.3, 2, 7), (12, 1.6, 16, 1.9, 2, 6),
             (20, 1.0, 32, 3.5, 2, 7), (28, 1.4, 16, 5.1, 1, 5))):
        foam_band(t, 0x5201 + k, y0, amp, per, ph, lo, hi, presence=0.90)
    foam_holes(t, 0x5209, 8, 2)
    patch(t, 0x520A, 5, "white", 2, 4, 1, 2, edge=0.6)
    return t


def paint_whitewater():
    t = Tile("ocSh")
    for k, (y0, amp, per, ph, lo, hi) in enumerate(
            ((2, 1.4, 32, 0.9, 3, 9), (9, 1.0, 16, 2.2, 3, 8),
             (16, 1.8, 32, 3.8, 3, 9), (23, 1.2, 16, 5.0, 3, 8),
             (30, 1.5, 32, 0.4, 2, 6))):
        foam_band(t, 0x5301 + k, y0, amp, per, ph, lo, hi, presence=0.95)
    foam_holes(t, 0x5309, 18, 3)
    patch(t, 0x530A, 6, "turq", 2, 4, 1, 2, edge=0.55)
    patch(t, 0x530B, 4, "white", 3, 5, 1, 2, edge=0.5)
    return t


def paint_crest():
    """The wave lip: pale water on the back, a thick broken bright cap, foam
    spilling down the shaded face."""
    t = Tile("ocHi")
    l8 = lattice(0x5401, 8)
    top = [14 + round(5.0 * math.sin(2 * math.pi * x / 32.0)
                      + 1.2 * math.sin(2 * math.pi * x / 16.0 + 1.3))
           for x in range(TILE)]
    thick = [5 + round(2.0 * math.sin(2 * math.pi * x / 32.0 + 0.5))
             for x in range(TILE)]
    for x in range(TILE):
        y0 = top[x]
        th = max(3, thick[x])
        for y in range(TILE):
            if y < y0:                      # water on the back of the wave
                if sample(l8, x, y) > 0.60:
                    t.set(x, y, "ocSh")
                if y0 - y <= 2 and bay8(x, y) < 0.20 + (y0 - y) * 0.12:
                    t.set(x, y, "foam")     # spray gathering on the lip
                elif y0 - y <= 4 and bay8(x, y) < 0.07:
                    t.set(x, y, "white")
            elif y == y0:
                t.set(x, y, "turq" if bay8(x, y) < 0.40 else "foam")
            elif y < y0 + th:
                t.set(x, y, "white" if bay8(x, y) < 0.80 else "foam")
            elif y == y0 + th:
                t.set(x, y, "turq" if bay8(x, y) < 0.5 else "foam")
            elif y == y0 + th + 1:
                t.set(x, y, "shal" if bay8(x, y) < 0.5 else "turq")
            else:                           # the falling face
                d = y - y0
                if bay8(x, y) < 0.32 and (x + d) % 8 == 0:
                    t.set(x, y, "ocMid")    # vertical ribs down the face
                elif sample(l8, x, y) < 0.32 and bay8(x, y) < 0.6:
                    t.set(x, y, "ocSh")
                if d < 7 and bay8(x, y) < 0.16 - d * 0.02:
                    t.set(x, y, "foam")     # foam spilling down the face
                elif d < 9 and bay8(x, y) < 0.08:
                    t.set(x, y, "white")
    for y in (29, 30, 31):                  # fade the face into the next back
        f = (y - 28) / 4.0
        for x in range(TILE):
            if bay8(x, y) < f * 0.9:
                t.set(x, y, "ocSh")
    return t


def paint_spray():
    """Flying spray: a few bursts, sheets and streaks over shallow water."""
    t = Tile("shal")
    l8 = lattice(0x5501, 8)
    for x, y in each_px():
        v = sample(l8, x, y)
        if v > 0.74 and bay8(x, y) < 0.45:
            t.set(x, y, "ocSh")
        elif v < 0.26 and bay8(x, y) < 0.45:
            t.set(x, y, "turq")
    r = Rand(0x5502)
    for _ in range(3):                      # bursts: an arc of droplets
        cx = 4 * r.below(8)
        cy = 4 * r.below(8)
        for k in range(5):
            dx = k - 2
            dy = -(1 + abs(2 - k))
            t.set(cx + dx, cy + dy, "white" if r.below(3) == 0 else "foam")
            if r.below(2):
                t.set(cx + dx, cy + dy + 1, "turq")
    for _ in range(3):                      # spray sheets, not just dots
        gx = 4 * r.below(8) - 1
        gy = 4 * r.below(8) - 1
        for i in range(3 + r.below(3)):
            t.set(gx + i, gy, "foam")
            t.set(gx + i, gy - 1, "white" if bay8(gx + i, gy) < 0.6 else "foam")
            t.set(gx + i, gy + 1, "turq")
    for _ in range(3):                      # streaks running with the wind
        gx, gy = 4 * r.below(8), 4 * r.below(8)
        for i in range(5 + r.below(4)):
            t.set(gx + i, gy + (i > 2), "foam")
            if i == 1:
                t.set(gx + i, gy, "white")
    return t


def paint_trail():
    """Foam threads left behind by a wave that withdrew."""
    t = Tile("shal")
    l8 = lattice(0x5601, 8)
    for x, y in each_px():
        if sample(l8, x, y) > 0.70:
            t.set(x, y, "ocSh")
    for k, y0 in enumerate((8, 24)):
        foam_band(t, 0x5602 + k, y0, 1.4, 32.0, k * 2.1, 2, 3, presence=0.88)
        foam_band(t, 0x5604 + k, y0 + 8, 1.0, 16.0, k * 1.3, 1, 2, presence=0.55)
    patch(t, 0x5606, 4, "white", 1, 3, 1, 1, edge=0.5)
    return t


# ------------------------------------------------------------------- sand --
def paint_sand_dry():
    t = Tile("sand")
    patch(t, 0x6001, 4, "sandMid", 6, 10, 3, 6, edge=0.5)
    patch(t, 0x6002, 3, "sandMid", 3, 5, 2, 3, edge=0.55)
    r = Rand(0x6003)
    for _ in range(9):                      # grain, clustered, not soup
        x, y = r.below(TILE), r.below(TILE)
        t.set(x, y, "sandWet")
        if r.below(2):
            t.set(x + 1, y, "sandWet")
    return t


def paint_sand_ripple():
    t = Tile("sand")
    patch(t, 0x6101, 3, "sandMid", 5, 8, 2, 4, edge=0.5)
    for k, y0 in enumerate((4, 12, 20, 28)):
        ph = k * 1.9
        for x in range(TILE):
            y = y0 + round(warp_wave(x, 1.4, 16.0, ph))
            if bay8(x, y) < 0.8:
                t.set(x, y, "sandMid")
            if bay8(x, y + 1) < 0.38:
                t.set(x, y + 1, "sandWet")
    return t


def paint_sand_speck():
    t = Tile("sand")
    patch(t, 0x6201, 4, "sandMid", 6, 9, 3, 5, edge=0.55)
    r = Rand(0x6202)
    for _ in range(12):                     # shell grit in little clusters
        x, y = r.below(TILE), r.below(TILE)
        c = "sandWet" if r.below(3) else "sandDk"
        t.set(x, y, c)
        if r.below(2):
            t.set(x + 1, y, c)
        if r.below(3) == 0:
            t.set(x, y + 1, c)
    return t


def paint_sand_wet():
    t = Tile("sandMid")
    patch(t, 0x6301, 4, "sand", 5, 9, 3, 5, edge=0.5)
    patch(t, 0x6302, 5, "sandWet", 5, 9, 3, 5, edge=0.5)
    for x, y in each_px():
        if bay8(x, y) < 0.06:
            t.set(x, y, "sandWet")
    return t


def paint_sand_wet_dark():
    t = Tile("sandWet")
    patch(t, 0x6401, 5, "sandDk", 6, 11, 4, 7, edge=0.5)
    patch(t, 0x6402, 3, "sandDk", 3, 5, 2, 3, edge=0.55)
    patch(t, 0x6403, 2, "sandMid", 3, 5, 1, 2, edge=0.6)
    for x, y in each_px():                  # water still standing in the sand
        if bay8(x, y) < 0.06:
            t.set(x, y, "sandDk")
    r = Rand(0x6404)
    for _ in range(3):
        x, y = r.below(TILE), r.below(TILE)
        t.set(x, y, "dirtD")
        t.set(x + 1, y, "dirtD")
    return t


def paint_tideline():
    """Wet sand with a swash of water and foam straddling the wrap seam, so
    a band of copies reads as parallel tide lines on flat wet sand."""
    t = Tile("sandWet")
    patch(t, 0x6501, 4, "sandDk", 5, 9, 3, 5, edge=0.5)
    for x in range(TILE):
        wob = round(warp_wave(x, 1.4, 16.0, 0.9))
        for y in (30, 31, 0, 1, 2):
            yy = y + wob
            if bay8(x, y) < 0.82:
                t.set(x, yy, "ocSh" if bay8(x, y) < 0.7 else "shal")
        t.set(x, 3 + wob, "foam" if bay8(x, 3 + wob) < 0.7 else "white")
        if bay8(x, 4 + wob) < 0.45:
            t.set(x, 4 + wob, "foam")
        t.set(x, 5 + wob, "sandWet" if bay8(x, 5 + wob) < 0.5 else "sandDk")
        if bay8(x, 28 + wob) < 0.35:
            t.set(x, 28 + wob, "turq")
    r = Rand(0x6502)
    for _ in range(5):                      # shells in the wrack
        x, y = r.below(TILE), 12 + r.below(12)
        t.set(x, y, "wall" if r.below(2) else "wallS")
        t.set(x + 1, y, "sandDk")
    return t


# ------------------------------------------------------------------- rock --
def _rock_plates(seed, count, rx, ry, base, lit, dark, deep, seedn, crack=0.085):
    cs = cells(seed, count, rx, ry, jitter=0.12)
    l8 = lattice(seedn, 8)
    is_crack = [[False] * TILE for _ in range(TILE)]
    t = Tile(base)
    for x, y in each_px():
        first, second = voronoi(cs, x, y)
        d1, nx1, ny1 = first
        if second[0] - d1 < crack + (sample(l8, x, y) - 0.5) * 0.04:
            is_crack[y][x] = True
    for x, y in each_px():
        first, _ = voronoi(cs, x, y)
        d1, nx1, ny1 = first
        if is_crack[y][x]:
            t.set(x, y, deep)
            continue
        # 1px lit lip on the upper side of every crack
        if is_crack[(y + 1) % TILE][x] and bay8(x, y) < 0.75:
            t.set(x, y, lit)
            continue
        up = nx1 * 0.6 + ny1 * 0.6
        if up < -0.45 and bay8(x, y) < 0.30:
            t.set(x, y, lit)
        elif up > 0.45 and bay8(x, y) < 0.28:
            t.set(x, y, dark)
        elif d1 > 0.90 and bay8(x, y) < 0.35:
            t.set(x, y, dark)
        elif sample(l8, x, y) > 0.80 and bay8(x, y) < 0.22:
            t.set(x, y, lit)
    return t


def paint_rock_top():
    return _rock_plates(0x7001, 4, 13.0, 11.0, "rock", "rockL", "rockD", "rockD",
                        0x7002)


def paint_rock_top_moss():
    t = _rock_plates(0x7001, 4, 13.0, 11.0, "rock", "rockL", "rockD", "rockD",
                     0x7002)
    l4 = lattice(0x7101, 4)
    moss = [[False] * TILE for _ in range(TILE)]
    for x, y in each_px():
        if sample(l4, x, y) > 0.56:
            moss[y][x] = True
            t.set(x, y, "vegD")
    for x, y in each_px():                  # lit top edge, dark mat underside
        if not moss[y][x]:
            continue
        if not moss[(y - 1) % TILE][x]:
            t.set(x, y, "vegL" if bay8(x, y) < 0.75 else "vegM")
        elif not moss[(y + 1) % TILE][x]:
            t.set(x, y, "vegDD" if bay8(x, y) < 0.75 else "vegD")
        elif bay8(x, y) < 0.20:
            t.set(x, y, "vegM")
    patch(t, 0x7105, 3, "vegL", 2, 3, 1, 2, edge=0.6)
    return t


def paint_rock_face(dark=False):
    base, lit, deep = ("rock", "rockL", "rockD") if not dark else \
                      ("rockD", "rockL", "rock")
    t = Tile(base)
    l8 = lattice(0x7201, 4)
    seams = (2, 16)                         # two courses, not a ruler
    for x, y in each_px():
        v = sample(l8, x, y)
        if y in seams:
            t.set(x, y, deep)
        elif y == (seams[0] - 1) % TILE or y == (seams[1] - 1) % TILE:
            if bay8(x, y) < 0.55:
                t.set(x, y, lit)            # broken lit lip above each course
        elif v > 0.70 and bay8(x, y) < 0.55:
            t.set(x, y, lit if not dark else base)
        elif v < 0.30 and bay8(x, y) < 0.5 and not dark:
            t.set(x, y, deep)
    r = Rand(0x7203 + dark)
    for _ in range(2):                      # chunky vertical cracks, wrapped
        x0 = r.below(TILE)
        y0 = r.below(TILE)
        for i in range(10 + r.below(12)):
            x = x0 + (1 if i > 8 else 0)
            if bay8(x, y0 + i) < 0.85:
                t.set(x, y0 + i, deep)
    for _ in range(3):                      # breccia chips
        x, y = r.below(TILE), r.below(TILE)
        t.block(x, y, 2, 1, lit if not dark else base)
        t.set(x, y + 1, deep)
    for _ in range(3):                      # a little quarry texture
        x, y = r.below(TILE), r.below(TILE)
        t.set(x, y, deep if bay8(x, y) < 0.5 else lit)
    return t


def paint_rock_edge():
    """A sunlit rock lip, repeated as a lit course that straddles the wrap
    seam so a wall of copies reads as continuous strata."""
    t = Tile("rock")
    l8 = lattice(0x7301, 4)
    for x in range(TILE):
        rag = round(0.9 * math.sin(2 * math.pi * x / 16.0 + 0.7))
        for y in (30, 31, 0, 1):            # solid lit lip over the seam
            t.set(x, y + rag, "rockL")
        t.set(x, 2 + rag, "rockL" if bay8(x, 2 + rag) < 0.55 else "rock")
        t.set(x, 3 + rag, "rock" if bay8(x, 3 + rag) < 0.55 else "rockD")
        t.set(x, 29 + rag, "rockD" if bay8(x, 29 + rag) < 0.5 else "rock")
    for x, y in each_px():
        v = sample(l8, x, y)
        if y < 5 or y > 27:
            continue
        if v > 0.76 and bay8(x, y) < 0.35:
            t.set(x, y, "rockL")
        elif v < 0.26 and bay8(x, y) < 0.30:
            t.set(x, y, "rockD")
    r = Rand(0x7302)
    for _ in range(3):                      # chips in the face
        x, y = r.below(TILE), 8 + r.below(16)
        t.set(x, y, "rockD")
        if r.below(2):
            t.set(x + 1, y, "rockL")
    return t


def paint_rock_boulder():
    t = _rock_plates(0x7401, 5, 9.0, 8.0, "rock", "rockL", "rockD", "rockD",
                     0x7402, crack=0.10)
    return t


# ----------------------------------------------------------------- ground --
# a blade rises from (x, y) and leans by `lean` px over its height

def blade(t, x, y, h, lean, body, tip, shadow=None):
    for i in range(h):
        t.set(x + int(round(lean * i / max(1, h - 1))), y - i, body)
    t.set(x + int(round(lean)), y - h + 1, tip)
    if shadow:
        t.set(x, y + 1, shadow)


def paint_grass(seed, clumps, tall=False):
    t = Tile("veg")
    l8 = lattice(seed, 8)
    l4 = lattice(seed ^ 0x99, 4)
    for x, y in each_px():                  # broad tonal ground, not speckle
        v = sample(l8, x, y) * 0.8 + sample(l4, x, y) * 0.35
        if v < 0.30 and bay8(x, y) < 0.8:
            t.set(x, y, "vegD")
        elif v > 0.86 and bay8(x, y) < 0.45:
            t.set(x, y, "vegM")
    patch(t, seed ^ 0x21, 2, "vegD", 6, 10, 3, 5, edge=0.6)
    patch(t, seed ^ 0x22, 2, "vegM", 5, 8, 3, 4, edge=0.6)
    r = Rand(seed ^ 0x55)
    for _ in range(clumps):
        gx = 4 * r.below(8) - 1 + r.below(3)   # 8 px sub-grid, small jitter
        gy = 4 * r.below(8) - 1 + r.below(3)
        h = (5 if tall else 3) + r.below(3)
        for k in range(3 + r.below(3)):
            bx = gx + (k - 1) * 2 + r.below(2) - 1
            bh = max(2, h - abs(k - 1) + r.below(2) - 1)
            blade(t, bx, gy, bh, r.below(3) - 1, "vegL",
                  "vegH" if r.below(4) else "vegM", "vegDD")
    return t


def paint_earth():
    t = Tile("dirt")
    patch(t, 0x8101, 5, "dirtD", 6, 10, 3, 5, edge=0.5)
    patch(t, 0x8102, 3, "dirtD", 3, 5, 2, 3, edge=0.55)
    patch(t, 0x8103, 2, "sandWet", 4, 6, 2, 3, edge=0.6)
    r = Rand(0x8104)
    for _ in range(7):                      # pebbles with a lit top
        x, y = r.below(TILE), r.below(TILE)
        t.block(x, y, 2, 1, "rock")
        t.set(x, y, "rockL")
        if r.below(2):
            t.set(x + 1, y + 1, "rockD")
    return t


def paint_plot():
    t = Tile("dirtD")
    for x, y in each_px():
        row = y % 8
        if row < 2:
            t.set(x, y, "dirtD")
        elif row < 5:
            t.set(x, y, "dirt" if not (row == 4 and bay8(x, y) < 0.45) else "dirtD")
        elif bay8(x, y) < 0.3:
            t.set(x, y, "dirt")
    r = Rand(0x8201)
    for k in range(4):                      # seedlings on the ridges
        for i in range(4):
            x = i * 8 + 2 + r.below(2) + (k % 2) * 3
            y = k * 8 + 3
            t.set(x, y, "vegM")
            t.set(x, y - 1, "vegL")
            t.set(x + 1, y, "vegD")
            if r.below(2):
                t.set(x + 1, y - 1, "vegL")
    return t


def paint_path_dirt():
    """Compacted earth with broad ruts and trodden stones."""
    t = Tile("dirt")
    patch(t, 0x8301, 4, "dirtD", 6, 10, 4, 7, edge=0.55)
    patch(t, 0x8302, 2, "sandWet", 5, 8, 3, 5, edge=0.6)
    for x, y in each_px():                  # light dust down the middle
        v = 0.5 + 0.5 * math.sin(2 * math.pi * (x + 4) / 32.0)
        if v > 0.85 and bay8(x, y) < 0.35:
            t.set(x, y, "sandWet")
    r = Rand(0x8303)
    for _ in range(7):                      # trodden chips
        x, y = r.below(TILE), r.below(TILE)
        t.set(x, y, "rock")
        if r.below(2):
            t.set(x + 1, y, "rockD")
        if r.below(3) == 0:
            t.set(x, y, "rockL")
    for _ in range(4):                      # scuff marks across the path
        x, y = r.below(TILE), r.below(TILE)
        for i in range(3 + r.below(3)):
            t.set(x + i, y + (i > 2), "dirtD")
    return t


def paint_road():
    t = Tile("rockD")
    patch(t, 0x8401, 3, "night", 5, 9, 4, 7, edge=0.5)
    r = Rand(0x8402)
    for _ in range(22):                     # aggregate, in 2px chips
        x, y = r.below(TILE), r.below(TILE)
        t.set(x, y, "rock")
        if r.below(4) == 0:
            t.set(x, y, "rockL")
        if r.below(3) == 0:
            t.set(x + 1, y, "rock")
    for _ in range(3):
        x, y = r.below(TILE), r.below(TILE)
        t.set(x, y, "wallS")
    return t


def paint_road_edge():
    """Asphalt with a gravel verge that straddles the wrap seam."""
    t = Tile("rockD")
    patch(t, 0x8401, 2, "night", 5, 9, 4, 7, edge=0.5)
    r = Rand(0x8501)
    lat = lattice(0x8502, 8)
    for x in range(TILE):                   # solid gravel verge over the seam
        rag = round(0.9 * math.sin(2 * math.pi * x / 16.0 + 0.6))
        for y in (29, 30, 31, 0, 1):
            yy = y + rag
            if sample(lat, x, yy) > 0.70:
                t.set(x, yy, "wallS" if y in (30, 0) else "rockL")
            else:
                t.set(x, yy, "rockL" if y in (30, 0) else "wallS")
        t.set(x, 2 + rag, "wallS" if bay8(x, 2 + rag) < 0.5 else "rockD")
        t.set(x, 28 + rag, "rockD" if bay8(x, 28 + rag) < 0.5 else "rockL")
    for _ in range(10):                     # chippings on the verge
        x = r.below(TILE)
        y = (29 + r.below(6)) % TILE
        t.set(x, y, "rockD" if r.below(2) else "wall")
    for _ in range(16):                     # aggregate on the asphalt
        x, y = r.below(TILE), 4 + r.below(24)
        t.set(x, y, "rock" if r.below(2) else "rockL")
    return t


# ------------------------------------------------------------------ table --
FAMILY = {
    "water": ("water", "ramp", "seamless", "opaque"),
    "surf": ("surf", "seamless", "opaque"),
    "sand": ("sand", "seamless", "opaque"),
    "rock": ("rock", "seamless", "opaque"),
    "ground": ("ground", "seamless", "opaque"),
    "path": ("path", "seamless", "opaque"),
}


def _water_spec(k, v):
    tag = "deep" if k <= 2 else ("mid" if k <= 6 else "shallow")
    seed = 0x2A00 + k * 0x11 + WATER_VARIANTS.index(v)
    return (f"water.s{k:02d}.{v}",
            FAMILY["water"] + (f"step{k:02d}", tag, v),
            (lambda kk=k, vv=v, ss=seed: paint_water(ss, kk, vv)))


WATER_SPECS = [_water_spec(k, v) for k in range(WATER_STEPS)
               for v in WATER_VARIANTS]

TILE_SPECS = WATER_SPECS + [
    ("surf.foamThin", FAMILY["surf"] + ("foam", "thin"), paint_foam_thin),
    ("surf.foamThick", FAMILY["surf"] + ("foam", "thick"), paint_foam_thick),
    ("surf.whitewater", FAMILY["surf"] + ("foam", "break"), paint_whitewater),
    ("surf.crest", FAMILY["surf"] + ("foam", "lip"), paint_crest),
    ("surf.spray", FAMILY["surf"] + ("spray",), paint_spray),
    ("surf.trail", FAMILY["surf"] + ("foam", "trail"), paint_trail),
    ("sand.dry", FAMILY["sand"] + ("dry",), paint_sand_dry),
    ("sand.dryRipple", FAMILY["sand"] + ("dry", "ripple"), paint_sand_ripple),
    ("sand.drySpeck", FAMILY["sand"] + ("dry", "grit"), paint_sand_speck),
    ("sand.wet", FAMILY["sand"] + ("wet",), paint_sand_wet),
    ("sand.wetDark", FAMILY["sand"] + ("wet",), paint_sand_wet_dark),
    ("sand.tideline", FAMILY["sand"] + ("wet", "swash"), paint_tideline),
    ("rock.top", FAMILY["rock"] + ("top",), paint_rock_top),
    ("rock.topMoss", FAMILY["rock"] + ("top", "moss"), paint_rock_top_moss),
    ("rock.face", FAMILY["rock"] + ("face",), lambda: paint_rock_face(False)),
    ("rock.faceDark", FAMILY["rock"] + ("face",), lambda: paint_rock_face(True)),
    ("rock.edge", FAMILY["rock"] + ("edge", "lit"), paint_rock_edge),
    ("rock.boulder", FAMILY["rock"] + ("boulder",), paint_rock_boulder),
    ("ground.grassA", FAMILY["ground"] + ("grass",), lambda: paint_grass(0x9001, 9)),
    ("ground.grassB", FAMILY["ground"] + ("grass",), lambda: paint_grass(0x9002, 7)),
    ("ground.grassC", FAMILY["ground"] + ("grass", "tall"),
     lambda: paint_grass(0x9003, 9, tall=True)),
    ("ground.earth", FAMILY["ground"] + ("earth",), paint_earth),
    ("ground.plot", FAMILY["ground"] + ("plot", "crop"), paint_plot),
    ("path.dirt", FAMILY["path"] + ("dirt",), paint_path_dirt),
    ("path.road", FAMILY["path"] + ("road",), paint_road),
    ("path.roadEdge", FAMILY["path"] + ("road", "verge"), paint_road_edge),
]

# depth order for the preview ramp strip (atlas order keeps the brief's ids)
WATER_DEPTH = [f"water.s{k:02d}.calm" for k in range(WATER_STEPS)]
WATER_VARIANT_STRIP = [f"water.s05.{v}" for v in WATER_VARIANTS]


def build_tiles():
    return [(tid, list(tags), paint()) for tid, tags, paint in TILE_SPECS]


# -------------------------------------------------------------------- png --
def write_png(path, width, height, rows):
    raw = bytearray()
    for row in rows:
        raw.append(0)
        for c in row:
            raw += bytes(c[:3])

    def chunk(tag, payload):
        return (struct.pack(">I", len(payload)) + tag + payload
                + struct.pack(">I", zlib.crc32(tag + payload) & 0xFFFFFFFF))

    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(bytes(raw), 9))
    png += chunk(b"IEND", b"")
    path.write_bytes(png)


# ------------------------------------------------------------------ atlas --
def build_atlas(tiles):
    rows_n = (len(tiles) + COLS - 1) // COLS
    w = COLS * TILE + (COLS - 1) * PAD
    h = rows_n * TILE + (rows_n - 1) * PAD
    grid = [[COL["night"]] * w for _ in range(h)]
    index = []
    for i, (tid, tags, tile) in enumerate(tiles):
        x0 = (i % COLS) * (TILE + PAD)
        y0 = (i // COLS) * (TILE + PAD)
        for y in range(TILE):
            for x in range(TILE):
                grid[y0 + y][x0 + x] = tile.px[y][x]
        index.append({"id": tid, "x": x0, "y": y0, "w": TILE, "h": TILE,
                      "tags": tags})
    return w, h, grid, index


# ---------------------------------------------------------------- preview --
DIGITS = {
    "0": ("111", "101", "101", "101", "111"), "1": ("010", "110", "010", "010", "111"),
    "2": ("111", "001", "111", "100", "111"), "3": ("111", "001", "111", "001", "111"),
    "4": ("101", "101", "111", "001", "001"), "5": ("111", "100", "111", "001", "111"),
    "6": ("111", "100", "111", "101", "111"), "7": ("111", "001", "010", "010", "010"),
    "8": ("111", "101", "111", "101", "111"), "9": ("111", "101", "111", "001", "111"),
}


class Canvas:
    def __init__(self, w, h, fill):
        self.w, self.h = w, h
        self.rows = [[COL[fill]] * w for _ in range(h)]

    def rect(self, x, y, w, h, colour):
        c = COL[colour]
        for j in range(max(0, y), min(self.h, y + h)):
            for i in range(max(0, x), min(self.w, x + w)):
                self.rows[j][i] = c

    def blit(self, x, y, tile, s=1):
        for j in range(TILE):
            for i in range(TILE):
                c = tile.px[j][i]
                for sj in range(s):
                    for si in range(s):
                        px, py = x + i * s + si, y + j * s + sj
                        if 0 <= px < self.w and 0 <= py < self.h:
                            self.rows[py][px] = c

    def number(self, x, y, n, s=2, fg="white", bg="night"):
        text = str(n)
        wch = 4 * s
        self.rect(x - s, y - s, len(text) * wch + s, 6 * s + s, bg)
        for k, ch in enumerate(text):
            for j, row in enumerate(DIGITS[ch]):
                for i, bit in enumerate(row):
                    if bit == "1":
                        self.rect(x + k * wch + i * s, y + j * s, s, s, fg)


def build_preview(tiles):
    a_cell, a_scale = TILE * 4, 4                  # 128 px cells at 4x
    a_cols = COLS
    a_rows = (len(tiles) + a_cols - 1) // a_cols
    b_scale, b_side, b_gap = 2, TILE * 3 * 2, 4    # 3x3 blocks at 2x
    b_cols = COLS
    c_scale, c_gap = 2, 8
    strips = [
        WATER_DEPTH,
        WATER_VARIANT_STRIP,
        ["sand.dry", "sand.dryRipple", "sand.drySpeck", "sand.wet", "sand.wetDark",
         "sand.tideline"],
        ["surf.foamThin", "surf.foamThick", "surf.whitewater", "surf.crest",
         "surf.spray", "surf.trail"],
        ["ground.grassA", "ground.grassB", "ground.grassC", "ground.earth",
         "ground.plot", "path.dirt"],
        ["rock.top", "rock.topMoss", "rock.face", "rock.faceDark", "rock.edge",
         "rock.boulder"],
    ]
    a_w = a_cols * (a_cell + PAD) - PAD
    b_w = b_cols * (b_side + b_gap) - b_gap
    c_w = max(len(s) for s in strips) * TILE * c_scale
    w = max(a_w, b_w, c_w) + 16
    a_h = a_rows * (a_cell + PAD) - PAD
    b_h = a_rows * (b_side + b_gap) - b_gap
    c_h = len(strips) * (TILE * c_scale + c_gap) - c_gap
    h = 8 + a_h + 16 + b_h + 16 + c_h + 8
    cv = Canvas(w, h, "night")
    by_id = {tid: tile for tid, _, tile in tiles}

    x0, y0 = 8, 8
    for i, (tid, _, tile) in enumerate(tiles):
        cx = x0 + (i % a_cols) * (a_cell + PAD)
        cy = y0 + (i // a_cols) * (a_cell + PAD)
        cv.blit(cx, cy, tile, a_scale)

    y0 += a_h + 16
    for i, (tid, _, tile) in enumerate(tiles):
        cx = 8 + (i % b_cols) * (b_side + b_gap)
        cy = y0 + (i // b_cols) * (b_side + b_gap)
        for k in range(9):                         # 3x3, no separators: seams
            cv.blit(cx + (k % 3) * TILE * b_scale,
                    cy + (k // 3) * TILE * b_scale, tile, b_scale)
        cv.number(cx + 4, cy + 4, i)

    y0 += b_h + 16
    for si, strip in enumerate(strips):
        sy = y0 + si * (TILE * c_scale + c_gap)
        for k, tid in enumerate(strip):
            for row in range(2):                  # 2 rows: horizontal seam
                cv.blit(8 + k * TILE * c_scale, sy + row * TILE * c_scale,
                        by_id[tid], c_scale)
    return cv


def seam_report(tiles):
    """Objective tiling check. A wrapped tile has 32 possible column cuts and
    32 possible row cuts; the tiler makes the cut at 31|0. If that cut is no
    sharper than the sharpest cut the tile already shows internally, the seam
    is invisible. Ramp neighbours are compared with the plain palette step
    between their base colours, so a depth band is not mistaken for a seam."""
    def d(a, b):
        return (abs(a[0] - b[0]) + abs(a[1] - b[1]) + abs(a[2] - b[2])) / 3.0

    worst_max = (0.0, "")
    worst_mean = (0.0, "")
    for tid, _, t in tiles:
        for axis in (0, 1):
            cuts = []
            for k in range(TILE - 1):
                if axis == 0:
                    cuts.append(sum(d(t.px[y][k], t.px[y][k + 1])
                                    for y in range(TILE)) / TILE)
                else:
                    cuts.append(sum(d(t.px[k][x], t.px[k + 1][x])
                                    for x in range(TILE)) / TILE)
            wrap = (sum(d(t.px[y][TILE - 1], t.px[y][0]) for y in range(TILE))
                    / TILE) if axis == 0 else (
                    sum(d(t.px[TILE - 1][x], t.px[0][x]) for x in range(TILE))
                    / TILE)
            name = f"{tid} {'col' if axis == 0 else 'row'}"
            r_max = wrap / (max(cuts) or 0.01)
            r_mean = wrap / (sum(cuts) / len(cuts) or 0.01)
            if r_max > worst_max[0]:
                worst_max = (r_max, name)
            if r_mean > worst_mean[0]:
                worst_mean = (r_mean, name)

    # ramp seams: measured boundary step vs the palette step of the two bases
    ramp = []
    for k in range(WATER_STEPS - 1):
        ca, cb = water_tone(k), water_tone(k + 1)
        if ca != cb:            # only the interval hand-overs move the mean
            ramp.append((f"water.s{k:02d}.calm", f"water.s{k + 1:02d}.calm",
                         ca, cb))
    ramp += [("sand.dry", "sand.wet", "sand", "sandMid"),
             ("sand.wet", "sand.wetDark", "sandMid", "sandWet")]
    by_id = {tid: t for tid, _, t in tiles}
    ratios = []
    for a, b, ca, cb in ramp:
        step = d(COL[ca], COL[cb]) or 1.0
        ta, tb = by_id[a], by_id[b]
        seam = sum(d(ta.px[y][TILE - 1], tb.px[y][0])
                   for y in range(TILE)) / TILE
        ratios.append(seam / step)
    return worst_max, worst_mean, (sum(ratios) / len(ratios), max(ratios))


# ------------------------------------------------------------------- main --
def main(argv):
    stats = "--stats" in argv[1:]
    tiles = build_tiles()

    OUT.mkdir(parents=True, exist_ok=True)
    at_w, at_h, grid, index = build_atlas(tiles)
    write_png(OUT / "tiles.png", at_w, at_h, grid)
    (OUT / "tiles.json").write_text(
        json.dumps({"tileSize": TILE, "padding": PAD, "tiles": index}, indent=1)
        + "\n", encoding="utf-8")
    cv = build_preview(tiles)
    write_png(OUT / "preview.png", cv.w, cv.h, cv.rows)

    # ---- self-checks -----------------------------------------------------
    ids = [t["id"] for t in index]
    assert len(ids) == len(set(ids)), "duplicate tile id"
    owned = [[0] * at_w for _ in range(at_h)]
    for t in index:
        for y in range(t["y"], t["y"] + TILE):
            for x in range(t["x"], t["x"] + TILE):
                owned[y][x] += 1
    overlap = sum(1 for row in owned for n in row if n > 1)
    tile_px = sum(1 for row in owned for n in row if n == 1)
    gutter = sum(1 for row in owned for n in row if n == 0)
    outside = sum(1 for row in grid for c in row if c not in PALETTE_RGB)
    assert overlap == 0 and tile_px == len(tiles) * TILE * TILE
    assert outside == 0
    print(f"tiles: {len(tiles)}  atlas: {at_w}x{at_h} px  "
          f"(tile {TILE}px, {PAD}px gutter, {COLS} per row)")
    print(f"palette: {len(PALETTE)} entries, off-palette pixels: {outside}")
    print(f"index: {len(ids)} ids, {len(set(ids))} unique; "
          f"{tile_px} tiled px, {gutter} gutter px, {overlap} overlaps")
    worst_max, worst_mean, ramp = seam_report(tiles)
    print(f"seams: wrap cut at most {worst_max[0]:.2f}x the sharpest internal cut "
          f"({worst_max[1]}) and {worst_mean[0]:.2f}x the mean cut "
          f"({worst_mean[1]})")
    print(f"ramp seams: {ramp[0]:.2f}x mean, {ramp[1]:.2f}x max of the palette "
          f"step between the two base colours")
    if stats:
        for i, (tid, _, tile) in enumerate(tiles):
            top = ", ".join(f"{n} {p * 100:.0f}%" for p, n in tile.coverage()[:4])
            print(f"{i:2d} {tid:<16} {top}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
