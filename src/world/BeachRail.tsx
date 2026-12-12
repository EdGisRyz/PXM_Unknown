/**
 * The beach rail: the corridor's signature navigation element.
 *
 * A horizontal rail across the bottom of the stage that represents the whole
 * along-shore axis of the drawn coast (4.71 km, from Bahía de los Poetas to
 * Punta Zicatela; the span itself comes from `alongshore.ts`, never from here).
 * It shows every destino as a tick (hitos are landmarks, not numbered stops),
 * the current position of the camera, and the distance in km from the west end,
 * so the bay stops measure from the bay and not from the old corridor origin.
 *
 * Interactions
 * - dragging the rail pans the camera along the corridor (the maths lives in
 *   `alongshore.ts`; this component only maps pointer x to a 0..1 fraction);
 * - tapping a tick selects that destination and centres it;
 * - keyboard: arrows step 100 m, Home/End jump to the ends, Enter/Space selects
 *   the nearest destination; the track is a `role="slider"` with a visible
 *   focus ring, and it swallows its own keys so the map underneath does not pan
 *   as well.
 *
 * The cross-zone entries are not stops: they are a secondary band *inside* the
 * rail's own box, above its header, so they can never float over the world.
 * Each opens another zone of Puerto Escondido (the owner's two bay locations)
 * in a new tab, and keeps the secondary visual language: dashed border, lower
 * contrast, no marker and no number. A shared caption says once that the
 * corridor map does not cover them yet, instead of repeating it per chip.
 */
import { useCallback, useRef } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';

/** Metres one arrow key moves the rail. */
export const RAIL_KEY_STEP_M = 100;
/** Pointer distance, in CSS pixels, within which a tap presses a tick. */
export const RAIL_STOP_RADIUS = 18;
/** Pointer travel that turns a press on the rail into a drag. */
const DRAG_THRESHOLD = 3;

export interface BeachRailCrossZone {
  id: string;
  name: string;
  /** Exact Google Maps URL supplied by the owner. */
  link: string;
}

export interface BeachRailStop {
  id: string;
  name: string;
  /** Position on the rail, 0 at the north-west end and 1 at the south-east end. */
  fraction: number;
}

export interface BeachRailProps {
  /** Full length of the axis in metres. */
  lengthM: number;
  stops: readonly BeachRailStop[];
  /** Current along-shore position, 0..1. */
  fraction: number;
  selectedId?: string | null;
  /** Bay-zone places outside the drawn corridor; never rail stops. */
  crossZone?: readonly BeachRailCrossZone[];
  /** Move the camera to a fraction of the axis, continuously. */
  onSeek: (fraction: number) => void;
  /** The gesture ended: settle the camera on the pixel grid. */
  onSeekEnd: () => void;
  /** A tick was pressed: select and centre that destination. */
  onSelectStop: (id: string) => void;
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/** Distance from the north-west end, Spanish decimal comma, two decimals. */
export function railKilometresLabel(fraction: number, lengthM: number): string {
  return ((clamp01(fraction) * lengthM) / 1000).toFixed(2).replace('.', ',');
}

/** The stop nearest a rail position, or null when the rail has no stops. */
export function nearestStop(
  stops: readonly BeachRailStop[],
  fraction: number,
): BeachRailStop | null {
  let best: BeachRailStop | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const stop of stops) {
    const distance = Math.abs(stop.fraction - fraction);
    if (distance < bestDistance) {
      best = stop;
      bestDistance = distance;
    }
  }
  return best;
}

export function BeachRail({
  lengthM,
  stops,
  fraction,
  selectedId,
  crossZone = [],
  onSeek,
  onSeekEnd,
  onSelectStop,
}: BeachRailProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ pointerId: number; startX: number; moved: boolean } | null>(null);

  const percent = (value: number): string => `${clamp01(value) * 100}%`;

  const seekFromPointer = useCallback(
    (clientX: number) => {
      const track = trackRef.current;
      if (!track) return;
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return;
      onSeek(clamp01((clientX - rect.left) / rect.width));
    },
    [onSeek],
  );

  /** The tick under the pointer, if any: it turns a tap into a selection. */
  const stopAtPointer = useCallback(
    (clientX: number): BeachRailStop | null => {
      const track = trackRef.current;
      if (!track) return null;
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return null;
      const x = clientX - rect.left;
      let best: BeachRailStop | null = null;
      let bestDistance = RAIL_STOP_RADIUS;
      for (const stop of stops) {
        const distance = Math.abs(x - stop.fraction * rect.width);
        if (distance <= bestDistance) {
          best = stop;
          bestDistance = distance;
        }
      }
      return best;
    },
    [stops],
  );

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const track = trackRef.current;
    if (!track) return;
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, moved: false };
    track.setPointerCapture(event.pointerId);
    track.focus({ preventScroll: true });
    event.preventDefault();
    seekFromPointer(event.clientX);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (Math.abs(event.clientX - drag.startX) > DRAG_THRESHOLD) drag.moved = true;
    seekFromPointer(event.clientX);
  };

  const handlePointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.type === 'pointerup' && !drag.moved) {
      const stop = stopAtPointer(event.clientX);
      if (stop) {
        onSelectStop(stop.id);
        return;
      }
    }
    onSeekEnd();
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = RAIL_KEY_STEP_M / lengthM;
    let next: number;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowUp':
        next = fraction + step;
        break;
      case 'ArrowLeft':
      case 'ArrowDown':
        next = fraction - step;
        break;
      case 'PageUp':
        next = fraction + step * 5;
        break;
      case 'PageDown':
        next = fraction - step * 5;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = 1;
        break;
      case 'Enter':
      case ' ': {
        const stop = nearestStop(stops, fraction);
        if (!stop) return;
        event.preventDefault();
        event.stopPropagation();
        onSelectStop(stop.id);
        return;
      }
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    onSeek(clamp01(next));
    onSeekEnd();
  };

  const kilometres = railKilometresLabel(fraction, lengthM);
  const totalKilometres = railKilometresLabel(1, lengthM);
  const nearest = nearestStop(stops, fraction);

  return (
    <section
      className="beach-rail"
      data-tour-target="rail"
      aria-label="Riel del corredor de Zicatela"
    >
      {crossZone.length > 0 ? (
        <div className="cross-zone-group" aria-label="Otra zona: bahía de Puerto Escondido">
          <span className="cross-zone-group__caption">
            otra zona · el corredor aún no la cubre
          </span>
          <span className="cross-zone-group__items">
            {crossZone.map((place) => (
              <a
                key={place.id}
                className="cross-zone"
                href={place.link}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${place.name}, zona de bahía. El mapa del corredor aún no la cubre; abre Google Maps en una pestaña nueva`}
              >
                <span className="cross-zone__main">{place.name} · zona de bahía ↗</span>
              </a>
            ))}
          </span>
        </div>
      ) : null}

      <div className="beach-rail__head">
        <strong>Corredor de Zicatela</strong>
        <span>distancia a lo largo de la costa</span>
      </div>

      <div
        className="beach-rail__track"
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Posición a lo largo de la playa, del noroeste al sureste"
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={Math.round(lengthM)}
        aria-valuenow={Math.round(clamp01(fraction) * lengthM)}
        aria-valuetext={`${kilometres} km de ${totalKilometres} km${
          nearest ? ` · más cerca: ${nearest.name}` : ''
        }`}
        onKeyDown={handleKeyDown}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
      >
        <span className="beach-rail__fill" style={{ width: percent(fraction) }} aria-hidden="true" />
        <span className="beach-rail__cursor" style={{ left: percent(fraction) }} aria-hidden="true" />
        <span className="beach-rail__stops" aria-hidden="true">
          {stops.map((stop) => (
            <span
              key={stop.id}
              className="beach-rail__stop"
              data-selected={selectedId === stop.id}
              style={{ left: percent(stop.fraction) }}
            />
          ))}
        </span>
      </div>

      <div className="beach-rail__foot">
        <span>NO · Puerto Escondido</span>
        <span className="beach-rail__distance">
          {kilometres} <b>km</b>
        </span>
        <span>SE · Colotepec</span>
      </div>
    </section>
  );
}
