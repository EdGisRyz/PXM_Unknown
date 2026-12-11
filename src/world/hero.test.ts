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
  HERO_HEIGHT,
  HERO_PALETTE,
  HERO_WIDTH,
  INITIAL_HERO,
  THINKING_MS,
  TRAVEL_MS,
  heroDelayMs,
  heroPixels,
  heroWorldPoint,
  initialHero,
  paintHero,
  reduceHero,
  travelPoint,
  type HeroTimeline,
} from './hero.ts';
import { destinationsFromAnchors } from './destinations.ts';
import {
  FAUNA_ANIMATED,
  FAUNA_ATLAS_SIZE,
  FAUNA_FRAME_MS,
  FAUNA_KINDS,
  PEOPLE_ANIMATED,
  PEOPLE_ATLAS_SIZE,
  PEOPLE_FRAME_MS,
  PEOPLE_KINDS,
  type FaunaKind,
} from './fauna.ts';
import {
  createFaunaAnimator,
  faunaFrameAt,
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

test('the generated fauna table stays inside the world and is animated', () => {
  assert.equal(FAUNA_ANIMATED.length, 18, 'diez animales de playa y ocho gallinas');
  const kinds = [...new Set(FAUNA_ANIMATED.map((placement) => placement.kind))].sort();
  assert.deepEqual(kinds, [
    'fauna.cangrejo',
    'fauna.gaviota.vuelo',
    'fauna.pelicano.vuelo',
    'inland.gallina',
  ]);

  for (const placement of FAUNA_ANIMATED) {
    const kind = FAUNA_KINDS[placement.kind];
    assert.ok(kind, `falta la especie ${placement.kind}`);
    assert.equal(kind.animated, true, `${placement.kind} debería ser animado`);
    assert.ok(kind.frames > 1, `${placement.kind} necesita más de un fotograma`);
    assert.ok(
      kind.atlasX + kind.frameWidth * kind.frames <= FAUNA_ATLAS_SIZE.width &&
        kind.atlasY + kind.frameHeight <= FAUNA_ATLAS_SIZE.height,
      `${placement.kind} se sale del atlas`,
    );
    assert.ok(placement.phase >= 0 && placement.phase < 1, `fase fuera de 0..1`);
    const rect = faunaWorldRect(kind, placement);
    assert.ok(
      rect.x >= 0 &&
        rect.y >= 0 &&
        rect.x + rect.width <= world.width &&
        rect.y + rect.height <= world.height,
      `${placement.kind} en ${placement.x},${placement.y} se sale del mundo`,
    );
  }

  // Per sprite kind, the phases are not all identical: they do not march.
  for (const kind of kinds) {
    const phases = FAUNA_ANIMATED.filter((placement) => placement.kind === kind).map(
      (placement) => placement.phase,
    );
    assert.ok(new Set(phases).size > 1, `${kind}: fases idénticas`);
  }
});

// ------------------------------------------------------------------ inland --
// The inland kit's only animation is the hen pecking in the farmyards. It rides
// the same scheduler as the coast, but on its own slower clock: a hen feeding
// should not flicker like a crab.
test('the inland hens are animated and peck on their own 600 ms clock', () => {
  const hens = FAUNA_ANIMATED.filter((placement) => placement.kind === 'inland.gallina');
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
