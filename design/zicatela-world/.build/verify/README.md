`node dump.js <artboard.html> > ops.json` runs the board's script on a stub DOM and records `fillRect` + path `fill` calls.
`python3 raster.py ops.json out.png` draws those operations to a PNG (stdlib only, alpha-blended, scanline polygons).
Compare `opCount` before/after a rebuild; it must not change.
