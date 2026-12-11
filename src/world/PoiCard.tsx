import { coordinatesLabel, googleMapsUrl, type Destination } from './destinations.ts';

export interface PoiCardProps {
  destination: Destination;
  onClose: () => void;
}

/**
 * Small card for a selected destination. Copy is Spanish and never invents
 * data: the coordinates shown and linked come from the manifest anchor, and the
 * verification note is the editorial state of the destination.
 */
export function PoiCard({ destination, onClose }: PoiCardProps) {
  const titleId = `poi-card-title-${destination.id}`;
  const pending = destination.verification.status === 'pendiente';

  return (
    <aside className="poi-card" role="dialog" aria-labelledby={titleId} aria-live="polite">
      <div className="poi-card__head">
        <p className="poi-card__category">{destination.categoryLabel}</p>
        <button type="button" className="poi-card__close" onClick={onClose} aria-label="Cerrar la ficha">
          ×
        </button>
      </div>

      <h2 className="poi-card__title" id={titleId}>
        {destination.name}
      </h2>

      {pending ? (
        <p className="poi-card__note">
          <span className="poi-card__badge">Por verificar</span>
          {destination.verification.note}
        </p>
      ) : (
        <p className="poi-card__note">Ubicación verificada.</p>
      )}

      <p className="poi-card__coords">Coordenadas del mapa: {coordinatesLabel(destination)}</p>

      <a className="poi-card__link" href={googleMapsUrl(destination)} target="_blank" rel="noreferrer noopener">
        Abrir en Google Maps
      </a>
    </aside>
  );
}
