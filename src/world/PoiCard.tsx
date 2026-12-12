import { useRef } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';

import { coordinatesLabel, type Destination } from './destinations.ts';
import { dismissesSheet, sheetDragOffset } from './hero.ts';

/** The pointer handlers a sheet's grab band needs, spread onto the handle. */
export interface SheetGripHandlers {
  onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerCancel: (event: ReactPointerEvent<HTMLDivElement>) => void;
}

export interface SheetDrag {
  /** Ref for the element that follows the finger: the sheet itself. */
  ref: (element: HTMLElement | null) => void;
  /** Spread onto the grab band (`aria-hidden`, pointer-only). */
  gripProps: SheetGripHandlers;
}

/**
 * Drag-to-dismiss, shared by every bottom sheet of the app: the destination
 * card on a phone and the `i` sheet. The rules are pure and live in `hero.ts`
 * (`sheetDragOffset`, `dismissesSheet`, `sheetDismissDistance`); this hook is
 * the only place that applies them, so both sheets follow the finger, spring
 * back and dismiss identically and neither can drift from the threshold.
 *
 * The sheet is dragged by its handle, not by its own press: the handle is not a
 * scroll surface, so a touch drag there belongs to the sheet and not to the
 * body underneath. The map's own listeners already ignore anything inside the
 * sheet (`gestures.ts`), so the two gestures cannot fight.
 */
export function useSheetDrag(onDismiss: () => void): SheetDrag {
  const sheet = useRef<HTMLElement | null>(null);
  const drag = useRef<{ pointerId: number; startY: number; offset: number } | null>(null);

  const ref = (element: HTMLElement | null) => {
    sheet.current = element;
  };

  /** Press on the handle: the sheet follows the finger from here. */
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const grip = event.currentTarget;
    drag.current = { pointerId: event.pointerId, startY: event.clientY, offset: 0 };
    sheet.current?.setAttribute('data-dragging', 'true');
    grip.setPointerCapture(event.pointerId);
    // The handle is not a scroll surface: the gesture belongs to the sheet, and
    // the map's own listeners already ignore anything inside the sheet.
    event.preventDefault();
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    current.offset = sheetDragOffset(event.clientY - current.startY);
    if (sheet.current) sheet.current.style.transform = `translate3d(0, ${current.offset}px, 0)`;
    if (event.cancelable) event.preventDefault();
  };

  /** Release: past the threshold the sheet closes, otherwise it springs back. */
  const handleGripEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    drag.current = null;
    const element = sheet.current;
    if (!element) return;
    element.removeAttribute('data-dragging');
    element.style.transform = '';
    const height = element.getBoundingClientRect().height;
    if (event.type === 'pointerup' && dismissesSheet(current.offset, height)) onDismiss();
  };

  return {
    ref,
    gripProps: {
      onPointerDown,
      onPointerMove,
      onPointerUp: handleGripEnd,
      onPointerCancel: handleGripEnd,
    },
  };
}

export interface PoiCardProps {
  destination: Destination;
  onClose: () => void;
}

/**
 * Card for a selected destination. Every field does one job: the type says what
 * the place is, the description carries the owner's facts as prose, the caution
 * is its own warning block, the access note is a practical line, and the
 * position note is the small technical footnote at the bottom. The link is the
 * owner's exact URL, opened verbatim.
 *
 * A destino gets the full stop: type, name, description, caution, access,
 * coordinates and position note. A hito keeps the compact variant: the same
 * fields in a narrower card, without the surveyed-coordinate line.
 *
 * On a phone the same card is a bottom sheet (`styles.css`, media query): it
 * spans the width, runs to the bottom of the screen, caps its height so the map
 * stays visible above it, and scrolls its own body. It carries one close
 * affordance only — the drag handle. The owner's verdict: "deja solamente 1
 * opción, X para cerrar en laptop y para móvil veo más natural la barrita que
 * desplazas hacia abajo", so the phone sheet renders the × but hides it, and
 * explains itself with the handle; the desktop card keeps the × and never shows
 * a handle. Escape closes either. The type row sits in the sheet's non-scrolling
 * head, above the body that scrolls, so it never disappears with the copy.
 */
export function PoiCard({ destination, onClose }: PoiCardProps) {
  const titleId = `poi-card-title-${destination.id}`;
  const pending = destination.verification.status === 'pendiente';
  const compact = destination.kind === 'hito';
  const sheet = useSheetDrag(onClose);

  // Escape closes the card from anywhere inside it. On a phone the sheet is a
  // sibling of the map, so the map's own key handler cannot see this key.
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    onClose();
  };

  return (
    <aside
      className={`poi-card${compact ? ' poi-card--compact' : ''}`}
      role="dialog"
      aria-labelledby={titleId}
      aria-live="polite"
      ref={sheet.ref}
      onKeyDown={handleKeyDown}
    >
      {/* The sheet's handle: a 44 px grab band with a visible pill. It is
          aria-hidden because dragging is a pointer affordance; Escape stays
          available. Desktop never shows it and never needs it. */}
      <div className="poi-card__grip" aria-hidden="true" {...sheet.gripProps}>
        <span className="poi-card__grip-bar" />
      </div>

      <div className="poi-card__head">
        <p className="poi-card__type">{destination.typeLabel}</p>
        {/* The one close affordance of the desktop card. On a phone the sheet
            hides it (the handle is the way out) so there is never a second,
            competing X on the same screen. */}
        <button type="button" className="poi-card__close" onClick={onClose} aria-label="Cerrar la ficha">
          ×
        </button>
      </div>

      <div className="poi-card__body">
        <h2 className="poi-card__title" id={titleId}>
          {destination.name}
        </h2>

        <p className="poi-card__description">{destination.description}</p>

        {destination.caution ? (
          <p className="poi-card__caution">
            <span className="poi-card__caution-mark" aria-hidden="true">
              !
            </span>
            <span className="poi-card__caution-text">{destination.caution}</span>
          </p>
        ) : null}

        {destination.access ? (
          <p className="poi-card__access">
            <span className="poi-card__access-label">Cómo llegar</span>
            <span className="poi-card__access-text">{destination.access}</span>
          </p>
        ) : null}

        <a className="poi-card__link" href={destination.link} target="_blank" rel="noopener noreferrer">
          Abrir en Google Maps
        </a>

        <div className="poi-card__footnote">
          {compact ? null : (
            <p className="poi-card__coords">Coordenada: {coordinatesLabel(destination)}</p>
          )}
          <p className="poi-card__position">
            {pending ? <span className="poi-card__badge">Por verificar</span> : null}
            {destination.positionNote}
          </p>
        </div>
      </div>
    </aside>
  );
}
