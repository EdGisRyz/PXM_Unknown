#!/usr/bin/env node
"use strict";

/* Headless raster harness: runs an artboard's single <script> block against a
 * stub DOM, records the 2D-context drawing calls, and prints them as JSON.
 *
 *   node dump.js <artboard.html> [--crop x,y,w,h] > ops.json
 *
 * Recorded operations:
 *   {"t":"r","x":..,"y":..,"w":..,"h":..,"c":..}        fillRect
 *   {"t":"p","c":..,"p":[[x,y],..]}                     path fill
 *   {"t":"i","s":[sx,sy,sw,sh],"d":[dx,dy,dw,dh]}       atlas blit
 * Every operation may carry "clip": {"e":<evenodd>,"p":[[[x,y],..],..]}.
 *
 * The board inlines the terrain atlas as a base64 data URI and decodes it at
 * runtime through Image(); the stub decodes that same URI synchronously with
 * zlib, so the atlas in the JSON is exactly the one the board ships.
 *
 * --crop keeps only the operations that touch the given canvas region and
 * stores the region in the JSON; raster.py renders just that region.
 */

const fs = require("fs");
const vm = require("vm");
const zlib = require("zlib");

function fail(message, detail) {
  process.stderr.write("error: " + message + "\n");
  if (detail) process.stderr.write(String(detail).split("\n").slice(0, 8).join("\n") + "\n");
  process.exit(2);
}

/* ---------- arguments ---------- */
let file = null;
let crop = null;
const args = process.argv.slice(2);
for (let a = 0; a < args.length; a++) {
  if (args[a] === "--crop") {
    const spec = args[++a];
    if (!spec) fail("--crop needs x,y,w,h");
    const parts = spec.split(",").map(Number);
    if (parts.length !== 4 || parts.some((v) => !Number.isFinite(v)) || parts[2] <= 0 || parts[3] <= 0) {
      fail("--crop needs four numbers: x,y,w,h");
    }
    crop = { x: Math.floor(parts[0]), y: Math.floor(parts[1]), w: Math.floor(parts[2]), h: Math.floor(parts[3]) };
  } else if (args[a].startsWith("-")) {
    fail("unknown option " + args[a]);
  } else {
    file = args[a];
  }
}
if (!file) fail("usage: node dump.js <artboard.html> [--crop x,y,w,h]");

let html;
try {
  html = fs.readFileSync(file, "utf8");
} catch (e) {
  fail("cannot read " + file, e.message);
}

/* ---------- world size, straight from the artboard's own canvas tag ---------- */
const worldTag = /<canvas\b[^>]*\bid="world"[^>]*>/i.exec(html);
if (!worldTag) fail(file + ': no <canvas id="world"> found');
const wm = /\bwidth="(\d+)"/i.exec(worldTag[0]);
const hm = /\bheight="(\d+)"/i.exec(worldTag[0]);
if (!wm || !hm) fail(file + ": world canvas has no width/height attributes");
const world = { w: Number(wm[1]), h: Number(hm[1]) };

/* ---------- the script block ---------- */
const scripts = [];
const scriptRe = /<script>\n([\s\S]*?)\n<\/script>/g;
let m;
while ((m = scriptRe.exec(html)) !== null) scripts.push(m[1]);
if (scripts.length !== 1) fail(file + ": expected exactly one <script> block, found " + scripts.length);

/* ---------- crop filter ---------- */
function inCrop(x, y, w, h) {
  if (!crop) return true;
  return x < crop.x + crop.w && x + w > crop.x && y < crop.y + crop.h && y + h > crop.y;
}
function ptsInCrop(pts) {
  if (!crop) return true;
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const p of pts) {
    if (p[0] < minx) minx = p[0];
    if (p[0] > maxx) maxx = p[0];
    if (p[1] < miny) miny = p[1];
    if (p[1] > maxy) maxy = p[1];
  }
  return inCrop(minx, miny, Math.max(1, maxx - minx), Math.max(1, maxy - miny));
}

/* ---------- recorded operations ---------- */
const ops = [];
let path = [];          /* current subpaths, for clip() */
let sub = [];           /* current subpath */
let clip = null;        /* {e:boolean, p:[[[x,y]..],..]} */
const clips = [];       /* clip tables, referenced by index from each op */
const clipIds = new Map();

function clipRef(c) {
  if (!c) return undefined;
  const key = JSON.stringify(c);
  let id = clipIds.get(key);
  if (id === undefined) {
    id = clips.length;
    clips.push(c);
    clipIds.set(key, id);
  }
  return id;
}

function pushOp(op) {
  if (op.t === "r") {
    if (!inCrop(op.x, op.y, op.w, op.h)) return;
  } else if (op.t === "p") {
    if (!ptsInCrop(op.p)) return;
  } else if (op.t === "i") {
    if (!inCrop(op.d[0], op.d[1], op.d[2], op.d[3])) return;
  }
  const k = clipRef(clip);
  if (k !== undefined) op.k = k;
  ops.push(op);
}

const ctx = {
  canvas: null,
  fillStyle: "#000",
  strokeStyle: "#000",
  lineWidth: 1,
  imageSmoothingEnabled: true,
  globalAlpha: 1,
  fillRect: function (x, y, w, h) {
    pushOp({ t: "r", x: x, y: y, w: w, h: h, c: ctx.fillStyle });
  },
  beginPath: function () {
    path = [];
    sub = [];
  },
  moveTo: function (x, y) {
    if (sub.length) path.push(sub);
    sub = [[x, y]];
  },
  lineTo: function (x, y) {
    sub.push([x, y]);
  },
  closePath: function () {},
  fill: function () {
    if (sub.length) path.push(sub);
    const pts = path.flat();
    if (pts.length) pushOp({ t: "p", c: ctx.fillStyle, p: pts });
    sub = [];
  },
  clip: function (rule) {
    if (sub.length) path.push(sub);
    if (!path.length) return;
    const evenodd = rule === "evenodd";
    /* canvas px are whole pixels: rounding keeps the JSON small and the
       mask exact at native resolution */
    const polys = path.map((s) => s.map((p) => [Math.round(p[0]), Math.round(p[1])]));
    if (clip) {
      clip = { e: clip.e || evenodd, p: clip.p.concat(polys) };
    } else {
      clip = { e: evenodd, p: polys };
    }
    path = [];
    sub = [];
  },
  drawImage: function (source, ...rest) {
    if (!source || source.__atlas !== true) return;   /* canvas -> canvas is a no-op */
    if (rest.length !== 8) fail("drawImage(atlas, ...) expects 9 arguments");
    pushOp({ t: "i", s: rest.slice(0, 4), d: rest.slice(4, 8) });
  },
  /* state stack: fillStyle + clip, so save()/restore() around clip() works */
  save: function () {
    ctx.__stack.push({ fillStyle: ctx.fillStyle, clip: clip });
  },
  restore: function () {
    const st = ctx.__stack.pop();
    if (!st) return;
    ctx.fillStyle = st.fillStyle;
    clip = st.clip;
  },
  __stack: [],
  /* everything else the boards touch is a no-op */
  clearRect: function () {},
  strokeRect: function () {},
  stroke: function () {},
  translate: function () {},
  scale: function () {},
  rotate: function () {},
  rect: function () {},
  arc: function () {},
};

/* ---------- PNG decode (runtime proof for the inlined atlas) ---------- */
function decodePng(buf) {
  if (buf.slice(0, 8).toString("latin1") !== "\x89PNG\r\n\x1a\n") throw new Error("not a PNG");
  let pos = 8;
  let ihdr = null;
  const idat = [];
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const tag = buf.toString("latin1", pos + 4, pos + 8);
    const body = buf.slice(pos + 8, pos + 8 + len);
    if (tag === "IHDR") ihdr = body;
    else if (tag === "IDAT") idat.push(body);
    pos += 12 + len;
  }
  if (!ihdr) throw new Error("PNG has no IHDR");
  const width = ihdr.readUInt32BE(0);
  const height = ihdr.readUInt32BE(4);
  const depth = ihdr[8];
  const color = ihdr[9];
  const interlace = ihdr[12];
  if (depth !== 8 || interlace !== 0 || (color !== 2 && color !== 6)) {
    throw new Error(`unsupported PNG (depth ${depth}, colour ${color}, interlace ${interlace})`);
  }
  const bpp = color === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  if (raw.length !== height * (stride + 1)) throw new Error("PNG data size mismatch");
  const out = Buffer.alloc(height * stride);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.slice(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const cur = out.slice(y * stride, (y + 1) * stride);
    line.copy(cur);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      if (filter === 1) cur[x] = (cur[x] + a) & 255;
      else if (filter === 2) cur[x] = (cur[x] + b) & 255;
      else if (filter === 3) cur[x] = (cur[x] + ((a + b) >> 1)) & 255;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        cur[x] = (cur[x] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      }
    }
    prev = cur;
  }
  return { width, height, bpp, pixels: out };
}

let atlasPixels = null;

class AtlasImage {
  constructor() {
    this.__atlas = true;
    this.width = 0;
    this.height = 0;
    this.naturalWidth = 0;
    this.naturalHeight = 0;
    this.complete = false;
    this.onload = null;
    this.onerror = null;
    this._src = "";
  }
  get src() {
    return this._src;
  }
  set src(value) {
    this._src = String(value);
    const match = /^data:image\/png;base64,(.+)$/.exec(this._src);
    if (!match) {
      if (this.onerror) this.onerror(new Error("not an inline PNG data URI"));
      return;
    }
    try {
      const png = decodePng(Buffer.from(match[1], "base64"));
      atlasPixels = png;
      this.width = this.naturalWidth = png.width;
      this.height = this.naturalHeight = png.height;
      this.complete = true;
    } catch (e) {
      if (this.onerror) this.onerror(e);
      return;
    }
    if (this.onload) this.onload();
  }
}

/* ---------- minimal DOM ---------- */
function makeElement(tag) {
  const el = {
    tagName: String(tag || "div").toUpperCase(),
    id: "",
    type: "",
    width: 300,
    height: 150,
    clientWidth: 0,
    clientHeight: 0,
    innerHTML: "",
    textContent: "",
    value: "",
    style: {},
    dataset: {},
    attrs: {},
    children: [],
    classList: {
      add: function () {},
      remove: function () {},
      toggle: function () {},
      contains: function () { return false; },
    },
    setAttribute: function (k, v) { this.attrs[k] = String(v); },
    getAttribute: function (k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    },
    appendChild: function (child) { this.children.push(child); return child; },
    addEventListener: function () {},
    removeEventListener: function () {},
    setPointerCapture: function () {},
    closest: function () { return null; },
    getBoundingClientRect: function () {
      return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight,
               right: this.clientWidth, bottom: this.clientHeight };
    },
    querySelector: function () { return null; },
    querySelectorAll: function () { return []; },
    getContext: function () { return ctx; },
  };
  return el;
}

const byId = new Map();
const bySelector = new Map();

const worldEl = makeElement("canvas");
worldEl.id = "world";
worldEl.width = world.w;
worldEl.height = world.h;
worldEl.clientWidth = world.w;
worldEl.clientHeight = world.h;

const stageEl = makeElement("div");
stageEl.id = "stage";
stageEl.clientWidth = world.w;
stageEl.clientHeight = world.h;

const document = {
  getElementById: function (id) {
    if (id === "world") return worldEl;
    if (id === "stage") return stageEl;
    if (!byId.has(id)) {
      const el = makeElement("div");
      el.id = id;
      byId.set(id, el);
    }
    return byId.get(id);
  },
  querySelector: function (sel) {
    if (!bySelector.has(sel)) {
      const el = makeElement("#hero canvas" === sel ? "canvas" : "div");
      el.id = "hero-canvas";
      if (el.tagName === "CANVAS") { el.width = 32; el.height = 48; }
      bySelector.set(sel, el);
    }
    return bySelector.get(sel);
  },
  querySelectorAll: function () { return []; },
  createElement: function (tag) { return makeElement(tag); },
  addEventListener: function () {},
  removeEventListener: function () {},
};

let timerId = 0;
const sandbox = {
  document: document,
  Image: AtlasImage,
  console: console,
  performance: { now: function () { return 0; } },
  requestAnimationFrame: function () { return ++timerId; },
  cancelAnimationFrame: function () {},
};
sandbox.window = sandbox;
sandbox.setTimeout = function () { return ++timerId; };
sandbox.clearTimeout = function () {};
sandbox.addEventListener = function () {};
sandbox.removeEventListener = function () {};
sandbox.matchMedia = function () {
  return { matches: false, addEventListener: function () {}, addListener: function () {} };
};
sandbox.devicePixelRatio = 1;

try {
  vm.runInContext(scripts[0], vm.createContext(sandbox), { filename: file });
} catch (e) {
  fail("script threw: " + (e && e.message ? e.message : e), e && e.stack);
}

if (!atlasPixels) fail(file + ": the board never decoded an inline PNG atlas");

const out = {
  file: file,
  world: world,
  crop: crop,
  opCount: ops.length,
  atlas: {
    width: atlasPixels.width,
    height: atlasPixels.height,
    bpp: atlasPixels.bpp,
  },
  clips: clips,
  ops: ops,
};

/* the atlas payload itself, once, for raster.py */
const uriMatch = /var ATLAS_URI="data:image\/png;base64,([A-Za-z0-9+/=]+)"/.exec(scripts[0]);
if (!uriMatch) fail(file + ": no ATLAS_URI in the script block");
out.atlas.base64 = uriMatch[1];

process.stdout.write(JSON.stringify(out) + "\n");
