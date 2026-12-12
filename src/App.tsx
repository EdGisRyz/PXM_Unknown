import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';

import { WorldMap } from './world/WorldMap.tsx';
import { TourOverlay } from './world/TourOverlay.tsx';
import { buildStampLabel } from './buildStamp.ts';
import {
  browserTourStore,
  currentTourStep,
  initialTourState,
  readTourSeen,
  reduceTour,
  startTour,
  storeTourSeen,
  tourVisible,
  type TourStep,
} from './world/tour.ts';
import {
  LIGHT_MODES,
  LIGHT_MODE_LABELS,
  browserLightModeStore,
  lightModeForKey,
  readLightMode,
  storeLightMode,
  type LightMode,
} from './world/lightMode.ts';
import { loadWorldPackage } from './world/worldPackage.ts';
import type { WorldPackage } from './world/types.ts';
import { useSheetDrag } from './world/PoiCard.tsx';
import { useExplorationMusic } from './music.ts';

/**
 * The owner's disclaimer, printed once in two places: the desktop footer and the
 * phone's `i` sheet. It is the same sentence, so it is the same string.
 */
const DISCLAIMER =
  'Mapa ilustrado del corredor de Zicatela. Las posiciones son la proyección de coordenadas ' +
  'levantadas; el georreferenciado del corredor tiene un margen de decenas de metros.';

/** The one instruction a thumb needs; the desktop keeps the long version. */
const PHONE_HINT = 'Arrastra para explorar · toca un lugar para verlo';

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; world: WorldPackage }
  | { status: 'error'; message: string };

export default function App() {
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  // Session preference: the light mode survives a reload, not the browser.
  const [lightMode, setLightMode] = useState<LightMode>(() =>
    readLightMode(browserLightModeStore()),
  );
  const lightButtons = useRef<Map<LightMode, HTMLButtonElement>>(new Map());
  /**
   * The phone's info sheet: the disclaimer and the build stamp live behind a
   * single `i` control on a phone, because five lines of desktop instructions
   * plus the notice took a third of the screen. The stamp is still reachable
   * (it is our version tell), one thumb tap away.
   */
  const [infoOpen, setInfoOpen] = useState(false);
  const infoButton = useRef<HTMLButtonElement | null>(null);
  /** Whether the `i` control opened the sheet, so focus only ever returns to it. */
  const infoWasOpen = useRef(false);
  /**
   * The `i` sheet is a bottom sheet like the destination card: the same handle,
   * the same drag rule (`hero.ts`), the same one-affordance-per-platform rule.
   * It is fixed to the viewport, so its handle drag is the phone's way out, and
   * Escape and a tap on the dim backdrop stay as the keyboard and pointer
   * fallbacks. `infoDialog` is the focus target when the sheet opens: on a phone
   * it has no × to focus, and a dialog that swallows focus on open is a trap.
   */
  const infoDialog = useRef<HTMLElement | null>(null);
  const infoSheet = useSheetDrag(() => setInfoOpen(false));
  /**
   * The first-visit tour. The state machine lives in `tour.ts`; `seen` is the
   * localStorage flag *for the current tour version*, so finishing or `Saltar`
   * is remembered and a reload stays quiet, while a rewritten tour (new copy or
   * steps) is offered once more. Replaying does not erase the flag: an
   * interrupted replay must not turn the next visit into a first visit.
   */
  const [tour, setTour] = useState(() =>
    initialTourState({ seen: readTourSeen(browserTourStore()) }),
  );
  /** A destination card is open: it and the coach mark may not share the map. */
  const [cardOpen, setCardOpen] = useState(false);
  /**
   * The exploration music: on by default, silent until the first real gesture,
   * off across reloads once the visitor says so. It lives in the reserved slot
   * of the control row, next to `i`, and hides itself only when the browser has
   * no `AudioContext` to give.
   */
  const music = useExplorationMusic();

  useEffect(() => {
    const controller = new AbortController();
    loadWorldPackage(controller.signal)
      .then((world) => setState({ status: 'ready', world }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          status: 'error',
          message: error instanceof Error ? error.message : 'Error desconocido.',
        });
      });
    return () => controller.abort();
  }, []);

  const chooseLightMode = (mode: LightMode) => {
    setLightMode(mode);
    storeLightMode(browserLightModeStore(), mode);
  };

  // Persist the tour flag as soon as it becomes true. The write is idempotent and
  // a browser that denies storage simply sees the tour again next time.
  useEffect(() => {
    if (!tour.seen) return;
    storeTourSeen(browserTourStore());
  }, [tour.seen]);

  /** A real drag, chip tap or rail interaction satisfies the current step. */
  const handleTourAction = useCallback((step: TourStep) => {
    setTour((state) => reduceTour(state, { type: 'did', step }));
  }, []);

  const handleCardOpenChange = useCallback((open: boolean) => setCardOpen(open), []);
  const nextTourStep = useCallback(() => {
    setTour((state) => reduceTour(state, { type: 'next' }));
  }, []);
  const skipTour = useCallback(() => {
    setTour((state) => reduceTour(state, { type: 'skip' }));
  }, []);
  /** Replay from the info sheet: close it first, then start again at step 1. */
  const replayTour = () => {
    setInfoOpen(false);
    setTour((state) => startTour(state));
  };

  // Escape closes the info sheet and focus goes back to the control that opened
  // it, so the sheet is never a keyboard trap with no visible way out. Focus is
  // returned here, after the commit, and not in the close handler: while a sheet
  // is open the `i` control steps aside (`data-sheet-open`), and a hidden
  // element cannot take focus, so doing it in the handler would drop focus on
  // the body.
  useEffect(() => {
    if (infoOpen) {
      infoWasOpen.current = true;
      infoDialog.current?.focus();
      const onKeyDown = (event: globalThis.KeyboardEvent) => {
        if (event.key !== 'Escape') return;
        setInfoOpen(false);
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }
    if (infoWasOpen.current) {
      infoWasOpen.current = false;
      infoButton.current?.focus();
    }
  }, [infoOpen]);

  const closeInfo = () => setInfoOpen(false);

  // Arrows walk the segmented group, Home/End jump to its ends; every button
  // stays a plain button with aria-pressed, so Enter/Space keep working.
  const handleLightKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const next = lightModeForKey(event.key, lightMode);
    if (!next) return;
    event.preventDefault();
    chooseLightMode(next);
    lightButtons.current.get(next)?.focus();
  };

  const tourStep = currentTourStep(tour);
  /**
   * A sheet owns the bottom of the screen: the destination card, or the `i`
   * sheet. On a phone the footer's line and the `i` control step aside while one
   * is up (the owner's "usa todo el espacio de abajo") and come back when it
   * closes. The flag is harmless on a wide screen: the phone rules are the only
   * ones that read it.
   */
  const sheetOpen = cardOpen || infoOpen;

  return (
    <div
      className="app"
      data-sheet-open={sheetOpen ? 'true' : undefined}
      data-tour-step={tourStep ?? undefined}
    >
      <header className="app__header">
        <div className="app__brand">
          <h1 className="app__title">PXM Explorer</h1>
          {/* The full tagline on a wide screen; on the narrowest phones the
              shorter variant replaces it rather than ending in an ellipsis. */}
          <p className="app__tagline">
            <span className="app__tagline--full">
              Mapa ilustrado de la costa de Zicatela · Puerto Escondido, Oaxaca
            </span>
            <span className="app__tagline--short">
              Mapa ilustrado de Zicatela · Puerto Escondido
            </span>
          </p>
        </div>

        {/* One control row: Día · Atardecer · Noche, ES | EN, the music toggle
            and the `i` control. On a phone the whole row is one 32 px pill
            (`styles.css`); on a wide screen this wrapper is `display: contents`,
            so the header is laid out exactly as it always was. */}
        <div className="app__controls" data-tour-target="controls">
          <div
            className="light-modes"
            role="group"
            aria-label="Modo de luz del mapa"
            onKeyDown={handleLightKeyDown}
          >
            {LIGHT_MODES.map((mode) => (
              <button
                key={mode}
                type="button"
                className="light-modes__option"
                aria-pressed={lightMode === mode}
                title={`Modo de luz: ${LIGHT_MODE_LABELS[mode]}`}
                ref={(element) => {
                  if (element) lightButtons.current.set(mode, element);
                  else lightButtons.current.delete(mode);
                }}
                onClick={() => chooseLightMode(mode)}
              >
                {LIGHT_MODE_LABELS[mode]}
              </button>
            ))}
          </div>

          <div className="lang" role="group" aria-label="Idioma">
            <button type="button" className="lang__option lang__option--active" aria-pressed="true">
              ES
            </button>
            <button
              type="button"
              className="lang__option"
              aria-pressed="false"
              disabled
              title="English version coming soon"
            >
              EN
            </button>
          </div>

          <button
            ref={infoButton}
            type="button"
            className="app__info"
            aria-expanded={infoOpen}
            aria-controls="info-sheet"
            aria-label="Información del mapa: aviso y compilación"
            title="Aviso y compilación"
            onClick={() => setInfoOpen(true)}
          >
            i
          </button>

          {/* The reserved trailing slot is now the music toggle: same 32 px
              geometry as `i`, and the icon (a note, or a note crossed out)
              changes with the state, so on/off is never carried by colour
              alone. */}
          {music.supported ? (
            <button
              type="button"
              className="app__music"
              data-music-control=""
              data-tour-target="music"
              aria-pressed={music.enabled}
              aria-label={music.label}
              title={music.label}
              onClick={() => {
                music.toggle();
                // The step's own action: using the control satisfies it. The
                // reducer ignores the event while another step is running.
                handleTourAction('musica');
              }}
            >
              <svg
                className="app__music-icon"
                viewBox="0 0 16 16"
                aria-hidden="true"
                focusable="false"
              >
                <ellipse
                  cx="4.9"
                  cy="11.9"
                  rx="2.4"
                  ry="1.8"
                  transform="rotate(-22 4.9 11.9)"
                  fill="currentColor"
                />
                <rect x="6.8" y="2.8" width="1.6" height="9" rx="0.4" fill="currentColor" />
                <path
                  d="M8.4 2.8c2.5.7 3.7 1.8 3.7 3.3 0 .7-.2 1.4-.7 2 .3-1.3-.7-2.1-3-2.6z"
                  fill="currentColor"
                />
                {music.enabled ? null : (
                  <path
                    d="M2.9 13.1 13.1 2.9"
                    stroke="currentColor"
                    strokeWidth="1.3"
                    strokeLinecap="round"
                  />
                )}
              </svg>
            </button>
          ) : null}
        </div>
      </header>

      <main className="app__stage">
        {state.status === 'loading' ? (
          <p className="app__status" role="status">
            Cargando el mundo ilustrado…
          </p>
        ) : null}

        {state.status === 'error' ? (
          <p className="app__status app__status--error" role="alert">
            No se pudo cargar el mapa. {state.message}
          </p>
        ) : null}

        {state.status === 'ready' ? (
          <WorldMap
            world={state.world}
            lightMode={lightMode}
            onTourAction={handleTourAction}
            onCardOpenChange={handleCardOpenChange}
          />
        ) : null}
      </main>

      {/* One footer shape on every viewport: a single line of hint, and nothing
          else. The disclaimer and the build stamp live behind the `i` control in
          the header's control row — the owner found the desktop footer printing
          three paragraphs while a phone printed one, and the `i` control missing
          from the place a desktop user would look for it. */}
      <footer className="app__footer">
        <p className="app__hint app__hint--full">
          Arrastra para mover el mapa · rueda o pellizco para acercar · riel inferior o <kbd>+</kbd> / <kbd>−</kbd> para recorrer la costa · toca un nombre para abrir su ficha
        </p>
        <p className="app__hint app__hint--phone">{PHONE_HINT}</p>
      </footer>

      {infoOpen ? (
        <div
          className="info-sheet"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeInfo();
          }}
        >
          <div
            className="info-sheet__panel"
            id="info-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="info-sheet-title"
            tabIndex={-1}
            ref={(element) => {
              infoSheet.ref(element);
              infoDialog.current = element;
            }}
          >
            {/* The phone's way out, the same grab band as the card's. It is
                hidden on a wide screen, where the × below is the affordance. */}
            <div className="info-sheet__grip" aria-hidden="true" {...infoSheet.gripProps}>
              <span className="info-sheet__grip-bar" />
            </div>
            <div className="info-sheet__head">
              <h2 className="info-sheet__title" id="info-sheet-title">
                Acerca del mapa
              </h2>
              <button
                type="button"
                className="info-sheet__close"
                aria-label="Cerrar la información"
                onClick={closeInfo}
              >
                ×
              </button>
            </div>
            <p className="info-sheet__text">{DISCLAIMER}</p>
            <button type="button" className="info-sheet__tour" onClick={replayTour}>
              Ver el tour otra vez
            </button>
            <p
              className="info-sheet__build"
              title="Identificador de la compilación en pantalla; cambia con cada compilación o reinicio del servidor de desarrollo"
            >
              {buildStampLabel()}
            </p>
          </div>
        </div>
      ) : null}

      {state.status === 'ready' &&
      tourStep !== null &&
      tourVisible(tour, { blocked: infoOpen || cardOpen }) ? (
        <TourOverlay
          step={tourStep}
          index={tour.step}
          onNext={nextTourStep}
          onSkip={skipTour}
        />
      ) : null}
    </div>
  );
}
