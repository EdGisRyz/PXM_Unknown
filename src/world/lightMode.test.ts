/**
 * Light-mode contract tests. Pure logic, no browser:
 *   node --test src/world/lightMode.test.ts
 *
 * The header's segmented control changes the character of the world only
 * (Día · Atardecer · Noche). The choice survives for the session, so it is read
 * back from `sessionStorage`; a privacy-restricted browser that throws on
 * storage access must fall back to Día instead of breaking the map.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_LIGHT_MODE,
  LIGHT_MODES,
  LIGHT_MODE_LABELS,
  LIGHT_MODE_STORAGE_KEY,
  browserLightModeStore,
  isLightMode,
  lightModeForKey,
  readLightMode,
  storeLightMode,
  type LightMode,
} from './lightMode.ts';

/** A `Storage`-shaped map: the session storage the app writes to. */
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

test('the three modes are Día, Atardecer and Noche, and Día is the default', () => {
  assert.deepEqual([...LIGHT_MODES], ['dia', 'atardecer', 'noche']);
  assert.equal(DEFAULT_LIGHT_MODE, 'dia');
  assert.deepEqual(
    LIGHT_MODES.map((mode) => LIGHT_MODE_LABELS[mode]),
    ['Día', 'Atardecer', 'Noche'],
  );
  assert.equal(LIGHT_MODE_STORAGE_KEY, 'pxm:modo-de-luz');
});

test('a chosen mode is stored for the session and read back', () => {
  const store = memoryStore();
  assert.equal(readLightMode(store), 'dia', 'sin nada guardado se abre en Día');

  for (const mode of ['atardecer', 'noche', 'dia'] as const) {
    assert.equal(storeLightMode(store, mode), true, `se guarda ${mode}`);
    assert.equal(store.values.get(LIGHT_MODE_STORAGE_KEY), mode, `la clave guarda ${mode}`);
    assert.equal(readLightMode(store), mode, `se recupera ${mode}`);
  }
});

test('a garbage or unavailable store falls back to Día without throwing', () => {
  const store = memoryStore();
  store.values.set(LIGHT_MODE_STORAGE_KEY, 'mediodía');
  assert.equal(readLightMode(store), 'dia', 'un valor inválido no se acepta');
  assert.equal(isLightMode('mediodía'), false);
  for (const mode of LIGHT_MODES) assert.equal(isLightMode(mode), true, mode);
  assert.equal(isLightMode(null), false);
  assert.equal(isLightMode(2), false);

  assert.equal(readLightMode(throwingStore), 'dia', 'una sesión restringida abre en Día');
  assert.equal(storeLightMode(throwingStore, 'noche'), false, 'y avisa de que no pudo guardar');
  assert.equal(readLightMode(null), 'dia', 'sin almacenamiento se abre en Día');
  assert.equal(storeLightMode(null, 'noche'), false, 'sin almacenamiento no hay nada que guardar');
  assert.equal(browserLightModeStore(), null, 'en Node no hay sessionStorage');
});

test('arrow keys walk the group and wrap, Home and End jump', () => {
  const expected: Array<[string, LightMode, LightMode | null]> = [
    ['ArrowRight', 'dia', 'atardecer'],
    ['ArrowRight', 'atardecer', 'noche'],
    ['ArrowRight', 'noche', 'dia'],
    ['ArrowDown', 'noche', 'dia'],
    ['ArrowLeft', 'dia', 'noche'],
    ['ArrowLeft', 'noche', 'atardecer'],
    ['ArrowUp', 'atardecer', 'dia'],
    ['Home', 'noche', 'dia'],
    ['End', 'dia', 'noche'],
  ];

  for (const [key, current, next] of expected) {
    assert.equal(lightModeForKey(key, current), next, `${key} desde ${current}`);
  }

  for (const key of ['Enter', ' ', 'Tab', 'a', 'Escape']) {
    assert.equal(lightModeForKey(key, 'atardecer'), null, `${key} no cambia el modo`);
  }
});
