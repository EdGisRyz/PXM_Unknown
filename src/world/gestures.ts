/**
 * What may start a drag on the map.
 *
 * A drag has to start on the map almost everywhere: empty sand, a destination
 * name, a light-mode overlay or the animated world itself. Only real controls
 * keep their own pointer semantics (the card, the rail and hyperlinks), plus
 * buttons that are not markers. A marker is a button too, but it must not
 * swallow a pan: pressing it starts a drag like anywhere else, and a press
 * without movement still selects it on release.
 */
export interface DragOrigin {
  /** The press landed on a `.poi-marker` button. */
  marker: boolean;
  /** The press landed on any other button (card close, etc.). */
  button: boolean;
  link: boolean;
  card: boolean;
  rail: boolean;
}

export function beginsPan(origin: DragOrigin): boolean {
  if (origin.link || origin.card || origin.rail) return false;
  return origin.marker || !origin.button;
}

/** A node that can answer `closest`: all the origin rule needs from an element. */
export interface DragTargetNode {
  closest(selector: string): DragTargetNode | null;
  getAttribute?(name: string): string | null;
}

/**
 * The press target as a `DragTargetNode`, or null when it cannot answer
 * `closest` (the document, a text node, a window, nothing at all). Never
 * throws: a gesture must not depend on what the pointer landed on.
 */
export function asDragTarget(target: unknown): DragTargetNode | null {
  if (typeof target !== 'object' || target === null) return null;
  const candidate = target as { closest?: unknown };
  return typeof candidate.closest === 'function' ? (target as DragTargetNode) : null;
}

function landsWithin(node: DragTargetNode | null, selector: string): boolean {
  if (!node) return false;
  try {
    return node.closest(selector) !== null;
  } catch {
    return false;
  }
}

/** Classify what the press landed on, in the terms `beginsPan` decides with. */
export function gestureOrigin(node: DragTargetNode | null): DragOrigin {
  return {
    marker: landsWithin(node, '.poi-marker'),
    button: landsWithin(node, 'button'),
    link: landsWithin(node, 'a'),
    card: landsWithin(node, '.poi-card'),
    rail: landsWithin(node, '.beach-rail'),
  };
}

/** The destination id of the marker button under the press, if any. */
export function pressedMarkerId(node: DragTargetNode | null): string | null {
  if (!node) return null;
  try {
    const id = node.closest('.poi-marker')?.getAttribute?.('data-poi') ?? null;
    return id !== null && id.length > 0 ? id : null;
  } catch {
    return null;
  }
}
