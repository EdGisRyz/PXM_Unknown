#!/usr/bin/env python3
"""Assemble the three Zicatela artboards from the shared painter plus one tail.

Every board keeps its own HTML shell; only the single <script> block is
regenerated as::

    (function(){
    "use strict";

    <terrain atlas, base64 data URI + tile index>
    <prop kit, base64 data URI + prop index>
    <beach fauna kit, base64 data URI + fauna index + placements>
    <people kit, base64 data URI + people index + placements>
    <src/common.js>
    <src/b0N.js>
    })();

The three approved atlases (art/out/tiles.png + tiles.json,
art/out/props.png + props.json, art/out/fauna.png + fauna.json +
fauna-placements.json and art/out/people.png + people.json +
people-placements.json) are inlined into that script so each board stays one
self-contained file with no external request. The prop index keeps the atlas
rect plus the ground anchor of every prop, so the painter can sample the kit
without reading props.json at runtime. The fauna index does the same for one
frame of every animal, and the placement table says where each one stands in
the painter's (s, d) metres, so the boards need no hand-typed coordinates. The
people kit travels identically (one frame per figure plus its placement), so a
bather and a sunbather land on the same metre on every board.

With no arguments the boards are written to .build/preview/ and the repo boards
are left untouched; pass --write to update the three repo boards.
"""

import base64
import json
import re
import struct
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
ART = HERE / "art" / "out"
PRELUDE = '(function(){\n"use strict";\n\n'
POSTLUDE = "\n})();\n"

BOARDS = [
    ("01-corredor-costero.html", "b01.js"),
    ("02-diorama-abierto.html", "b02.js"),
    ("03-cartografia-viva.html", "b03.js"),
]

SCRIPT_RE = re.compile(r"<script>\n(.*?)\n</script>", re.S)


def read_atlas():
    """Return the atlas as (base64 payload, tile index, cols, rows)."""
    png = (ART / "tiles.png").read_bytes()
    index = json.loads((ART / "tiles.json").read_text(encoding="utf-8"))

    if png[:8] != b"\x89PNG\r\n\x1a\n" or png[12:16] != b"IHDR":
        raise SystemExit("art/out/tiles.png: not a PNG")
    width, height = struct.unpack(">II", png[16:24])

    tile = int(index["tileSize"])
    pad = int(index["padding"])
    if tile != 32 or pad != 1:
        raise SystemExit(f"art/out/tiles.json: expected 32 px tiles with 1 px padding")

    tiles = {}
    for entry in index["tiles"]:
        tiles[entry["id"]] = [int(entry["x"]), int(entry["y"])]
    if not tiles:
        raise SystemExit("art/out/tiles.json: no tiles")

    step = tile + pad
    cols = width // step
    rows = height // step
    for tile_id, (x, y) in tiles.items():
        if not (0 <= x and x + tile <= width and 0 <= y and y + tile <= height):
            raise SystemExit(f"art/out/tiles.json: tile {tile_id} falls outside the atlas")

    payload = base64.b64encode(png).decode("ascii")
    return payload, tiles, cols, rows


def read_props():
    """Return the prop kit as (base64 payload, {id: [x, y, w, h, ax, ay]})."""
    png = (ART / "props.png").read_bytes()
    index = json.loads((ART / "props.json").read_text(encoding="utf-8"))

    if png[:8] != b"\x89PNG\r\n\x1a\n" or png[12:16] != b"IHDR":
        raise SystemExit("art/out/props.png: not a PNG")
    width, height = struct.unpack(">II", png[16:24])
    colour = png[25]
    if colour != 6:
        raise SystemExit(f"art/out/props.png: expected an RGBA atlas, found colour type {colour}")

    cells = {}
    for entry in index["props"]:
        pid = entry["id"]
        x, y, w, h = (int(entry[k]) for k in ("x", "y", "w", "h"))
        # props.json keeps the anchor in atlas coordinates; the painter wants
        # it relative to the cell rect, which is the only form blits can use.
        ax, ay = int(entry["anchorX"]) - x, int(entry["anchorY"]) - y
        if not (0 <= x and x + w <= width and 0 <= y and y + h <= height):
            raise SystemExit(f"art/out/props.json: prop {pid} falls outside the atlas")
        if not (0 <= ax < w and 0 <= ay < h):
            raise SystemExit(f"art/out/props.json: prop {pid} anchor outside its own cell")
        cells[pid] = [x, y, w, h, ax, ay]
    if not cells:
        raise SystemExit("art/out/props.json: no props")

    payload = base64.b64encode(png).decode("ascii")
    return payload, cells


def read_fauna():
    """Return the fauna kit as (base64 payload, cells, placements, size).

    A fauna entry keeps one FRAME rect; the frames of an animation sit side by
    side from `x` on a stride of `w`. The painter gets the frame-local anchor,
    so it can address any frame without knowing the atlas layout.
    """
    png = (ART / "fauna.png").read_bytes()
    index = json.loads((ART / "fauna.json").read_text(encoding="utf-8"))
    table = json.loads((ART / "fauna-placements.json").read_text(encoding="utf-8"))

    if png[:8] != b"\x89PNG\r\n\x1a\n" or png[12:16] != b"IHDR":
        raise SystemExit("art/out/fauna.png: not a PNG")
    width, height = struct.unpack(">II", png[16:24])
    colour = png[25]
    if colour != 6:
        raise SystemExit(f"art/out/fauna.png: expected an RGBA atlas, found colour type {colour}")

    cells = {}
    for entry in index["props"]:
        pid = entry["id"]
        x, y, w, h = (int(entry[k]) for k in ("x", "y", "w", "h"))
        frames = int(entry["frames"])
        if frames < 1:
            raise SystemExit(f"art/out/fauna.json: {pid} has no frames")
        ax, ay = int(entry["anchorX"]) - x, int(entry["anchorY"]) - y
        if not (0 <= x and x + w * frames <= width and 0 <= y and y + h <= height):
            raise SystemExit(f"art/out/fauna.json: {pid} falls outside the atlas")
        if not (0 <= ax < w and 0 <= ay < h):
            raise SystemExit(f"art/out/fauna.json: {pid} anchor outside its own frame")
        cells[pid] = [x, y, w, h, ax, ay, frames]
    if not cells:
        raise SystemExit("art/out/fauna.json: no fauna")

    placements = []
    for entry in table["placements"]:
        pid = entry["id"]
        if pid not in cells:
            raise SystemExit(f"art/out/fauna-placements.json: unknown fauna {pid}")
        placements.append([pid, float(entry["s"]), float(entry["d"]),
                           int(entry["frame"]), float(entry["phase"]),
                           bool(entry["animated"]),
                           str(entry.get("place", ""))])
    if not placements:
        raise SystemExit("art/out/fauna-placements.json: no placements")

    payload = base64.b64encode(png).decode("ascii")
    return payload, cells, placements, (width, height)


def read_people():
    """Return the people kit as (base64 payload, cells, placements, size).

    The people kit follows the fauna contract exactly: one frame rect per id,
    the frames side by side from `x` on a stride of `w`, and a placement table
    in the painter's (s, d) metres.
    """
    png = (ART / "people.png").read_bytes()
    index = json.loads((ART / "people.json").read_text(encoding="utf-8"))
    table = json.loads((ART / "people-placements.json").read_text(encoding="utf-8"))

    if png[:8] != b"\x89PNG\r\n\x1a\n" or png[12:16] != b"IHDR":
        raise SystemExit("art/out/people.png: not a PNG")
    width, height = struct.unpack(">II", png[16:24])
    colour = png[25]
    if colour != 6:
        raise SystemExit(f"art/out/people.png: expected an RGBA atlas, found colour type {colour}")

    cells = {}
    for entry in index["props"]:
        pid = entry["id"]
        x, y, w, h = (int(entry[k]) for k in ("x", "y", "w", "h"))
        frames = int(entry["frames"])
        if frames < 1:
            raise SystemExit(f"art/out/people.json: {pid} has no frames")
        ax, ay = int(entry["anchorX"]) - x, int(entry["anchorY"]) - y
        if not (0 <= x and x + w * frames <= width and 0 <= y and y + h <= height):
            raise SystemExit(f"art/out/people.json: {pid} falls outside the atlas")
        if not (0 <= ax < w and 0 <= ay < h):
            raise SystemExit(f"art/out/people.json: {pid} anchor outside its own frame")
        cells[pid] = [x, y, w, h, ax, ay, frames]
    if not cells:
        raise SystemExit("art/out/people.json: no figures")

    placements = []
    for entry in table["placements"]:
        pid = entry["id"]
        if pid not in cells:
            raise SystemExit(f"art/out/people-placements.json: unknown figure {pid}")
        placements.append([pid, float(entry["s"]), float(entry["d"]),
                           int(entry["frame"]), float(entry["phase"]),
                           bool(entry["animated"]),
                           str(entry.get("place", ""))])
    if not placements:
        raise SystemExit("art/out/people-placements.json: no placements")

    payload = base64.b64encode(png).decode("ascii")
    return payload, cells, placements, (width, height)


def atlas_module(payload, tiles, cols, rows):
    index = json.dumps(tiles, sort_keys=True, separators=(",", ":"))
    return (
        "/* ---- approved terrain atlas, inlined by .build/build.py ----\n"
        f"   art/out/tiles.png · {cols}x{rows} tiles of 32 px, base64 PNG ---- */\n"
        f'var ATLAS_URI="data:image/png;base64,{payload}";\n'
        f"var ATLAS_INDEX={index};\n"
    )


def props_module(payload, cells, width, height):
    index = json.dumps(cells, sort_keys=True, separators=(",", ":"))
    return (
        "/* ---- approved coastal prop kit, inlined by .build/build.py ----\n"
        f"   art/out/props.png · {len(cells)} cut-outs on {width}x{height} px, base64 PNG ---- */\n"
        f'var PROPS_URI="data:image/png;base64,{payload}";\n'
        f"var PROPS_INDEX={index};\n"
    )


def fauna_module(payload, cells, width, height, placements):
    index = json.dumps(cells, sort_keys=True, separators=(",", ":"))
    table = json.dumps(placements, separators=(",", ":"))
    return (
        "/* ---- approved beach fauna kit, inlined by .build/build.py ----\n"
        f"   art/out/fauna.png · {len(cells)} animals on {width}x{height} px, base64 PNG\n"
        "   FAUNA_INDEX: id -> [x, y, w, h, anchorX, anchorY, frames] (one frame;\n"
        "   frame i sits at x + i*w). FAUNA_PLACEMENTS: [id, s, d, frame, phase,\n"
        "   animated, place] in the painter's metres; `place`, when set, names\n"
        "   a bay anchor and makes `s` an offset from it. ---- */\n"
        f'var FAUNA_URI="data:image/png;base64,{payload}";\n'
        f"var FAUNA_INDEX={index};\n"
        f"var FAUNA_PLACEMENTS={table};\n"
    )


def people_module(payload, cells, width, height, placements):
    index = json.dumps(cells, sort_keys=True, separators=(",", ":"))
    table = json.dumps(placements, separators=(",", ":"))
    return (
        "/* ---- approved people kit, inlined by .build/build.py ----\n"
        f"   art/out/people.png · {len(cells)} figures and objects on {width}x{height} px, base64 PNG\n"
        "   PEOPLE_INDEX: id -> [x, y, w, h, anchorX, anchorY, frames] (one frame;\n"
        "   frame i sits at x + i*w). PEOPLE_PLACEMENTS: [id, s, d, frame, phase,\n"
        "   animated, place] in the painter's metres; `place`, when set, names\n"
        "   a bay anchor (GEO.bay) and makes `s` an offset from it. ---- */\n"
        f'var PEOPLE_URI="data:image/png;base64,{payload}";\n'
        f"var PEOPLE_INDEX={index};\n"
        f"var PEOPLE_PLACEMENTS={table};\n"
    )


def assemble(board, tail_name, atlas, props, fauna, people):
    html = (ROOT / board).read_text(encoding="utf-8")
    blocks = SCRIPT_RE.findall(html)
    if len(blocks) != 1:
        raise SystemExit(f"{board}: expected exactly one <script> block, found {len(blocks)}")
    common = (HERE / "src" / "common.js").read_text(encoding="utf-8")
    tail = (HERE / "src" / tail_name).read_text(encoding="utf-8")
    script = PRELUDE + atlas + props + fauna + people + common + "\n" + tail + POSTLUDE
    new_html, count = SCRIPT_RE.subn(
        lambda m: "<script>\n" + script + "</script>", html, count=1
    )
    if count != 1:
        raise SystemExit(f"{board}: could not replace the script block")
    return new_html


def main(argv):
    write = argv[1:] == ["--write"]
    if argv[1:] and not write:
        raise SystemExit("usage: build.py [--write]")

    payload, tiles, cols, rows = read_atlas()
    atlas = atlas_module(payload, tiles, cols, rows)

    prop_png = (ART / "props.png").read_bytes()
    prop_w, prop_h = struct.unpack(">II", prop_png[16:24])
    prop_payload, cells = read_props()
    props = props_module(prop_payload, cells, prop_w, prop_h)

    fauna_png = (ART / "fauna.png").read_bytes()
    fauna_payload, fauna_cells, placements, (fauna_w, fauna_h) = read_fauna()
    fauna = fauna_module(fauna_payload, fauna_cells, fauna_w, fauna_h, placements)

    people_png = (ART / "people.png").read_bytes()
    people_payload, people_cells, people_places, (people_w, people_h) = read_people()
    people = people_module(people_payload, people_cells, people_w, people_h, people_places)

    out_dir = ROOT if write else HERE / "preview"
    out_dir.mkdir(parents=True, exist_ok=True)

    for board, tail_name in BOARDS:
        new_html = assemble(board, tail_name, atlas, props, fauna, people)
        target = out_dir / board
        target.write_text(new_html, encoding="utf-8")
        where = target.relative_to(ROOT.parent)
        print(f"{'wrote' if write else 'previewed'} {where}")

    animated = sum(1 for p in placements if p[5])
    people_animated = sum(1 for p in people_places if p[5])
    print(
        f"inlined atlases: tiles {len(payload)} B base64, "
        f"props {len(prop_payload)} B base64 for {len(cells)} cut-outs "
        f"({len(prop_png)} B PNG), "
        f"fauna {len(fauna_payload)} B base64 for {len(fauna_cells)} animals "
        f"({len(fauna_png)} B PNG) and {len(placements)} placements "
        f"({animated} animated), "
        f"people {len(people_payload)} B base64 for {len(people_cells)} figures "
        f"({len(people_png)} B PNG) and {len(people_places)} placements "
        f"({people_animated} animated)"
    )
    if not write:
        print("no board touched; rerun with --write to update design/zicatela-world/")


if __name__ == "__main__":
    main(sys.argv)
