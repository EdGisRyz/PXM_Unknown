/**
 * Explorer character contract tests. Pure data + pure state machine, no browser:
 *   node --test src/world/hero.test.ts
 *
 * The sprite is the approved art (`Proyect-Context/05-character-design/3D
 * Adventurer Character.png`) translated to the 32x48 pixel layout the board-01
 * artboard already drew: teal hooded raincoat, brown bandolier and belt with a
 * brass buckle, sword on the back, dark gloves, brown laced boots, dark hair.
 * Its four product states are esperar, caminar, pensar and leer.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { worldToScreen, type Camera, type Size } from './camera.ts';
import {
  BUBBLE_CLEARANCE,
  BUBBLE_GAP,
  BUBBLE_HEIGHT,
  BUBBLE_MARGIN,
  BUBBLE_TAIL,
  HERO_HEIGHT,
  HERO_PALETTE,
  HERO_WIDTH,
  INITIAL_HERO,
  THINKING_MS,
  TRAVEL_MS,
  SHEET_BREAKPOINT,
  SHEET_DISMISS_MIN,
  SHEET_MARKER_MARGIN,
  TOUCH_TARGET,
  bubbleText,
  bubbleWidth,
  dismissesSheet,
  heroDelayMs,
  isSheetViewport,
  markerClearShift,
  sheetDismissDistance,
  sheetDragOffset,
  sheetMaxHeight,
  SHEET_MAX_SHARE,
  touchBandPadding,
  heroPixels,
  heroWorldPoint,
  initialHero,
  paintHero,
  placeHeroBubble,
  reduceHero,
  travelPoint,
  type HeroTimeline,
} from './hero.ts';
import {
  LABEL_HEIGHT,
  estimateLabelWidth,
  labelRect,
  layoutLabels,
  type LabelRect,
  type LabelTarget,
} from './labels.ts';
import { buildCatalogue } from './catalog.ts';
import { destinationsFromAnchors } from './destinations.ts';
import {
  FAUNA_ATLAS_SIZE,
  FAUNA_FRAME_MS,
  FAUNA_KINDS,
  FAUNA_PLACEMENTS,
  PEOPLE_ANIMATED,
  PEOPLE_ATLAS_SIZE,
  PEOPLE_FRAME_MS,
  PEOPLE_KINDS,
  type FaunaKind,
} from './fauna.ts';
import {
  createFaunaAnimator,
  faunaFrameAt,
  faunaGroundPoint,
  faunaPlacementFrame,
  faunaPoseAt,
  faunaWorldRect,
  type FaunaSprite,
} from './faunaAnimation.ts';
import { parseWorldManifest } from './worldPackage.ts';

const manifest = parseWorldManifest(
  JSON.parse(
    readFileSync(
      new URL('../../design/zicatela-world/.build/world/manifest.json', import.meta.url),
      'utf8',
    ),
  ),
);
const world: Size = { width: manifest.world.width, height: manifest.world.height };
const destinations = destinationsFromAnchors(manifest.anchors.points);
const anchors = new Map(destinations.map((destination) => [destination.id, destination.shore]));
const anchorOf = (id: string) => anchors.get(id) ?? null;
const startPoint = destinations[0]?.shore ?? { x: world.width / 2, y: world.height / 2 };

const select = (hero: HeroTimeline, id: string) => reduceHero(hero, { type: 'seleccionar', id });

test('the state machine walks select -> pensar -> leer, and travel -> caminar', () => {
  // Idle until something is chosen.
  assert.equal(INITIAL_HERO.state, 'esperar');
  assert.equal(INITIAL_HERO.reading, null);

  // Click: the character thinks while the card is being chosen.
  const thinking = select(INITIAL_HERO, 'columpio-zicatela');
  assert.equal(thinking.state, 'pensar');
  assert.equal(thinking.choosing, 'columpio-zicatela');
  assert.equal(thinking.reading, null, 'la ficha todavía no está abierta');
  assert.equal(heroDelayMs(thinking), THINKING_MS);

  // Card opens: leer.
  const reading = reduceHero(thinking, { type: 'abrir-ficha' });
  assert.equal(reading.state, 'leer');
  assert.equal(reading.reading, 'columpio-zicatela');
  assert.equal(reading.standing, 'columpio-zicatela');
  assert.equal(reading.choosing, null);
  assert.equal(heroDelayMs(reading), null);

  // A different destination: think first, then walk, then read.
  const next = select(reading, 'arco-piedra');
  assert.equal(next.state, 'pensar');
  assert.equal(next.reading, null, 'la ficha anterior se cierra al elegir otra');
  assert.equal(next.travel, null);

  const walking = reduceHero(next, { type: 'abrir-ficha' });
  assert.equal(walking.state, 'caminar');
  assert.deepEqual(walking.travel, { from: 'columpio-zicatela', to: 'arco-piedra' });
  assert.equal(walking.reading, null, 'no se lee mientras se camina');
  assert.equal(heroDelayMs(walking), TRAVEL_MS);

  const arrived = reduceHero(walking, { type: 'llegar' });
  assert.equal(arrived.state, 'leer');
  assert.equal(arrived.reading, 'arco-piedra');
  assert.equal(arrived.standing, 'arco-piedra');
  assert.equal(arrived.travel, null);

  // Closing the card returns to esperar without moving the character.
  const closed = reduceHero(arrived, { type: 'cerrar' });
  assert.equal(closed.state, 'esperar');
  assert.equal(closed.reading, null);
  assert.equal(closed.standing, 'arco-piedra');
});

test('re-opening the destination the character stands on thinks instead of walking', () => {
  const atSwing = reduceHero(
    reduceHero(INITIAL_HERO, { type: 'seleccionar', id: 'columpio-zicatela' }),
    { type: 'abrir-ficha' },
  );
  const reopened = select(reduceHero(atSwing, { type: 'cerrar' }), 'columpio-zicatela');
  assert.equal(reopened.state, 'pensar');
  assert.equal(reopened.travel, null, 'ya está ahí: no hay viaje');
  assert.equal(reduceHero(reopened, { type: 'abrir-ficha' }).reading, 'columpio-zicatela');
});

/**
 * The owner's Defect 1: on first load the explorer has to be visibly standing
 * on the beach, and it is drawn on the destination the camera opens on. The
 * state machine therefore has to start on that same destination: with
 * `standing: null` the first click on another destination teleported the
 * character instead of walking it, which contradicted what was on screen.
 */
test('the explorer starts standing on the destination the map opens on', () => {
  const start = destinations[0];
  assert.ok(start, 'el paquete debe traer anclas');

  const opened = initialHero(start.id);
  assert.equal(opened.state, 'esperar');
  assert.equal(opened.standing, start.id, 'arranca de pie en su ancla');
  assert.equal(opened.reading, null);
  assert.equal(heroDelayMs(opened), null, 'nada pendiente al abrir');
  assert.deepEqual(
    heroWorldPoint(opened, anchorOf, startPoint),
    anchorOf(start.id),
    'la posición dibujada es la de su ancla, no el punto por defecto',
  );

  // Its own destination opens the card without a walk. Any other one walks.
  const own = reduceHero(select(opened, start.id), { type: 'abrir-ficha' });
  assert.equal(own.state, 'leer');
  assert.equal(own.travel, null);

  const other = destinations[destinations.length - 1];
  assert.ok(other);
  const elsewhere = reduceHero(select(opened, other.id), { type: 'abrir-ficha' });
  assert.equal(elsewhere.state, 'caminar', 'cambiar de destino es caminar, no teletransportarse');
  assert.deepEqual(elsewhere.travel, { from: start.id, to: other.id });

  // Without a catalogue the timeline is the plain idle one.
  assert.deepEqual(initialHero(null), INITIAL_HERO);
});

test('clicking the destination that already has its card open changes nothing', () => {
  const reading = reduceHero(select(INITIAL_HERO, 'cactus-beach-club'), { type: 'abrir-ficha' });
  assert.equal(select(reading, 'cactus-beach-club'), reading);
});

test('stray events and clicks during a transition cannot stack timers', () => {
  assert.equal(reduceHero(INITIAL_HERO, { type: 'abrir-ficha' }), INITIAL_HERO);
  assert.equal(reduceHero(INITIAL_HERO, { type: 'llegar' }), INITIAL_HERO);
  assert.equal(reduceHero(INITIAL_HERO, { type: 'cerrar' }), INITIAL_HERO);

  const thinking = select(INITIAL_HERO, 'columpio-zicatela');
  assert.equal(select(thinking, 'cactus-beach-club'), thinking, 'una selección en vuelo se descarta, no se acumula');
  const reading = reduceHero(select(INITIAL_HERO, 'columpio-zicatela'), { type: 'abrir-ficha' });
  assert.equal(reading.state, 'leer');
  const travelling = reduceHero(select(reading, 'piedra-iguana'), { type: 'abrir-ficha' });
  assert.equal(travelling.state, 'caminar');
  assert.equal(select(travelling, 'cactus-beach-club'), travelling);
});

test('the travel curve starts and ends on the two anchors and bows off the chord', () => {
  const from = { x: 100, y: 200 };
  const to = { x: 700, y: 200 };

  assert.deepEqual(travelPoint(from, to, 0), from);
  assert.deepEqual(travelPoint(from, to, 1), to);
  assert.deepEqual(travelPoint(from, to, -4), from, 'progreso fuera de rango se recorta');
  assert.deepEqual(travelPoint(from, to, 4), to);

  const middle = travelPoint(from, to, 0.5);
  assert.ok(Math.abs(middle.x - 400) < 1e-9, 'la curva mantiene el punto medio horizontal');
  assert.ok(Math.abs(middle.y - 200) > 5, 'la curva se separa de la recta: no es un salto lineal');

  assert.deepEqual(travelPoint(from, from, 0.5), from, 'sin distancia no hay curva');
});

test('the character sits on the shoreline anchor of the selected destination', () => {
  assert.deepEqual(heroWorldPoint(INITIAL_HERO, anchorOf, startPoint), startPoint);

  const reading = reduceHero(select(INITIAL_HERO, 'columpio-zicatela'), { type: 'abrir-ficha' });
  assert.deepEqual(heroWorldPoint(reading, anchorOf, startPoint), anchorOf('columpio-zicatela'));

  const walking = reduceHero(select(reading, 'arco-piedra'), { type: 'abrir-ficha' });
  assert.deepEqual(heroWorldPoint(walking, anchorOf, startPoint, 0), anchorOf('columpio-zicatela'));
  assert.deepEqual(heroWorldPoint(walking, anchorOf, startPoint, 1), anchorOf('arco-piedra'));

  const report: string[] = [];
  for (const zoom of [1, 2, 3]) {
    const camera: Camera = { x: 0, y: 0, zoom };
    const heroPoint = heroWorldPoint(reading, anchorOf, startPoint);
    const screen = worldToScreen(camera, heroPoint);
    const anchor = anchors.get('columpio-zicatela');
    assert.ok(anchor, 'el ancla de los columpios debe existir');
    assert.deepEqual(screen, worldToScreen(camera, anchor), `zoom ${zoom}: el personaje no sigue la cámara`);
    report.push(`zoom ${zoom}: mundo=(${heroPoint.x.toFixed(2)}, ${heroPoint.y.toFixed(2)}) pantalla=(${screen.x.toFixed(2)}, ${screen.y.toFixed(2)})`);
  }
  console.log(`proyección del personaje sobre el ancla de los columpios:\n  ${report.join('\n  ')}`);
});

test('the sprite is 32x48 pixels of the approved palette in every state', () => {
  const palette = new Set<string>(Object.values(HERO_PALETTE));
  for (const state of ['esperar', 'caminar', 'pensar', 'leer'] as const) {
    for (const frame of [0, 1, 2]) {
      const pixels = heroPixels(state, frame, true);
      assert.ok(pixels.length > 10, `${state}: el sprite está vacío`);
      for (const pixel of pixels) {
        assert.ok(pixel.x >= 0 && pixel.y >= 0, `${state}: píxel fuera del lienzo`);
        assert.ok(pixel.x + pixel.w <= HERO_WIDTH, `${state}: píxel fuera por la derecha`);
        assert.ok(pixel.y + pixel.h <= HERO_HEIGHT, `${state}: píxel fuera por abajo`);
        assert.ok(palette.has(pixel.colour), `${state}: color ajeno a la paleta ${pixel.colour}`);
      }
    }
  }

  // The owner's approved art: teal raincoat, brass buckle, sword blade, boots.
  const every = new Set(
    (['esperar', 'caminar', 'pensar', 'leer'] as const).flatMap((state) =>
      heroPixels(state, 0, true).map((pixel) => pixel.colour),
    ),
  );
  for (const colour of [
    HERO_PALETTE.coat,
    HERO_PALETTE.brass,
    HERO_PALETTE.steel,
    HERO_PALETTE.boot,
    HERO_PALETTE.strap,
  ]) {
    assert.ok(every.has(colour), `el sprite perdió el color ${colour}`);
  }
});

test('the four states are visually distinct poses', () => {
  const poses = new Map(
    (['esperar', 'caminar', 'pensar', 'leer'] as const).map((state) => [
      state,
      JSON.stringify(heroPixels(state, 0, true)),
    ]),
  );
  assert.equal(new Set(poses.values()).size, 4, 'los cuatro estados deben dibujar poses distintas');
});

test('paintHero clears the canvas and fills exactly the pose rectangles', () => {
  const ops: Array<{ op: string; args: number[]; colour: string }> = [];
  let colour = '';
  const context = {
    clearRect: (...args: number[]) => ops.push({ op: 'clear', args, colour }),
    fillRect: (...args: number[]) => ops.push({ op: 'fill', args, colour }),
    get fillStyle(): string {
      return colour;
    },
    set fillStyle(value: string) {
      colour = value;
    },
  } as unknown as CanvasRenderingContext2D;

  paintHero(context, 'leer', 0, true);
  const expected = heroPixels('leer', 0, true);
  assert.deepEqual(ops[0], { op: 'clear', args: [0, 0, HERO_WIDTH, HERO_HEIGHT], colour: '' });
  assert.equal(ops.length, expected.length + 1);
  for (const [index, entry] of expected.entries()) {
    const op = ops[index + 1];
    assert.ok(op, `falta el relleno ${index}`);
    assert.equal(op.op, 'fill');
    assert.deepEqual(op.args, [entry.x, entry.y, entry.w, entry.h]);
    assert.equal(op.colour, entry.colour);
  }
});

test('prefers-reduced-motion keeps the poses but removes the bobbing and leaning', () => {
  for (const state of ['esperar', 'caminar'] as const) {
    assert.notEqual(
      JSON.stringify(heroPixels(state, 0, true)),
      JSON.stringify(heroPixels(state, 1, true)),
      `${state}: sin animación el fotograma debería cambiar`,
    );
    assert.equal(
      JSON.stringify(heroPixels(state, 0, false)),
      JSON.stringify(heroPixels(state, 1, false)),
      `${state}: con movimiento reducido la pose es estática`,
    );
  }
});


/* ------------------------------------------------------------------------- */
/* The explorer's speech bubble                                              */
/* ------------------------------------------------------------------------- */

/**
 * The owner's verdict on board 01: the four-button "Estado del personaje" panel
 * is design scaffolding and must not ship, and the cream bubble above the
 * character is right. The bubble therefore carries the state on its own, in
 * Spanish, and only when there is something to say.
 */
test('the bubble says what the explorer is doing, and is silent when the motion says it', () => {
  assert.equal(bubbleText('pensar'), '¿Qué zona?', 'pensar pregunta a dónde ir');
  assert.equal(
    bubbleText('leer', 'Columpio de Zicatela'),
    'Columpio de Zicatela',
    'leer dice el nombre del destino, no "Leyendo"',
  );
  assert.equal(bubbleText('caminar', 'Columpio de Zicatela'), '', 'caminar no habla: el movimiento lo dice');
  assert.equal(bubbleText('esperar', 'Columpio de Zicatela'), '', 'esperar no habla');
  assert.equal(bubbleText('leer', null), '', 'sin nombre no hay nada que decir');

  // A state with nothing to say renders nothing: no box, nothing to read.
  const noText = placeHeroBubble({
    state: 'caminar',
    destinationName: 'Columpio de Zicatela',
    hero: { x: 200, y: 400 },
    sprite: { width: HERO_WIDTH, height: HERO_HEIGHT },
    viewport: { width: 1440, height: 900 },
    chip: null,
  });
  assert.equal(noText.visible, false);
  assert.equal(noText.text, '');
  assert.equal(noText.rect.width, 0);
  assert.equal(noText.rect.height, 0);

  // The copy follows the real timeline, not a prop: click, walk, arrive, close.
  const atSwing = initialHero('columpio-zicatela');
  const thinking = reduceHero(atSwing, { type: 'seleccionar', id: 'arco-piedra' });
  assert.equal(bubbleText(thinking.state, null), '¿Qué zona?');
  const walking = reduceHero(thinking, { type: 'abrir-ficha' });
  assert.equal(bubbleText(walking.state, 'Arco de Piedra'), '');
  const arrived = reduceHero(walking, { type: 'llegar' });
  assert.equal(bubbleText(arrived.state, 'Arco de Piedra'), 'Arco de Piedra');
  assert.equal(
    bubbleText(reduceHero(arrived, { type: 'cerrar' }).state, null),
    '',
    'cerrar la ficha calla la burbuja',
  );
});

const bubbleViewports: readonly Size[] = [
  { width: 1440, height: 900 },
  { width: 412, height: 924 },
];
const spriteAt = (zoom: number): Size => ({ width: HERO_WIDTH * zoom, height: HERO_HEIGHT * zoom });

const insideBubble = (rect: LabelRect, viewport: Size): boolean =>
  rect.x >= BUBBLE_MARGIN - 1e-9 &&
  rect.y >= BUBBLE_MARGIN - 1e-9 &&
  rect.x + rect.width <= viewport.width - BUBBLE_MARGIN + 1e-9 &&
  rect.y + rect.height <= viewport.height - BUBBLE_MARGIN + 1e-9;

/** The bubble keeps `BUBBLE_CLEARANCE` from the chip: the inflated chip wins. */
const crossesChip = (rect: LabelRect, chip: LabelRect): boolean =>
  rect.x < chip.x + chip.width + BUBBLE_CLEARANCE &&
  chip.x - BUBBLE_CLEARANCE < rect.x + rect.width &&
  rect.y < chip.y + chip.height + BUBBLE_CLEARANCE &&
  chip.y - BUBBLE_CLEARANCE < rect.y + rect.height;

const crosses = (a: LabelRect, b: LabelRect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** The real catalogue: names, world points and the chip layout a visitor sees. */
const bubbleCatalogue = manifest.georef
  ? buildCatalogue(manifest.georef, world).destinations
  : destinations;
const bubbleTargets: LabelTarget[] = bubbleCatalogue.map((destination) => ({
  id: destination.id,
  name: destination.name,
  point: destination.point,
}));
const bubbleWidths = new Map(
  bubbleTargets.map((target) => [target.id, estimateLabelWidth(target.name)]),
);

/** Where the character's feet are put on screen: fractions of the viewport. */
const bubbleSpots: ReadonlyArray<readonly [number, number]> = [
  [0.5, 0],
  [0.5, 20],
  [0.5, 140],
  [0.5, 0.5],
  [0, 0.5],
  [1, 0.5],
  [0.5, 1],
];

test('the bubble never clips and never lands on the destination chip, at zoom 1, 2 and 3', () => {
  const report: string[] = [];
  let checked = 0;
  let pushed = 0;
  let flipped = 0;

  for (const viewport of bubbleViewports) {
    for (const zoom of [1, 2, 3]) {
      const sprite = spriteAt(zoom);
      const before = checked;
      for (const chipOwner of bubbleCatalogue) {
        for (const state of ['leer', 'pensar'] as const) {
          // `leer` is the character standing on the destination whose card is
          // open; `pensar` is the character still where it was while the chip
          // already marks the destination it just clicked, which is the case
          // that puts the two boxes over the same slot.
          const standings = state === 'leer' ? [chipOwner] : bubbleCatalogue;
          for (const standing of standings) {
            for (const [fx, fy] of bubbleSpots) {
              const sx = Math.min(Math.max(fx * viewport.width, 60), viewport.width - 60);
              const sy = Math.min(Math.max(fy * viewport.height, 20), viewport.height - 20);
              const camera: Camera = {
                x: standing.shore.x - sx / zoom,
                y: standing.shore.y - sy / zoom,
                zoom,
              };
              const placements = layoutLabels({
                camera,
                viewport,
                targets: bubbleTargets,
                selectedId: chipOwner.id,
                widths: bubbleWidths,
              });
              const own = placements.find((placement) => placement.id === chipOwner.id);
              const chip = own?.showLabel ? labelRect(own) : null;
              const hero = worldToScreen(camera, standing.shore);
              assert.ok(
                Math.abs(hero.x - sx) < 1e-6 && Math.abs(hero.y - sy) < 1e-6,
                'la cámara de la prueba tiene que poner los pies en el punto pedido',
              );

              const destinationName = state === 'leer' ? standing.name : null;
              const input = {
                state,
                destinationName,
                hero,
                sprite,
                viewport,
                chip,
              };
              const bubble = placeHeroBubble(input);
              checked += 1;

              const where =
                `${viewport.width}x${viewport.height} zoom ${zoom} ` +
                `${standing.id}/${chipOwner.id} ${state} pies=(${sx},${sy}) ` +
                `chip=${chip ? `(${chip.x.toFixed(1)},${chip.y.toFixed(1)} ${chip.width}x${chip.height})` : 'ninguno'}`;

              assert.equal(bubble.visible, true, where);
              assert.equal(
                bubble.text,
                state === 'leer' ? standing.name : '¿Qué zona?',
                where,
              );
              assert.equal(bubble.rect.width, bubbleWidth(bubble.text, viewport), where);
              assert.equal(bubble.rect.height, BUBBLE_HEIGHT, where);
              assert.ok(
                insideBubble(bubble.rect, viewport),
                `recortada: ${where} burbuja=${JSON.stringify(bubble.rect)}`,
              );

              const body: LabelRect = {
                x: hero.x - sprite.width / 2,
                y: hero.y - sprite.height,
                width: sprite.width,
                height: sprite.height,
              };
              assert.ok(!crosses(bubble.rect, body), `encima del personaje: ${where}`);

              if (chip) {
                assert.ok(
                  !crossesChip(bubble.rect, chip),
                  `pisa la etiqueta: ${where} burbuja=${JSON.stringify(bubble.rect)}`,
                );
                const plainY = hero.y - sprite.height - BUBBLE_GAP - BUBBLE_HEIGHT;
                const plainRect: LabelRect = { ...bubble.rect, y: plainY };
                if (plainY >= BUBBLE_MARGIN && crossesChip(plainRect, chip)) {
                  // The plain slot would have hit the chip, so the bubble had to
                  // be pushed clear of it: above it or under it, never on it.
                  pushed += 1;
                }
              }

              if (bubble.side === 'below') {
                flipped += 1;
                assert.ok(
                  bubble.rect.y >= hero.y - 1e-9,
                  `girada pero no bajo los pies: ${where}`,
                );
              }

              assert.ok(
                bubble.tailX >= bubble.rect.x + 12 - 1e-9 &&
                  bubble.tailX <= bubble.rect.x + bubble.rect.width - 12 + 1e-9,
                `la cola se sale de la burbuja: ${where}`,
              );
              // Deterministic: the same frame always gives the same slot.
              assert.deepEqual(
                placeHeroBubble(input),
                bubble,
                `no es determinista: ${where}`,
              );
            }
          }
        }
      }
      report.push(
        `${viewport.width}x${viewport.height} zoom ${zoom}: ${checked - before} posiciones`,
      );
    }
  }

  assert.ok(checked > 500, `faltan casos: ${checked}`);
  assert.ok(pushed > 0, 'ningún caso empuja la burbuja más allá de la etiqueta');
  assert.ok(flipped > 0, 'ningún caso da la vuelta a la burbuja');
  console.log(
    `burbuja del explorador contra el catálogo real: ${checked} posiciones, ` +
      `${pushed} empujadas más allá de la etiqueta, ${flipped} giradas bajo los pies\n  ` +
      report.join('\n  '),
  );
});

test('the chip wins the slot over the head, and the top edge flips the bubble under the feet', () => {
  const viewport: Size = { width: 1440, height: 900 };
  const sprite = spriteAt(1);
  const text = 'Columpio de Zicatela';
  const width = bubbleWidth(text, viewport);

  // A chip sitting over the head: the plain slot would cover it, so the bubble
  // is pushed past it and stops at exactly the gap the chip itself keeps. The
  // clearance is wider than the tail, so the tail cannot touch the chip either.
  assert.ok(BUBBLE_CLEARANCE > BUBBLE_TAIL, 'el hueco tiene que pasar de la cola');
  const headChip: LabelRect = { x: 560, y: 322, width: 158, height: 22 };
  const pushedBubble = placeHeroBubble({
    state: 'leer',
    destinationName: text,
    hero: { x: 720, y: 400 },
    sprite,
    viewport,
    chip: headChip,
  });
  assert.equal(pushedBubble.side, 'above');
  assert.equal(
    pushedBubble.rect.y + pushedBubble.rect.height,
    headChip.y - BUBBLE_CLEARANCE,
    'la burbuja se detiene justo encima de la etiqueta, no encima de ella',
  );
  assert.equal(pushedBubble.rect.width, width);
  assert.equal(pushedBubble.rect.x, 720 - width / 2, 'centrada en el personaje');

  // Near the top edge there is no room above the sprite: under the feet.
  const flippedBubble = placeHeroBubble({
    state: 'pensar',
    hero: { x: 720, y: 40 },
    sprite,
    viewport,
    chip: null,
  });
  assert.equal(flippedBubble.side, 'below');
  assert.equal(flippedBubble.rect.y, 40 + BUBBLE_GAP);
  assert.equal(flippedBubble.text, '¿Qué zona?');

  // Room above: the artboard's slot, one gap over the hood, tail on the head.
  const normal = placeHeroBubble({
    state: 'leer',
    destinationName: text,
    hero: { x: 720, y: 600 },
    sprite,
    viewport,
    chip: null,
  });
  assert.equal(normal.side, 'above');
  assert.equal(normal.rect.y, 600 - HERO_HEIGHT - BUBBLE_GAP - BUBBLE_HEIGHT);
  assert.equal(normal.tailX, 720, 'la cola apunta al personaje');

  // At the left edge the box is clamped inside the viewport and the tail stays
  // on the bubble's edge, so it is never half off screen.
  const edge = placeHeroBubble({
    state: 'leer',
    destinationName: text,
    hero: { x: 6, y: 600 },
    sprite,
    viewport,
    chip: null,
  });
  assert.equal(edge.rect.x, BUBBLE_MARGIN);
  assert.ok(edge.rect.x + edge.rect.width <= viewport.width - BUBBLE_MARGIN);
  assert.equal(edge.tailX, edge.rect.x + 12, 'la cola se queda en el borde de la burbuja');
});

/* --------------------------------------------------------------------------- */
/* ---------------------------------------------------------------------------
 * Beach fauna scheduler
 *
 * The animated fauna are the explorer's siblings: world-anchored sprites that
 * cycle frames with the camera. `faunaAnimation.ts` keeps the frame maths, the
 * phase offsets, the reduced-motion rule and the off-screen skip pure and
 * DOM-free, so they are tested here with the rest of the world-sprite contract.
 */
const FAUNA_VIEW: Size = { width: 200, height: 120 };
const FAUNA_FIXTURE: FaunaKind = {
  id: 'fauna.prueba',
  atlasX: 0,
  atlasY: 0,
  frameWidth: 10,
  frameHeight: 8,
  frames: 3,
  anchorX: 5,
  anchorY: 4,
  animated: true,
};
const faunaSprite = (index: number, x: number, y: number, phase = 0): FaunaSprite => ({
  index,
  kind: FAUNA_FIXTURE,
  placement: { kind: FAUNA_FIXTURE.id, x, y, phase },
});
const faunaCamera = (x: number, y: number, zoom = 1): Camera => ({ x, y, zoom });

test('fauna frame advances once per frame period and wraps', () => {
  assert.equal(faunaFrameAt(0, 3, 0, false), 0);
  assert.equal(faunaFrameAt(0, 3, FAUNA_FRAME_MS - 1, false), 0);
  assert.equal(faunaFrameAt(0, 3, FAUNA_FRAME_MS, false), 1);
  assert.equal(faunaFrameAt(0, 3, FAUNA_FRAME_MS * 2, false), 2);
  assert.equal(faunaFrameAt(0, 3, FAUNA_FRAME_MS * 3, false), 0);
  // A single-frame sprite never leaves frame 0.
  assert.equal(faunaFrameAt(0.7, 1, FAUNA_FRAME_MS * 4, false), 0);
});

test('fauna phase offsets keep same-kind sprites out of lockstep', () => {
  const sequence = (phase: number): number[] =>
    [0, 1, 2, 3, 4, 5].map((step) => faunaFrameAt(phase, 3, step * FAUNA_FRAME_MS, false));
  assert.deepEqual(sequence(0), [0, 1, 2, 0, 1, 2]);
  assert.deepEqual(sequence(1 / 3), [1, 2, 0, 1, 2, 0]);
  assert.notDeepEqual(sequence(0), sequence(1 / 3));
  // Between them they still visit every frame of the cycle.
  assert.deepEqual([...new Set(sequence(1 / 3))].sort(), [0, 1, 2]);
});

test('prefers-reduced-motion holds a single static frame', () => {
  for (const time of [0, 17, FAUNA_FRAME_MS, FAUNA_FRAME_MS * 11]) {
    assert.equal(faunaFrameAt(0.42, 3, time, true), 0, `t=${time}`);
  }
});

test('fauna pose follows the camera scale and the ground anchor', () => {
  const sprite = faunaSprite(0, 100, 80);
  const near = faunaPoseAt(sprite, faunaCamera(0, 0), FAUNA_VIEW, 0, false);
  assert.deepEqual(
    { left: near.left, top: near.top, width: near.width, height: near.height },
    { left: 95, top: 76, width: 10, height: 8 },
    'at zoom 1 the frame sits on its anchor',
  );
  assert.equal(near.visible, true);

  const close = faunaPoseAt(sprite, faunaCamera(50, 40, 3), FAUNA_VIEW, 0, false);
  assert.deepEqual(
    { left: close.left, top: close.top, width: close.width, height: close.height },
    { left: 135, top: 108, width: 30, height: 24 },
    'at zoom 3 the same world point is three times the distance away',
  );
});

test('fauna off screen is never painted and never animates', () => {
  const painted: number[] = [];
  const animator = createFaunaAnimator((pose) => painted.push(pose.index));
  const sprite = faunaSprite(7, 900, 80);

  const away = animator.tick([sprite], faunaCamera(0, 0), FAUNA_VIEW, 0, false);
  assert.deepEqual(away, { painted: 0, unchanged: 0, offscreen: 1 });
  assert.deepEqual(painted, []);

  const inView = animator.tick([sprite], faunaCamera(850, 0), FAUNA_VIEW, 0, false);
  assert.deepEqual(inView, { painted: 1, unchanged: 0, offscreen: 0 });
  assert.deepEqual(painted, [7]);
});

test('fauna repaints only when the frame changes; reduced motion paints once', () => {
  const painted: number[] = [];
  const animator = createFaunaAnimator((pose) => painted.push(pose.frame));
  const sprite = faunaSprite(0, 40, 40);
  const camera = faunaCamera(0, 0);

  assert.equal(animator.tick([sprite], camera, FAUNA_VIEW, 0, false).painted, 1);
  assert.equal(animator.tick([sprite], camera, FAUNA_VIEW, 0, false).painted, 0);
  assert.equal(animator.tick([sprite], camera, FAUNA_VIEW, FAUNA_FRAME_MS, false).painted, 1);
  assert.deepEqual(painted, [0, 1]);

  const still: number[] = [];
  const reduced = createFaunaAnimator((pose) => still.push(pose.frame));
  assert.equal(reduced.tick([sprite], camera, FAUNA_VIEW, 0, true).painted, 1);
  assert.equal(reduced.tick([sprite], camera, FAUNA_VIEW, 60_000, true).painted, 0);
  assert.deepEqual(still, [0]);
});

// The owner's ranges, in LOD-0 art px: a cow is already ~30 m long at this
// scale, so motion is what makes it findable and the radius stays small so no
// animal can leave its plot. The beach kinds get the smallest discs that still
// read as movement: a crab lives right on the tide line.
const FAUNA_RADIUS: Readonly<Record<string, readonly [number, number]>> = {
  'inland.vaca': [10, 18],
  'inland.caballo': [10, 18],
  'inland.chivo': [8, 14],
  'inland.burro': [8, 14],
  'inland.perro': [4, 8],
  'fauna.perro.pie': [4, 8],
  'fauna.perro.echado': [4, 8],
  'inland.gallina': [2, 4],
  'fauna.pelicano.posado': [2, 4],
  'fauna.gaviota.posada': [2, 6],
  'fauna.iguana.roca': [2, 6],
  'fauna.tortuga': [2, 4],
  'fauna.cangrejo': [2, 4],
  'fauna.pelicano.vuelo': [4, 9],
  'fauna.gaviota.vuelo': [4, 9],
};

/** [kind, x, y, radius]: the measured fence clearance, encoded as data. */
const FAUNA_RADIUS_CAPS: ReadonlyArray<readonly [string, number, number, number]> = [
  ['inland.vaca', 3423, 558, 5],
];

test('the generated fauna table carries every animal, home point and wander', () => {
  assert.equal(FAUNA_PLACEMENTS.length, 56, '28 animales de playa y 28 de campo');
  const kinds = [...new Set(FAUNA_PLACEMENTS.map((placement) => placement.kind))].sort();
  assert.deepEqual(kinds, [
    'fauna.cangrejo',
    'fauna.gaviota.posada',
    'fauna.gaviota.vuelo',
    'fauna.iguana.roca',
    'fauna.pelicano.posado',
    'fauna.pelicano.vuelo',
    'fauna.perro.echado',
    'fauna.perro.pie',
    'fauna.tortuga',
    'inland.burro',
    'inland.caballo',
    'inland.chivo',
    'inland.gallina',
    'inland.perro',
    'inland.vaca',
  ]);

  for (const placement of FAUNA_PLACEMENTS) {
    const kind = FAUNA_KINDS[placement.kind];
    assert.ok(kind, `falta la especie ${placement.kind}`);
    assert.ok(
      kind.atlasX + kind.frameWidth * kind.frames <= FAUNA_ATLAS_SIZE.width &&
        kind.atlasY + kind.frameHeight <= FAUNA_ATLAS_SIZE.height,
      `${placement.kind} se sale del atlas`,
    );
    assert.ok(placement.phase >= 0 && placement.phase < 1, `fase fuera de 0..1`);
    assert.ok(
      Number.isInteger(placement.frame) &&
        (placement.frame as number) >= 0 &&
        (placement.frame as number) < kind.frames,
      `${placement.kind}: fotograma fuera del atlas`,
    );
    assert.equal(typeof placement.animated, 'boolean', `${placement.kind}: falta animated`);
    assert.ok((placement.frameMs as number) > 0, `${placement.kind}: falta el periodo`);

    // Every animal carries a wander plan: radius small, cycle in tens of
    // seconds, three periods that cannot march together.
    const wander = placement.wander;
    assert.ok(wander, `${placement.kind}: sin plan de paseo`);
    const [minRadius, maxRadius] = FAUNA_RADIUS[placement.kind] ?? [0, 0];
    // One placement is deliberately below its kind's range: the yard cow at
    // (3423, 558) stands 6.7 px from a fence section, so bake.py caps its disc
    // at 5 px and it can never be seen crossing the fence. Nothing else may be
    // capped, and nothing may ever exceed the owner's range.
    const cap = FAUNA_RADIUS_CAPS.find(
      ([kind, x, y]) => kind === placement.kind && x === placement.x && y === placement.y,
    );
    if (cap) {
      assert.equal(wander.radius, cap[3], `${placement.kind}: el radio capado cambió`);
    } else {
      assert.ok(
        wander.radius >= minRadius && wander.radius <= maxRadius,
        `${placement.kind}: radio ${wander.radius} fuera de ${minRadius}..${maxRadius}`,
      );
    }
    assert.ok(
      wander.orbitMs >= 15000 && wander.orbitMs <= 65000,
      `${placement.kind}: órbita ${wander.orbitMs} ms no son decenas de segundos`,
    );
    assert.ok(
      wander.orbitMs > wander.driftMs && wander.driftMs > wander.swayMs,
      `${placement.kind}: los periodos deben ser inconmensurables y distintos`,
    );
    assert.ok(
      wander.phaseA >= 0 && wander.phaseA < 1 && wander.phaseB >= 0 && wander.phaseB < 1,
      `${placement.kind}: fases del paseo fuera de 0..1`,
    );

    const rect = faunaWorldRect(kind, placement);
    assert.ok(
      rect.x >= 0 &&
        rect.y >= 0 &&
        rect.x + rect.width <= world.width &&
        rect.y + rect.height <= world.height,
      `${placement.kind} en ${placement.x},${placement.y} se sale del mundo`,
    );
    // The whole wander disc, not just the home point, stays inside the world.
    assert.ok(
      placement.x - wander.radius >= 0 &&
        placement.y - wander.radius >= 0 &&
        placement.x + wander.radius < world.width &&
        placement.y + wander.radius < world.height,
      `${placement.kind}: el paseo se sale del mundo`,
    );
  }

  // Every kind has a decided radius: a new species cannot slip in without one.
  assert.deepEqual(Object.keys(FAUNA_RADIUS).sort(), kinds);

  // Per sprite kind, the wander phases are not all identical: they do not march.
  for (const kind of kinds) {
    const kinded = FAUNA_PLACEMENTS.filter((placement) => placement.kind === kind);
    if (kinded.length < 2) continue; // a lone donkey has nothing to march with
    const trail = kinded.map((placement) => placement.wander?.phaseA);
    assert.ok(new Set(trail).size > 1, `${kind}: fases idénticas`);
  }
});

test('every animal wanders inside its home radius, for every kind and placement', () => {
  for (const placement of FAUNA_PLACEMENTS) {
    const wander = placement.wander;
    assert.ok(wander, `${placement.kind}: sin plan de paseo`);
    let near = Infinity;
    let far = 0;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let t = 0; t <= 180_000; t += 250) {
      const point = faunaGroundPoint(placement, t, false);
      assert.ok(
        Number.isFinite(point.x) && Number.isFinite(point.y),
        `${placement.kind}: punto no finito en t=${t}`,
      );
      const distance = Math.hypot(point.x - placement.x, point.y - placement.y);
      assert.ok(
        distance <= wander.radius + 1e-9,
        `${placement.kind} en t=${t}: ${distance.toFixed(2)} px del hogar, radio ${wander.radius}`,
      );
      near = Math.min(near, distance);
      far = Math.max(far, distance);
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
      minY = Math.min(minY, point.y);
      maxY = Math.max(maxY, point.y);
    }
    // It really uses the disc (not a jitter in one pixel) and it comes back
    // near its home point (the pause to graze).
    assert.ok(far > wander.radius * 0.4, `${placement.kind}: apenas se mueve`);
    assert.ok(near < wander.radius * 0.6, `${placement.kind}: nunca se detiene`);
    assert.ok(maxX - minX > 0.5 && maxY - minY > 0.5, `${placement.kind}: solo se mueve en un eje`);
  }
});

test('the wander is a pure function of time and does not move a herd in lockstep', () => {
  for (const placement of FAUNA_PLACEMENTS) {
    for (const time of [0, 1234, 30_000, 123_456.75]) {
      assert.deepEqual(
        faunaGroundPoint(placement, time, false),
        faunaGroundPoint(placement, time, false),
        `${placement.kind}: el mismo tiempo da otro punto`,
      );
    }
    assert.notDeepEqual(
      faunaGroundPoint(placement, 30_000, false),
      faunaGroundPoint(placement, 30_001, false),
      `${placement.kind}: no se mueve entre dos instantes`,
    );
  }

  // Same kind, same instant: every animal is somewhere different.
  const byKind = new Map<string, string[]>();
  for (const placement of FAUNA_PLACEMENTS) {
    const point = faunaGroundPoint(placement, 47_000, false);
    const key = `${(point.x - placement.x).toFixed(3)},${(point.y - placement.y).toFixed(3)}`;
    byKind.set(placement.kind, [...(byKind.get(placement.kind) ?? []), key]);
  }
  for (const [kind, keys] of byKind) {
    assert.equal(new Set(keys).size, keys.length, `${kind}: dos animales con el mismo desfase`);
  }

  // The home point is untouched as data: the animal is placed around it.
  for (const placement of FAUNA_PLACEMENTS) {
    const point = faunaGroundPoint(placement, 123_456.75, false);
    assert.ok(point.x !== placement.x || point.y !== placement.y);
  }
});

test('reduced motion pins every animal to its home point and its pose', () => {
  for (const placement of FAUNA_PLACEMENTS) {
    const kind = FAUNA_KINDS[placement.kind];
    assert.ok(kind, `falta la especie ${placement.kind}`);
    for (const time of [0, 1_000, 61_000]) {
      assert.deepEqual(
        faunaGroundPoint(placement, time, true),
        { x: placement.x, y: placement.y },
        `${placement.kind}: se movió con movimiento reducido`,
      );
    }
    assert.equal(
      faunaPlacementFrame(placement, kind, 5_000, true, placement.frameMs),
      placement.animated ? 0 : placement.frame,
      `${placement.kind}: fotograma distinto con movimiento reducido`,
    );
  }
});

test('a still animal holds its authored pose; an animated one cycles', () => {
  const still = FAUNA_PLACEMENTS.filter((placement) => placement.animated === false);
  assert.equal(still.length, 38, '38 animales posados y 18 animados');
  for (const placement of still) {
    const kind = FAUNA_KINDS[placement.kind];
    assert.ok(kind, `falta la especie ${placement.kind}`);
    for (const time of [0, 1_000, 999_999]) {
      assert.equal(
        faunaPlacementFrame(placement, kind, time, false, placement.frameMs),
        placement.frame,
        `${placement.kind}: un animal posado no cambia de pose`,
      );
    }
  }

  const hen = FAUNA_PLACEMENTS.find((placement) => placement.kind === 'inland.gallina');
  assert.ok(hen, 'falta una gallina');
  const kind = FAUNA_KINDS['inland.gallina'];
  assert.ok(kind, 'falta la gallina');
  const steps = [0, 599, 600, 1200, 1800].map((time) =>
    faunaPlacementFrame({ ...hen, phase: 0 }, kind, time, false, hen.frameMs),
  );
  assert.deepEqual(steps, [0, 0, 1, 2, 0], 'la gallina picotea en su reloj de 600 ms');
});

// ------------------------------------------------------------------ inland --
// The inland kit's only animation is the hen pecking in the farmyards. It rides
// the same scheduler as the coast, but on its own slower clock: a hen feeding
// should not flicker like a crab.
test('the inland hens are animated and peck on their own 600 ms clock', () => {
  const hens = FAUNA_PLACEMENTS.filter((placement) => placement.kind === 'inland.gallina');
  assert.equal(hens.length, 8, 'ocho gallinas en los corrales y los patios');

  const kind = FAUNA_KINDS['inland.gallina'];
  assert.ok(kind, 'falta la gallina');
  assert.equal(kind.animated, true, 'la gallina es el único animal interior animado');
  assert.equal(kind.frames, 3, 'tres picotazos');
  assert.equal(kind.frameMs, 600, 'su propio periodo, escrito por el kit');
  assert.ok((kind.frameMs ?? 0) > FAUNA_FRAME_MS, 'picotea más despacio que el cangrejo');

  // The scheduler reads the kind's period, not the atlas one: frame 0 lasts
  // until 600 ms, and the cycle is frames * period long.
  const first = hens[0];
  assert.ok(first, 'hay al menos una gallina');
  const placement = { ...first, phase: 0 };
  const placed = faunaWorldRect(kind, placement);
  const view = { x: placed.x - 50, y: placed.y - 50, width: 400, height: 300 };
  const near: Camera = { x: placed.x - 100, y: placed.y - 100, zoom: 1 };
  const sprite: FaunaSprite = { index: 0, kind, placement, frameMs: kind.frameMs };
  assert.equal(faunaPoseAt(sprite, near, view, 0, false).frame, 0);
  assert.equal(faunaPoseAt(sprite, near, view, 599, false).frame, 0, 'todavía en el primero');
  assert.equal(faunaPoseAt(sprite, near, view, 600, false).frame, 1);
  assert.equal(faunaPoseAt(sprite, near, view, 1200, false).frame, 2);
  assert.equal(faunaPoseAt(sprite, near, view, 1800, false).frame, 0, 'vuelve al principio');
  // ... while the atlas period would already be on its second frame.
  assert.equal(faunaFrameAt(0, 3, FAUNA_FRAME_MS, false), 1);

  // Reduced motion holds the hen still like everything else.
  assert.equal(faunaPoseAt(sprite, near, view, 600 * 7, true).frame, 0);

  // Per-sprite phases: the flock does not peck in lockstep.
  assert.ok(new Set(hens.map((hen) => hen.phase)).size > 1, 'fases idénticas');

  // Every hen lands in the inland belt: the drawn waterline is at y ~ 1192
  // and the farmland only starts at d ~ 410 m, which is y < 860.
  for (const hen of hens) {
    assert.ok(hen.y < 900, `gallina en ${hen.x},${hen.y}: se fue a la playa`);
    assert.ok(hen.x > 0 && hen.x < world.width, 'gallina fuera del mundo');
  }
});

// ------------------------------------------------------------------ people --
// The people kit rides the same scheduler with its own atlas and its own,
// much slower frame period: a couple walking should not flicker like a crab.
// They are pinned: a person standing or lying still is the pose, and only the
// animals wander.
test('the people are pinned: no wander plan, and the same pose at any time', () => {
  for (const placement of PEOPLE_ANIMATED) {
    assert.equal(placement.wander, undefined, `${placement.kind}: la gente no pasea`);
    const kind = PEOPLE_KINDS[placement.kind];
    assert.ok(kind, `${placement.kind}: clase desconocida`);
    const sprite: FaunaSprite = {
      index: 0,
      kind,
      placement,
      atlas: 'people',
      frameMs: PEOPLE_FRAME_MS,
    };
    const view: Size = { width: 400, height: 300 };
    const camera: Camera = { x: placement.x - 100, y: placement.y - 100, zoom: 1 };
    const first = faunaPoseAt(sprite, camera, view, 0, false);
    const later = faunaPoseAt(sprite, camera, view, 90_000, false);
    assert.deepEqual(
      { left: later.left, top: later.top },
      { left: first.left, top: first.top },
      `${placement.kind}: la gente se movió del sitio`,
    );
    assert.deepEqual(
      { left: first.left, top: first.top },
      { left: 100 - kind.anchorX, top: 100 - kind.anchorY },
      `${placement.kind}: no está en su punto`,
    );
  }
});

test('the people table is a separate animated set with its own period', () => {
  assert.equal(PEOPLE_ANIMATED.length, 10, 'diez figuras animadas');
  const kinds = [...new Set(PEOPLE_ANIMATED.map((placement) => placement.kind))].sort();
  assert.deepEqual(kinds, ['people.ninos', 'people.pareja', 'people.tablista'], 'tres clases');

  for (const placement of PEOPLE_ANIMATED) {
    const kind = PEOPLE_KINDS[placement.kind];
    assert.ok(kind, `${placement.kind}: clase desconocida`);
    assert.ok(kind.animated, `${placement.kind}: debería ser animada`);
    assert.ok(kind.frames > 1, `${placement.kind}: un solo frame`);
    assert.ok(
      kind.atlasX + kind.frameWidth * kind.frames <= PEOPLE_ATLAS_SIZE.width &&
      kind.atlasY + kind.frameHeight <= PEOPLE_ATLAS_SIZE.height,
      `${placement.kind}: fuera del atlas de personas`,
    );
    assert.ok(placement.phase >= 0 && placement.phase < 1, 'fase fuera de 0..1');
    const rect = faunaWorldRect(kind, placement);
    assert.ok(
      rect.x >= 0 &&
        rect.y >= 0 &&
        rect.x + rect.width <= world.width &&
        rect.y + rect.height <= world.height,
      `${placement.kind} se sale del mundo`,
    );
  }

  for (const kind of kinds) {
    const phases = PEOPLE_ANIMATED.filter((placement) => placement.kind === kind).map(
      (placement) => placement.phase,
    );
    assert.ok(new Set(phases).size > 1, `${kind}: fases idénticas`);
  }
});

test('people step on their own 900 ms clock and hold a pose with reduced motion', () => {
  assert.ok(PEOPLE_FRAME_MS > FAUNA_FRAME_MS, 'la gente va más despacio que los animales');
  assert.equal(faunaFrameAt(0, 2, 0, false, PEOPLE_FRAME_MS), 0);
  assert.equal(faunaFrameAt(0, 2, PEOPLE_FRAME_MS - 1, false, PEOPLE_FRAME_MS), 0);
  assert.equal(faunaFrameAt(0, 2, PEOPLE_FRAME_MS, false, PEOPLE_FRAME_MS), 1);
  assert.equal(faunaFrameAt(0, 2, PEOPLE_FRAME_MS * 2, false, PEOPLE_FRAME_MS), 0);
  assert.equal(faunaFrameAt(0.42, 2, PEOPLE_FRAME_MS * 7, true, PEOPLE_FRAME_MS), 0, 'sin movimiento');
});

test('a people sprite paints from the people atlas and repaints only on a frame change', () => {
  const first = PEOPLE_ANIMATED[0];
  assert.ok(first, 'hay al menos una figura animada');
  // Phase 0 keeps the frame boundary exactly on the period, so the test states
  // the rule instead of accidentally straddling a half-phase boundary.
  const placement = { ...first, phase: 0 };
  const kind = PEOPLE_KINDS[placement.kind];
  assert.ok(kind, 'clase conocida');

  const placed = faunaWorldRect(kind, placement);
  const view = { x: placed.x, y: placed.y, width: 400, height: 300 };
  const near: Camera = { x: placed.x - 100, y: placed.y - 100, zoom: 1 };
  const sprite: FaunaSprite = {
    index: 0,
    kind,
    placement,
    atlas: 'people',
    frameMs: PEOPLE_FRAME_MS,
  };

  assert.equal(faunaPoseAt(sprite, near, view, 0, false).atlas, 'people', 'atlas de personas');

  const painted: number[] = [];
  const animator = createFaunaAnimator((pose) => painted.push(pose.frame));
  assert.equal(animator.tick([sprite], near, view, PEOPLE_FRAME_MS, false).painted, 1, 'primer frame');
  assert.equal(
    animator.tick([sprite], near, view, PEOPLE_FRAME_MS + 50, false).painted,
    0,
    'mismo frame: no repinta',
  );
  assert.equal(
    animator.tick([sprite], near, view, PEOPLE_FRAME_MS * 2, false).painted,
    1,
    'frame nuevo: repinta',
  );
  assert.deepEqual(painted, [1, 0], 'pintó el frame 1 y luego el 0');
});

// ------------------------------------------------- the phone card sheet --
// The owner's report, from four 412x915 screenshots: "the card covers most of
// the map" and "on Las Manos the close button nearly disappears". The card is a
// bottom sheet on a phone, closed by its 44 px button or by dragging the handle
// down, and it never takes more than ~56% of the viewport: the map above it
// stays visible. These are the rules that make it behave the same way on every
// phone, so they live here (pure, DOM-free) and the component only applies them.

test('only a phone viewport gets the sheet', () => {
  // A phone is ~360-430 px wide; 720 px is the breakpoint already in styles.css.
  assert.equal(isSheetViewport(360), true, 'teléfono pequeño');
  assert.equal(isSheetViewport(412), true, 'el teléfono de las capturas');
  assert.equal(isSheetViewport(SHEET_BREAKPOINT), true, 'el último ancho de teléfono');
  assert.equal(isSheetViewport(SHEET_BREAKPOINT + 1), false, 'tableta pequeña: ficha anclada');
  assert.equal(isSheetViewport(1440), false, 'escritorio: ficha anclada');
});

test('the sheet takes between 55% and 60% of the viewport at most, never more', () => {
  for (const height of [640, 780, 915, 1024]) {
    const max = sheetMaxHeight(height);
    assert.ok(
      max <= Math.round(height * 0.6),
      `a ${height} px la hoja mide ${max} px: más del 60% del alto`,
    );
    assert.ok(
      max >= Math.round(height * 0.55),
      `a ${height} px la hoja mide ${max} px: menos del 55%`,
    );
    assert.equal(Number.isInteger(max), true, `${height} px: la altura debe ser entera`);
  }
  // The map above the sheet keeps the rest of the screen: at 915 the sheet is
  // 549 px, so 366 px of viewport stay above it. Since the sheet now runs to the
  // bottom of the screen and covers the footer band the card hides, the map
  // band the visitor actually sees grows rather than shrinks (see
  // `SHEET_MAX_SHARE`).
  assert.equal(sheetMaxHeight(915), 549);
  assert.equal(915 - sheetMaxHeight(915), 366);
  assert.ok(
    915 - sheetMaxHeight(915) >= Math.round(915 * (1 - SHEET_MAX_SHARE)),
    'la banda de mapa sobre la hoja es el resto del alto útil',
  );
});

test('the handle dismisses the sheet only past a real downward drag', () => {
  const sheet = sheetMaxHeight(915);
  const threshold = sheetDismissDistance(sheet);

  assert.equal(dismissesSheet(0, sheet), false, 'sin arrastre no se cierra');
  assert.equal(dismissesSheet(40, sheet), false, 'un temblor del pulgar no cierra la ficha');
  assert.equal(dismissesSheet(threshold - 1, sheet), false, 'justo por debajo del umbral');
  assert.equal(dismissesSheet(threshold, sheet), true, 'el umbral cierra la ficha');
  assert.equal(dismissesSheet(threshold + 120, sheet), true, 'más allá del umbral también');

  // A short sheet (a hito card) must still need a real drag, not 25% of 90 px.
  assert.ok(
    sheetDismissDistance(200) >= SHEET_DISMISS_MIN,
    'una ficha corta no se cierra con un roce',
  );
  assert.equal(dismissesSheet(SHEET_DISMISS_MIN - 1, 200), false);
  assert.equal(dismissesSheet(SHEET_DISMISS_MIN, 200), true);
  // And a tall one may ask for more than 25% of its own height but never 25%.
  assert.ok(sheetDismissDistance(600) > 0.25 * 600 - 1, 'la hoja alta pide un arrastre proporcional');
  assert.equal(Number.isInteger(sheetDismissDistance(600)), true);

  // Dragging the other way is not a dismissal at all.
  assert.equal(dismissesSheet(-500, sheet), false, 'hacia arriba no cierra');
  assert.equal(dismissesSheet(Number.NaN, sheet), false, 'un valor imposible no cierra');
});

test('the sheet follows the finger down and never stretches up', () => {
  assert.equal(sheetDragOffset(-30), 0, 'hacia arriba se queda pegada al borde');
  assert.equal(sheetDragOffset(0), 0);
  assert.equal(sheetDragOffset(37), 37, 'hacia abajo acompaña al dedo');
  assert.equal(sheetDragOffset(Number.NaN), 0, 'un valor imposible no mueve nada');
});

test('opening the sheet moves the map only the smallest pan that keeps the marker visible', () => {
  const sheetTop = 915 - sheetMaxHeight(915);
  const margin = SHEET_MARKER_MARGIN;

  assert.equal(markerClearShift(120, sheetTop, margin), 0, 'el marcador ya está arriba: el mapa no se mueve');
  assert.equal(markerClearShift(sheetTop - margin, sheetTop, margin), 0, 'justo en el borde visible');

  const hidden = sheetTop + 100;
  const shift = markerClearShift(hidden, sheetTop, margin);
  assert.equal(shift, 100 + margin, 'solo lo justo para quedar sobre la hoja');
  assert.equal(hidden - shift, sheetTop - margin, 'el marcador acaba en el borde con su margen');

  // The default margin is the one the sheet uses.
  assert.equal(markerClearShift(sheetTop - SHEET_MARKER_MARGIN - 0.5, sheetTop), 0);
  assert.equal(markerClearShift(sheetTop + 1, sheetTop), SHEET_MARKER_MARGIN + 1);
  assert.equal(markerClearShift(Number.NaN, sheetTop, margin), 0, 'un valor imposible no mueve el mapa');
});

test('every phone target reaches 44 px, and a name chip gets the difference as a band', () => {
  assert.ok(TOUCH_TARGET >= 44, 'el objetivo mínimo táctil es 44 px');

  // A chip is 22 px tall: the band above and below completes 44.
  const pad = touchBandPadding(LABEL_HEIGHT);
  assert.equal(pad * 2 + LABEL_HEIGHT, TOUCH_TARGET, 'la banda táctil de la ficha mide 44 px');
  assert.equal(pad, 11);

  // The band never shrinks a target that is already big enough.
  assert.equal(touchBandPadding(TOUCH_TARGET), 0);
  assert.equal(touchBandPadding(TOUCH_TARGET + 20), 0);
});
