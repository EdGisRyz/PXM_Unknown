/**
 * Native pointer listeners for the map surface.
 *
 * The drag must not depend on React's synthetic pointer events. Two rounds of
 * reading `WorldMap.tsx` did not find the drag, and there is no browser here to
 * reproduce in, so the gesture now runs on the platform's own events: a
 * non-passive listener set attached in an effect, pointer capture on the
 * container, and a `window` fallback when capture is unavailable.
 *
 * The adapter is deliberately tiny and accepts any object with
 * `addEventListener`/`removeEventListener`, so the tests can drive it with a
 * stub that only records what it was asked to do.
 */

export type PointerEventTypeName = 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel';

export type PointerListener = (event: PointerEvent) => void;

/** The listener surface of an element or a window. */
export interface PointerListenerTarget {
  addEventListener(
    type: PointerEventTypeName,
    listener: PointerListener,
    options?: AddEventListenerOptions | boolean,
  ): void;
  removeEventListener(
    type: PointerEventTypeName,
    listener: PointerListener,
    options?: AddEventListenerOptions | boolean,
  ): void;
  setPointerCapture?(pointerId: number): void;
  releasePointerCapture?(pointerId: number): void;
}

export interface PointerListenerHandlers {
  down(event: PointerEvent): void;
  move(event: PointerEvent): void;
  end(kind: 'up' | 'cancel', event: PointerEvent): void;
}

export interface AttachPointerListenersOptions {
  /** The element that owns the gesture: the `.world-map` container. */
  target: PointerListenerTarget;
  /** Where the gesture continues when pointer capture is unavailable. */
  fallback?: PointerListenerTarget | null;
  handlers: PointerListenerHandlers;
  /** Called once per gesture that had to fall back, for the diagnostics panel. */
  onCaptureUnavailable?: (() => void) | undefined;
}

export interface PointerListenerHandle {
  /**
   * Try to capture the pointer on the container. Returns false when it could
   * not, in which case the gesture is already being observed on the fallback.
   */
  capture(pointerId: number): boolean;
  /** Release capture (or the fallback listeners) for one pointer. */
  release(pointerId: number): void;
  /** True while the gesture is being observed through the fallback target. */
  readonly usingFallback: boolean;
  /** Remove every listener this handle added. Idempotent. */
  dispose(): void;
}

const NON_PASSIVE = { passive: false } as const;

/**
 * Attach the four pointer listeners the pan needs.
 *
 * `pointercancel` is a first-class end of the gesture: a touch browser that
 * claims the pan sends it instead of `pointerup`, and a gesture that only ends
 * on `pointerup` would keep a stale pointer forever.
 */
export function attachPointerListeners(
  options: AttachPointerListenersOptions,
): PointerListenerHandle {
  const { target, fallback = null, handlers, onCaptureUnavailable } = options;

  const onDown: PointerListener = (event) => {
    handlers.down(event);
  };
  const onMove: PointerListener = (event) => {
    handlers.move(event);
  };
  const onUp: PointerListener = (event) => {
    handlers.end('up', event);
  };
  const onCancel: PointerListener = (event) => {
    handlers.end('cancel', event);
  };

  target.addEventListener('pointerdown', onDown, NON_PASSIVE);
  target.addEventListener('pointermove', onMove, NON_PASSIVE);
  target.addEventListener('pointerup', onUp, NON_PASSIVE);
  target.addEventListener('pointercancel', onCancel, NON_PASSIVE);

  /** Pointers this gesture is following on the fallback target. */
  const fallbackPointers = new Set<number>();
  let fallbackAttached = false;
  let disposed = false;

  const attachFallback = () => {
    if (fallbackAttached || !fallback) return;
    fallbackAttached = true;
    fallback.addEventListener('pointermove', onMove, NON_PASSIVE);
    fallback.addEventListener('pointerup', onUp, NON_PASSIVE);
    fallback.addEventListener('pointercancel', onCancel, NON_PASSIVE);
  };

  const detachFallback = () => {
    if (!fallbackAttached || !fallback) return;
    fallbackAttached = false;
    fallback.removeEventListener('pointermove', onMove, NON_PASSIVE);
    fallback.removeEventListener('pointerup', onUp, NON_PASSIVE);
    fallback.removeEventListener('pointercancel', onCancel, NON_PASSIVE);
  };

  const capture = (pointerId: number): boolean => {
    try {
      if (typeof target.setPointerCapture !== 'function') throw new TypeError('sin captura');
      target.setPointerCapture(pointerId);
      return true;
    } catch {
      // Capture is a nicety: the drag continues on the window instead of dying.
      fallbackPointers.add(pointerId);
      attachFallback();
      onCaptureUnavailable?.();
      return false;
    }
  };

  const release = (pointerId: number): void => {
    if (fallbackPointers.delete(pointerId)) {
      if (fallbackPointers.size === 0) detachFallback();
      return;
    }
    try {
      target.releasePointerCapture?.(pointerId);
    } catch {
      // Already released by the browser (or never captured): nothing to undo.
    }
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    target.removeEventListener('pointerdown', onDown, NON_PASSIVE);
    target.removeEventListener('pointermove', onMove, NON_PASSIVE);
    target.removeEventListener('pointerup', onUp, NON_PASSIVE);
    target.removeEventListener('pointercancel', onCancel, NON_PASSIVE);
    detachFallback();
    fallbackPointers.clear();
  };

  return {
    capture,
    release,
    dispose,
    get usingFallback() {
      return fallbackAttached;
    },
  };
}
