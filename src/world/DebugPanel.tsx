/**
 * The `?depurar=1` panel: a small fixed readout of what the gesture is doing.
 *
 * It is inert by construction:
 * - without the query parameter it renders nothing and starts no timer;
 * - it is `pointer-events: none` in `styles.css`, so it can never become the
 *   target of the press it is supposed to observe;
 * - it only reads, never writes, the camera.
 *
 * The owner reads the panel back to us when the drag misbehaves: "down 1, move
 * 0, pointercancel 1" means the browser claimed the gesture; "down 1, move 40"
 * with a still camera means the gesture arrived and the camera did not.
 */
import { useEffect, useState } from 'react';

import type { DebugProbe, DebugSnapshot } from './diagnostics.ts';
import { formatSnapshot } from './diagnostics.ts';

/** How often the panel re-reads the live refs while it is on. */
const REFRESH_MS = 250;

export interface DebugPanelProps {
  probe: DebugProbe;
  /** Reads the live camera, viewport and gesture state. */
  snapshot: () => DebugSnapshot;
}

export function DebugPanel({ probe, snapshot }: DebugPanelProps) {
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!probe.enabled) return;
    const timer = window.setInterval(() => setTick((tick) => tick + 1), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [probe]);

  if (!probe.enabled) return null;

  const lines = formatSnapshot(snapshot());
  return (
    <aside className="world-debug" data-debug="1" aria-hidden="true">
      <pre className="world-debug__body">{lines.join('\n')}</pre>
    </aside>
  );
}
