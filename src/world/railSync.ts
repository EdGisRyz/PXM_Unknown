/**
 * The along-shore readout, published without ever touching the camera.
 *
 * `draw()` runs inside an animation frame and also runs synchronously from the
 * rail, the keyboard and the at-rest snap, so publishing the rail position on
 * every call would re-render the whole map several times per frame. It also must
 * be impossible for that publish to rewind a drag: the publisher only ever
 * calls the setter it was given, and it coalesces everything that happens inside
 * one frame into a single update.
 *
 * The scheduler is injectable so the coalescing can be proved without a browser.
 */

export interface RailPublisherOptions {
  /** React state setter for the 0..1 rail position. */
  setFraction(fraction: number): void;
  /** Queue one frame; defaults to `requestAnimationFrame`. */
  schedule?: (callback: () => void) => number;
  /** Cancel a queued frame; defaults to `cancelAnimationFrame`. */
  cancel?: (handle: number) => void;
  /** Differences below this are not republished. Defaults to 0.0005. */
  epsilon?: number;
}

export interface RailPublisher {
  /** Note a new position; publishes at most once per animation frame. */
  publish(fraction: number): void;
  /** Publish the pending value now (tests, teardown). */
  flush(): void;
  /** Drop a pending frame without publishing (unmount). */
  cancel(): void;
}

const DEFAULT_EPSILON = 0.0005;

export function createRailPublisher(options: RailPublisherOptions): RailPublisher {
  const { setFraction, epsilon = DEFAULT_EPSILON } = options;
  const schedule =
    options.schedule ?? ((callback: () => void) => window.requestAnimationFrame(callback));
  const cancel = options.cancel ?? ((handle: number) => window.cancelAnimationFrame(handle));

  let pending: number | null = null;
  let frame: number | null = null;
  let published: number | null = null;

  const flush = (): void => {
    if (pending === null) return;
    const value = pending;
    pending = null;
    if (published !== null && Math.abs(published - value) < epsilon) return;
    published = value;
    setFraction(value);
  };

  return {
    publish(fraction) {
      if (!Number.isFinite(fraction)) return;
      pending = Math.min(1, Math.max(0, fraction));
      if (frame !== null) return;
      frame = schedule(() => {
        frame = null;
        flush();
      });
    },
    flush,
    cancel() {
      if (frame !== null) cancel(frame);
      frame = null;
      pending = null;
    },
  };
}
