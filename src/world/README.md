# `src/world` — illustrated map runtime

The map is drawn from the baked package in
`design/zicatela-world/.build/world/` (read-only input). Nothing under
`design/` is imported by the app bundle.

## Asset pipeline (single source of truth)

`sync-map-package.mjs` copies `manifest.json` plus the palette-compressed
`*-p8.png` chunks (1.19 MiB for all three LODs, against 2.87 MiB for the
truecolour PNGs) into `public/world/`, which `.gitignore` keeps out of version
control. The copy is therefore never duplicated by hand into the repository.

It runs automatically before the dev server and before a build:

```
npm run dev     # predev  → sync-map-package.mjs
npm run build   # prebuild → sync-map-package.mjs
npm run sync:world   # explicit re-sync
```

`vite.config.ts` sets `base` to `/PXM_Unknown/` for builds and for
`vite preview`, and keeps `/` for `npm run dev`. Chunk URLs are resolved from
`import.meta.env.BASE_URL`, so the built app never points outside its base.

## Share card

`public/og.jpg` — the 1200×630 card WhatsApp, Facebook, LinkedIn and X show for
the site — is not sliced from the chunks and not hand-made: `scripts/og-card.mjs`
(`npm run og:card`) reads the baked `world-01.png`, takes a 1:1 crop of Punta
Zicatela (3408,950 → the world's east edge), lays the same Atardecer grade as
`.world-grade--atardecer` in `src/styles.css` and the header's type treatment over
it, and screenshots that throwaway page with Playwright (the HTML only ever
lives in the browser, never in the repo). Re-run it when the world is re-baked
and commit the new `public/og.jpg`. `index.html` points `og:image` and
`twitter:image` at the absolute GitHub Pages URL, so a different host also needs
those tags changed.

## Modules

| Module | Responsibility |
|---|---|
| `types.ts` | Types for the package manifest (`pxm-world-package/1`). |
| `worldPackage.ts` | Fetches and validates `world/manifest.json`; exposes the package base URL. |
| `camera.ts` | Pure `world ↔ screen` transform: pan, anchored zoom (1..3), bounds clamping, a fixed CSS-pixel zoom ladder (0.5 steps) at rest, whole-art-pixel offsets, keyboard zoom steps, LOD choice and the zoom-out coast guard. |
| `chunks.ts` | Pure chunk selection: visible chunks plus a one-chunk preload ring, eviction ring, byte accounting. |
| `renderer.ts` | Streams chunk `<img>`s into a layer, positions them from the camera, caches decoded images and evicts them far outside the viewport. |
| `catalog.ts` | The owner's definitive eleven locations: exact names, one field per job (`typeLabel`, `description`, optional `caution` and `access`) and byte-identical Google Maps links; surveyed lat/lon projected through the manifest georef. The world draws the bay now, so all eleven points fall inside it and become map destinations; the cross-zone list stays for a package that does not cover a place yet. |
| `destinations.ts` | Destination shape and the fallback editorial layer over the manifest anchors, plus the shoreline point the explorer stands on. |
| `gestures.ts` | Which pointer presses start a pan: the map, a name, an overlay and a marker do; links, the card and the rail keep their own pointer semantics. |
| `alongshore.ts` | Pure along-shore axis: metres along the waterline ↔ world pixels over the span the caller supplies, `[minM, minM + lengthM]` (the app uses the drawn coast, `DRAWN_COAST_START_M = -1170.04` at Bahía de los Poetas to `3540` at Punta Zicatela, so the bay's negative metres are real stops; `minM` defaults to 0 for the old corridor frame). Built from the anchors' `s_m` and their pixel: exact at every stop, interpolated between, extrapolated to the two ends. Also the camera ↔ rail position mapping. |
| `lightMode.ts` | Día · Atardecer · Noche selection: Spanish labels, session-storage read/write with a safe fallback, and the arrow/Home/End keys of the segmented control. |
| `labels.ts` | Pure label layout: permanent destination names, screen-sized at every zoom, flipped and clamped at the viewport edges, stacked instead of overlapping, reduced to the nearest few on a narrow viewport. Also the chip hit test a tap uses. |
| `BeachRail.tsx` | The along-shore rail: one tick per destino (hitos are not stops), the camera's position, the km from the north-west end, the two bay cross-zone links, and its pointer/keyboard behaviour. It is the target of the tour's third step. |
| `hero.ts` | Pure explorer layer: the 32×48 canvas sprite (colour and pixel layout of the board-01 `paintHero`), its four poses (esperar, caminar, pensar, leer), the state machine that drives them, the travel curve, and the speech bubble: the copy per state and the placement ladder that keeps it on screen and clear of the destination chip. It also carries the app's other DOM-free screen-space rules for a phone: the destination card as a bottom sheet (`sheetMaxHeight` — 60% of the viewport, measured from the bottom of the screen, `sheetDismissDistance`, `dismissesSheet`, `sheetDragOffset`, `markerClearShift`) and the 44 px touch target (`TOUCH_TARGET`, `touchBandPadding`). |
| `fauna.ts` | **Generated, committed.** Every animal of the world: for the fauna kit the inlined atlas data URI, one kind per animal (frame size, frames, frame-local anchor, and its own `frameMs` when the kit gives it one) and all 56 world-anchored placements — 28 coastal and 28 inland — each with its home point, its authored pose, its frame period and a slow wander plan (`radius`, `orbitMs`, `driftMs`, `swayMs` and two phases). Then the same block for the people kit (`PEOPLE_ATLAS`, `PEOPLE_KINDS`, `PEOPLE_ANIMATED`, `PEOPLE_FRAME_MS`), its own atlas and its own slower period; people carry no wander. Written by `design/zicatela-world/.build/bake.py` from the two kits' `*.json` + `*-placements.json`, projected through the board-01 frame; never hand-edited. |
| `faunaAnimation.ts` | Pure sprite scheduler shared by both kits: the wander point at time `t` (a bounded, stateless function of the placement — see below), the frame at `t` (still animals hold their authored pose, animated ones step once per their frame period), the world/screen pose under the camera, and an animator that paints a sprite only when its frame changed and it is on screen. A sprite that only moved costs no repaint: the layer moves its canvas with a transform. Reduced motion pins every animal to its home point, holds one frame and starts no timer. |
| `FaunaLayer.tsx` | The world-anchored sprite canvases over the tiles (56 animals and 10 people): positioned by the map's draw loop and re-placed by one slow timer as the animals wander, repainted only on a frame change, `pointer-events: none`, `aria-hidden`. |
| `WorldMap.tsx` | Gestures (native pointer drag, two-pointer pinch, wheel, ctrl+wheel, keyboard), viewport measurement, the world-anchored explorer, destination markers and labels, selection state, the thinking/travel timers, the light-mode grade and the rail wiring. On a phone it also owns the sheet layout: the card is rendered beside the map (not inside it), the rail parks while the sheet is open, a name chip gets its 44 px tap band, and opening a card pans the map by the smallest distance that keeps the selected marker above the sheet. It reports real actions (drag, chip tap, rail use) to the first-visit tour and tells `App` when a card opens, so the coach mark never shares the map with a card. |
| `tour.ts` | Pure first-visit tour: the four steps, the reducer that advances on the step's own action or `Siguiente`, `Saltar`/finish marking this tour version seen, the versioned localStorage flag, replay, the phrase that keeps the tour off screen while a card or the info sheet is open, and the exact Spanish copy (phone: *arrastra*; desktop: *arrastra o usa las flechas*). |
| `TourOverlay.tsx` | The coach mark: a fixed, pointer-transparent root with a dimming spotlight ring and one bubble that is the only click target. It finds the map, the visible name chip nearest the map centre, or the rail in the DOM, follows the target every animation frame (so the ring stays on a moving chip), places the bubble above/below/inside it without covering it, and skips on Escape. |
| `panGesture.ts` | Pure pan/pinch reducer: per-pointer bookkeeping, the press/drag threshold, the origin rule, and a `pointerup`/`pointercancel` release that cannot leave a stale pointer. Drivable from a test without a DOM. |
| `pointerListeners.ts` | The native, non-passive `pointerdown/move/up/cancel` attachment on the container, with pointer capture and a `window` fallback when capture is unavailable. |
| `cameraStore.ts` | The camera in one cell that records *why* every write happened; only `init` and `resize` are render-triggered. |
| `../buildStamp.ts` | The build stamp printed in the footer: `vite.config.ts` injects the build timestamp through `define` (`__PXM_BUILD_STAMP__`), so a screenshot always says which bundle produced it. |
| `../music.ts` | The app's music glue: the autoplay gate (`AudioContext` construction and `resume()` happen synchronously inside the gesture handler, which is what a phone requires), the module-scope `createAudioSingleton` that owns the page's one context and engine, the visibility pause/resume, the `statechange` subscription that reports a platform-parked context without stopping anything, the localStorage preference, and the release on unmount. `resume()`'s promise is checked: a context that stays `suspended` becomes `blocked` and asks for a tap instead of claiming to play. Exports `audioSupported()`, which hides the header control when the browser has no `AudioContext`, and `MUSIC_CONTROL_SELECTOR`, which keeps a press on the toggle from counting as the enabling gesture. |
| `../audio/engine.ts` | The Web Audio graph (one graph, built once) and its scheduler: one `setInterval` and one delayed parking at a time, the one-shot parking that used to be a repeating interval, the `statechange` listener, the guarded pump, the 20 ms late-note tolerance and the one-bar rebase, `snapshot()` with the timer counters, and `createAudioSingleton`. |
| `../audio/song.ts` | The score, pure and deterministic: **solo piano**. 90 BPM in G# dorian, eight bars (one loop is 64/3 s), a I–ii–IV–I progression (G#m – A#m – C# – G#m) played as a *flowing broken chord*: a 400 ms pulse with eighth-note lifts and two sixteenth-note turns, 55 attacks per loop = 2,58/s and no gap above 400 ms. Four-note voicings (the octave on I and ii, the ninth on IV); a sparse melody an octave above it, doubled an octave below, speaking in six of the eight bars and never on a downbeat. No pad, no pulse. 4,5 % swing on the off-beat eighths and seeded vinyl crackles. Notes carry voice, role, offset, duration, MIDI and gain; `midiToFrequency` is equal temperament. |
| `../audio/engine.ts` | The Web Audio graph and scheduler, typed against a narrow `AudioContextLike` and therefore testable in Node: one master gain at 0,20, one 4 kHz tone lowpass (Q 0,7, no resonant peak), a three-tap stereo space network with damped feedback, one seeded noise buffer for the vinyl hiss and its crackles, and one modelled voice — piano: a triangle fundamental plus sine second and third partials (trimmed to 0,22 and 0,075 when the tone opened), 6 ms attack, exponential decay, per-pitch detune that drifts over the decay. The comping and the melody are both that voice; the graph creates no pad, no sawtooth and no drum node. `start()` issues `resume()` synchronously and returns a promise resolving to whether the context actually runs. 0,8 s fade-in, 1 s fade-out, suspend on stop, `close()` on dispose. |
| `../audio/state.ts` | The toggle's rules and its preference: enabled/started/playing/hidden/blocked, the gesture gate (`createGestureGate`, which detaches itself once the music runs), the hide/show pause, the retry-on-next-gesture rule for a suspended context, the `suspended`/`resumed` notices for a context the platform parked, the localStorage key `pxm:musica` and the Spanish `aria-label` per state (`Silenciar música`, `Música`, `Reanudar música`). Pure; the store and the event host are injected. |
| `railSync.ts` | The along-shore readout publisher: at most one React update per animation frame, and it can never write the camera. |
| `diagnostics.ts` | The `?depurar=1` probe: rolling pointer counts, target CSS selectors, the target's `touch-action` and the last camera write; plus the panel's text. |
| `DebugPanel.tsx` | The fixed, inert diagnostic panel. Renders nothing and starts no timer unless the URL carries `?depurar=1`. |
| `PoiCard.tsx` | Destination card: small-caps type, name, prose description, its own caution block, an access line, the external link and the position note as the last, smallest element; hitos use a compact card with no rail stop. It also exports `useSheetDrag`, the one implementation of a bottom sheet's drag-to-dismiss (finger-following translate, spring back, `dismissesSheet` threshold) that both the phone card and the `i` sheet use. On a phone the card is a bottom sheet: a drag handle on top and **no `×`** (one close affordance per platform — the owner: "móvil veo más natural la barrita que desplazas hacia abajo"), pinned to the bottom of the viewport, a capped height with the map still visible above it, and a scrolling body under a non-scrolling type row. The desktop card keeps the `×` and never shows a handle. |

## Fauna and people

The nine beach animals and the six inland farm animals live in
`design/zicatela-world/.build/art/fauna.py`
and the eight figures plus five beach objects live in
`design/zicatela-world/.build/art/people.py` (one top-down atlas each,
`.build/art/out/fauna.png` and `.build/art/out/people.png`, both built by the
same atlas/preview/check pipeline). Bay placements are pinned to a named bay
anchor, because each board lays the bay out in its own along-shore frame; the
painter resolves them through `GEO.bay` and `bake.py` through `BAY_S`.

**The painter bakes no animal at all.** It used to bake the 38 still ones, and
they were invisible: a 26 px cow among 4,600 px of fields is ~30 m long at this
scale and reads as part of the ground. They cannot be made bigger, so the fix is
motion: every one of the 56 placements is drawn by `FaunaLayer` over the baked
world and every one of them wanders slowly around its home point. The baked
chunks keep the people, the objects and the props exactly as they were (the
boards no longer even carry the fauna atlas).

The animated families (pelican in flight, gull in flight, crab, the pecking
hen; the couple walking the shore, the surfer carrying a board, the children
playing) ride the same layer:

- home points, poses, frame periods and wander plans come from `fauna.ts`,
  which `bake.py` emits from the same placement table the painter uses;
- both kits run on one scheduler; a sprite only adds its atlas and its frame
  period (animals 280 ms, people 900 ms, the inland hen 600 ms), so the people
  loop slowly and a feeding hen does not flicker;
- a placement and its kind may override the atlas period (the hen carries
  `frameMs: 600`), so no per-sprite special case lives in a component;
- a still animal holds its authored pose; only the few animated kinds cycle
  frames;
- the sprite is anchored on its own ground point and scaled with the camera
  (`image-rendering: pixelated`), exactly like the explorer;
- one timer re-places every sprite at a quarter of a frame, so the animals keep
grazing while the camera is still; a visible sprite repaints only when its
  frame changed (the wander is a CSS transform on the same canvas), and an
  off-screen one is skipped and forgotten;
- `prefers-reduced-motion` pins every animal to its home point, paints one
  frame and starts no timer at all.

### The wander

`faunaGroundPoint(placement, nowMs, reducedMotion)` is a pure function of time:
no mutable state, no accumulated drift, so the same instant always gives the
same point (resumable across reloads, camera moves and tab switches) and two
animals of one herd never share a path. There are no home coordinates other
than the placement's own `x`/`y`; the offset is

```
reach = R * (0.5 + 0.35 sin(2πt/drift + pB) + 0.15 sin(2πt/sway + pA))
angle = 2πt/orbit + pA + 0.8 sin(2πt/sway + pB)
```

The two sines inside `reach` sum to at most 0.5, so `reach` lies in `[0, R]` and
`|offset| ≤ R` by construction — the animal can reach its home point (a pause
to graze) but never leaves its disc. The three periods are tens of seconds and
pairwise incommensurate (`orbit > drift > sway`), so the loop precesses instead
of marching, and `bake.py` jitters each period per placement and derives both
phases from a stable hash of the animal's kind and home point.

Radii per kind, in LOD-0 art px (≈1.16 m each):

| kind | radius | why |
| --- | --- | --- |
| cattle, horses (`inland.vaca`, `inland.caballo`) | 14 / 16 | wide fields, the widest animal |
| goats, donkey (`inland.chivo`, `inland.burro`) | 11 / 10 | scrub and the dirt track |
| dogs (`inland.perro`, `fauna.perro.*`) | 4–6 | a yard, a shade |
| hens (`inland.gallina`) | 3 | most of the motion is the pecking frames |
| beach birds, iguana, turtle | 3–9 | the sand is narrow; flying birds get the widest |
| crab | 3 | it lives on the tide line and must not cross it |

`bake.py` refuses a placement whose disc leaves the world or reaches the drawn
waterline (`d = 0`), so no animal can be seen crossing the waterline, and the
radius is small enough that none crosses a field fence or a track either.

Regenerating the kits is the design pipeline, not a hand edit:
`python3 design/zicatela-world/.build/art/fauna.py` and
`python3 design/zicatela-world/.build/art/people.py`, then
`python3 design/zicatela-world/.build/build.py --write`, then the board-01
render and `python3 design/zicatela-world/.build/bake.py` (which rewrites
`fauna.ts`; `bake.py --verify` fails if the committed table is stale, and the
bake refuses a people set whose sprite rects overlap on the beach).

## Controls and footer (every viewport)

The owner compared his desktop window against a narrow F12 view and found two
different footers: a phone printed one line plus an `i` control, a desktop
printed the long instruction paragraph, the disclaimer and the build stamp and
had no `i` control at all. There is now one footer shape and one set of
controls, at one size, on every viewport:

- **One control size.** `--pxm-control-h` (32 px) and one pill radius are
  declared once in `:root`: the light modes, `ES | EN`, the music toggle and
  the `i` control are all one pill. The phone row is the tight one — 360 px
  minus the header's 0.55rem padding leaves 342 px and the row measures 326 px
  — so it never wraps and the next control already has its place
  (`src/styles.css`, phone block).
- **One music toggle.** The 32 px slot kept next to `i` is the music control:
  same geometry as its neighbours, `aria-pressed` for the state, a note icon
  that gains a stroke through it when the music is off, and a Spanish
  `aria-label` that names the action (`Silenciar música` / `Música`). It is not
  rendered at all when the browser has no `AudioContext`.
- **One `i` control, in the same corner.** It is the only door to the
disclaimer, the build stamp and `Ver el tour otra vez`; nothing prints them
inline any more.
- **One `i` sheet.** A bottom sheet on a phone (handle, no ×); a small centred
dialog on a wide screen (`min(30rem, …)`, the card's own radius, dim backdrop,
`×` and Escape). Same markup, two layouts.
- **One footer.** One line of hint: the long desktop instruction (drag, wheel,
pinch, rail, keys) or the phone's `Arrastra para explorar · toca un lugar para
verlo`. Nothing else.
- **One close affordance per platform.** A bottom sheet is closed by its drag
handle on a phone and by its `×` on a wide screen — never both at once. Escape
closes either from anywhere inside it (and from the map).

Measured on 1440×900 with Playwright, no card open:

| | before | after |
| --- | --- | --- |
| header | 82.5 px | 82.5 px |
| footer | 76.8 px | 33.8 px |
| map height | 716.8 px | 759.7 px |
| inline disclaimer + stamp | 2 paragraphs | none (behind `i`) |

With a card open the desktop footer is unchanged (33.8 px), the card keeps its
`×`, and the card's own geometry is the same as before (336 px wide at 25 px from
the left, the same 307 px for the Las Manos card).

## Phone layout (≤720 px)

A phone is ~360–430 px wide and its height is the scarce thing. The owner's four
412×915 screenshots showed a header, rail and footer that left the map a small
window, and a card that covered most of what was left. The phone rules are one
media query at the end of `styles.css`; every rule above it still applies
unchanged on a wide viewport.

Measured on 412×915 with Playwright (`deviceScaleFactor: 2`, `isMobile`,
`hasTouch`), no card open, before the control-and-footer pass → after it:

| | before | after |
| --- | --- | --- |
| header | 102.1 px | 82.6 px |
| footer | 52.2 px | 24.9 px |
| map height | 744.7 px | 791.6 px |
| **map share of the viewport** | **81.4%** | **86.5%** |
| header control (light modes, `ES | EN`) | 52.4 px pill, 44 px segments | 32 px pill |
| `i` control | 44 px circle, in the footer | 32 px pill, in the control row |

- **Header**: two rows — title and tagline (one line each, smaller), then the
  whole control row (light modes, `ES | EN`, `i`, reserved music slot). The owner
  found the 44 px capsules oversized ("veo demasiado grande el contorno del
  tiempo … junto con el de ES/EN"), so the row is 32 px pills, one radius, one
  height, left-aligned with the title and ending at the header's right padding.
  Below 400 px the tagline swaps to a shorter copy instead of ending in an
  ellipsis.
- **Footer**: one line, `Arrastra para explorar · toca un lugar para verlo`.
  Nothing on a phone mentions wheel, pinch or the `+/−` keys, and no zoom button
  is rendered anywhere (the app never had one): pinch and the rail remain.
- **Targets**: markers, the rail track and the card's grab handle are at least
  44×44 CSS px. The header controls are the deliberate exception at 32 px: the
  owner's own request, and a 32 px pill in a 360 px row is the size that lets
  four of them fit. A name chip stays a 22 px pill — it is
  `pointer-events: none` and its hit test lives in `labels.ts` — so on a phone
  the *tap band* is completed to 44 px (`touchBandPadding`): the exact chip
  wins, then the nearest chip within half the difference. The rail's ticks are
  never smaller than on desktop (12/16 px instead of 8/12) and the track itself
  is 44 px tall, so a thumb can drag it.
- **The card is a bottom sheet**: full width, pinned to the bottom of the
  *viewport* (over the footer band the open card hides), a visible drag handle
  and no `×` (one affordance per platform), `max-height: 60vh` (60% — the
  owner's 55–60% band, from `SHEET_MAX_SHARE`; measured against the bottom of
  the screen it leaves the map band above the sheet *wider* than before),
  rounded top corners, and the rail parked (`[data-sheet='true']`) because the
  sheet covers it. The body scrolls inside and the type row sits in the
  non-scrolling head. Dragging the handle far enough down
  (`sheetDismissDistance`: a quarter of the sheet, never less than 88 px) closes
  it; a shorter drag springs back, and an upward drag never stretches the sheet
  away from the edge. The same `useSheetDrag` hook (`PoiCard.tsx`) drives the
  `i` sheet, so both sheets dismiss identically.
- **Why the sheet is a sibling of the map.** `.world-map` is
  `touch-action: none` (the pan owns the gesture), and an ancestor with that
  value stops a nested scroll box from scrolling with a finger — verified with
  a real CDP touch swipe: a scroller inside such a container stays at
  `scrollTop: 0`, while the same scroller outside it scrolls. The phone card is
  therefore rendered in the stage, beside `.world-map`, and only the desktop
  card lives inside it. The DOM position is the only difference.
- **Opening a card does not move the map** unless the marker it talks about
  would be hidden: `markerClearShift` gives the smallest pan that puts the
  marker `SHEET_MARKER_MARGIN` (28 px) above the sheet's top edge, and zero when
  it is already visible. The sheet's top edge is now measured from the bottom of
  the *viewport* (its height is final from the first frame, its top is not while
  the entrance animation runs), not from the stage's own bottom. It runs once per
  opened card, only on a phone, and its
  camera write carries the `rail` reason — the same kind of navigation write as
  selecting a stop on the rail. It is a vertical pan only: a destination that
  the visitor tapped or centred on the rail is already in the map frame
  horizontally, and centring it would be the "unexpected" move the owner asked
  us to avoid.
- **While a sheet is open the bottom belongs to the sheet.** The footer's line
  and the `i` control step aside (`data-sheet-open` on `.app`), the sheet runs to
  the bottom of the screen, and nothing shifts: both hidden elements keep their
  boxes (`visibility`, 120 ms opacity fade), so the map is exactly the same size
  before, during and after — measured 791.6 px at 412×915 in all three states.
  They also leave the tab order and the accessibility tree while hidden, and
  come back when the sheet closes.
- The `i` sheet is `position: fixed` (so it is neither inside the map nor a
  child of its `touch-action`) with its own scrolling panel, a grab handle on a
  phone (no `×`), Escape to close and focus returned to the `i` control after the
  commit — the control is hidden while the sheet is open, so focusing it from the
  close handler would drop focus on the body.
- `prefers-reduced-motion` removes the sheet's slide-in and its spring-back.

## First-visit tour

The owner gave the app to a friend as QA and the friend did not know the map
could be dragged; the labels, the rail and the light modes were only
discoverable to someone who already knew they existed. The app therefore opens
with a four-step coach-mark tour, in Spanish, and remembers that it ran:

1. **Explorar** — *Arrastra para moverte por la costa. Puedes ver animales en el
   campo y gente en la playa.* A phone says only *arrastra*; a desktop says
   *arrastra o usa las flechas*. The map is the target.
2. **Descubrir** — *Toca un nombre para conocer el lugar: qué es, cuándo ir y
   cómo llegar.* The target is the visible name chip nearest the map centre; the
   ring follows it if the map moves.
3. **Recorrer** — *Con el riel de abajo recorres los 4,7 km de costa y saltas de
   un lugar a otro.* The target is the rail.
4. **Música** — *Suena de fondo; se apaga con el botón de la cabecera.* The
   target is the music control in the header: the same spotlight ring as the
   map, the chip and the rail, with the bubble below it, and the control also
   takes the sunset outline for the duration of the step. The soundtrack gets
   its own step rather than a clause on the rail's, because the owner reported
   the music mention as easy to miss ("no sale ningún tour que avise sobre
   activar o desactivar la música"). Pressing the control satisfies the step, as
   every other step's own action does.

The tour is a state machine in `tour.ts`, not a carousel. Each step advances when
the visitor performs that step's action (a real drag, a real chip tap, a real
rail drag/tap/key) **or** presses `Siguiente`; `Saltar` ends it at any point.
Repeating the same action cannot skip a step, and an action belonging to a later
step is ignored until its turn. Finishing and `Saltar` both write the
`localStorage` flag `pxm:tour-visto` with the **tour version**
(`TOUR_VERSION`, currently `v2-musica`), so a reload never nags but a rewritten
tour is offered once more: the owner saw the pre-music tour, the flag a bare
`1`, and a version-less flag would have kept the music step invisible to exactly
the visitor who needed it. Bumping `TOUR_VERSION` whenever the copy or the steps
change re-offers the tour once to everyone; a value that matches the current
version keeps it quiet. Replaying from `Acerca del
mapa` → `Ver el tour otra vez` starts at step 1 again but does not erase the
flag: an interrupted replay does not turn the next visit into a first visit.

The overlay is deliberately not modal. Its root is `pointer-events: none` and
only the bubble opts back in, so a drag that starts anywhere else still pans the
map, and the highlighted chip, marker, rail and music control stay tappable. The
spotlight is
decorative (`aria-hidden`) and its enormous box-shadow dims everything outside
the target; the bubble is a labelled `role="region"` with real text, focusable
with Tab, and `Escape` skips from anywhere. A card or the `i` sheet pauses the
tour instead of letting the two share the screen; closing the card brings the
current step back. `prefers-reduced-motion` removes the pulsing ring and the
fade, so the coach mark appears and disappears instantly.

## Exploration music

The owner asked for music next to the `i` control, on by default on the first
interaction. He later said the synth sounded harsh (“creo que la música no me
gusta, suena algo raro”), and then named the prompt he had actually typed into
the reference tool: **“Pixel Art Piano Cura ansiedad”**. That is the brief, and
the mood wins over the tool's instrument fields: his piece is **solo piano,
piano-led and calming**. The `lead: pad` and `drums: soft` lines below are what
that generator filled in by default, not what he asked for; they are quoted for
the record, and the score deliberately ignores them:

```
genre chiptune · key G# · mode dorian · bpm 90
progression I – ii – IV – I
chords: piano (percussive attack, natural decay)
lead:   pad (sustained, soft, in the foreground)   ← not used: no pad, no sawtooth
drums:  soft                                       ← not used: no pulse
energy 0.12 · brightness 0.35 · swing 0.045 · vinyl 0.18 · space 0.80
```

So one instrument carries everything — the comping and the melody — the opposite
of the old sawtooth pad plus plucked melody, and the end of the later pad
experiment (“esta medio raro el sonido que entra en momentos como un violin”).
It is synthesised live in the Web Audio API: **no audio file, no sample, no
soundfont, no asset**.

- **Comping — a flowing broken chord, low/mid register**: G# dorian,
  I–ii–IV–I (G#m – A#m – C# – G#m), one chord per bar, repeated for the second
  half of the loop. It is **not** a block chord on the beat any more. The owner
  heard the old accents-and-ghosts texture as “vacío, estático” and the
  measurements said why: the reference recording runs at 2,48 onsets/s with most
  gaps between 150 and 350 ms, while the old score played 1,64 attacks/s and
  left 667 ms holes (and 1 015 ms ones) between hits. The comping now walks the
  voicing on a **400 ms pulse** (0,6 of a beat; five notes fill three beats),
  with three eighth-note lifts (1/3 s) and two sixteenth-note turns (1/6 s) per
  loop. That is **55 attacks in 64/3 s = 2,58 attacks/s**, and **no gap above
  400 ms**, seam included: 50 × 0,4 + 3 × 1/3 + 2 × 1/6 = 64/3 exactly. The
  arithmetic is a constraint, not a taste: a hole-free eighth-note grid at 90
  BPM would be 3 attacks/s, and any average below 2,5/s implies a mean gap above
  the 400 ms cap.
  Every bar opens by stating its whole chord (four notes), then the figure walks
  the voicing: fifth, ninth/octave, third, fifth, root (doubled an octave down),
  ninth/octave, third. A bar-opening chord note is 0,13, a flowing note 0,17 and
  the root's octave 0,11, each × a ±6 % seeded human touch.
- **Voicing — four notes**: the triads add the octave on I (G#3 = 56) and ii
  (A#3 = 58), and the ninth on IV (D#4 = 63). The middle of the texture is not
  hollow: the bar's first attack states all four, and the figure keeps returning
  to the octave.
- **Melody — piano, an octave up, doubled an octave below**: same voice, no
  second instrument. It speaks in **six** of the eight bars (0, 1, 2, 4, 5, 6)
  and rests on the two returns to the tonic, so the loop still breathes; the
  final bar has no melody. Within a speaking bar it takes the second slot always
  and the fourth 45 % of the time, so it answers the chord instead of narrating
  over it. It walks the dorian scale by step between G#4 and F#5 (73–78 in the
  shipped seed), is never on a downbeat, and every note is doubled an octave
  below at 0,15 so the register between the broken chord and the line is filled.
  It rides the comping's own attack grid, so it never adds an onset hole.
- **The voice**: one note is a triangle fundamental plus sine second and third
  partials (at 0,22 and 0,075 of the fundamental — trimmed when the tone filter
  opened, see below — decaying faster than it, which is what makes a piano fade
  instead of buzz), a 6 ms attack, an exponential decay to the note's end, and
  ±2 cents of per-pitch detune that drifts apart over the decay so a chord
  breathes. No sawtooth, no pad swell, no string ensemble anywhere in the graph.
- **No pulse**: the 90 BPM grid is carried by the piano's own attacks. A calm
  solo piano does not need a click under it, and the old sine thump was the
  only thing left that could sound like an entrance.
- **Space — 0,80**: a send from the tone bus into three taps fed in series
  (0,29 s → +0,43 s → +0,67 s, so the repeats land at 0,29 / 0,72 / 1,39 s) at
  three stereo positions (-0,7 / +0,65 / +0,15). The first tap feeds back at
  0,38 through a 1,4 kHz damped loop (~2 s to -60 dB), and the send is
  high-passed at 230 Hz, so lows never smear into mud.
- **Vinyl — 0,18**: one deterministic two-second noise buffer drives a looped
  hiss through a 3,8 kHz lowpass at 0,029 before master, plus the sparse
  crackles the score schedules (ten in the shipped seed, never closer than a
  second) as short bursts read at seeded offsets from the same buffer.
- **Swing — 0,045**: the second eighth of each pair still arrives 4,5 % of the
  pair late (15 ms at 90 BPM) wherever a swung eighth is played; the flowing
  comping expresses the same limp as long/short gaps (400 ms against 167 ms)
  rather than a quantised eighth grid.
- **Brightness — 0,35**: the whole piano passes one **4 kHz** tone lowpass at
  Q 0,7 (no resonant peak). The old 1,6 kHz ceiling was cutting the piano's
  attack and made the mix dark; the reference's spectral centroid is ~1,7 kHz
  with a quarter of its energy above 1,5 kHz. To keep the peak and the RMS where
  they were, the second and third partials were trimmed from 0,26/0,1 to
  0,22/0,075 — the added brightness is attack, not level. The space tail keeps
  its own 1,4 kHz damping and the vinyl its 3,8 kHz roll-off, so nothing hisses.

The score (`src/audio/song.ts`) is 90 BPM, eight bars of four beats, exactly
64/3 s, and is a pure function of a pinned seed (`MUSIC_SEED`). Each loop is the
progression twice; the comping draws its human touch from one mulberry32 stream,
the melody its steps and levels from a second stream of the same seed (so a
comping change cannot rephrase the melody), and the crackles from a third. The
same seed is the same first bar on every visit — `song.test.ts` pins it note by
note and measures the attack rate (2,58/s) and the largest gap (400 ms) from the
score itself — and the loop is seamless because no note starts in one cycle and
ends in the next.

Through `src/audio/engine.ts` the whole mix passes one 4 kHz lowpass before a
master gain at **0,20** (raised from 0,16, the owner's +2 dB). That is louder
than the old bed, and the denser flow plus the open tone add RMS; the partial
trim above and the lower per-note gains of the broken chord (0,13–0,17 against
the old 0,24 chord notes) absorb it: measured from the score, the dry peak is
0,64 (the old score reached 0,90) and the dry RMS 0,174 (0,210 before), so at
the master the RMS is within 0,3 dB of the old mix (0,035 against 0,034) while
the destination peak actually drops a little (0,129 against 0,144) and nothing
clips. The master fades in over **0,8 s**
and out over 1 s with linear ramps from the level it had reached, and every note
starts and ends at exactly zero gain, so nothing clicks. Notes are scheduled
0,3 s ahead by a 100 ms timer (`setInterval`, injectable for tests), so the graph
is the fixed bus — build once — plus short-lived voices; the vinyl bed is a
single looped source that never restarts, so stopping and starting cannot make
it click.

**One page, one audio.** Three invariants hold for the life of the page, not per
component instance, and `engine.test.ts` pins each of them:

1. **One context, one graph, one scheduler, one set of voices.**
   `createAudioSingleton` (module scope in `music.ts`, `retain()`/`release()`
   around each mount) owns the context and the engine; the last consumer out
   disposes it. `start()` while running is a resume and nothing else, `armScheduler`
   cannot arm twice, and `snapshot()` reports `schedulers` 0 or 1 — never 2.
2. **The delayed parking is one shot.** `stop()` fades out, clears the scheduler
   and arms *one* delayed `suspend()`; that callback clears its own handle
   before it runs, is generation-guarded (a stop already undone cannot park a
   restarted engine) and never suspends a context the platform already parked.
3. **The gestures are not re-armed by themselves.** `createGestureGate` listens
   for the five `MUSIC_GESTURE_EVENTS` in the capture phase, passively, and
   removes its own listeners the first time a gesture reports that the music is
   already running. It comes back only when a start is refused or the platform
   parks the context. After the music is playing, a click or a drag does no audio
   work at all.

The scheduler is also written to survive the platform: `statechange` only
reports (the control shows `Reanudar música` while the context is parked, and the
music is never turned off from there); a parked context schedules nothing;
a note whose time is already behind `currentTime` is dropped, never fired late
(`LATE_TOLERANCE_SECONDS`, 20 ms); a silence longer than a bar rebases the loop
onto the current instant (`PAUSE_REBASE_BARS`) instead of replaying what nobody
heard; and the pump body is wrapped so one exception is counted, logged once and
survived rather than killing the interval.

**The stutter bug** (the owner: “si me cambio de pestaña o salgo con la música
activada y vuelvo a entrar, cada click o movimiento el audio se entrecorta …
e incluso si apago y enciendo, los entrecortes se siguen manteniendo”; on the
phone “se suspendió el audio al suspenderse la pantalla … suena menos de 1
segundo y se detiene”; and “para corregir ese fallo lo único que veo posible es
recargar la página”). The delayed parking above used to be armed with
`setInterval` and its handle was dropped *inside* the callback, so from the first
`stop()` on the same context was suspended again about every 1,15 s for the rest
of the page's life. It was the page that killed its own audio, with no gesture
involved: unlock the phone, hear one second, and the stale timer parks it again;
touch the map, it resumes, and the timer parks it again — while every failed
resume also added another stale timer. Nothing removed them, so only a reload
repaired it. Measured with instrumentation wrapped around `AudioContext`,
`setInterval` and the master output (same sequence, phone-sized touch context):

| step | before: schedulers / suspend() calls / context | after: same |
| --- | --- | --- |
| playing | 1 / 0 / running | 1 / 0 / running |
| hidden → visible | **2 / 3 / suspended** | 1 / 1 / running |
| five gestures | **2 / 8 / suspended** | 1 / 1 / running |
| toggle off → on | **3 / 23 / suspended** | 1 / 2 / running |
| 10 s after a tap | **3 / 46 / suspended**, 0 notes/s | 1 / 3 / running, 4–8 notes/s, 600/600 audible samples |

Before, the engine timers alive grew 1 → 2 → 3 and the `suspend()` count climbed
about one per second until the page was reloaded; after, the scheduler count is
1 whenever the music plays, exactly one parking per explicit stop, no note started
behind the clock and never more than one graph (12 oscillators — the score's
four-note voicing — at any instant). What remains a matter of ear is only how the
rebase sounds: the loop restarts at the top after a pause longer than a bar,
which is a musical choice the tests can measure but not judge.

Autoplay is handled honestly: "on" is a preference, not sound. The preference
is `pxm:musica` in `localStorage` (on unless it is exactly `0`) and the
`AudioContext` is not even created until a real gesture on the page — any of
`pointerdown`, `touchstart`, `keydown`, `wheel` and `scroll`, listened for in the
capture phase and passively (`MUSIC_GESTURE_EVENTS`), so a tap, a scroll or a
key press anywhere starts the music, not only a drag on the map. A press on the
music control itself is excluded, because
that press is the toggle's; if the music had never started, that click starts it
instead of muting a silence. If the page is already interactive when the app
mounts (a tap during the first paint, `navigator.userActivation.hasBeenActive`),
the music starts at mount instead of waiting for a second gesture. Turning it off
writes `0` and no later gesture
starts it, on this visit or the next. A hidden tab suspends the context and a
visible one resumes it only if the visitor had it on. Unmounting releases the
page singleton, so the last one out disposes the engine and closes the context,
and a hot reload can never stack two graphs.

**The phone bug** (the owner: “en celulares aún después de moverme en el mapa la
música … no suena, tengo que apagarla y volverla a activar”): the old path set
React state in the gesture handler and started the engine from the *effect*,
which runs after the event task. Desktop grants sticky activation, so it worked
there; a phone only unlocks audio when `new AudioContext()` and `resume()` happen
**synchronously in the gesture's own task**. The hook now builds the context and
calls `engine.start()` *inside* the handler (and inside the toggle's click),
before React is allowed to defer anything; there is no dynamic import, await or
timer on that path. `start()` issues `resume()` synchronously and returns a
promise that resolves to whether the context is actually `running`. If it is
not, the state becomes `blocked`: the control reads **`Reanudar música`**
instead of claiming it plays, and the next gesture retries (the reducer's
gesture rule re-arms a blocked start). A stale failure after the visitor turned
the music off is ignored. On `visibilitychange` the hide parks the engine and the
show *attempts* the resume of the context that already exists — it never builds
anything — but a phone may refuse it outside a gesture; the promise marks the
state blocked again and the next tap is the one that restarts it. The platform is
not fought: when the OS parks the context while the visitor is still there (a
locked screen), `statechange` reports it, the control switches to `Reanudar
música`, the gesture gate comes back for exactly that one tap, and the music is
left on. Nothing in that path calls `stop()`.

Accessibility: the control is a plain button in the tab order with
`aria-pressed` and an `aria-label` that describes the action (`Silenciar
música` when on, `Música` when off, `Reanudar música` when a start was refused);
the icon changes shape, not just colour, so on/off survives a monochrome
screenshot. The tour's last step points at it.

## Rendering rules

- `image-rendering: pixelated`, one art pixel per CSS pixel at zoom 1; the
  artwork is never resampled with smoothing.
- Zoom is continuous during a gesture and snapped when it settles to a fixed
  CSS-pixel ladder (1, 1.5, 2, 2.5, 3), independent of the device pixel ratio.
  This is what keeps 1 and 3 reachable on fractional dpr screens; snapping to
  integral device pixels used to remove 1 at dpr 1.25/1.5 and made zoom-out look
  dead. Pan offsets remain whole art pixels, and the scale is an integer number
  of device pixels whenever the dpr makes that possible.
- The camera keeps the point under the cursor, the pinch midpoint or the
  viewport centre anchored while zooming. The one deliberate exception is
  `keepCoastInView`: when a zoom-out would leave the whole coast band off
  screen (for example from a deep inland point), the camera moves the shortest
  distance that brings the coast back into view.
- LOD is chosen from the display scale (`selectLod`: the coarsest level whose
  pixel is not finer than one CSS pixel). With the current 1..3 zoom range this
  is always `lod0`; `lod1`/`lod2` become useful once the camera can zoom out
  past 1:1.
- The first camera centres on the destination closest to the corridor's centre
  (`centralDestination`), not on the arithmetic mean of the anchors: at zoom 1 a
  phone shows only ~390 world pixels, and the mean falls on empty sand, so the
  map would open with no name in sight.
- One animation frame drives every imperative write (chunks, markers, chips, the
  explorer and the rail cursor). `scheduleDraw` coalesces, and the unmount
  cleanup both cancels the pending frame **and** forgets its id: a cancelled id
  left in `frameRef` made the ref look "already scheduled" for ever, so React's
  StrictMode mount/unmount/remount froze the whole map after the first paint.
- Every destination carries a permanently visible name chip. The chip is
  screen-sized (its text never scales with the world) and positioned from the
  camera projection, so it is readable at zoom 1..3. `labels.ts` keeps it at one
  fixed gap (`CHIP_OFFSET`) from its marker on a side chosen per destination,
  never covers another chip or any marker (its own included), stacks it above
  or below the marker at the same gap when neither side fits, and on a narrow
  viewport keeps only the nearest few (the selected one always keeps its name).
  It is never clamped, so the gap cannot grow: a chip that fits nowhere falls
  back to marker-only. A chip is `pointer-events: none`, so a drag that starts on
  a name still pans the map; a tap on a name is hit-tested with `labelAtPoint`
  and opens the same card as its marker.
- The explorer is a world-anchored 32×48 pixel sprite drawn at native art scale
  (`image-rendering: pixelated`), above the tiles and below the labels, and it
  never receives pointer events. It starts standing on the same destination the
  first camera centres on (`startDestination` + `initialHero`), not on
  `destinations[0]`: anchored to the first anchor in manifest order it stood
  far west of the initial viewport, so the character was drawn but never on
  screen, which the owner reported as "no character". Its poses come from real UI events: `pensar`
  between the click and the card opening, `caminar` while walking to another
  destination (a short fixed duration along a curve), `leer` while a card is
  open and `esperar` otherwise. `prefers-reduced-motion` keeps the poses but
  removes the bobbing, the stepping leg and the walk animation.
- The explorer speaks through one speech bubble, not a panel. Board 01 drew both
  a cream bubble above the character and a four-button "Estado del personaje"
  panel; the owner's verdict is that the panel is design scaffolding and must not
  ship, so the product has no state switcher and the bubble carries the state on
  its own. It says `¿Qué zona?` while `pensar`, the destination's own name while
  `leer` (warmer and more useful than "Leyendo"), and nothing while `caminar` or
  `esperar`, because the motion says it. It is screen-sized (it never scales with
  the world's zoom and is never `image-rendering: pixelated`), placed from the
  same camera projection of the sprite's feet, `pointer-events: none` so it never
  blocks a drag, and `aria-hidden` because the card is the one accessible source
  of the same information. `placeHeroBubble` picks the slot from a fixed ladder:
  above the sprite, above the selected chip (pushed past it, as long as that slot
  also clears the sprite), under the sprite (the top-edge flip, with the tail
  pointing up), under the chip; the first slot that is fully inside the viewport
  and clear of the chip wins, so the choice is deterministic and the two boxes
  never touch. `BUBBLE_CLEARANCE` is wider than `BUBBLE_TAIL`, so the tail cannot
  reach the chip either. The bubble fades in and out over 140 ms, and appears and
  disappears instantly under `prefers-reduced-motion`.
- Anchors are the georef projection of the recorded latitude/longitude
  (`anchors.points[].x/y`), and `anchors.points[].shore` is the drawn waterline
  at the same along-shore position. No art offset is applied: the drawn
  position is the honest projection of the surveyed coordinate.
- The beach rail is the along-shore axis itself, not a fixed pixel span: it is
  built from the anchors' `s_m` (metres from the north-west end) and their world
  pixels, so it is exact at every stop and grows with the destination list. A
  stop becomes a camera with `centreOn` (exact, then snapped to the art grid at
  rest); the camera's position on the rail is the nearest point of that axis
  under the viewport centre. The rail is a `role="slider"` with a visible focus
  ring: arrows step 100 m, Home/End jump to the ends, Enter/Space select the
  nearest destination, and it swallows its own keys so the map does not pan too.
  Each destination is a tick with no separate label, so nothing can collide on a
  narrow screen. The km readout and the two end labels are relative to the
  axis' own west end, which is the bay, not `s = 0`. A place the drawn world does
  not cover would go to the cross-zone band: a normal grid row *inside* the
  rail's own box, above its header, so it can never float over the world or
  shift the ticks; it would share one caption, be marked as zona de bahía, open
  the owner's exact Maps URL in a new tab, and be styled as secondary (dashed
  border, lower contrast, no marker or number). The current package covers every
  place, so that band renders nothing.
- The drag does not ride on React's synthetic pointer events. `WorldMap` attaches
  `pointerdown`, `pointermove`, `pointerup` and `pointercancel` to the container
  with `addEventListener` (`{ passive: false }`), attempts `setPointerCapture`
  only *after* the press is registered, keeps going through `window` listeners if
  capture fails, and treats `pointercancel` exactly like `pointerup`: a touch
  browser that claims the gesture must not leave a stale pointer behind.
  `pointerdown`/`pointermove` call `preventDefault()`, so the page cannot scroll
  under the finger, and `.world-map` carries `touch-action: none` plus
  `overscroll-behavior: contain`. `touch-action` is not inherited, so every
  full-size decorative layer repeats `pointer-events: none` **and**
  `touch-action: none`: a full-size layer that could become the hit target would
  hand the touch gesture to the browser and cancel the pointer stream, which is
  invisible in the console. `navigation.test.ts` pins that invariant.
- The gesture is a pure reducer (`panGesture.ts`): one pointer pans by the screen
  delta divided by the zoom, two pinch and translate with their midpoint, the
  press/drag threshold decides whether a release selects its marker, and both
  release kinds end the gesture. It is exercised headlessly with pointer
  sequences at zoom 1, 2 and 3, including presses on markers and on names, on
  both axes and to the four edges of the world.
- Drag frames do not touch React state: the camera is written straight into
  `cameraStore`, the repaint is one `requestAnimationFrame`, and the along-shore
  readout is published by `railSync.ts` at most once per frame. Nothing a render
  does can write the camera except the initial viewport measurement (`init`) and
  a resize (`resize`); `cameraStore.test.ts` pins that, and it also pins that
  publishing the readout never writes the camera at all.
- `?depurar=1` turns on a fixed, inert panel that shows the pointer events of the
  last second (down/move/up/cancel), whether the press travelled, the camera
  `x/y/zoom`, the viewport, the last three press targets as CSS selectors, the
  `touch-action` computed on the last target and the reason of the last camera
  write. Without the query parameter the probe stores nothing, no timer runs and
  nothing is rendered. It is `pointer-events: none`, so it can never observe a
  press it caused.
- Light modes (Día · Atardecer · Noche) are two blended layers over the world
  layer only: a `multiply` tint (sunset orange into gold, or night blue over
  ocean teal) and a `screen` light on the sea side. They sit above the chunk
  tiles and below the explorer, the chips, the rail and the card, so those keep
  their own colours and contrast in every mode; `.world-map` is
  `isolation: isolate`, so the grade never touches the header or the page. No
  filter is involved, so `image-rendering: pixelated` is unaffected. Modes
  cross-fade on opacity, and `prefers-reduced-motion` removes the cross-fade. The
  choice is a session preference in `sessionStorage`, with Día as the safe
  fallback when storage is denied.
  The light is directional, not a lamp: the grade layers are anchored to the
  frame, the world is drawn with the sea across its lower third, so "seaward" is
  the bottom of the frame at every camera position. The old glow was a single
  `radial-gradient`, and over flat open water the edge of its falloff was
  legible as a glowing ring (`si me voy al mar, se puede observar un aro de
  luz`). Both modes now use a band anchored to the sea side that dissolves
  upward on a multi-stop eased ramp (ten stops in Atardecer, nine in Noche, peak
  in the lower fifth and exact zero inside the top fifth) plus a bloom so large
  and so faint that its curvature cannot be traced. A vertical ramp has no
  interior contour at all, so there is nothing to see as a ring or a line over
  water, and the pixel art underneath keeps its contrast. `scripts/og-card.mjs`
  still carries a copy of the old radial for the share card: re-run it after
  updating that copy.

## Tests

Pure modules are covered by Node's test runner (no browser required):

```
npm test
```

`labels.test.ts`, `hero.test.ts` and `alongshore.test.ts` read the baked
manifest, so the label positions, the explorer's projection, the anchor
round-trip and the rail's along-shore mapping are asserted against the real
package geometry rather than a fixture; no browser is needed to prove the
labels stay on screen or that a rail stop centres its destination.
`hero.test.ts` also sweeps the real catalogue at zoom 1, 2 and 3 over two
viewports (desktop and a 412 px phone), with the character standing on its own
destination and with the chip belonging to a destination it just clicked, and
asserts for every position that the bubble keeps its Spanish copy, stays fully
inside the viewport, never covers the sprite and never touches the chip —
including the positions where the plain slot would have hit the chip and the
bubble has to be pushed past it. The phone sheet's rules are pinned there too:
which viewports get the sheet, that it never takes more than 60% (and at least
55%) of the viewport, when a downward drag dismisses it, that an upward drag
never moves it, the smallest pan that keeps the selected marker visible above
it, and that a 22 px chip plus its band reaches the 44 px touch target.
`lightMode.test.ts` covers the session persistence and the keyboard keys with an
injected store, so it needs no browser storage either. `tour.test.ts` drives the
first-visit machine headlessly: advance on each step's action, `Siguiente`,
`Saltar`, replay reset, one step at a time, a block while a card/info sheet is
open, and the injected versioned localStorage flag (a different stored version
re-offers the tour, the current one does not). `audio/song.test.ts` pins the
seeded score (determinism of notes and crackles, 90 BPM, 64/3 s, the G# dorian
scale, the I–ii–IV–I chords bar by bar and their four-note qualities, the 15 ms
swing on off-beat eighths, the measured attack rate (2,58/s) and largest gap
(400 ms) of the flowing comping, the melody's register, its octave doubling and
the two bars it leaves empty, that every note belongs to the one piano voice, no
note crossing the loop point);
`audio/engine.test.ts` drives the engine through a mocked `AudioContext` (one
graph and no second one, the fixed bus and its filters/delays/panners, note
start times for the seeded timeline, the piano partials and decay, a whole loop
walked to prove there is no sawtooth, no swept oscillator and no second voice,
the seeded vinyl buffer and crackles, the 0,8 s/1 s gain envelope, release and
suspend on stop, resume issued synchronously with an honest promise, and
`close()` on dispose); `audio/state.test.ts` covers the preference and the
toggle state machine (gesture gate, on-by-default, off across reloads, hide and
show, the gesture kinds that count, the already-interactive mount, and the
blocked-then-retry rule a phone needs). `catalog.test.ts` proves
the eleven-entry owner list, the eleven georef projections, that no entry is
left cross-zone, and the destino-only rail stops; `navigation.test.ts` covers the
pointer-events of the full-viewport layers and which presses start a pan.
