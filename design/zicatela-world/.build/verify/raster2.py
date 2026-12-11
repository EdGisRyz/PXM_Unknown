#!/usr/bin/env python3
"""Rasterize the operation list produced by dump2.js into a PNG.

    python3 raster2.py ops.json out.png

Standard library only (zlib, struct). Same contract and same rendering rules as
raster.py, plus the two things the frozen original cannot do: it decodes every
inline atlas the board ships and each blit op picks its atlas by index ("a"),
and an RGBA source pixel is alpha-blended instead of copied. Opaque (bpp 3)
blits keep the byte-slice fast path and never touch the blend maths.

Every fill is alpha-blended onto an opaque canvas; polygons are filled with the
even-odd rule by scanline. Operations that carry a "clip" polygon set are
masked to it. When the operation list carries a "crop" region, only that region
is allocated and rendered, so an inspection crop is fast.
"""

import base64
import json
import math
import struct
import sys
import zlib

NAMED = {
    "black": (0, 0, 0, 255),
    "white": (255, 255, 255, 255),
    "transparent": (0, 0, 0, 0),
}


def parse_color(value):
    """Return (r, g, b, a) with a in 0..255, or None when unparseable."""
    if not isinstance(value, str):
        return None
    text = value.strip().lower()
    if text in NAMED:
        return NAMED[text]
    if text.startswith("#"):
        body = text[1:]
        if len(body) == 3:
            return (int(body[0] * 2, 16), int(body[1] * 2, 16), int(body[2] * 2, 16), 255)
        if len(body) == 6:
            return (int(body[0:2], 16), int(body[2:4], 16), int(body[4:6], 16), 255)
        if len(body) == 8:
            return (int(body[0:2], 16), int(body[2:4], 16), int(body[4:6], 16), int(body[6:8], 16))
        return None
    if text.startswith("rgb"):
        start = text.find("(")
        end = text.rfind(")")
        if start < 0 or end < 0:
            return None
        parts = [p.strip() for p in text[start + 1:end].replace("/", ",").split(",") if p.strip()]
        if len(parts) < 3:
            return None
        rgb = []
        for part in parts[:3]:
            try:
                if part.endswith("%"):
                    rgb.append(max(0, min(255, round(float(part[:-1]) * 2.55))))
                else:
                    rgb.append(max(0, min(255, round(float(part)))))
            except ValueError:
                return None
        alpha = 255
        if len(parts) >= 4:
            part = parts[3]
            try:
                if part.endswith("%"):
                    alpha = max(0, min(255, round(float(part[:-1]) * 2.55)))
                else:
                    a = float(part)
                    alpha = max(0, min(255, round(a * 255 if a <= 1 else a)))
            except ValueError:
                alpha = 255
        return (rgb[0], rgb[1], rgb[2], alpha)
    return None


class Atlas:
    """One inline atlas: 32 px terrain tiles (RGB) or the RGBA prop kit."""

    def __init__(self, width, height, bpp, data):
        self.w = width
        self.h = height
        self.bpp = bpp
        self.data = data
        self._rows = {}

    def row(self, y):
        """Decoded source row, cached: a 32 px tile is sampled once per cell."""
        cached = self._rows.get(y)
        if cached is None:
            base = y * self.w * self.bpp
            cached = self.data[base:base + self.w * self.bpp]
            self._rows[y] = cached
        return cached


def decode_png(buf):
    if buf[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("not a PNG")
    pos = 8
    ihdr = None
    idat = []
    while pos + 8 <= len(buf):
        length = struct.unpack(">I", buf[pos:pos + 4])[0]
        tag = buf[pos + 4:pos + 8]
        body = buf[pos + 8:pos + 8 + length]
        if tag == b"IHDR":
            ihdr = body
        elif tag == b"IDAT":
            idat.append(body)
        pos += 12 + length
    if ihdr is None:
        raise ValueError("PNG has no IHDR")
    width, height = struct.unpack(">II", ihdr[0:8])
    depth, color, interlace = ihdr[8], ihdr[9], ihdr[12]
    if depth != 8 or interlace != 0 or color not in (2, 6):
        raise ValueError(f"unsupported PNG (depth {depth}, colour {color}, interlace {interlace})")
    bpp = 4 if color == 6 else 3
    stride = width * bpp
    raw = zlib.decompress(b"".join(idat))
    if len(raw) != height * (stride + 1):
        raise ValueError("PNG data size mismatch")
    out = bytearray(height * stride)
    prev = bytearray(stride)
    for y in range(height):
        base = y * (stride + 1)
        filt = raw[base]
        cur = bytearray(raw[base + 1:base + 1 + stride])
        if filt == 1:
            for x in range(bpp, stride):
                cur[x] = (cur[x] + cur[x - bpp]) & 255
        elif filt == 2:
            for x in range(stride):
                cur[x] = (cur[x] + prev[x]) & 255
        elif filt == 3:
            for x in range(stride):
                a = cur[x - bpp] if x >= bpp else 0
                cur[x] = (cur[x] + ((a + prev[x]) >> 1)) & 255
        elif filt == 4:
            for x in range(stride):
                a = cur[x - bpp] if x >= bpp else 0
                b = prev[x]
                c = prev[x - bpp] if x >= bpp else 0
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                cur[x] = (cur[x] + pr) & 255
        out[y * stride:(y + 1) * stride] = cur
        prev = cur
    return Atlas(width, height, bpp, bytes(out))


def pair_crossings(xs):
    xs.sort()
    return [(xs[i], xs[i + 1]) for i in range(0, len(xs) - 1, 2)]


def merge_intervals(intervals):
    if not intervals:
        return []
    intervals.sort()
    merged = [list(intervals[0])]
    for a, b in intervals[1:]:
        if a <= merged[-1][1]:
            if b > merged[-1][1]:
                merged[-1][1] = b
        else:
            merged.append([a, b])
    return [(a, b) for a, b in merged]


class Canvas:
    def __init__(self, width, height, ox=0, oy=0):
        self.w = width
        self.h = height
        self.ox = ox
        self.oy = oy
        self.rows = [bytearray(width * 3) for _ in range(height)]

    # ---- clipping ----
    @staticmethod
    def _edges(poly):
        edges = []
        n = len(poly)
        for i in range(n):
            ax, ay = poly[i]
            bx, by = poly[(i + 1) % n]
            if ay != by:
                edges.append((ax, ay, bx, by))
        return edges

    @staticmethod
    def _crossings(edges, yc):
        xs = []
        for ax, ay, bx, by in edges:
            if (ay <= yc < by) or (by <= yc < ay):
                xs.append(ax + (yc - ay) * (bx - ax) / (by - ay))
        return xs

    def clip_intervals(self, yc, clip):
        """Intervals of row yc inside a clip set, cached per clip and row:
        one band is reused by every tile it covers."""
        polys = clip.get("p") or []
        if not polys:
            return None
        cache = clip.get("_rows")
        if cache is None:
            cache = {}
            clip["_rows"] = cache
            clip["_edges"] = [self._edges(p) for p in polys]
        key = int(yc)
        if key in cache:
            return cache[key]
        edges = clip["_edges"]
        if clip.get("e"):
            xs = []
            for edge_set in edges:
                xs.extend(self._crossings(edge_set, yc))
            out = pair_crossings(xs)
        else:
            out = []
            for edge_set in edges:
                out.extend(pair_crossings(self._crossings(edge_set, yc)))
            out = merge_intervals(out)
        cache[key] = out
        return out

    # ---- painting ----
    def span(self, y, x0, x1, color, clip=None):
        """Blend color over pixels [x0, x1) of canvas row y (canvas coords)."""
        if y < self.oy or y >= self.oy + self.h:
            return
        x0 = max(x0, self.ox, 0)
        x1 = min(x1, self.ox + self.w)
        row = self.rows[y - self.oy]
        if clip is not None:
            pieces = intersect(self.clip_intervals(y + 0.5, clip), (x0, x1))
        else:
            pieces = [(x0, x1)] if x1 > x0 else []
        r, g, b, a = color
        for xa, xb in pieces:
            ja = (xa - self.ox) * 3
            jb = (xb - self.ox) * 3
            if xb <= xa:
                continue
            if a >= 255:
                row[ja:jb] = bytes((r, g, b)) * (xb - xa)
            elif a > 0:
                sa = a / 255.0
                da = 1.0 - sa
                for j in range(ja, jb, 3):
                    row[j] = int(row[j] * da + r * sa + 0.5)
                    row[j + 1] = int(row[j + 1] * da + g * sa + 0.5)
                    row[j + 2] = int(row[j + 2] * da + b * sa + 0.5)

    def fill_rect(self, x, y, w, h, color, clip=None):
        x0 = int(round(x))
        y0 = int(round(y))
        x1 = x0 + int(round(w))
        y1 = y0 + int(round(h))
        for row in range(max(self.oy, y0), min(self.oy + self.h, y1)):
            self.span(row, x0, x1, color, clip)

    def fill_polygon(self, points, color, clip=None):
        if len(points) < 3:
            return
        ys = [p[1] for p in points]
        y0 = max(self.oy, int(min(ys)))
        y1 = min(self.oy + self.h - 1, int(max(ys) + 0.999))
        edges = self._edges(points)
        for y in range(y0, y1 + 1):
            xs = self._crossings(edges, y + 0.5)
            if len(xs) < 2:
                continue
            for xa, xb in pair_crossings(xs):
                xa = int(round(xa))
                xb = int(round(xb))
                if xb <= xa:
                    xb = xa + 1
                self.span(y, xa, xb, color, clip)

    def blit(self, atlas, sx, sy, sw, sh, dx, dy, dw, dh, clip=None):
        """Copy a region of one atlas to the canvas, 1:1 when the sizes agree.

        bpp 3 (opaque) sources take the byte-slice fast path. bpp 4 sources are
        alpha-blended per pixel: alpha 0 leaves the destination untouched, 255
        writes it, anything between blends against it.
        """
        if sw <= 0 or sh <= 0 or dw <= 0 or dh <= 0 or atlas is None:
            return
        bpp = atlas.bpp
        aw = atlas.w
        dx, dy, dw, dh = int(dx), int(dy), dw, dh
        y0 = max(dy, self.oy, 0)
        y1 = min(int(dy + dh), self.oy + self.h)
        fast = sw == dw and sh == dh and bpp == 3
        for gy in range(y0, y1):
            ty = int(sy + (gy - dy) * sh / dh)
            if ty < 0 or ty >= atlas.h:
                continue
            src_row = atlas.row(ty)
            row = self.rows[gy - self.oy]
            x_lo, x_hi = dx, int(dx + dw)
            if clip is not None:
                pieces = intersect(self.clip_intervals(gy + 0.5, clip), (x_lo, x_hi))
            else:
                pieces = [(x_lo, x_hi)]
            for xa, xb in pieces:
                xa = max(xa, self.ox, 0)
                xb = min(xb, self.ox + self.w)
                # clamp to the source tile
                src_lo = int(sx) + (xa - dx)
                if src_lo < 0:
                    xa -= src_lo
                    src_lo = 0
                src_hi = int(sx) + (xb - dx)
                if src_hi > aw:
                    xb -= src_hi - aw
                if xb <= xa:
                    continue
                if fast:
                    ti = src_lo * 3
                    n = (xb - xa) * 3
                    row[(xa - self.ox) * 3:(xb - self.ox) * 3] = src_row[ti:ti + n]
                    continue
                if bpp == 4:
                    self._blend_span(row, src_row, xa, xb, dx, sx, sw, dw, aw)
                    continue
                for gx in range(xa, xb):
                    tx = int(sx + (gx - dx) * sw / dw)
                    if tx < 0 or tx >= aw:
                        continue
                    ti = tx * bpp
                    j = (gx - self.ox) * 3
                    row[j:j + 3] = src_row[ti:ti + 3]

    def _blend_span(self, row, src_row, xa, xb, dx, sx, sw, dw, aw):
        """Alpha-composite an RGBA source span onto an RGB canvas span."""
        j = (xa - self.ox) * 3
        one_to_one = sw == dw
        for gx in range(xa, xb):
            tx = int(sx) + (gx - dx) if one_to_one else int(sx + (gx - dx) * sw / dw)
            if tx < 0 or tx >= aw:
                j += 3
                continue
            ti = tx * 4
            alpha = src_row[ti + 3]
            if alpha == 0:
                j += 3
                continue
            if alpha == 255:
                row[j] = src_row[ti]
                row[j + 1] = src_row[ti + 1]
                row[j + 2] = src_row[ti + 2]
                j += 3
                continue
            sa = alpha / 255.0
            da = 1.0 - sa
            row[j] = int(row[j] * da + src_row[ti] * sa + 0.5)
            row[j + 1] = int(row[j + 1] * da + src_row[ti + 1] * sa + 0.5)
            row[j + 2] = int(row[j + 2] * da + src_row[ti + 2] * sa + 0.5)
            j += 3


def intersect(intervals, bounds):
    if intervals is None:
        return [bounds]
    out = []
    a, b = bounds
    for xa, xb in intervals:
        lo = max(a, math.ceil(xa))
        hi = min(b, math.floor(xb))
        if hi > lo:
            out.append((int(lo), int(hi)))
    return out


def write_png(path, canvas):
    raw = bytearray()
    for row in canvas.rows:
        raw.append(0)
        raw += row

    def chunk(tag, payload):
        return (struct.pack(">I", len(payload)) + tag + payload
                + struct.pack(">I", zlib.crc32(tag + payload) & 0xFFFFFFFF))

    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", canvas.w, canvas.h, 8, 2, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(bytes(raw), 6))
    png += chunk(b"IEND", b"")
    with open(path, "wb") as handle:
        handle.write(png)


def main(argv):
    if len(argv) != 3:
        sys.stderr.write("usage: python3 raster2.py <ops.json> <out.png>\n")
        return 2
    with open(argv[1], "r", encoding="utf-8") as handle:
        data = json.load(handle)
    world = data["world"]
    crop = data.get("crop")
    if crop:
        ox, oy, cw, ch = (int(crop[k]) for k in ("x", "y", "w", "h"))
        cw = max(1, min(cw, int(world["w"]) - ox))
        ch = max(1, min(ch, int(world["h"]) - oy))
    else:
        ox = oy = 0
        cw, ch = int(world["w"]), int(world["h"])

    atlases = []
    for entry in data.get("atlases") or []:
        if not entry.get("base64"):
            atlases.append(None)
            continue
        atlases.append(decode_png(base64.b64decode(entry["base64"])))
    if not atlases:
        legacy = data.get("atlas", {})
        atlases = [decode_png(base64.b64decode(legacy["base64"]))] if legacy.get("base64") else []

    canvas = Canvas(cw, ch, ox, oy)
    clips = data.get("clips") or []
    for op in data.get("ops", []):
        clip = clips[op["k"]] if "k" in op else None
        if op.get("t") == "i":
            index = int(op.get("a", 0))
            if index < 0 or index >= len(atlases):
                sys.stderr.write("error: blit references atlas %d, but %d atlas(es) decoded\n"
                                 % (index, len(atlases)))
                return 2
            sx, sy, sw, sh = (int(v) for v in op["s"])
            dx, dy, dw, dh = op["d"]
            canvas.blit(atlases[index], sx, sy, sw, sh, dx, dy, dw, dh, clip)
            continue
        color = parse_color(op.get("c"))
        if color is None:
            continue
        if op.get("t") == "r":
            canvas.fill_rect(op["x"], op["y"], op["w"], op["h"], color, clip)
        elif op.get("t") == "p":
            points = [(p[0], p[1]) for p in op.get("p", []) if len(p) >= 2]
            canvas.fill_polygon(points, color, clip)
    write_png(argv[2], canvas)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
