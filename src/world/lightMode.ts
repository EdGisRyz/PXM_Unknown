/**
 * Light modes of the world: Día · Atardecer · Noche.
 *
 * The mode changes the character of the map layer only (see the
 * `.world-grade__*` layers in `styles.css`): the header, the destination chips,
 * the rail and the card keep their own colours. The choice is a session
 * preference, so it is read from and written to `sessionStorage`; a browser
 * that denies storage access falls back to Día instead of breaking the map.
 *
 * Pure and DOM-free (the store is injected), so the selection logic is unit
 * tested outside the browser.
 */
export const LIGHT_MODES = ['dia', 'atardecer', 'noche'] as const;

export type LightMode = (typeof LIGHT_MODES)[number];

export const DEFAULT_LIGHT_MODE: LightMode = 'dia';

/** Session-storage key of the chosen mode. */
export const LIGHT_MODE_STORAGE_KEY = 'pxm:modo-de-luz';

/** Spanish labels of the segmented control, in display order. */
export const LIGHT_MODE_LABELS: Readonly<Record<LightMode, string>> = {
  dia: 'Día',
  atardecer: 'Atardecer',
  noche: 'Noche',
};

/** The slice of `Storage` the light mode needs. */
export interface LightModeStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function isLightMode(value: unknown): value is LightMode {
  return typeof value === 'string' && (LIGHT_MODES as readonly string[]).includes(value);
}

/** `sessionStorage` of the current browser, or null when it is unavailable. */
export function browserLightModeStore(): LightModeStore | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** The mode to open the session with: the stored one, or Día. */
export function readLightMode(store: LightModeStore | null | undefined): LightMode {
  if (!store) return DEFAULT_LIGHT_MODE;
  try {
    const stored = store.getItem(LIGHT_MODE_STORAGE_KEY);
    return isLightMode(stored) ? stored : DEFAULT_LIGHT_MODE;
  } catch {
    return DEFAULT_LIGHT_MODE;
  }
}

/** Persist the mode for the session. Returns false when the store refused it. */
export function storeLightMode(
  store: LightModeStore | null | undefined,
  mode: LightMode,
): boolean {
  if (!store) return false;
  try {
    store.setItem(LIGHT_MODE_STORAGE_KEY, mode);
    return true;
  } catch {
    return false;
  }
}

/**
 * Keyboard navigation of the segmented control: arrows walk the group and wrap,
 * Home/End jump to its ends. Any other key is left to the buttons themselves.
 */
export function lightModeForKey(key: string, current: LightMode): LightMode | null {
  const index = LIGHT_MODES.indexOf(current);
  const count = LIGHT_MODES.length;
  const at = (position: number): LightMode => LIGHT_MODES[((position % count) + count) % count] as LightMode;

  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return at(index + 1);
    case 'ArrowLeft':
    case 'ArrowUp':
      return at(index - 1);
    case 'Home':
      return LIGHT_MODES[0] as LightMode;
    case 'End':
      return LIGHT_MODES[count - 1] as LightMode;
    default:
      return null;
  }
}
