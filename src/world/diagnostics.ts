/**
 * The `?depurar=1` diagnostic probe.
 *
 * There is no browser here to reproduce the owner's dead drag in, and the
 * console is clean, so the panel has to answer the question for them:
 *
 * - are pointer events arriving at all (down/move/up in the last second)?
 * - did the browser cancel the stream (`pointercancel`) because it claimed the
 *   gesture as a scroll?
 * - what is the `touch-action` of the element the press landed on? A target with
 *   `touch-action: auto` is exactly how a touch drag is taken away from the page.
 * - which path wrote the camera last, and did the marker press travel?
 *
 * Everything that decides *what the panel says* is pure and lives here; the
 * panel component only paints these lines. Disabled costs a boolean check and
 * stores nothing.
 */
import type { Camera, Size } from './camera.ts';
import type { CameraWriteReason } from './cameraStore.ts';

/** Window of the event counters, in milliseconds. */
export const POINTER_WINDOW_MS = 1000;
/** How many press targets the panel remembers. */
export const TARGET_HISTORY = 3;
/** Upper bound on stored events, so a long session cannot grow the probe. */
const EVENT_HISTORY = 256;
/** Depth of the CSS selector path shown for a target. */
const SELECTOR_DEPTH = 3;

export type PointerKind = 'down' | 'move' | 'up' | 'cancel';

export interface ProbeEvent {
  kind: PointerKind;
  /** `Date.now()` of the event. */
  at: number;
  /** Short CSS selector path of the event target. */
  target: string;
  /** `touch-action` computed on that target, when it could be read. */
  touchAction?: string | null;
}

export interface ProbeCounts {
  down: number;
  move: number;
  up: number;
  cancel: number;
}

export interface DebugProbe {
  /** False when `?depurar=1` is absent: every method is then a no-op. */
  readonly enabled: boolean;
  record(kind: PointerKind, target: string, at: number, touchAction?: string | null): void;
  events(): readonly ProbeEvent[];
  /** The last few press targets, oldest first. */
  targets(): readonly string[];
  /** `touch-action` seen most recently, or null. */
  touchAction(): string | null;
}

/** A node shape the selector path builder can read; the DOM satisfies it. */
export interface TargetNode {
  tagName?: string;
  id?: string;
  className?: unknown;
  parentElement?: TargetNode | null;
  getAttribute?: (name: string) => string | null;
}

export function createDebugProbe(enabled: boolean): DebugProbe {
  let events: ProbeEvent[] = [];
  let targets: string[] = [];
  let lastTouchAction: string | null = null;

  return {
    enabled,
    record(kind, target, at, touchAction = null) {
      if (!enabled) return;
      if (!Number.isFinite(at)) return;
      if (touchAction) lastTouchAction = touchAction;
      events = [...events, { kind, at, target, touchAction }].slice(-EVENT_HISTORY);
      if (kind === 'down') {
        targets = [...targets, target].slice(-TARGET_HISTORY);
      }
    },
    events: () => events,
    targets: () => targets,
    touchAction: () => lastTouchAction,
  };
}

/** Events per kind inside the rolling window ending at `now`. */
export function countPointers(
  events: readonly ProbeEvent[],
  now: number,
  windowMs: number = POINTER_WINDOW_MS,
): ProbeCounts {
  const counts: ProbeCounts = { down: 0, move: 0, up: 0, cancel: 0 };
  if (!Number.isFinite(now)) return counts;
  for (const event of events) {
    if (now - event.at >= windowMs || event.at > now) continue;
    counts[event.kind] += 1;
  }
  return counts;
}

/**
 * `?depurar=1` only. Anything else (`depurar=0`, `depurar`, a missing value, a
 * different parameter) leaves the panel off, so the URL is shareable and inert.
 */
function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function readDebugFlag(search: string | undefined): boolean {
  if (typeof search !== 'string') return false;
  const query = search.startsWith('?') ? search.slice(1) : search;
  const hash = query.indexOf('#');
  const body = hash === -1 ? query : query.slice(0, hash);
  for (const pair of body.split('&')) {
    const equals = pair.indexOf('=');
    if (equals === -1) continue;
    if (safeDecode(pair.slice(0, equals)) !== 'depurar') continue;
    if (safeDecode(pair.slice(equals + 1)) === '1') return true;
  }
  return false;
}

function asNode(target: unknown): TargetNode | null {
  if (typeof target !== 'object' || target === null) return null;
  return target as TargetNode;
}

function classNames(node: TargetNode): string {
  const value = node.className;
  const text = typeof value === 'string' ? value : '';
  const parts = text.trim().split(/\s+/).filter((part) => part.length > 0);
  return parts.length > 0 ? `.${parts.join('.')}` : '';
}

function readAttribute(node: TargetNode, name: string): string | null {
  if (typeof node.getAttribute !== 'function') return null;
  try {
    const value = node.getAttribute(name);
    return typeof value === 'string' && value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

function describeNode(node: TargetNode): string {
  const tag = typeof node.tagName === 'string' ? node.tagName.toLowerCase() : '?';
  const id = typeof node.id === 'string' && node.id.length > 0 ? `#${node.id}` : '';
  // The destination id is the one attribute that identifies a marker on its own.
  const dataPoi = readAttribute(node, 'data-poi');
  const marker = dataPoi ? `[data-poi="${dataPoi}"]` : '';
  return `${tag}${id}${classNames(node)}${marker}`;
}

/**
 * A short CSS selector path for the event target, outermost first, capped at
 * three levels. Never throws: the panel must not be able to break a gesture.
 */
export function describeTarget(target: unknown): string {
  const parts: string[] = [];
  let node = asNode(target);
  while (node && parts.length < SELECTOR_DEPTH) {
    parts.unshift(describeNode(node));
    node = asNode(node.parentElement);
  }
  return parts.length > 0 ? parts.join(' › ') : 'desconocido';
}

/** Everything the panel prints, gathered once per repaint. */
export interface DebugSnapshot {
  counts: ProbeCounts;
  dragMoved: boolean;
  camera: Camera;
  viewport: Size;
  /** Pointers currently registered by the gesture. */
  pointers: number;
  /** The gesture had to fall back to `window` listeners. */
  captureFallback: boolean;
  targets: readonly string[];
  lastWrite: CameraWriteReason | null;
  /** Position on the along-shore rail, 0..1. */
  railFraction: number;
  /** `touch-action` computed on the last target, when known. */
  touchAction?: string | null;
}

function decimal(value: number, digits: number): string {
  if (!Number.isFinite(value)) return '—';
  const fixed = value.toFixed(digits);
  const trimmed = fixed.includes('.') ? fixed.replace(/0+$/, '').replace(/\.$/, '') : fixed;
  return trimmed.replace('.', ',');
}

/**
 * The panel's text. Spanish and plain, so the owner can read it out loud: each
 * line is one thing we need to know about the gesture.
 */
export function formatSnapshot(snapshot: DebugSnapshot): string[] {
  const { counts, camera, viewport } = snapshot;
  const lines = [
    '?depurar=1 · diagnóstico del arrastre',
    `pulsaciones en el último segundo: ↧ ${counts.down} · ↔ ${counts.move} · ↥ ${counts.up} · ⊘ ${counts.cancel}`,
    `arrastre: ${snapshot.dragMoved ? 'sí' : 'no'} · punteros: ${snapshot.pointers} · captura: ${
      snapshot.captureFallback ? 'window' : 'contenedor'
    }`,
    `cámara: x ${decimal(camera.x, 1)} · y ${decimal(camera.y, 1)} · zoom ${decimal(camera.zoom, 2)}`,
    `viewport: ${decimal(viewport.width, 0)} × ${decimal(viewport.height, 0)}`,
    `riel: ${decimal(snapshot.railFraction * 100, 0)} %`,
  ];

  const touchAction = snapshot.touchAction ?? null;
  if (touchAction) {
    lines.push(
      touchAction === 'none' || touchAction === 'manipulation'
        ? `touch-action del objetivo: ${touchAction}`
        : `touch-action del objetivo: ${touchAction} ← el navegador puede quedarse el gesto`,
    );
  }

  lines.push(`última escritura de cámara: ${snapshot.lastWrite ?? 'ninguna'}`);

  if (snapshot.targets.length === 0) {
    lines.push('últimos objetivos: ninguno');
  } else {
    lines.push('últimos objetivos:');
    for (const target of snapshot.targets) lines.push(`  · ${target}`);
  }

  return lines;
}
