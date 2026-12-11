import { useEffect, useState } from 'react';

import { WorldMap } from './world/WorldMap.tsx';
import { loadWorldPackage } from './world/worldPackage.ts';
import type { WorldPackage } from './world/types.ts';

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; world: WorldPackage }
  | { status: 'error'; message: string };

export default function App() {
  const [state, setState] = useState<LoadState>({ status: 'loading' });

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

  return (
    <div className="app">
      <header className="app__header">
        <div className="app__brand">
          <h1 className="app__title">PXM Explorer</h1>
          <p className="app__tagline">Mapa ilustrado de la costa de Zicatela · Puerto Escondido, Oaxaca</p>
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

        {state.status === 'ready' ? <WorldMap world={state.world} /> : null}
      </main>

      <footer className="app__footer">
        <p className="app__hint">
          Arrastra para mover el mapa · rueda o pellizco para acercar · <kbd>+</kbd> / <kbd>−</kbd> con el teclado
        </p>
        <p className="app__disclaimer">
          Mapa ilustrado del corredor de Zicatela. Las ubicaciones de los destinos están por verificar.
        </p>
      </footer>
    </div>
  );
}
