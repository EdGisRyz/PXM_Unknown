import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';

import { WorldMap } from './world/WorldMap.tsx';
import { buildStampLabel } from './buildStamp.ts';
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

  // Arrows walk the segmented group, Home/End jump to its ends; every button
  // stays a plain button with aria-pressed, so Enter/Space keep working.
  const handleLightKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const next = lightModeForKey(event.key, lightMode);
    if (!next) return;
    event.preventDefault();
    chooseLightMode(next);
    lightButtons.current.get(next)?.focus();
  };

  return (
    <div className="app">
      <header className="app__header">
        <div className="app__brand">
          <h1 className="app__title">PXM Explorer</h1>
          <p className="app__tagline">Mapa ilustrado de la costa de Zicatela · Puerto Escondido, Oaxaca</p>
        </div>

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
          <WorldMap world={state.world} lightMode={lightMode} />
        ) : null}
      </main>

      <footer className="app__footer">
        <p className="app__hint">
          Arrastra para mover el mapa · rueda o pellizco para acercar · riel inferior o <kbd>+</kbd> / <kbd>−</kbd> para recorrer la costa · toca un nombre para abrir su ficha · arriba a la derecha, Día · Atardecer · Noche
        </p>
        <p className="app__disclaimer">
          Mapa ilustrado del corredor de Zicatela. Las posiciones son la proyección de coordenadas
          levantadas; el georreferenciado del corredor tiene un margen de decenas de metros.
        </p>
        <p
          className="app__build"
          title="Identificador de la compilación en pantalla; cambia con cada compilación o reinicio del servidor de desarrollo"
        >
          {buildStampLabel()}
        </p>
      </footer>
    </div>
  );
}
