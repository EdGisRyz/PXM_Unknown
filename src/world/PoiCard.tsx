import { useRef } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';

import { coordinatesLabel, type Destination } from './destinations.ts';
import { dismissesSheet, sheetDragOffset } from './hero.ts';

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
 * spans the width, keeps a drag handle on top, caps its height so the map stays
 * visible above it, and scrolls its own body. The close button and the type sit
 * in the card's non-scrolling head, so the "×" is always on screen however long
 * the copy is — the owner's "Las Manos" bug. The sheet is dismissed by that
 * button or by dragging the handle down past `sheetDismissDistance`; both rules
 * are pure (`hero.ts`) and are only applied here. The handle drag cannot fight
 * the map's pan: the press lands inside `.poi-card`, which `gestures.ts` keeps
 * out of the pan.
 */
export function PoiCard({ destination, onClose }: PoiCardProps) {
  const titleId = `poi-card-title-${destination.id}`;
  const pending = destination.verification.status === 'pendiente';
  const compact = destination.kind === 'hito';
  const sheetRef = useRef<HTMLElement | null>(null);
  const dragRef = useRef<{ pointerId: number; startY: number; offset: number } | null>(null);

  /** Press on the handle: the sheet follows the finger from here. */
  const handleGripDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const grip = event.currentTarget;
    dragRef.current = { pointerId: event.pointerId, startY: event.clientY, offset: 0 };
    sheetRef.current?.setAttribute('data-dragging', 'true');
    grip.setPointerCapture(event.pointerId);
    // The handle is not a scroll surface: the gesture belongs to the sheet, and
    // the map's own listeners already ignore anything inside `.poi-card`.
    event.preventDefault();
  };

  const handleGripMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag.offset = sheetDragOffset(event.clientY - drag.startY);
    const sheet = sheetRef.current;
    if (sheet) sheet.style.transform = `translate3d(0, ${drag.offset}px, 0)`;
    if (event.cancelable) event.preventDefault();
  };

  /** Release: past the threshold the sheet closes, otherwise it springs back. */
  const handleGripEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    const sheet = sheetRef.current;
    if (!sheet) return;
    sheet.removeAttribute('data-dragging');
    sheet.style.transform = '';
    const height = sheet.getBoundingClientRect().height;
    if (event.type === 'pointerup' && dismissesSheet(drag.offset, height)) onClose();
  };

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
      ref={sheetRef}
      onKeyDown={handleKeyDown}
    >
      {/* The sheet's handle: a 44 px grab band with a visible pill. It is
          aria-hidden because dragging is a pointer affordance, not the only
          way out — the close button and Escape stay available. Desktop never
          shows it and never needs it. */}
      <div
        className="poi-card__grip"
        aria-hidden="true"
        onPointerDown={handleGripDown}
        onPointerMove={handleGripMove}
        onPointerUp={handleGripEnd}
        onPointerCancel={handleGripEnd}
      >
        <span className="poi-card__grip-bar" />
      </div>

      <div className="poi-card__head">
        <p className="poi-card__type">{destination.typeLabel}</p>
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
