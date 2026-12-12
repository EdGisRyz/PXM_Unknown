import { coordinatesLabel, type Destination } from './destinations.ts';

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
 */
export function PoiCard({ destination, onClose }: PoiCardProps) {
  const titleId = `poi-card-title-${destination.id}`;
  const pending = destination.verification.status === 'pendiente';
  const compact = destination.kind === 'hito';

  return (
    <aside
      className={`poi-card${compact ? ' poi-card--compact' : ''}`}
      role="dialog"
      aria-labelledby={titleId}
      aria-live="polite"
    >
      <div className="poi-card__head">
        <p className="poi-card__type">{destination.typeLabel}</p>
        <button type="button" className="poi-card__close" onClick={onClose} aria-label="Cerrar la ficha">
          ×
        </button>
      </div>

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
    </aside>
  );
}
