/**
 * The music toggle, proved without a browser:
 *   node --test src/audio/state.test.ts
 *
 * The preference and the gesture gate are pure (the store is injected), so the
 * awkward part of web audio — "on" but silent until a gesture, off across
 * reloads, parked while the tab is hidden — is testable rules, not hope.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  MUSIC_GESTURE_EVENTS,
  MUSIC_OFF_LABEL,
  MUSIC_ON_LABEL,
  MUSIC_RESUME_LABEL,
  MUSIC_STORAGE_KEY,
  browserMusicStore,
  createGestureGate,
  initialMusicState,
  musicLabel,
  readMusicEnabled,
  reduceMusic,
  storeMusicEnabled,
  type GestureHost,
  type MusicState,
} from './state.ts';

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

test('music is on by default, and only an explicit 0 turns it off', () => {
  const store = memoryStore();
  assert.equal(readMusicEnabled(store), true, 'una visita nueva abre con música');
  assert.equal(readMusicEnabled(null), true, 'sin almacenamiento, la opción segura es la del dueño');
  assert.equal(readMusicEnabled(throwingStore), true);

  store.values.set(MUSIC_STORAGE_KEY, '0');
  assert.equal(readMusicEnabled(store), false);
  store.values.set(MUSIC_STORAGE_KEY, '1');
  assert.equal(readMusicEnabled(store), true);
  store.values.set(MUSIC_STORAGE_KEY, 'quizá');
  assert.equal(readMusicEnabled(store), true, 'un valor ajeno no apaga nada');
});

test('the preference is written to localStorage and survives a reload', () => {
  const store = memoryStore();
  assert.equal(storeMusicEnabled(store, false), true);
  assert.equal(store.values.get(MUSIC_STORAGE_KEY), '0');
  assert.equal(readMusicEnabled(store), false, 'la recarga respeta el silencio');

  assert.equal(storeMusicEnabled(store, true), true);
  assert.equal(store.values.get(MUSIC_STORAGE_KEY), '1');
  assert.equal(readMusicEnabled(store), true);

  assert.equal(storeMusicEnabled(throwingStore, false), false, 'avisa de que no pudo guardar');
  assert.equal(storeMusicEnabled(null, false), false);
  assert.equal(browserMusicStore(), null, 'en Node no hay localStorage');
});

test('a fresh page is enabled but silent, and the first gesture starts it', () => {
  const opened = initialMusicState({ enabled: true });
  assert.deepEqual(opened, { enabled: true, started: false, playing: false, hidden: false, blocked: false });

  const afterGesture = reduceMusic(opened, { type: 'gesture' });
  assert.deepEqual(afterGesture, { enabled: true, started: true, playing: true, hidden: false, blocked: false });
  assert.equal(reduceMusic(afterGesture, { type: 'gesture' }), afterGesture, 'un gesto no reinicia nada');
});

test('any first gesture counts: a tap, a scroll, a wheel turn or a key press', () => {
  assert.deepEqual(
    [...MUSIC_GESTURE_EVENTS],
    ['pointerdown', 'touchstart', 'keydown', 'wheel', 'scroll'],
    'un toque, un arrastre, la rueda, una tecla o un desplazamiento arrancan la música',
  );
});

test('a page already interactive at mount starts the music without waiting for another gesture', () => {
  const already = initialMusicState({ enabled: true, active: true });
  assert.deepEqual(
    already,
    { enabled: true, started: true, playing: true, hidden: false, blocked: false },
    'si el visitante tocó antes de montar, la música arranca ya',
  );
  assert.equal(reduceMusic(already, { type: 'gesture' }), already, 'otro gesto no la reinicia');

  assert.deepEqual(
    initialMusicState({ enabled: false, active: true }),
    { enabled: false, started: false, playing: false, hidden: false, blocked: false },
    'apagada sigue en silencio aunque la página ya estuviera activa',
  );
  assert.equal(
    initialMusicState({ enabled: true }).started,
    false,
    'sin activación previa, sigue esperando el primer gesto',
  );
});

test('a visitor who turned it off is never started by a gesture', () => {
  const off = initialMusicState({ enabled: false });
  assert.equal(reduceMusic(off, { type: 'gesture' }), off, 'ningún gesto arranca la música apagada');
  assert.deepEqual(reduceMusic(off, { type: 'show' }), off);
});

test('the control starts the loop on its first activation instead of muting a silence', () => {
  const opened = initialMusicState({ enabled: true });
  const playing = reduceMusic(opened, { type: 'toggle' });
  assert.deepEqual(playing, { enabled: true, started: true, playing: true, hidden: false, blocked: false }, 'el clic es el gesto');

  const off = reduceMusic(playing, { type: 'toggle' });
  assert.deepEqual(off, { enabled: false, started: true, playing: false, hidden: false, blocked: false }, 'el segundo clic silencia');

  const onAgain = reduceMusic(off, { type: 'toggle' });
  assert.deepEqual(onAgain, { enabled: true, started: true, playing: true, hidden: false, blocked: false });
  assert.equal(musicLabel(playing), MUSIC_ON_LABEL);
  assert.equal(musicLabel(off), MUSIC_OFF_LABEL);
  assert.equal(MUSIC_ON_LABEL, 'Silenciar música');
  assert.equal(MUSIC_OFF_LABEL, 'Música');
});

test('a hidden tab parks the engine, and showing it resumes only if it was on', () => {
  const playing = reduceMusic(initialMusicState({ enabled: true }), { type: 'gesture' });
  const hidden = reduceMusic(playing, { type: 'hide' });
  assert.deepEqual(hidden, { enabled: true, started: true, playing: false, hidden: true, blocked: false });
  assert.equal(reduceMusic(hidden, { type: 'hide' }), hidden, 'ocultar dos veces no cambia nada');

  const shown = reduceMusic(hidden, { type: 'show' });
  assert.deepEqual(shown, { enabled: true, started: true, playing: true, hidden: false, blocked: false }, 'vuelve al ser visible');

  const offBeforeHide = reduceMusic(playing, { type: 'toggle' });
  const hiddenOff = reduceMusic(offBeforeHide, { type: 'hide' });
  assert.equal(reduceMusic(hiddenOff, { type: 'show' }).playing, false, 'apagada no se reanuda');

  const neverStarted = initialMusicState({ enabled: true });
  assert.equal(reduceMusic(neverStarted, { type: 'show' }), neverStarted, 'ver la pestaña no es un gesto');
});

test('a start the browser refused is honest, and the next gesture retries it', () => {
  const playing = reduceMusic(initialMusicState({ enabled: true }), { type: 'gesture' });

  // The context stayed suspended: the control must not claim it is playing.
  const blocked = reduceMusic(playing, { type: 'interrupted' });
  assert.deepEqual(
    blocked,
    { enabled: true, started: true, playing: false, hidden: false, blocked: true },
    'sigue queriendo sonar, pero no suena',
  );
  assert.equal(musicLabel(blocked), MUSIC_RESUME_LABEL);
  assert.equal(MUSIC_RESUME_LABEL, 'Reanudar música');

  // The retry happens inside the next gesture, which is what makes resume work.
  const retried = reduceMusic(blocked, { type: 'gesture' });
  assert.deepEqual(retried, {
    enabled: true,
    started: true,
    playing: true,
    hidden: false,
    blocked: false,
  });
  assert.equal(musicLabel(retried), MUSIC_ON_LABEL);

  // The control itself is a gesture: pressing it while blocked starts, it does
  // not mute a silence.
  assert.equal(reduceMusic(blocked, { type: 'toggle' }).playing, true);

  // A stale failure must not re-open a state the visitor already left.
  const off = reduceMusic(playing, { type: 'toggle' });
  assert.equal(reduceMusic(off, { type: 'interrupted' }), off, 'apagada no vuelve a bloquearse');
  const hidden = reduceMusic(playing, { type: 'hide' });
  assert.equal(reduceMusic(hidden, { type: 'interrupted' }), hidden, 'oculta no vuelve a bloquearse');

  // Coming back to a hidden tab attempts again and clears the flag; if the
  // browser refuses once more, the engine reports another interruption.
  const blockedHidden = reduceMusic(blocked, { type: 'hide' });
  assert.deepEqual(reduceMusic(blockedHidden, { type: 'show' }), {
    enabled: true,
    started: true,
    playing: true,
    hidden: false,
    blocked: false,
  });
});

test('a context the platform parked asks for a tap without turning the music off', () => {
  const playing = reduceMusic(initialMusicState({ enabled: true }), { type: 'gesture' });

  // The OS parked the AudioContext on its own (a locked screen, an interruption).
  const parked = reduceMusic(playing, { type: 'suspended' });
  assert.deepEqual(
    parked,
    { enabled: true, started: true, playing: true, hidden: false, blocked: true },
    'sigue queriendo sonar, y el control no finge que suena',
  );
  assert.equal(musicLabel(parked), MUSIC_RESUME_LABEL, 'el control pide el toque que reanuda');

  // Nothing here starts a game of on and off: the preference is untouched and
  // the next gesture is read by the gate, not by the reducer.
  assert.equal(reduceMusic(parked, { type: 'suspended' }), parked, 'dos avisos no cambian nada');
  assert.equal(parked.enabled, true, 'la música no se apaga desde el sistema');
  assert.equal(parked.playing, true, 'y no se para: solo espera');

  const resumed = reduceMusic(parked, { type: 'resumed' });
  assert.deepEqual(
    resumed,
    { enabled: true, started: true, playing: true, hidden: false, blocked: false },
    'volver a correr limpia el aviso',
  );
  assert.equal(musicLabel(resumed), MUSIC_ON_LABEL);
  assert.equal(reduceMusic(resumed, { type: 'resumed' }), resumed);

  // A visitor who turned it off hears no notice about a context they are not using.
  const off = reduceMusic(playing, { type: 'toggle' });
  assert.equal(reduceMusic(off, { type: 'suspended' }), off);
});

function fakeHost() {
  const listeners = new Map<string, Set<(event: Event) => void>>();
  const add = (type: string, listener: (event: Event) => void) => {
    const set = listeners.get(type) ?? new Set<(event: Event) => void>();
    set.add(listener);
    listeners.set(type, set);
  };
  const remove = (type: string, listener: (event: Event) => void) => {
    listeners.get(type)?.delete(listener);
  };
  return {
    host: { addEventListener: add, removeEventListener: remove } as unknown as GestureHost,
    count(): number {
      let total = 0;
      for (const set of listeners.values()) total += set.size;
      return total;
    },
    fire(type: string): void {
      for (const listener of [...(listeners.get(type) ?? [])]) listener(new Event(type));
    },
  };
}

test('the gesture gate detaches itself as soon as the music is running', () => {
  const page = fakeHost();
  let gestures = 0;
  const gate = createGestureGate({
    host: page.host,
    onGesture: () => {
      gestures += 1;
      // The start succeeded inside the gesture: there is nothing left to gate.
      return true;
    },
  });

  gate.arm();
  gate.arm();
  assert.equal(gate.armed(), true);
  assert.equal(page.count(), MUSIC_GESTURE_EVENTS.length, 'los cinco gestos, una vez cada uno');

  page.fire('pointerdown');
  assert.equal(gestures, 1);
  assert.equal(gate.armed(), false, 'el gate se quita solo');
  assert.equal(page.count(), 0, 'y no queda ningún listener puesto');

  page.fire('scroll');
  page.fire('keydown');
  assert.equal(gestures, 1, 'un gesto después del arranque no arranca nada más');

  // It comes back only when whoever owns it decides the context is not running.
  gate.arm();
  assert.equal(page.count(), MUSIC_GESTURE_EVENTS.length);
  page.fire('wheel');
  assert.equal(gestures, 2);

  gate.disarm();
  gate.disarm();
  assert.equal(page.count(), 0);
  assert.equal(gate.armed(), false);
});

test('the gesture gate stays armed while a gesture has not started anything', () => {
  const page = fakeHost();
  let gestures = 0;
  const gate = createGestureGate({
    host: page.host,
    // A press on the music control, or a refusal by the browser: keep listening.
    onGesture: () => {
      gestures += 1;
      return false;
    },
  });
  gate.arm();
  page.fire('pointerdown');
  page.fire('scroll');
  assert.equal(gestures, 2);
  assert.equal(gate.armed(), true, 'sin arranque, el gate sigue escuchando');
  assert.equal(page.count(), MUSIC_GESTURE_EVENTS.length, 'y no se duplica al seguir armado');
});

test('the state machine never changes the preference behind the visitor', () => {
  const steps: MusicState[] = [initialMusicState({ enabled: true })];
  for (const event of [
    { type: 'gesture' } as const,
    { type: 'hide' } as const,
    { type: 'show' } as const,
    { type: 'toggle' } as const,
    { type: 'hide' } as const,
    { type: 'show' } as const,
    { type: 'toggle' } as const,
  ]) {
    const next = reduceMusic(steps[steps.length - 1] as MusicState, event);
    // Persistence is a side effect of the toggle click only; the reducer itself
    // is pure, so the same state plus the same event is the same next state.
    assert.deepEqual(reduceMusic(steps[steps.length - 1] as MusicState, event), next);
    steps.push(next);
  }
  assert.deepEqual(
    steps.map((state) => [state.enabled, state.playing]),
    [
      [true, false],
      [true, true],
      [true, false],
      [true, true],
      [false, false],
      [false, false],
      [false, false],
      [true, true],
    ],
  );
});
