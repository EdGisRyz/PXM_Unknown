#!/usr/bin/env python3
"""Bake the Zicatela world into a streamable LOD/chunk package.

    python3 .build/bake.py                     # write .build/world/
    python3 .build/bake.py --verify            # check the package, report
    python3 .build/bake.py --verify --stitch-dir DIR
                                              # ... and write the stitched LODs

Reads the full-resolution board-01 render (`.build/art/out/world-01.png`,
4608x2048: Zicatela plus the Bay of Puerto Escondido) and writes
`.build/world/`:

  lod0/ lod1/ lod2/   512x512 chunks at 1x, 1/2x and 1/4x, edge tiles clipped
  <chunk>.png         truecolour PNG (8-bit RGB)
  <chunk>-p8.png      PNG-8, a 32-entry palette every chunk of that LOD shares
  manifest.json       world, per-LOD grid and chunk hashes, the owner's eleven
                      anchors, lon/lat affine with measured error, byte budget

It also writes the app's committed runtime table, `src/world/fauna.ts`: every
animal placement (the painter bakes none of them) projected into LOD-0 pixels
through the same board-01 frame this file already owns, each with its home
point, its frame period and a slow wander plan. Its positions come from
`art/out/fauna-placements.json`, the one table `art/fauna.py` emits, so a
perched bird and the app's copy of it can never drift apart. `--verify`
regenerates that table and fails if the committed copy is stale.

Standard library only. Deterministic: the same source PNG always produces
byte-identical chunk and manifest files (no timestamps, no randomness).

The geography in `anchors` and `georef` is derived from the board-01 script:
`src/common.js` paints the coast from COAST_CP/BAY_CP/POI_GEO through
buildCoast(), and `src/b01.js` maps along-shore metres (s) and cross-shore
offset (d) to canvas pixels with GEO.at(), including the bay's shore curve.
This file ports exactly those functions, and refuses to run if the tables in
`src/common.js` or `src/b01.js` no longer match the copies below.
"""

import argparse
import base64
import hashlib
import json
import math
import os
import re
import struct
import sys
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
SOURCE = os.path.join(HERE, "art", "out", "world-01.png")
OUT = os.path.join(HERE, "world")
ART = os.path.join(HERE, "art", "out")
# The app's committed table. Three levels up from .build is the repo root.
APP_FAUNA = os.path.normpath(os.path.join(HERE, "..", "..", "..", "src",
                                          "world", "fauna.ts"))

CHUNK = 512          # chunk edge in output pixels
TILE = 32            # the art tile module, unchanged by the bake
LODS = (("lod0", 1), ("lod1", 2), ("lod2", 4))
PALETTE_SIZE = 32
PNG_SIG = b"\x89PNG\r\n\x1a\n"


# ============================================================ PNG read/write


def _parse_png(path):
    with open(path, "rb") as handle:
        data = handle.read()
    if data[:8] != PNG_SIG:
        raise ValueError("%s: not a PNG" % path)
    pos, ihdr, plte, idat = 8, None, None, []
    while pos + 8 <= len(data):
        length = struct.unpack(">I", data[pos:pos + 4])[0]
        tag = data[pos + 4:pos + 8]
        body = data[pos + 8:pos + 8 + length]
        if tag == b"IHDR":
            ihdr = body
        elif tag == b"PLTE":
            plte = body
        elif tag == b"IDAT":
            idat.append(body)
        elif tag == b"IEND":
            break
        pos += 12 + length
    if ihdr is None or not idat:
        raise ValueError("%s: incomplete PNG" % path)
    width, height = struct.unpack(">II", ihdr[0:8])
    depth, colour, interlace = ihdr[8], ihdr[9], ihdr[12]
    if depth != 8 or interlace != 0:
        raise ValueError("%s: unsupported PNG (depth %d, interlace %d)"
                         % (path, depth, interlace))
    return width, height, colour, plte, zlib.decompress(b"".join(idat))


def _unfilter(raw, width, height, bpp):
    stride = width * bpp
    if len(raw) != height * (stride + 1):
        raise ValueError("PNG data size mismatch")
    rows, prev = [], bytearray(stride)
    for y in range(height):
        base = y * (stride + 1)
        kind = raw[base]
        cur = bytearray(raw[base + 1:base + 1 + stride])
        if kind == 1:
            for x in range(bpp, stride):
                cur[x] = (cur[x] + cur[x - bpp]) & 255
        elif kind == 2:
            for x in range(stride):
                cur[x] = (cur[x] + prev[x]) & 255
        elif kind == 3:
            for x in range(stride):
                a = cur[x - bpp] if x >= bpp else 0
                cur[x] = (cur[x] + ((a + prev[x]) >> 1)) & 255
        elif kind == 4:
            for x in range(stride):
                a = cur[x - bpp] if x >= bpp else 0
                b = prev[x]
                c = prev[x - bpp] if x >= bpp else 0
                p = a + b - c
                pa = p - a if p > a else a - p
                pb = p - b if p > b else b - p
                pc = p - c if p > c else c - p
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                cur[x] = (cur[x] + pr) & 255
        elif kind != 0:
            raise ValueError("unknown PNG filter %d" % kind)
        rows.append(cur)
        prev = cur
    return rows


def read_png(path):
    """Decode a truecolour PNG to (width, height, rows) with 3 bytes per pixel.

    The world render is opaque RGB; RGBA is accepted and its alpha dropped.
    """
    width, height, colour, _plte, raw = _parse_png(path)
    if colour not in (2, 6):
        raise ValueError("%s: expected truecolour PNG, got colour type %d"
                         % (path, colour))
    bpp = 4 if colour == 6 else 3
    rows = _unfilter(raw, width, height, bpp)
    if bpp == 4:
        rows = [bytearray(bytes(row)[i] for i in range(len(row)) if i % 4 != 3)
                for row in rows]
    return width, height, rows


def read_png_indexed(path):
    """Decode a PNG-8 to (width, height, index_rows, palette)."""
    width, height, colour, plte, raw = _parse_png(path)
    if colour != 3 or plte is None:
        raise ValueError("%s: expected indexed PNG with a PLTE chunk" % path)
    palette = [tuple(plte[i:i + 3]) for i in range(0, len(plte), 3)]
    return width, height, _unfilter(raw, width, height, 1), palette


def _png_chunk(tag, payload):
    return (struct.pack(">I", len(payload)) + tag + payload
            + struct.pack(">I", zlib.crc32(tag + payload) & 0xFFFFFFFF))


def _filter_row(kind, cur, prev, bpp):
    n = len(cur)
    if kind == 0:
        return cur
    out = bytearray(n)
    if kind == 1:
        out[:bpp] = cur[:bpp]
        for i in range(bpp, n):
            out[i] = (cur[i] - cur[i - bpp]) & 255
    elif kind == 2:
        for i in range(n):
            out[i] = (cur[i] - prev[i]) & 255
    else:                                   # 4 = Paeth; 3 is never chosen
        for i in range(n):
            a = cur[i - bpp] if i >= bpp else 0
            b = prev[i]
            c = prev[i - bpp] if i >= bpp else 0
            p = a + b - c
            pa = p - a if p > a else a - p
            pb = p - b if p > b else b - p
            pc = p - c if p > c else c - p
            pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
            out[i] = (cur[i] - pr) & 255
    return out


def _score(buf):
    """Classic filter heuristic: sum of the absolute signed byte values."""
    return sum(v if v < 128 else 256 - v for v in buf)


def encode_png(width, height, rows, palette=None, adaptive=True):
    """Encode 8-bit rows to PNG bytes. palette != None writes an indexed PNG."""
    bpp = 1 if palette is not None else 3
    raw = bytearray()
    prev = bytes(width * bpp)
    for cur in rows:
        if not adaptive:
            raw.append(0)
            raw += cur
            continue
        best = None
        for kind in (0, 1, 2, 4):
            cand = _filter_row(kind, cur, prev, bpp)
            size = _score(cand)
            if best is None or size < best[0]:
                best = (size, kind, cand)
        raw.append(best[1])
        raw += best[2]
        prev = bytes(cur)
    body = PNG_SIG
    body += _png_chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8,
                                            3 if palette is not None else 2,
                                            0, 0, 0))
    if palette is not None:
        body += _png_chunk(b"PLTE", b"".join(bytes(c) for c in palette))
    body += _png_chunk(b"IDAT", zlib.compress(bytes(raw), 9))
    body += _png_chunk(b"IEND", b"")
    return body


def write_file(path, data):
    with open(path, "wb") as handle:
        handle.write(data)


# ================================================================ LOD building


def downsample(rows, scale):
    """Exact integer box average: each output pixel is the rounded mean of its
    scale x scale block, in every channel."""
    if scale == 1:
        return [bytearray(row) for row in rows]
    src_h, src_w = len(rows), len(rows[0]) // 3
    dst_w, dst_h = src_w // scale, src_h // scale
    n = scale * scale
    half = n // 2
    out = []
    for oy in range(dst_h):
        block = rows[oy * scale:(oy + 1) * scale]
        acc = [0] * (dst_w * 3)
        for row in block:
            for ox in range(dst_w):
                base, k = ox * scale * 3, ox * 3
                for ch in range(3):
                    pos = base + ch
                    total = 0
                    for _ in range(scale):
                        total += row[pos]
                        pos += 3
                    acc[k + ch] += total
        out.append(bytearray((v + half) // n for v in acc))
    return out


def colour_histogram(rows):
    hist = {}
    for row in rows:
        for i in range(0, len(row), 3):
            key = bytes(row[i:i + 3])
            hist[key] = hist.get(key, 0) + 1
    return hist


def _nearest(palette, colour):
    best, best_d = 0, None
    for i, p in enumerate(palette):
        d = ((colour[0] - p[0]) ** 2 + (colour[1] - p[1]) ** 2
             + (colour[2] - p[2]) ** 2)
        if best_d is None or d < best_d:
            best, best_d = i, d
    return best


def median_cut(hist, size):
    """Deterministic median-cut palette: split the box with the largest
    extent x population at its population median, until `size` boxes exist."""
    colours = sorted(hist)
    if len(colours) <= size:
        return colours
    boxes = [colours]
    while len(boxes) < size:
        best = None
        for index, box in enumerate(boxes):
            if len(box) < 2:
                continue
            lo, hi = [255, 255, 255], [0, 0, 0]
            for c in box:
                for ch in range(3):
                    if c[ch] < lo[ch]:
                        lo[ch] = c[ch]
                    if c[ch] > hi[ch]:
                        hi[ch] = c[ch]
            axis, extent = 0, hi[0] - lo[0]
            for ch in (1, 2):
                if hi[ch] - lo[ch] > extent:
                    axis, extent = ch, hi[ch] - lo[ch]
            if extent == 0:
                continue
            score = extent * sum(hist[c] for c in box)
            if best is None or score > best[0]:
                best = (score, index, axis)
        if best is None:
            break
        _, index, axis = best
        ordered = sorted(boxes[index], key=lambda c: (c[axis], c))
        total = sum(hist[c] for c in ordered)
        acc, split = 0, 1
        for j, c in enumerate(ordered):
            acc += hist[c]
            if acc * 2 >= total:
                split = j + 1
                break
        split = max(1, min(len(ordered) - 1, split))
        boxes[index] = ordered[:split]
        boxes.append(ordered[split:])
    palette = []
    for box in boxes:
        total = sum(hist[c] for c in box)
        sums = [0, 0, 0]
        for c in box:
            weight = hist[c]
            for ch in range(3):
                sums[ch] += c[ch] * weight
        palette.append(bytes(((sums[0] + total // 2) // total,
                              (sums[1] + total // 2) // total,
                              (sums[2] + total // 2) // total)))
    return sorted(set(palette))


def quantise(rows, palette):
    """Map every pixel to its nearest palette entry (squared RGB distance,
    lowest index wins a tie). Returns index rows and the colour -> index cache."""
    lookup, out = {}, []
    for row in rows:
        idx = bytearray(len(row) // 3)
        j = 0
        for i in range(0, len(row), 3):
            key = bytes(row[i:i + 3])
            value = lookup.get(key)
            if value is None:
                value = _nearest(palette, key)
                lookup[key] = value
            idx[j] = value
            j += 1
        out.append(idx)
    return out, lookup


def quantisation_stats(hist, palette, lookup):
    total = sum(hist.values())
    max_d, sum_d = 0.0, 0.0
    for colour, count in hist.items():
        p = palette[lookup[colour]]
        d = math.sqrt(sum((colour[ch] - p[ch]) ** 2 for ch in range(3)))
        if d > max_d:
            max_d = d
        sum_d += d * count
    return {
        "source_colours": len(hist),
        "palette_size": len(palette),
        "max_distance": round(max_d, 3),
        "mean_distance": round(sum_d / total, 3),
        "units": "RGB units (0-255); per-pixel Euclidean distance to its palette entry",
    }


# ================================================================== geography
#
# Port of the board-01 projection. These tables mirror src/common.js and
# src/b01.js verbatim; _assert_source_tables() re-reads the script and refuses
# to bake when they drift.

COAST_CP = [
    (15.86270, -97.06480),
    (15.85990, -97.06110),
    (15.85778, -97.05954),   # 2 - NORTH END of the open beach  (s = 0)
    (15.85322, -97.05638),   # 3 - waterline off Columpios
    (15.84983, -97.05425),   # 4 - waterline off Iguana/Cactus
    (15.83950, -97.05080),   # 5 - long empty middle stretch
    (15.83120, -97.04860),
    (15.82828, -97.04791),   # 7 - PUNTA ZICATELA
    (15.82680, -97.04310),   # 8 - river mouth / La Barra de Colotepec
    (15.82340, -97.03520),
]

# src/common.js BAY_CP: the real coast west of Zicatela, west -> east, ending
# on COAST_CP[0] so the corridor's own 4 m sampling is untouched.
BAY_CP = [
    (15.8598785, -97.0795358),   # Bahía de los Poetas
    (15.8597512, -97.0786841),   # Playa Carrizalillo
    (15.86300, -97.07450),       # Playa Manzanillo
    (15.86250, -97.07250),       # Puerto Angelito
    (15.86150, -97.06800),       # Playa Principal / centro
    (15.85950, -97.06550),       # Playa Marinero
    (15.85950, -97.06050),       # Zicatela north end / La Quebradora
    (15.86270, -97.06480),       # joint with COAST_CP[0]
]

# src/b01.js BAY_S: the bay places in board 01's corridor metres, i.e.
# (georef x - X0)/KX. _assert_source_tables() checks this table against b01.js.
BAY_S = {
    "quebradora": -219.75, "marinero": -459.31, "principal": -781.30,
    "angelito": -1098.00, "manzanillo": -1244.38,
    "carrizalillo": -1116.36, "poetas": -1170.04, "piedra": -389.95,
}

POI_GEO = [
    ("swing", 15.85337, -97.05599),      # Columpios Zicatela
    ("rock", 15.84997, -97.05386),       # Piedra de la Iguana
    ("club", 15.84942, -97.05385),       # Cactus Beach Club
    ("arch", 15.8283929, -97.0487457),   # Arco de piedra Zicatela
]

# The owner's definitive eleven, in the owner's order (src/world/catalog.ts).
# This is the anchor table the manifest publishes; every entry is projected
# from its recorded coordinate.
OWNER_LOCATIONS = [
    ("bahia-poetas", "Bahía de los Poetas", 15.8598785, -97.0795358, "bahia"),
    ("playa-carrizalillo", "Playa Carrizalillo", 15.8597512, -97.0786841, "bahia"),
    ("puerto-piedra", "Puerto Piedra", 15.8586562, -97.0658331, "corredor"),
    ("mirador-romance-verano", "Mirador Romance de Verano", 15.8577821,
     -97.0595386, "corredor"),
    ("las-manos", "Las Manos", 15.8572767, -97.059553, "corredor"),
    ("columpio-zicatela", "Columpio de Zicatela", 15.8533717, -97.0559887,
     "corredor"),
    ("heladeria", "Heladería", 15.8525319, -97.055129, "corredor"),
    ("letras-zicatela", "Letras de Zicatela", 15.8511685, -97.0547257,
     "corredor"),
    ("piedra-iguana", "Piedra de la Iguana", 15.8499732, -97.0538616,
     "corredor"),
    ("cactus-beach-club", "Cactus Beach Club", 15.8494209, -97.053849,
     "corredor"),
    ("arco-piedra", "Arco de Piedra", 15.8283929, -97.0487457, "corredor"),
]

# b01.js: var FX=1008, W=3600+FX, H=2048; var KX=0.859, KY=0.84, X0=336+FX,
#        SHORE=1192, PAINT_X0=336; buildCoast(W,H,KX,KY,15.84303,-97.053725)
# The painter authors the Zicatela strip in its old frame and adds FX at the
# primitives, so the baked world is the old strip shifted FX px east plus the
# bay. `X0` below is the canvas frame the app and the manifest use.
BOARD = {
    "W": 4608, "H": 2048, "KX": 0.859, "KY": 0.84, "X0": 1344, "SHORE": 1192,
    "FX": 1008, "PAINT_X0": 336,
    "LAT0": 15.84303, "LON0": -97.053725, "mLat": 110574, "mLon": 107100,
    "STEP": 4,
}

# Why each anchor is where it is. The bay's two coves are drawn on the same
# corridor projection that places its anchors, so their residual is zero by
# construction (the coast there is a projection, not the chain's arc length).
ANCHOR_NOTES = {
    "bahia-poetas": ("Bay anchor: the small bay beside Carrizalillo. Drawn on "
                     "the corridor projection, on the sand of its cove."),
    "playa-carrizalillo": ("Bay anchor: the Carrizalillo cove, reached down the "
                           "stair. Drawn on the corridor projection, on the "
                           "tiny beach at the head of the cove."),
    "puerto-piedra": ("Bay anchor: the low rocks at the east end of the bay, "
                      "on the wet sand."),
    "mirador-romance-verano": ("Corridor anchor: the north end of the open "
                               "beach, at the drawn waterline."),
    "las-manos": ("Corridor anchor: the north stretch, at the drawn "
                  "waterline."),
    "columpio-zicatela": ("Corridor anchor: the swing on the drawn waterline."),
    "heladeria": ("Corridor anchor: behind the dune at the town core."),
    "letras-zicatela": ("Corridor anchor: the letters, behind the dune."),
    "piedra-iguana": ("Corridor anchor: the rock on the wet sand of the "
                      "Iguana/Cactus stretch."),
    "cactus-beach-club": ("Corridor anchor: its coordinate sits close to the "
                          "Iguana rock; that is the survey, not an art spread."),
    "arco-piedra": ("Sea stack ~90 m off Punta Zicatela: it stays in the water "
                    "because that is where it is."),
}

# Control points given for the georef fit: lat, lon and the real place. All
# three are on the corridor, so the affine stays calibrated to the art that was
# already there; the bay is the same affine's extrapolation, and its anchors are
# where the art draws them.
CONTROL_POINTS = [
    ("north", 15.8577821, -97.0595386,
     "north end of the open beach (s = 0)"),
    ("columpios", 15.8533717, -97.0559887,
     "Columpios Zicatela, on the drawn waterline"),
    ("punta", 15.8282791, -97.0479119,
     "Punta Zicatela, the south end of the drawn beach"),
]

# src/b01.js BAY_DROP: the extra cross-shore metres the bay waterline gains at
# an along-shore position, shape-preserving (Fritsch-Carlson) and zero at 0.
BAY_DROP = [
    (-1700, 470), (-1500, 455), (-1350, 395), (-1244, 300), (-1200, 362),
    (-1170, 430), (-1116, 415), (-1105, 340), (-1098, 270), (-1000, 252),
    (-781, 190), (-600, 175), (-459, 145), (-390, 165), (-300, 112),
    (-220, 46), (-120, 20), (-40, 4), (0, 0),
]


def _pchip(points, x):
    """The Fritsch-Carlson shape-preserving cubic used by b01.js `pchip`."""
    n = len(points)
    if x <= points[0][0]:
        return points[0][1]
    if x >= points[n - 1][0]:
        return points[n - 1][1]
    d = [(points[i + 1][1] - points[i][1]) / (points[i + 1][0] - points[i][0])
         for i in range(n - 1)]
    m = [0.0] * n
    for i in range(1, n - 1):
        if d[i - 1] * d[i] <= 0:
            m[i] = 0.0
        else:
            w1 = 2 * (points[i + 1][0] - points[i][0]) + (points[i][0] - points[i - 1][0])
            w2 = (points[i + 1][0] - points[i][0]) + 2 * (points[i][0] - points[i - 1][0])
            m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i])
    m[0] = d[0]
    m[-1] = 0.0
    for i in range(n - 1):
        if points[i][0] <= x <= points[i + 1][0]:
            h = points[i + 1][0] - points[i][0]
            t = (x - points[i][0]) / h
            t2, t3 = t * t, t * t * t
            return ((2 * t3 - 3 * t2 + 1) * points[i][1]
                    + (t3 - 2 * t2 + t) * h * m[i]
                    + (3 * t2 - 2 * t3) * points[i + 1][1]
                    + (t3 - t2) * h * m[i + 1])
    return 0.0


def bay_drop(s):
    return _pchip(BAY_DROP, s) if s < 0 else 0.0


def shore_y(s, shore):
    return (shore + math.sin(s / 236) * 5.2 + math.sin(s / 61) * 2.4
            + math.sin(s / 33) * 1.2 + bay_drop(s))


class Coast:
    """buildCoast() from src/common.js, reduced to what b01.js consumes.

    The bay is resampled backwards from the corridor's first sample on the same
    4 m grid and prepended; the corridor's samples, normals and beachEnd are
    therefore exactly what they were before the world grew west.
    """

    def __init__(self, width, height, sx, sy, lat0, lon0):
        self.W, self.H, self.SX, self.SY = width, height, sx, sy
        self.LAT0, self.LON0 = lat0, lon0
        mLat, mLon = BOARD["mLat"], BOARD["mLon"]

        def to_raw(cps):
            return [((lon - lon0) * mLon, (lat - lat0) * mLat)
                    for lat, lon in cps]

        def catmull(raw):
            path = []
            n = len(raw)
            for i in range(n - 1):
                p0, p1 = raw[max(0, i - 1)], raw[i]
                p2, p3 = raw[i + 1], raw[min(n - 1, i + 2)]
                for k in range(16):
                    t = k / 16
                    t2, t3 = t * t, t * t * t
                    path.append((
                        0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t
                               + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2
                               + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
                        0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t
                               + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2
                               + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
                    ))
            path.append(raw[-1])
            return path

        def cumulative(path):
            cum = [0.0]
            for i in range(1, len(path)):
                cum.append(cum[i - 1] + math.hypot(path[i][0] - path[i - 1][0],
                                                   path[i][1] - path[i - 1][1]))
            return cum

        step = BOARD["STEP"]
        raw = to_raw(COAST_CP)
        path = catmull(raw)
        cum = cumulative(path)
        total = cum[-1]
        count = int(total / step)
        mx, my, s_dist = [], [], []
        j = 1
        for i in range(count + 1):
            target = i * step
            while j < len(cum) - 1 and cum[j] < target:
                j += 1
            seg = cum[j] - cum[j - 1]
            u = (target - cum[j - 1]) / seg if seg > 0 else 0
            mx.append(path[j - 1][0] + (path[j][0] - path[j - 1][0]) * u)
            my.append(path[j - 1][1] + (path[j][1] - path[j - 1][1]) * u)
            s_dist.append(target)

        braw = to_raw(BAY_CP)
        bpath = catmull(braw)
        bcum = cumulative(bpath)
        blen = bcum[-1]
        bcount = int(blen / step)
        bj = 0
        bmx, bmy, bs = [], [], []
        for k in range(bcount, 0, -1):
            target = blen - k * step
            while bj < len(bcum) - 2 and bcum[bj + 1] < target:
                bj += 1
            seg = bcum[bj + 1] - bcum[bj]
            u = (target - bcum[bj]) / seg if seg > 0 else 0
            bmx.append(bpath[bj][0] + (bpath[bj + 1][0] - bpath[bj][0]) * u)
            bmy.append(bpath[bj][1] + (bpath[bj + 1][1] - bpath[bj][1]) * u)
            bs.append(-k * step)
        mx = bmx + mx
        my = bmy + my
        s_dist = bs + s_dist

        px_all = [width / 2 + v * sx for v in mx]
        py_all = [height / 2 - v * sy for v in my]

        def nearest(px, py):
            best, best_d = 0, float("inf")
            for q in range(len(px_all)):
                dx, dy = px_all[q] - px, py_all[q] - py
                d = dx * dx + dy * dy
                if d < best_d:
                    best, best_d = q, d
            return best

        self.nearest = nearest
        i_origin = nearest(width / 2 + raw[2][0] * sx, height / 2 - raw[2][1] * sy)
        i_punta = nearest(width / 2 + raw[7][0] * sx, height / 2 - raw[7][1] * sy)
        s_origin = s_dist[i_origin]
        s_arr = [v - s_origin for v in s_dist]
        nx, ny = [], []
        for i in range(len(px_all)):
            a, b = max(0, i - 2), min(len(px_all) - 1, i + 2)
            tx, ty = px_all[b] - px_all[a], py_all[b] - py_all[a]
            length = math.hypot(tx, ty) or 1.0
            nx.append(ty / length)
            ny.append(-tx / length)

        self.s_arr, self.px_all, self.py_all = s_arr, px_all, py_all
        self.nx, self.ny = nx, ny
        self.PM = (sx + sy) / 2
        self.s_min, self.s_max = s_arr[0], s_arr[-1]
        self.beach_end = s_arr[i_punta]

    def locate(self, lat, lon):
        mLat, mLon = BOARD["mLat"], BOARD["mLon"]
        px = self.W / 2 + (lon - self.LON0) * mLon * self.SX
        py = self.H / 2 - (lat - self.LAT0) * mLat * self.SY
        i0 = self.nearest(px, py)
        ox, oy = px - self.px_all[i0], py - self.py_all[i0]
        return (self.s_arr[i0],
                (ox * self.nx[i0] + oy * self.ny[i0]) / self.PM)

    def pixel(self, lat, lon):
        """Where the board draws a real coordinate: GEO.at(locate(lat, lon))."""
        s, d = self.locate(lat, lon)
        return self.at(s, d)

    def at(self, s, d):
        """b01.js GEO.at in canvas px: the bay's shore curve included."""
        return (BOARD["X0"] + s * BOARD["KX"],
                shore_y(s, BOARD["SHORE"]) - d * BOARD["KY"])

    def inverse(self, x, y):
        """b01.js GEO.inv: canvas px -> (s, d) in the corridor frame."""
        s = (x - BOARD["X0"]) / BOARD["KX"]
        return s, (shore_y(s, BOARD["SHORE"]) - y) / BOARD["KY"]


_COAST = None


def coast():
    global _COAST
    if _COAST is None:
        _COAST = Coast(BOARD["W"], BOARD["H"], BOARD["KX"], BOARD["KY"],
                       BOARD["LAT0"], BOARD["LON0"])
    return _COAST


def _georef_fit():
    """The lon/lat -> pixel affine fitted on CONTROL_POINTS, and its inverse."""
    c = coast()
    points = []
    for _name, lat, lon, _note in CONTROL_POINTS:
        x, y = c.pixel(lat, lon)
        points.append((lat, lon, x, y))

    fit_x = _fit_plane([(p[0], p[1], p[2]) for p in points])
    fit_y = _fit_plane([(p[0], p[1], p[3]) for p in points])

    a, b, cc = fit_x
    d, e, f = fit_y
    det = a * e - b * d
    if abs(det) < 1e-30:
        raise ValueError("georef affine is degenerate")

    def inverse(px, py):
        dx, dy = px - cc, py - f
        return ((e * dx - b * dy) / det, (-d * dx + a * dy) / det)

    return fit_x, fit_y, inverse


def anchors():
    """The eleven owner anchors: the georef projection of each recorded lat/lon.

    The drawn position is `georef.pixel_from_latlon` of the surveyed coordinate,
    so projecting an anchor back through `latlon_from_pixel` lands on that
    coordinate. `s_m`/`d_m` come from the board's exact inverse of GEO.at(), so
    (x, y) = at(s, d) still holds and `shore` = at(s, 0) is the drawn waterline
    the app stands the explorer on.

    For the corridor the residual also measures how far the affine sits from
    where the chain draws the same coordinate (the art's own georef error). The
    bay is drawn on the corridor projection itself, so its anchors are exactly
    where the art puts them and that residual is zero by construction; the note
    says which is which.
    """
    c = coast()
    fit_x, fit_y, inverse = _georef_fit()
    m_per_px_x = 1.0 / BOARD["KX"]
    m_per_px_y = 1.0 / BOARD["KY"]
    out = []
    for loc_id, name, lat, lon, zone in OWNER_LOCATIONS:
        x, y = _pixel_from_latlon(fit_x, fit_y, lat, lon)

        # b01.js GEO.inv: the exact inverse of GEO.at(s, d).
        s, d = c.inverse(x, y)
        shore_x, shore_world_y = c.at(s, 0.0)

        if s >= 0:
            # Where the chain draws the same coordinate: the art's own georef
            # error here, never an offset added to the anchor.
            art_x, art_y = c.pixel(lat, lon)
            drawn_residual = math.hypot((x - art_x) * m_per_px_x,
                                        (y - art_y) * m_per_px_y)
        else:
            drawn_residual = 0.0

        back_lat, back_lon = inverse(x, y)
        roundtrip = math.hypot((lat - back_lat) * BOARD["mLat"],
                               (lon - back_lon) * BOARD["mLon"])
        out.append({
            "id": loc_id,
            "name": name,
            "zone": zone,
            "lat": lat,
            "lon": lon,
            "s_m": round(s, 3),
            "d_m": round(d, 3),
            "x": round(x, 3),
            "y": round(y, 3),
            "shore": {"x": round(shore_x, 3), "y": round(shore_world_y, 3)},
            "inverse_roundtrip_m": round(roundtrip, 6),
            "drawn_coast_residual_m": round(drawn_residual, 3),
            "note": ANCHOR_NOTES[loc_id],
        })
    return out


def _fit_plane(points):
    """Least-squares u = a*lat + b*lon + c through (lat, lon, u) points."""
    n = len(points)
    lat0 = sum(p[0] for p in points) / n
    lon0 = sum(p[1] for p in points) / n
    u0 = sum(p[2] for p in points) / n
    sll = sum((p[0] - lat0) ** 2 for p in points)
    snn = sum((p[1] - lon0) ** 2 for p in points)
    sln = sum((p[0] - lat0) * (p[1] - lon0) for p in points)
    slu = sum((p[0] - lat0) * (p[2] - u0) for p in points)
    snu = sum((p[1] - lon0) * (p[2] - u0) for p in points)
    det = sll * snn - sln * sln
    if abs(det) < 1e-30:
        raise ValueError("georef control points are degenerate")
    a = (slu * snn - snu * sln) / det
    b = (snu * sll - slu * sln) / det
    c = u0 - a * lat0 - b * lon0
    return a, b, c


def _pixel_from_latlon(fit_x, fit_y, lat, lon):
    return (fit_x[0] * lat + fit_x[1] * lon + fit_x[2],
            fit_y[0] * lat + fit_y[1] * lon + fit_y[2])


def _fit_line(xs, ys):
    """Least-squares u = a*v + b."""
    n = len(xs)
    m_x, m_y = sum(xs) / n, sum(ys) / n
    sxy = sum((x - m_x) * (y - m_y) for x, y in zip(xs, ys))
    sxx = sum((x - m_x) ** 2 for x in xs)
    a = sxy / sxx
    return a, m_y - a * m_x


def _held_point(c, fit_x, fit_y, held_id, lat, lon, zone):
    x, y = c.pixel(lat, lon)
    px, py = _pixel_from_latlon(fit_x, fit_y, lat, lon)
    dx, dy = px - x, py - y
    s, _ = c.locate(lat, lon)
    m_per_px_x = 1.0 / BOARD["KX"]
    m_per_px_y = 1.0 / BOARD["KY"]
    return {
        "id": held_id,
        "zone": zone,
        "lat": lat,
        "lon": lon,
        "s_m": round(s, 1),
        "x": round(x, 3),
        "y": round(y, 3),
        "fit_x": round(px, 3),
        "fit_y": round(py, 3),
        "residual_px": round(math.hypot(dx, dy), 3),
        "residual_m": round(math.hypot(dx * m_per_px_x, dy * m_per_px_y), 3),
        "on_drawn_beach": bool(0.0 <= s <= c.beach_end),
    }


def georef():
    """Affine lon/lat <-> LOD-0 pixel, fitted on the verified control points."""
    c = coast()
    points = []
    for name, lat, lon, note in CONTROL_POINTS:
        x, y = c.pixel(lat, lon)
        points.append((name, lat, lon, note, x, y))

    fit_x, fit_y, inverse = _georef_fit()

    a, b, cc = fit_x
    d, e, f = fit_y
    det = a * e - b * d

    m_per_px_x = 1.0 / BOARD["KX"]
    m_per_px_y = 1.0 / BOARD["KY"]

    control = []
    roundtrip = []
    for name, lat, lon, note, x, y in points:
        px, py = _pixel_from_latlon(fit_x, fit_y, lat, lon)
        dx, dy = px - x, py - y
        back_lat, back_lon = inverse(x, y)
        back_m = math.hypot((lat - back_lat) * BOARD["mLat"],
                            (lon - back_lon) * BOARD["mLon"])
        roundtrip.append(back_m)
        control.append({
            "name": name,
            "lat": lat,
            "lon": lon,
            "note": note,
            "x": round(x, 3),
            "y": round(y, 3),
            "fit_x": round(px, 3),
            "fit_y": round(py, 3),
            "residual_px": round(math.hypot(dx, dy), 6),
            "residual_m": round(math.hypot(dx * m_per_px_x, dy * m_per_px_y), 3),
            "inverse_roundtrip_m": round(back_m, 6),
        })

    # Held-out real coordinates from the same frozen table (COAST_CP entries
    # that are not control points): the honest accuracy number, because a
    # 6-parameter affine through 3 points fits those 3 exactly by construction.
    held = []
    for i, (lat, lon) in enumerate(COAST_CP):
        if i in (2, 7):
            continue
        held.append(_held_point(c, fit_x, fit_y, "coast_cp%d" % i, lat, lon,
                                "corridor"))
    for i, (lat, lon) in enumerate(BAY_CP):
        held.append(_held_point(c, fit_x, fit_y, "bay_cp%d" % i, lat, lon, "bay"))
    beach = [h for h in held if h["on_drawn_beach"]]
    corridor = [h for h in held if h["zone"] == "corridor"]
    bay = [h for h in held if h["zone"] == "bay"]
    all_res = [h["residual_m"] for h in held]
    beach_res = [h["residual_m"] for h in beach]
    corridor_res = [h["residual_m"] for h in corridor]
    bay_res = [h["residual_m"] for h in bay]

    north_vec = (fit_x[0], fit_y[0])       # pixel direction of +latitude
    rotation = math.degrees(math.atan2(north_vec[0], -north_vec[1]))

    # The tempting "simple" form x = a*lon + b, y = c*lat + d, measured here so
    # nobody simplifies the transform back into it: the board rotated the map,
    # so this form misses even the control points it was fitted to.
    lon_line = _fit_line([p[2] for p in points], [p[4] for p in points])
    lat_line = _fit_line([p[1] for p in points], [p[5] for p in points])
    separable = []
    for name, lat, lon, _note, x, y in points:
        px = lon_line[0] * lon + lon_line[1]
        py = lat_line[0] * lat + lat_line[1]
        separable.append({
            "name": name,
            "residual_m": round(math.hypot((px - x) * m_per_px_x,
                                            (py - y) * m_per_px_y), 3),
        })

    return {
        "crs": "WGS84 geographic degrees (EPSG:4326)",
        "pixel_frame": ("LOD-0 world pixels, continuous coordinates, origin at "
                        "the top-left corner of the drawn 4608x2048 world "
                        "(Zicatela plus the Bay of Puerto Escondido), y down"),
        "model": ("2D affine: the board draws a beach-aligned map, so true "
                  "north points up-left, not up; x and y each need both "
                  "lat and lon"),
        "pixel_from_latlon": {
            "x": "a*lat + b*lon + c",
            "y": "d*lat + e*lon + f",
            "a": round(a, 9), "b": round(b, 9), "c": round(cc, 6),
            "d": round(d, 9), "e": round(e, 9), "f": round(f, 6),
        },
        "rejected_separable_form": {
            "model": "x = a*lon + b, y = c*lat + d (fitted to the same points)",
            "why": ("do not use it: x runs along-shore, so it is driven by "
                    "latitude, and y is driven by the cross-shore offset, "
                    "not by longitude; the form misses its own control "
                    "points by the amounts below"),
            "residuals": separable,
        },
        "latlon_from_pixel": {
            "lat": "(e*(x-c) - b*(y-f)) / det",
            "lon": "(-d*(x-c) + a*(y-f)) / det",
            "det": round(det, 6),
            "a": round(a, 9), "b": round(b, 9), "c": round(cc, 6),
            "d": round(d, 9), "e": round(e, 9), "f": round(f, 6),
        },
        "nominal_pixel_size_m": {
            "x": round(m_per_px_x, 6),
            "y": round(m_per_px_y, 6),
            "note": ("1/0.859 and 1/0.84 m/px: the board's own art scale "
                     "(GEO KX/KY). Pixel residuals are converted with it."),
        },
        "rotation_deg": round(rotation, 3),
        "rotation_note": ("bearing of true north measured clockwise from "
                          "screen-up (y down); negative means north points "
                          "up-left, because the map is beach-aligned, not "
                          "north-up"),
        "control_points": control,
        "inverse_roundtrip_max_m": round(max(roundtrip), 9),
        "residual_note": ("Residuals at the three control points are zero by "
                          "construction: a 2D affine has 6 parameters and "
                          "there are 3 points. Real accuracy comes from the "
                          "held-out coordinates below."),
        "validation": held,
        "validation_summary": {
            "points": len(held),
            "rms_m_all": round(math.sqrt(sum(v * v for v in all_res)
                                          / len(all_res)), 2),
            "max_m_all": max(all_res),
            "rms_m_corridor": round(math.sqrt(sum(v * v for v in corridor_res)
                                              / len(corridor_res)), 2),
            "max_m_corridor": max(corridor_res),
            "rms_m_bay": round(math.sqrt(sum(v * v for v in bay_res)
                                         / len(bay_res)), 2),
            "max_m_bay": max(bay_res),
            "on_drawn_beach": len(beach),
            "max_m_on_drawn_beach": max(beach_res) if beach_res else None,
            "rms_m_on_drawn_beach": (round(math.sqrt(sum(v * v for v in beach_res)
                                                    / len(beach_res)), 2)
                                     if beach_res else None),
        },
        "validity": (
            "Corridor-calibrated affine, extrapolated over the bay. Inside the "
            "drawn Zicatela beach the error stays in the tens of metres; at the "
            "Punta bend and the river mouth it grows to hundreds of metres, "
            "because the painter straightens a curving coast. The bay is drawn "
            "on this projection, not on the chain, so the bay control points "
            "below are the extrapolation error (the bay anchors themselves are "
            "on the drawn sand, d_m is small)."
        ),
    }


def _assert_source_tables():
    """Fail loudly if src/common.js drifted from the tables copied above."""
    script = os.path.join(HERE, "src", "common.js")
    with open(script, "r", encoding="utf-8") as handle:
        text = handle.read()
    try:
        cp_block = text.split("var COAST_CP=[", 1)[1].split("];", 1)[0]
        bay_block = text.split("var BAY_CP=[", 1)[1].split("];", 1)[0]
        poi_block = text.split("var POI_GEO=[", 1)[1].split("];", 1)[0]
    except IndexError:
        raise RuntimeError("%s: cannot find COAST_CP/BAY_CP/POI_GEO" % script)
    pair = re.compile(r"\[\s*(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)\s*\]")
    cp = [(float(m.group(1)), float(m.group(2))) for m in pair.finditer(cp_block)]
    bay = [(float(m.group(1)), float(m.group(2))) for m in pair.finditer(bay_block)]
    poi = [(m.group(1), float(m.group(2)), float(m.group(3))) for m in
           re.finditer(r'\{id:"(\w+)",\s*lat:(-?[\d.]+),\s*lon:(-?[\d.]+)\}',
                       poi_block)]
    if cp != COAST_CP:
        raise RuntimeError("COAST_CP in %s no longer matches bake.py" % script)
    if bay != BAY_CP:
        raise RuntimeError("BAY_CP in %s no longer matches bake.py" % script)
    if poi != POI_GEO:
        raise RuntimeError("POI_GEO in %s no longer matches bake.py" % script)

    # b01.js BAY_S (the corridor metres of the bay places) must match too: the
    # anchors, the art and the manifest all use this frame.
    tail = os.path.join(HERE, "src", "b01.js")
    with open(tail, "r", encoding="utf-8") as handle:
        board = handle.read()
    try:
        bay_s_block = board.split("var BAY_S={", 1)[1].split("};", 1)[0]
    except IndexError:
        raise RuntimeError("%s: cannot find BAY_S" % tail)
    bay_s = {m.group(1): float(m.group(2)) for m in
             re.finditer(r"(\w+):(-?\d+\.\d+)", bay_s_block)}
    if bay_s != BAY_S:
        raise RuntimeError("BAY_S in %s no longer matches bake.py" % tail)


# ======================================================================= bake


def _sprite_kinds(index):
    """The index of one kit, as the app's kind table: frame-local anchors."""
    kinds = {}
    for entry in index["props"]:
        pid = entry["id"]
        x, y, w, h = (int(entry[key]) for key in ("x", "y", "w", "h"))
        frames = int(entry["frames"])
        kinds[pid] = {
            "atlasX": x, "atlasY": y,
            "frameWidth": w, "frameHeight": h, "frames": frames,
            "anchorX": int(entry["anchorX"]) - x,
            "anchorY": int(entry["anchorY"]) - y,
            "animated": bool(entry["animated"]),
            "frameMs": None,
        }
    return kinds


def _placement_s(entry):
    """A placement's along-shore metre: absolute, or hung off a bay anchor."""
    place = str(entry.get("place", ""))
    if not place:
        return float(entry["s"])
    if place not in BAY_S:
        raise ValueError("%s: unknown bay anchor %r" % (entry["id"], place))
    return BAY_S[place] + float(entry["s"])


# --------------------------------------------------------- the wander plan --
# Every animal is drawn by the app now, so every one of them carries a slow
# wander around its home point. The radius is per kind and deliberately tiny:
# at this map's scale one art pixel is ~1.16 m, so a cow is already ~30 m long
# and cannot be made bigger. The motion is what lets the eye find the animal,
# and a small disc keeps it inside its own plot (a field, a yard, a patch of
# sand). Values are LOD-0 art pixels.
WANDER_RADIUS = {
    # Farm and village animals: the owner's ranges, cattle and horses widest.
    "inland.vaca": 14, "inland.caballo": 16,
    "inland.chivo": 11, "inland.burro": 10,
    "inland.perro": 6, "inland.gallina": 3,
    # Beach animals: only as much as their patch allows. A crab lives on the
    # tide line, so its disc must stop short of the drawn waterline (d = 0).
    "fauna.pelicano.posado": 3, "fauna.pelicano.vuelo": 9,
    "fauna.gaviota.posada": 4, "fauna.gaviota.vuelo": 7,
    "fauna.cangrejo": 3, "fauna.iguana.roca": 4,
    "fauna.perro.pie": 6, "fauna.perro.echado": 4,
    "fauna.tortuga": 3,
}

# A kind's radius can still be too wide for the corner one animal stands in.
# This is the measured clearance from a hard edge: the cow in the yard at
# (3423, 558) stands 6.7 px from a fence section, so its disc is capped at 5 px
# and it can never be seen crossing it. Every other placement clears its nearest
# fence by more than its own radius (audited on the baked board: the closest is
# 53 px for the next cow, 18 px for a hen).
WANDER_RADIUS_CAPS = {
    ("inland.vaca", 3423, 558): 5,
}

# Base periods per kind in ms: (orbit, radius pulse, angle sway). All three are
# tens of seconds and pairwise incommensurate, so the path is not a metronome
# and one visit never sees the pattern repeat. bake() jitters each period per
# placement, so a herd never moves in lockstep either.
WANDER_PERIODS = {
    "inland.vaca": (47000, 19100, 12700),
    "inland.caballo": (41000, 17300, 10900),
    "inland.chivo": (33000, 13700, 8900),
    "inland.burro": (37000, 15700, 10100),
    "inland.perro": (23000, 9900, 6700),
    "inland.gallina": (26000, 11100, 7300),
    "fauna.pelicano.posado": (43000, 17900, 11300),
    "fauna.pelicano.vuelo": (21000, 8900, 5900),
    "fauna.gaviota.posada": (37000, 15100, 9700),
    "fauna.gaviota.vuelo": (19000, 8100, 5300),
    "fauna.cangrejo": (24000, 10300, 6100),
    "fauna.iguana.roca": (49000, 19700, 13100),
    "fauna.perro.pie": (27000, 11300, 7100),
    "fauna.perro.echado": (39000, 16300, 10300),
    "fauna.tortuga": (51000, 21100, 13900),
}


def _place_rows(kinds, placed):
    """Resolve one kit's placements to (id, LOD-0 x, y, phase, animated).

    Every placement is projected here, animated or not: the static ones are
    already in the chunks, but the projection is checked for all of them so a
    static figure that leaves the world fails the bake as loudly as a moving
    one.
    """
    rows = []
    for entry in placed["placements"]:
        pid = entry["id"]
        if pid not in kinds:
            raise ValueError("art/out/people-placements.json: unknown "
                             "placement %s" % pid)
        phase = float(entry["phase"])
        if not 0.0 <= phase <= 1.0:
            raise ValueError("%s: phase %r outside 0..1" % (pid, phase))
        x, y = coast().at(_placement_s(entry), float(entry["d"]))
        px, py = int(math.floor(x + 0.5)), int(math.floor(y + 0.5))
        if not (0 <= px < BOARD["W"] and 0 <= py < BOARD["H"]):
            raise ValueError("%s: placement leaves the world at %d,%d"
                             % (pid, px, py))
        rows.append((pid, px, py, phase, bool(entry["animated"])))
    return rows


def _people_sprites():
    """The people kit's kinds, placements and the spacing check.

    People and their beach kit are icons at map scale, so two of them must
    never share ground: the bake refuses a set where any two sprite rects
    overlap, which is what keeps a sunbather out from under the panga.
    """
    with open(os.path.join(ART, "people.json"), "r", encoding="utf-8") as handle:
        index = json.load(handle)
    with open(os.path.join(ART, "people-placements.json"), "r",
              encoding="utf-8") as handle:
        placed = json.load(handle)
    kinds = _sprite_kinds(index)
    rows = _place_rows(kinds, placed)
    rects = []
    for pid, px, py, _phase, _anim in rows:
        k = kinds[pid]
        rects.append((pid, px - k["anchorX"], py - k["anchorY"],
                      k["frameWidth"], k["frameHeight"]))
    for i, a in enumerate(rects):
        for b in rects[i + 1:]:
            if (a[1] < b[1] + b[3] and b[1] < a[1] + a[3] and
                    a[2] < b[2] + b[4] and b[2] < a[2] + a[4]):
                raise ValueError("%s and %s overlap on the beach"
                                 % (a[0], b[0]))
    return kinds, rows


def _app_sprite_table():
    """Render `src/world/fauna.ts` from the two kits and the board-01 frame.

    Returns (text, fauna_animals, fauna_kinds, people_figures, people_kinds).
    The fauna table carries every animal placement, with its home point and
    its wander plan: the painter bakes none of them. The people table still
    carries only the animated families (the still figures are in the world
    PNG and drawing them twice would double the population). Both ride in the
    same generated module so the app has one sprite contract; they are
    separate lists with separate atlases.
    """
    fauna_lines, fauna_rows, fauna_kinds = _app_fauna_lines()
    people_lines, people_rows, people_kinds = _app_people_lines()
    text = "\n".join(fauna_lines + people_lines)
    return text, len(fauna_rows), len(fauna_kinds), len(people_rows), len(people_kinds)


def _app_fauna_lines():
    """The fauna half of the generated table: (lines, rows, kinds).

    Every animal placement is emitted, animated or not. The painter bakes none
    of them any more: a still animal reads as ground, so the app draws all of
    them and each one carries a slow wander around its home point.
    """
    with open(os.path.join(ART, "fauna.json"), "r", encoding="utf-8") as handle:
        index = json.load(handle)
    with open(os.path.join(ART, "fauna-placements.json"), "r", encoding="utf-8") as handle:
        placed = json.load(handle)
    with open(os.path.join(ART, "fauna.png"), "rb") as handle:
        png = handle.read()
    if png[:8] != PNG_SIG:
        raise ValueError("art/out/fauna.png: not a PNG")
    atlas_w, atlas_h = struct.unpack(">II", png[16:24])

    kinds = {}
    for entry in index["props"]:
        pid = entry["id"]
        x, y, w, h = (int(entry[key]) for key in ("x", "y", "w", "h"))
        frames = int(entry["frames"])
        kinds[pid] = {
            "atlasX": x, "atlasY": y,
            "frameWidth": w, "frameHeight": h, "frames": frames,
            "anchorX": int(entry["anchorX"]) - x,
            "anchorY": int(entry["anchorY"]) - y,
            "animated": bool(entry["animated"]),
            "frameMs": None,
        }

    # A kind may keep its own frame period (the inland hen pecks about half as
    # often as a crab scuttles). The kit writes them beside the placement
    # table, so the app never hard-codes a sprite's clock.
    for pid, ms in sorted(placed.get("kindFrameMs", {}).items()):
        if pid not in kinds:
            raise ValueError("art/out/fauna-placements.json: kindFrameMs names "
                             "the unknown kind %s" % pid)
        if not kinds[pid]["animated"]:
            raise ValueError("%s: kindFrameMs on a static kind" % pid)
        if not isinstance(ms, int) or ms <= 0:
            raise ValueError("%s: kindFrameMs %r is not a positive integer"
                             % (pid, ms))
        kinds[pid]["frameMs"] = ms

    for pid in sorted(kinds):
        if pid not in WANDER_RADIUS:
            raise ValueError("fauna kind %s has no wander radius: choose one in "
                             "WANDER_RADIUS (bake.py)" % pid)
        if pid not in WANDER_PERIODS:
            raise ValueError("fauna kind %s has no wander periods: choose them "
                             "in WANDER_PERIODS (bake.py)" % pid)

    rows = []
    for ordinal, entry in enumerate(placed["placements"]):
        pid = entry["id"]
        if pid not in kinds:
            raise ValueError("art/out/fauna-placements.json: unknown animal %s"
                             % pid)
        kind = kinds[pid]
        if entry["animated"] and not kind["animated"]:
            raise ValueError("art/out/fauna-placements.json: %s is animated "
                             "but the atlas says it is not" % pid)
        phase = float(entry["phase"])
        if not 0.0 <= phase <= 1.0:
            raise ValueError("%s: phase %r outside 0..1" % (pid, phase))
        frame = int(entry["frame"])
        if not 0 <= frame < kind["frames"]:
            raise ValueError("%s: authored frame %d outside the atlas"
                             % (pid, frame))
        d = float(entry["d"])
        x, y = coast().at(_placement_s(entry), d)
        px, py = int(math.floor(x + 0.5)), int(math.floor(y + 0.5))
        if not (0 <= px < BOARD["W"] and 0 <= py < BOARD["H"]):
            raise ValueError("%s: placement leaves the world at %d,%d"
                             % (pid, px, py))
        wander = _wander_plan(pid, px, py, ordinal)
        # The animal must never leave its plot. The radius is the whole of its
        # motion, so two plain geometric checks cover it: the wander disc stays
        # inside the world, and it stays clear of the drawn waterline (d = 0).
        pad = wander["radius"]
        if px - pad < 0 or py - pad < 0 or px + pad >= BOARD["W"] or py + pad >= BOARD["H"]:
            raise ValueError("%s: wander radius %d leaves the world at %d,%d"
                             % (pid, pad, px, py))
        if abs(d) * BOARD["KY"] <= pad:
            raise ValueError("%s: wander radius %d crosses the waterline "
                             "(d = %.1f m is %.1f px)"
                             % (pid, pad, d, abs(d) * BOARD["KY"]))
        frame_ms = kind["frameMs"] if kind["frameMs"] is not None \
            else int(placed["frameMs"])
        rows.append((pid, px, py, phase, frame, bool(entry["animated"]),
                     frame_ms, wander))

    # A stale cap would silently stop protecting its animal: every one must
    # still name a real placement.
    spots = {(pid, px, py) for pid, px, py, _phase, _frame, _anim, _ms, _w in rows}
    for key in sorted(WANDER_RADIUS_CAPS):
        if key not in spots:
            raise ValueError("WANDER_RADIUS_CAPS names %s at %d,%d, which is not "
                             "a placement" % key)

    all_kinds = sorted(kinds)
    payload = base64.b64encode(png).decode("ascii")
    lines = [
        "/**",
        " * Every animal of the world, drawn at runtime over the baked world.",
        " *",
        " * GENERATED by design/zicatela-world/.build/bake.py from",
        " * design/zicatela-world/.build/art/fauna.py — do not edit by hand.",
        " * Regenerate: python3 design/zicatela-world/.build/bake.py",
        " *",
        " * The painter bakes no animal at all: a 26 px cow among 4,600 px of",
        " * fields is invisible once it stops moving, so every animal is drawn",
        " * here and every one wanders slowly around its home point. `x`/`y` are",
        " * that home point in LOD-0 world pixels (the animal's own ground",
        " * point); `wander` is the small disc it drifts inside; `phase` is a",
        " * 0..1 offset into the frame cycle. `frame` is the pose a still animal",
        " * holds; an animated one cycles its frames on its own `frameMs`.",
        " */",
        "",
        "export const FAUNA_FRAME_MS = %d;" % int(placed["frameMs"]),
        "export const FAUNA_ATLAS_SIZE = { width: %d, height: %d } as const;"
        % (atlas_w, atlas_h),
        "",
        "export const FAUNA_ATLAS =",
        "  'data:image/png;base64,%s';" % payload,
        "",
        "export interface FaunaKind {",
        "  readonly id: string;",
        "  /** Top-left of frame 0 in the atlas; frame i sits i frame widths right. */",
        "  readonly atlasX: number;",
        "  readonly atlasY: number;",
        "  readonly frameWidth: number;",
        "  readonly frameHeight: number;",
        "  readonly frames: number;",
        "  /** Anchor inside one frame (0..frameWidth, 0..frameHeight). */",
        "  readonly anchorX: number;",
        "  readonly anchorY: number;",
        "  readonly animated: boolean;",
        "  /** Own frame period in ms; the atlas period when it is absent. */",
        "  readonly frameMs?: number;",
        "}",
        "",
        "export const FAUNA_KINDS: Readonly<Record<string, FaunaKind>> = {",
    ]
    for pid in sorted(kinds):
        kind = kinds[pid]
        quoted = "'" + pid + "'"
        tail = ("    anchorX: %d, anchorY: %d, animated: %s,"
                % (kind["anchorX"], kind["anchorY"],
                   "true" if kind["animated"] else "false"))
        lines.extend([
            "  %s: {" % quoted,
            "    id: %s, atlasX: %d, atlasY: %d,"
            % (quoted, kind["atlasX"], kind["atlasY"]),
            "    frameWidth: %d, frameHeight: %d, frames: %d,"
            % (kind["frameWidth"], kind["frameHeight"], kind["frames"]),
            tail,
        ])
        if kind["frameMs"] is not None:
            lines.append("    frameMs: %d," % kind["frameMs"])
        lines.append("  },")
    lines.extend([
        "};",
        "",
        "export interface FaunaWander {",
        "  /** Home radius in LOD-0 art px: the animal never leaves this disc. */",
        "  readonly radius: number;",
        "  /** Primary orbit period in ms: one slow loop around the home point. */",
        "  readonly orbitMs: number;",
        "  /** Incommensurate period that pulses the radius, so the animal stops. */",
        "  readonly driftMs: number;",
        "  /** Third period that sways the angle: the loop is not a metronome. */",
        "  readonly swayMs: number;",
        "  /** 0..1 phases for the angle and for the radius pulse. */",
        "  readonly phaseA: number;",
        "  readonly phaseB: number;",
        "}",
        "",
        "export interface FaunaPlacement {",
        "  readonly kind: string;",
        "  /** LOD-0 world pixels of the animal's home ground point. */",
        "  readonly x: number;",
        "  readonly y: number;",
        "  /** 0..1 offset into the frame cycle. */",
        "  readonly phase: number;",
        "  /** The pose a still animal holds (animated ones cycle from frame 0). */",
        "  readonly frame?: number;",
        "  /** Whether this animal cycles frames at all. */",
        "  readonly animated?: boolean;",
        "  /** This placement's own frame period in ms. */",
        "  readonly frameMs?: number;",
        "  /** The slow drift around `x`,`y`; absent means pinned (the people). */",
        "  readonly wander?: FaunaWander;",
        "}",
        "",
        "/** Every animal, in the generator's own order. */",
        "export const FAUNA_PLACEMENTS: readonly FaunaPlacement[] = [",
    ])
    for pid, px, py, phase, frame, animated, frame_ms, wander in rows:
        lines.append(
            "  { kind: '%s', x: %d, y: %d, phase: %s, frame: %d, "
            "animated: %s, frameMs: %d,"
            % (pid, px, py, _trim_phase(phase), frame,
               "true" if animated else "false", frame_ms))
        lines.append(
            "    wander: { radius: %d, orbitMs: %d, driftMs: %d, swayMs: %d, "
            "phaseA: %s, phaseB: %s } },"
            % (wander["radius"], wander["orbitMs"], wander["driftMs"],
               wander["swayMs"], _trim_phase(wander["phaseA"]),
               _trim_phase(wander["phaseB"])))
    lines.extend(["];", ""])
    return lines, rows, all_kinds


def _trim_phase(value):
    """A 0..1 number with trailing zeros trimmed, as the generated table wants."""
    return ("%.4f" % float(value)).rstrip("0").rstrip(".") or "0"


def _wander_plan(pid, px, py, ordinal):
    """One animal's slow wander: radius per kind, periods and phases per animal.

    The periods are jittered per placement and the phases come from a stable
    hash of the animal's own kind and home point, so a herd never moves in
    lockstep and every run of the bake emits the same bytes.
    """
    radius = min(WANDER_RADIUS[pid],
                 WANDER_RADIUS_CAPS.get((pid, px, py), WANDER_RADIUS[pid]))
    orbit, drift, sway = WANDER_PERIODS[pid]

    def unit(salt):
        key = "%s/%d/%d/%d/%d" % (pid, px, py, ordinal, salt)
        digest = hashlib.sha256(key.encode("utf-8")).digest()
        return int.from_bytes(digest[:4], "big") / 4294967296.0

    def period(base, salt):
        return int(round(base * (0.85 + 0.30 * unit(salt)) / 100.0)) * 100

    return {
        "radius": radius,
        "orbitMs": period(orbit, 1),
        "driftMs": period(drift, 2),
        "swayMs": period(sway, 3),
        "phaseA": round(unit(4), 4),
        "phaseB": round(unit(5), 4),
    }


def _app_people_lines():
    """The people half of the generated table: (lines, rows, animated kinds)."""
    kinds, rows = _people_sprites()
    with open(os.path.join(ART, "people-placements.json"), "r",
              encoding="utf-8") as handle:
        placed = json.load(handle)
    with open(os.path.join(ART, "people.png"), "rb") as handle:
        png = handle.read()
    if png[:8] != PNG_SIG:
        raise ValueError("art/out/people.png: not a PNG")
    atlas_w, atlas_h = struct.unpack(">II", png[16:24])
    payload = base64.b64encode(png).decode("ascii")

    animated = [row for row in rows if row[4]]
    for pid, _px, _py, _phase, _anim in animated:
        if not kinds[pid]["animated"]:
            raise ValueError("art/out/people-placements.json: %s is animated "
                             "but the atlas says it is not" % pid)
    animated_kinds = sorted(pid for pid, kind in kinds.items() if kind["animated"])

    lines = [
        "/**",
        " * The people and their beach kit, drawn at runtime over the baked world.",
        " *",
        " * GENERATED by design/zicatela-world/.build/bake.py from",
        " * design/zicatela-world/.build/art/people.py — do not edit by hand.",
        " * Regenerate: python3 design/zicatela-world/.build/bake.py",
        " *",
        " * Same contract as the fauna table above, with its own atlas and its own",
        " * (slower) frame period. Only the animated families live here: the",
        " * walking couple, the surfer carrying a board and the children. Every",
        " * other figure is already in the chunks.",
        " */",
        "",
        "export const PEOPLE_FRAME_MS = %d;" % int(placed["frameMs"]),
        "export const PEOPLE_ATLAS_SIZE = { width: %d, height: %d } as const;"
        % (atlas_w, atlas_h),
        "",
        "export const PEOPLE_ATLAS =",
        "  'data:image/png;base64,%s';" % payload,
        "",
        "export const PEOPLE_KINDS: Readonly<Record<string, FaunaKind>> = {",
    ]
    for pid in sorted(kinds):
        kind = kinds[pid]
        quoted = "'" + pid + "'"
        tail = ("    anchorX: %d, anchorY: %d, animated: %s,"
                % (kind["anchorX"], kind["anchorY"],
                   "true" if kind["animated"] else "false"))
        lines.extend([
            "  %s: {" % quoted,
            "    id: %s, atlasX: %d, atlasY: %d,"
            % (quoted, kind["atlasX"], kind["atlasY"]),
            "    frameWidth: %d, frameHeight: %d, frames: %d,"
            % (kind["frameWidth"], kind["frameHeight"], kind["frames"]),
            tail,
        ])
        if kind["frameMs"] is not None:
            lines.append("    frameMs: %d," % kind["frameMs"])
        lines.append("  },")
    lines.extend([
        "};",
        "",
        "/** Every animated figure, in the generator's own order. */",
        "export const PEOPLE_ANIMATED: readonly FaunaPlacement[] = [",
    ])
    for pid, px, py, phase, _anim in animated:
        lines.append(
            "  { kind: '%s', x: %d, y: %d, phase: %s },"
            % (pid, px, py, ("%.4f" % phase).rstrip("0").rstrip(".") or "0"))
    lines.extend(["];", ""])
    return lines, animated, animated_kinds


def _grid(width, height):
    return (-(-width // CHUNK), -(-height // CHUNK))


def bake(source=SOURCE, out_dir=OUT, quiet=False):
    _assert_source_tables()
    with open(source, "rb") as handle:
        source_sha = hashlib.sha256(handle.read()).hexdigest()
    src_w, src_h, src_rows = read_png(source)
    if (src_w, src_h) != (BOARD["W"], BOARD["H"]):
        raise ValueError(
            "%s is %dx%d but board 01 is %dx%d: the anchors and georef would "
            "be wrong" % (source, src_w, src_h, BOARD["W"], BOARD["H"]))
    os.makedirs(out_dir, exist_ok=True)

    lod_entries, budget = [], {}
    for name, scale in LODS:
        rows = downsample(src_rows, scale)
        height, width = len(rows), len(rows[0]) // 3
        cols, nrows = _grid(width, height)
        palette = median_cut(colour_histogram(rows), PALETTE_SIZE)
        idx_rows, lookup = quantise(rows, palette)
        stats = quantisation_stats(colour_histogram(rows), palette, lookup)

        lod_dir = os.path.join(out_dir, name)
        os.makedirs(lod_dir, exist_ok=True)
        chunks, png_total, p8_total = [], 0, 0
        for cy in range(nrows):
            for cx in range(cols):
                x, y = cx * CHUNK, cy * CHUNK
                cw, chh = min(CHUNK, width - x), min(CHUNK, height - y)
                sub = [bytes(row[x * 3:(x + cw) * 3]) for row in rows[y:y + chh]]
                png = encode_png(cw, chh, sub)
                rel = "%s/%d_%d.png" % (name, cx, cy)
                write_file(os.path.join(out_dir, rel), png)

                sub_idx = [bytes(row[x:x + cw]) for row in idx_rows[y:y + chh]]
                png8 = encode_png(cw, chh, sub_idx, palette=palette)
                rel8 = "%s/%d_%d-p8.png" % (name, cx, cy)
                write_file(os.path.join(out_dir, rel8), png8)

                png_total += len(png)
                p8_total += len(png8)
                chunks.append({
                    "cx": cx, "cy": cy,
                    "x": x, "y": y, "w": cw, "h": chh,
                    "path": rel,
                    "bytes": len(png),
                    "sha256": hashlib.sha256(png).hexdigest(),
                    "p8": {
                        "path": rel8,
                        "bytes": len(png8),
                        "sha256": hashlib.sha256(png8).hexdigest(),
                    },
                })
        lod_entries.append({
            "name": name,
            "scale": scale,
            "width": width,
            "height": height,
            "grid": {"cols": cols, "rows": nrows, "chunk_size": CHUNK,
                     "chunks": len(chunks)},
            "palette": ["#%02x%02x%02x" % tuple(p) for p in palette],
            "quantisation": stats,
            "chunks": chunks,
        })
        budget[name] = {
            "png_bytes": png_total,
            "png8_bytes": p8_total,
            "chunks": len(chunks),
        }
        if not quiet:
            print("%s %dx%d  grid %dx%d  %d chunks  png %d B  p8 %d B"
                  % (name, width, height, cols, nrows, len(chunks),
                     png_total, p8_total))

    manifest = {
        "format": "pxm-world-package/1",
        "generator": "design/zicatela-world/.build/bake.py",
        "source": {
            "path": os.path.relpath(source, HERE).replace(os.sep, "/"),
            "width": src_w,
            "height": src_h,
            "sha256": source_sha,
            "provenance": ("board 01 (01-corredor-costero.html) rendered at "
                           "native resolution by verify/dump2.js + "
                           "verify/raster2.py"),
        },
        "world": {
            "width": src_w,
            "height": src_h,
            "chunk_size": CHUNK,
            "tile_size": TILE,
            "origin": "top-left of the drawn world, continuous pixel coordinates",
        },
        "lod": lod_entries,
        "anchors": {
            "frame": "LOD-0 world pixels (dividing by 2**N gives LOD N pixels)",
            "source": ("The owner's eleven lat/lon -> georef.pixel_from_latlon "
                       "(the manifest affine) -> (x, y); s_m/d_m and shore are "
                       "the board's exact inverse of GEO.at(s, d). The recorded "
                       "lat/lon is the single source of truth, and no art "
                       "offset is applied. Corridor anchors also report the "
                       "chain-vs-affine residual; the bay is drawn on the "
                       "corridor projection, so its residual is zero by "
                       "construction."),
            "points": anchors(),
        },
        "georef": georef(),
        "budget": {
            "per_lod": budget,
            "total": {
                "png_bytes": sum(v["png_bytes"] for v in budget.values()),
                "png8_bytes": sum(v["png8_bytes"] for v in budget.values()),
                "chunks": sum(v["chunks"] for v in budget.values()),
            },
        },
        "notes": [
            ("The world grew west to the Bay of Puerto Escondido (4608x2048). "
             "Zicatela is the corridor art at its old coordinates shifted 1008 "
             "px east; the bay is new western ground painted in the same frame."),
            ("anchors.points holds the owner's definitive eleven places, each "
             "projected from its recorded lat/lon. Every one sits at least "
             "140 px inside the world rect."),
            "Chunk paths are relative to the package root (.build/world/).",
            ("Chunk lod<N>/<cx>_<cy>.png covers world pixels "
             "[cx*512, cx*512+w) x [cy*512, cy*512+h) at that LOD; edge "
             "chunks are clipped, never padded, so the last row/column can be "
             "smaller than 512. The list is row-major (cy outer, cx inner) "
             "and complete: the app never has to discover a chunk."),
            ("lod0/lod1/lod2 are exact 2^k integer box averages of lod0 "
             "(rounded), so a stitched LOD equals a direct downsample of the "
             "source pixel for pixel."),
            ("<chunk>-p8.png is the same pixels through a 32-entry palette "
             "that every chunk of that LOD shares; it is lossy, see "
             "lod[].quantisation for the per-LOD error."),
            ("Render with nearest-neighbour: the art is an integer pixel grid "
             "and bilinear filtering destroys the dither."),
            ("Pick the LOD from the display scale: lod0 at 1:1, lod1 at 1/2, "
             "lod2 at 1/4 and coarser; stream only the chunks under the "
             "viewport plus one ring."),
            ("anchors.points[].x/y are georef.pixel_from_latlon of the recorded "
             "lat/lon, not an art offset: projecting an anchor back through "
             "georef.latlon_from_pixel returns its surveyed coordinate, and "
             "inverse_roundtrip_m is that residual. drawn_coast_residual_m is "
             "how far the affine projection sits from where the drawn coast "
             "places the same coordinate: the art's own georef error there, "
             "never a nudge."),
            ("anchors.points[].shore is the drawn waterline (d = 0) at the "
             "anchor's along-shore position: the app stands the 2D explorer "
             "there, and the hero follows the camera like the markers do."),
            ("Retired board-01 art offsets: rock -22 m cross-shore, club +58 m "
             "along-shore with a d = 118 m override, Arco -200 m offshore. The "
             "Arco is a sea stack ~90 m off Punta Zicatela and is genuinely in "
             "the water; see anchors.points[].note."),
        ],
    }
    manifest["budget"]["total"]["all_bytes"] = (
        manifest["budget"]["total"]["png_bytes"]
        + manifest["budget"]["total"]["png8_bytes"])
    body = json.dumps(manifest, indent=2, ensure_ascii=False).encode("utf-8")
    write_file(os.path.join(out_dir, "manifest.json"), body)
    (app_fauna, fauna_count, fauna_kinds,
     people_count, people_kinds) = _app_sprite_table()
    write_file(APP_FAUNA, app_fauna.encode("utf-8"))
    if not quiet:
        print("app fauna: %d animals in %d kinds, each with a wander plan -> %s"
              % (fauna_count, fauna_kinds, os.path.relpath(APP_FAUNA, HERE)))
        print("app people: %d animated figures in %d kinds -> %s"
              % (people_count, people_kinds, os.path.relpath(APP_FAUNA, HERE)))
        print("manifest.json %d B" % len(body))
        points = manifest["anchors"]["points"]
        margins = [p["x"] for p in points] + [p["y"] for p in points]
        print("anchors %d  (LOD-0 px; x %.1f..%.1f, y %.1f..%.1f)"
              % (len(points), min(p["x"] for p in points),
                 max(p["x"] for p in points), min(p["y"] for p in points),
                 max(p["y"] for p in points)))
        for p in points:
            print("  %-24s x=%7.2f y=%7.2f  s=%9.2f d=%7.2f  %s"
                  % (p["id"], p["x"], p["y"], p["s_m"], p["d_m"], p["zone"]))
    return manifest


# ===================================================================== verify


def _expected_files(manifest):
    names = {"manifest.json"}
    for lod in manifest["lod"]:
        for ch in lod["chunks"]:
            names.add(ch["path"])
            names.add(ch["p8"]["path"])
    return names


def verify(out_dir=OUT, source=SOURCE, stitch_dir=None):
    """Re-derive the package and check every claim the manifest makes."""
    _assert_source_tables()
    with open(os.path.join(out_dir, "manifest.json"), "r",
              encoding="utf-8") as handle:
        manifest = json.load(handle)
    src_w, src_h, src_rows = read_png(source)
    failures = []

    def check(ok, message):
        if not ok:
            failures.append(message)

    check(manifest["world"]["width"] == src_w
          and manifest["world"]["height"] == src_h,
          "world size %r != source %dx%d" % (manifest["world"], src_w, src_h))

    # Every owner anchor inside the world with the documented margin, and every
    # anchor on the affine the manifest publishes.
    margin = 140
    points = manifest.get("anchors", {}).get("points", [])
    fit_x, fit_y, _inv = _georef_fit()
    check(len(points) == len(OWNER_LOCATIONS),
          "anchors: %d listed, expected the owner's %d"
          % (len(points), len(OWNER_LOCATIONS)))
    for point in points:
        check(margin <= point["x"] <= src_w - margin,
              "%s: x=%.2f is not %d px inside the world" % (point["id"], point["x"], margin))
        check(margin <= point["y"] <= src_h - margin,
              "%s: y=%.2f is not %d px inside the world" % (point["id"], point["y"], margin))
        px, py = _pixel_from_latlon(fit_x, fit_y, point["lat"], point["lon"])
        check(abs(px - point["x"]) <= 2e-3 and abs(py - point["y"]) <= 2e-3,
              "%s: anchor is not the georef projection of its lat/lon" % point["id"])
        c = coast()
        s, d = c.inverse(point["x"], point["y"])
        sx, sy = c.at(s, 0.0)
        check(abs(s - point["s_m"]) <= 2e-3 and abs(d - point["d_m"]) <= 2e-3,
              "%s: s_m/d_m are not the board's inverse" % point["id"])
        check(abs(sx - point["shore"]["x"]) <= 2e-3
              and abs(sy - point["shore"]["y"]) <= 2e-3,
              "%s: shore is not at(s, 0)" % point["id"])
    print("anchors %d  on the affine, each %d px inside the world, shore at d = 0"
          % (len(points), margin))

    for index, lod in enumerate(manifest["lod"]):
        name = lod["name"]
        scale = lod["scale"]
        width, height = lod["width"], lod["height"]
        check(name == "lod%d" % index, "%s: unexpected name for index %d" % (name, index))
        check(scale == 2 ** index, "%s: scale %r != %d" % (name, scale, 2 ** index))
        check((width, height) == (src_w // scale, src_h // scale),
              "%s: %dx%d is not 1/%d of the source" % (name, width, height, scale))

        cols, rows_n = _grid(width, height)
        grid = lod["grid"]
        check(grid["cols"] == cols and grid["rows"] == rows_n,
              "%s: grid %dx%d != computed %dx%d"
              % (name, grid["cols"], grid["rows"], cols, rows_n))
        check(grid["chunk_size"] == CHUNK and grid["chunks"] == cols * rows_n,
              "%s: grid metadata disagrees with the chunk list" % name)
        check(len(lod["chunks"]) == cols * rows_n,
              "%s: %d chunks listed, expected %d"
              % (name, len(lod["chunks"]), cols * rows_n))

        base = downsample(src_rows, scale)
        covered = [0] * (width * height)
        stitched = [bytearray(width * 3) for _ in range(height)]
        seen = set()
        png_total = p8_total = 0
        for ch in lod["chunks"]:
            cx, cy = ch["cx"], ch["cy"]
            check((cx, cy) not in seen, "%s: duplicate chunk %d_%d" % (name, cx, cy))
            seen.add((cx, cy))
            x, y = cx * CHUNK, cy * CHUNK
            cw, chh = min(CHUNK, width - x), min(CHUNK, height - y)
            check((ch["x"], ch["y"], ch["w"], ch["h"]) == (x, y, cw, chh),
                  "%s/%d_%d: geometry %r != %r"
                  % (name, cx, cy, (ch["x"], ch["y"], ch["w"], ch["h"]),
                     (x, y, cw, chh)))
            check(cw <= CHUNK and chh <= CHUNK,
                  "%s/%d_%d: %dx%d exceeds %d px" % (name, cx, cy, cw, chh, CHUNK))
            check(ch["path"] == "%s/%d_%d.png" % (name, cx, cy),
                  "%s/%d_%d: bad path %r" % (name, cx, cy, ch["path"]))
            check(ch["p8"]["path"] == "%s/%d_%d-p8.png" % (name, cx, cy),
                  "%s/%d_%d: bad p8 path %r" % (name, cx, cy, ch["p8"]["path"]))

            for key in ("path", "p8"):
                entry = ch if key == "path" else ch["p8"]
                rel = entry["path"]
                full = os.path.join(out_dir, rel)
                check(os.path.isfile(full), "%s: missing" % rel)
                if not os.path.isfile(full):
                    continue
                with open(full, "rb") as handle:
                    blob = handle.read()
                check(len(blob) == entry["bytes"],
                      "%s: %d bytes on disk, manifest says %d"
                      % (rel, len(blob), entry["bytes"]))
                check(hashlib.sha256(blob).hexdigest() == entry["sha256"],
                      "%s: sha256 mismatch" % rel)
            png_total += ch["bytes"]
            p8_total += ch["p8"]["bytes"]

            if not os.path.isfile(os.path.join(out_dir, ch["path"])):
                continue
            got_w, got_h, got_rows = read_png(os.path.join(out_dir, ch["path"]))
            check((got_w, got_h) == (cw, chh),
                  "%s: decodes %dx%d, expected %dx%d"
                  % (ch["path"], got_w, got_h, cw, chh))
            for j, row in enumerate(got_rows):
                target = base[y + j][x * 3:(x + cw) * 3]
                if bytes(row) != bytes(target):
                    failures.append("%s: pixel row %d differs from the direct "
                                    "downsample" % (ch["path"], j))
                    break
                stitched[y + j][x * 3:(x + cw) * 3] = row
            for j in range(chh):
                start = (y + j) * width + x
                for k in range(cw):
                    covered[start + k] += 1

        check(all(v == 1 for v in covered),
              "%s: chunk union does not cover every pixel exactly once" % name)
        check(seen == {(cx, cy) for cy in range(rows_n) for cx in range(cols)},
              "%s: chunk addresses are not exactly the full %dx%d grid"
              % (name, cols, rows_n))
        diff = 0
        for a, b in zip(stitched, base):
            if a != b:
                diff = max(diff, max(abs(p - q) for p, q in zip(a, b)))
        check(diff == 0, "%s: stitched image differs from the downsample "
                         "(max %d)" % (name, diff))

        palette = [tuple(int(v[i:i + 2], 16) for i in (1, 3, 5))
                   for v in lod["palette"]]
        check(len(palette) <= PALETTE_SIZE and len(palette) > 0,
              "%s: bad palette size %d" % (name, len(palette)))
        idx_base, _lookup = quantise(base, palette)
        for ch in lod["chunks"]:
            rel = ch["p8"]["path"]
            if not os.path.isfile(os.path.join(out_dir, rel)):
                continue
            got_w, got_h, got_rows, got_pal = read_png_indexed(
                os.path.join(out_dir, rel))
            check((got_w, got_h) == (ch["w"], ch["h"]),
                  "%s: decodes %dx%d, expected %dx%d"
                  % (rel, got_w, got_h, ch["w"], ch["h"]))
            check(got_pal == palette, "%s: palette differs from the manifest" % rel)
            x, y = ch["x"], ch["y"]
            for j, row in enumerate(got_rows):
                want = idx_base[y + j][x:x + ch["w"]]
                if bytes(row) != bytes(want):
                    failures.append("%s: index row %d differs from the "
                                    "quantised downsample" % (rel, j))
                    break

        budget = manifest["budget"]["per_lod"][name]
        check(budget["png_bytes"] == png_total,
              "%s: budget png_bytes %d != %d" % (name, budget["png_bytes"], png_total))
        check(budget["png8_bytes"] == p8_total,
              "%s: budget png8_bytes %d != %d" % (name, budget["png8_bytes"], p8_total))
        check(budget["chunks"] == len(lod["chunks"]),
              "%s: budget chunk count mismatch" % name)
        print("%-5s %4dx%-4d grid %dx%d  chunks %-3d png %8d B  p8 %8d B  "
              "coverage ok  stitch maxdiff %d"
              % (name, width, height, cols, rows_n, len(lod["chunks"]),
                 png_total, p8_total, diff))

        if stitch_dir:
            os.makedirs(stitch_dir, exist_ok=True)
            blob = encode_png(width, height, stitched, adaptive=False)
            write_file(os.path.join(stitch_dir, "stitched-%s.png" % name), blob)
            print("%s stitched -> %s" % (name, os.path.join(stitch_dir,
                                                            "stitched-%s.png" % name)))

    totals = manifest["budget"]["total"]
    check(totals["png_bytes"] == sum(v["png_bytes"]
                                     for v in manifest["budget"]["per_lod"].values()),
          "grand total png_bytes is wrong")
    check(totals["png8_bytes"] == sum(v["png8_bytes"]
                                      for v in manifest["budget"]["per_lod"].values()),
          "grand total png8_bytes is wrong")
    check(totals["all_bytes"] == totals["png_bytes"] + totals["png8_bytes"],
          "all_bytes is not png + p8")

    try:
        (app_fauna, fauna_count, fauna_kinds,
         people_count, people_kinds) = _app_sprite_table()
        with open(APP_FAUNA, "r", encoding="utf-8") as handle:
            committed = handle.read()
        check(committed == app_fauna,
              "src/world/fauna.ts is stale: rerun bake.py")
        print("app fauna  %d animals in %d kinds  table in sync"
              % (fauna_count, fauna_kinds))
        print("app people %d animated figures in %d kinds  table in sync"
              % (people_count, people_kinds))
    except (OSError, ValueError, KeyError) as exc:
        check(False, "src/world/fauna.ts cannot be checked: %s" % exc)

    expected = _expected_files(manifest)
    found = set()
    for root, _dirs, files in os.walk(out_dir):
        for name in files:
            rel = os.path.relpath(os.path.join(root, name), out_dir)
            found.add(rel.replace(os.sep, "/"))
    for extra in sorted(found - expected):
        failures.append("%s: file is not in the manifest" % extra)
    for missing in sorted(expected - found):
        failures.append("%s: listed in the manifest but missing" % missing)

    if failures:
        print("\n%d problem(s):" % len(failures))
        for problem in failures[:40]:
            print("  - %s" % problem)
        return 1
    print("\nOK: %d chunks, grid, hashes, coverage and stitched LODs all agree"
          % totals["chunks"])
    return 0


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="Bake the Zicatela world into LOD chunks + manifest.")
    parser.add_argument("--source", default=SOURCE, help="world PNG to read")
    parser.add_argument("--out", default=OUT, help="package directory")
    parser.add_argument("--verify", action="store_true",
                        help="check the written package instead of writing it")
    parser.add_argument("--stitch-dir",
                        help="with --verify: write each LOD stitched back out")
    args = parser.parse_args(argv)
    if args.verify:
        return verify(args.out, args.source, args.stitch_dir)
    bake(args.source, args.out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
