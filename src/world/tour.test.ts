/**
 * The first-visit tour contract, proved without a browser:
 *   node --test src/world/tour.test.ts
 *
 * The step machine and the persistence are pure (the store is injected), so a
 * real drag, chip tap or rail interaction is just a `did` event here. The
 * overlay that paints the bubble is a thin consumer of these rules.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  TOUR_STORAGE_KEY,
  TOUR_STEPS,
  TOUR_VERSION,
  browserTourStore,
  currentTourStep,
  initialTourState,
  readTourSeen,
  reduceTour,
  startTour,
  storeTourSeen,
  tourCopy,
  tourDevice,
  tourVisible,
} from './tour.ts';

/** A `Storage`-shaped map: the local storage the app writes to. */
function memoryStore() {
  const values = new Map<string, string>();
  return {
    values,
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      values.set(key, value);
    },
  };
}

const throwingStore = {
  getItem(): string | null {
    throw new Error('SecurityError');
  },
  setItem(): void {
    throw new Error('SecurityError');
  },
};

test('the tour has four steps, in Spanish, with the phone/desktop first wording', () => {
  assert.deepEqual([...TOUR_STEPS], ['explorar', 'descubrir', 'recorrer', 'musica']);
  assert.equal(tourDevice(412), 'touch');
  assert.equal(tourDevice(1440), 'desktop');

  assert.deepEqual(tourCopy('explorar', 'touch'), {
    title: 'Explorar',
    body:
      'Arrastra para moverte por la costa. Puedes ver animales en el campo y gente en la playa.',
  });
  assert.deepEqual(tourCopy('explorar', 'desktop'), {
    title: 'Explorar',
    body:
      'Arrastra o usa las flechas para moverte por la costa. Puedes ver animales en el campo y gente en la playa.',
  });
  assert.deepEqual(tourCopy('descubrir', 'touch'), {
    title: 'Descubrir',
    body: 'Toca un nombre para conocer el lugar: qué es, cuándo ir y cómo llegar.',
  });
  assert.deepEqual(tourCopy('recorrer', 'touch'), {
    title: 'Recorrer',
    body: 'Con el riel de abajo recorres los 4,7 km de costa y saltas de un lugar a otro.',
  });
  assert.deepEqual(
    tourCopy('recorrer', 'desktop'),
    tourCopy('recorrer', 'touch'),
    'el paso del riel es el mismo en teléfono y escritorio',
  );
  assert.deepEqual(tourCopy('musica', 'touch'), {
    title: 'Música',
    body: 'Suena de fondo; se apaga con el botón de la cabecera.',
  });
  assert.deepEqual(
    tourCopy('musica', 'desktop'),
    tourCopy('musica', 'touch'),
    'el paso de la música es el mismo en teléfono y escritorio',
  );
  assert.match(
    tourCopy('musica', 'touch').body,
    /se apaga con el botón de la cabecera/,
    'el tour dice dónde se apaga la música en su propio paso',
  );
});

test('each step advances when its own action happens, and the last one finishes', () => {
  let state = initialTourState({ seen: false });
  assert.deepEqual(state, { active: true, step: 0, seen: false });
  assert.equal(currentTourStep(state), 'explorar');

  state = reduceTour(state, { type: 'did', step: 'explorar' });
  assert.deepEqual(state, { active: true, step: 1, seen: false });
  assert.equal(currentTourStep(state), 'descubrir');

  state = reduceTour(state, { type: 'did', step: 'descubrir' });
  assert.deepEqual(state, { active: true, step: 2, seen: false });
  assert.equal(currentTourStep(state), 'recorrer');

  state = reduceTour(state, { type: 'did', step: 'recorrer' });
  assert.deepEqual(state, { active: true, step: 3, seen: false });
  assert.equal(currentTourStep(state), 'musica');

  state = reduceTour(state, { type: 'did', step: 'musica' });
  assert.deepEqual(state, { active: false, step: 0, seen: true });
  assert.equal(currentTourStep(state), null);
});

test('an action for another step is ignored, and one step never advances twice', () => {
  const atExplore = initialTourState({ seen: false });
  assert.equal(
    reduceTour(atExplore, { type: 'did', step: 'descubrir' }),
    atExplore,
    'un toque en un nombre no salta el paso del arrastre',
  );
  assert.equal(
    reduceTour(atExplore, { type: 'did', step: 'recorrer' }),
    atExplore,
    'usar el riel no salta el paso del arrastre',
  );
  assert.equal(
    reduceTour(atExplore, { type: 'did', step: 'musica' }),
    atExplore,
    'silenciar la música no salta el paso del arrastre',
  );

  const atDiscover = reduceTour(atExplore, { type: 'did', step: 'explorar' });
  assert.equal(atDiscover.step, 1);
  const repeated = reduceTour(atDiscover, { type: 'did', step: 'explorar' });
  assert.equal(repeated, atDiscover, 'el mismo gesto no avanza dos pasos');
  assert.equal(repeated.step, 1);
  assert.equal(currentTourStep(repeated), 'descubrir');
});

test('Siguiente advances without the action, and Saltar ends the tour as seen', () => {
  let state = initialTourState({ seen: false });
  state = reduceTour(state, { type: 'next' });
  assert.equal(state.step, 1);
  state = reduceTour(state, { type: 'next' });
  assert.equal(state.step, 2);
  state = reduceTour(state, { type: 'next' });
  assert.equal(state.step, 3);
  state = reduceTour(state, { type: 'next' });
  assert.deepEqual(state, { active: false, step: 0, seen: true });

  const skipped = reduceTour(initialTourState({ seen: false }), { type: 'skip' });
  assert.deepEqual(skipped, { active: false, step: 0, seen: true });
  assert.deepEqual(
    initialTourState({ seen: skipped.seen }),
    { active: false, step: 0, seen: true },
    'una recarga tras Saltar no vuelve a mostrar el tour',
  );
});

test('replaying starts at step 1 and keeps the seen flag', () => {
  const finished = reduceTour(initialTourState({ seen: false }), { type: 'skip' });
  const replay = startTour(finished);
  assert.deepEqual(replay, { active: true, step: 0, seen: true });
  assert.equal(currentTourStep(replay), 'explorar');

  const halfway = reduceTour(reduceTour(replay, { type: 'next' }), { type: 'next' });
  assert.equal(halfway.step, 2);
  assert.deepEqual(startTour(halfway), { active: true, step: 0, seen: true });
});

test('a card or the info sheet keeps the tour off the screen, and blocks a start', () => {
  const blockedFresh = initialTourState({ seen: false, blocked: true });
  assert.deepEqual(blockedFresh, { active: false, step: 0, seen: false });
  assert.equal(tourVisible(blockedFresh, { blocked: true }), false);

  const running = initialTourState({ seen: false });
  assert.equal(tourVisible(running), true, 'sin nada abierto el tour se ve');
  assert.equal(tourVisible(running, { blocked: true }), false, 'con una ficha abierta no');
  assert.equal(startTour(running, { blocked: true }), running, 'no arranca con una ficha abierta');

  const hidden = reduceTour(running, { type: 'skip' });
  assert.equal(tourVisible(hidden), false, 'saltado no se ve aunque nada lo tape');
});

test('the seen flag is stored in localStorage and survives a reload', () => {
  const store = memoryStore();
  assert.equal(readTourSeen(store), false, 'una visita nueva no ha visto el tour');

  assert.equal(storeTourSeen(store), true);
  assert.equal(store.values.get(TOUR_STORAGE_KEY), TOUR_VERSION, 'la marca guarda la versión del tour');
  assert.equal(readTourSeen(store), true);

  store.values.set(TOUR_STORAGE_KEY, 'sí');
  assert.equal(readTourSeen(store), false, 'un valor ajeno no cuenta como visto');

  assert.equal(readTourSeen(throwingStore), false, 'un navegador restrictivo no rompe nada');
  assert.equal(storeTourSeen(throwingStore), false, 'y avisa de que no pudo guardar');
  assert.equal(readTourSeen(null), false);
  assert.equal(storeTourSeen(null), false);
  assert.equal(browserTourStore(), null, 'en Node no hay localStorage');
});

test('the seen flag is versioned: another version re-offers the tour, this one stays quiet', () => {
  const store = memoryStore();
  assert.ok(TOUR_VERSION.length > 0, 'una versión corta identifica esta copia del tour');

  // The flag a visitor kept from the tour that never mentioned the music.
  store.values.set(TOUR_STORAGE_KEY, '1');
  assert.equal(readTourSeen(store), false, 'una versión anterior del tour no cuenta como vista');
  assert.deepEqual(
    initialTourState({ seen: readTourSeen(store) }),
    { active: true, step: 0, seen: false },
    'a quien vio la versión anterior se le ofrece la nueva una vez',
  );

  store.values.set(TOUR_STORAGE_KEY, TOUR_VERSION);
  assert.equal(readTourSeen(store), true);
  assert.deepEqual(
    initialTourState({ seen: readTourSeen(store) }),
    { active: false, step: 0, seen: true },
    'quien ya vio esta versión no la ve otra vez',
  );

  // Skipping is still seen: the same version is not offered again.
  const skipped = reduceTour(initialTourState({ seen: false }), { type: 'skip' });
  const afterSkip = memoryStore();
  assert.equal(storeTourSeen(afterSkip), true);
  assert.equal(readTourSeen(afterSkip), skipped.seen);
});
