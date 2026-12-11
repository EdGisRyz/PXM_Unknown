import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';

import {
  MIN_ZOOM,
  createCamera,
  panBy,
  snapCamera,
  worldToScreen,
  zoomAt,
  zoomByDeviceSteps,
  type Camera,
  type Point,
  type Size,
} from './camera.ts';
import { ChunkRenderer } from './renderer.ts';
import { destinationsFromAnchors } from './destinations.ts';
import { PoiCard } from './PoiCard.tsx';
import type { WorldPackage } from './types.ts';

/** Idle time after the last wheel event before the camera snaps to the grid. */
const SETTLE_MS = 140;
const KEY_PAN_STEP = 96;
const LABEL_SAFE_MARGIN = 96;

interface PinchState {
  distance: number;
  midpoint: Point;
}

const readDevicePixelRatio = (): number => {
  const ratio = typeof window === 'undefined' ? 1 : window.devicePixelRatio;
  return Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
};

export interface WorldMapProps {
  world: WorldPackage;
}

export function WorldMap({ world }: WorldMapProps) {
  const { manifest, baseUrl } = world;

  const worldSize = useMemo<Size>(
    () => ({ width: manifest.world.width, height: manifest.world.height }),
    [manifest],
  );
  const destinations = useMemo(
    () => destinationsFromAnchors(manifest.anchors.points),
    [manifest],
  );
  const initialCenter = useMemo<Point>(() => {
    if (destinations.length === 0) return { x: worldSize.width / 2, y: worldSize.height / 2 };
    let x = 0;
    let y = 0;
    for (const destination of destinations) {
      x += destination.point.x;
      y += destination.point.y;
    }
    return { x: x / destinations.length, y: y / destinations.length };
  }, [destinations, worldSize]);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<ChunkRenderer | null>(null);
  const cameraRef = useRef<Camera>({ x: 0, y: 0, zoom: MIN_ZOOM });
  const viewportRef = useRef<Size>({ width: 0, height: 0 });
  const pointersRef = useRef<Map<number, Point>>(new Map());
  const pinchRef = useRef<PinchState | null>(null);
  const frameRef = useRef<number | null>(null);
  const settleRef = useRef<number | null>(null);
  const initializedRef = useRef(false);
  const poiRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const selected = destinations.find((destination) => destination.id === selectedId) ?? null;

  const draw = useCallback(() => {
    const viewport = viewportRef.current;
    if (viewport.width <= 0 || viewport.height <= 0) return;
    const camera = cameraRef.current;
    rendererRef.current?.render(camera, viewport);

    for (const destination of destinations) {
      const element = poiRefs.current.get(destination.id);
      if (!element) continue;
      const point = worldToScreen(camera, destination.point);
      element.style.transform = `translate3d(${point.x}px, ${point.y}px, 0) translate(-50%, -50%)`;
      const offscreen =
        point.x < -LABEL_SAFE_MARGIN ||
        point.y < -LABEL_SAFE_MARGIN ||
        point.x > viewport.width + LABEL_SAFE_MARGIN ||
        point.y > viewport.height + LABEL_SAFE_MARGIN;
      element.style.visibility = offscreen ? 'hidden' : 'visible';
    }
  }, [destinations]);

  const scheduleDraw = useCallback(() => {
    if (frameRef.current !== null) return;
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = null;
      draw();
    });
  }, [draw]);

  const settleNow = useCallback(() => {
    const viewport = viewportRef.current;
    if (viewport.width <= 0 || viewport.height <= 0) return;
    cameraRef.current = snapCamera(cameraRef.current, worldSize, viewport, readDevicePixelRatio());
    draw();
  }, [draw, worldSize]);

  const scheduleSettle = useCallback(() => {
    if (settleRef.current !== null) window.clearTimeout(settleRef.current);
    settleRef.current = window.setTimeout(() => {
      settleRef.current = null;
      settleNow();
    }, SETTLE_MS);
  }, [settleNow]);

  // Pointer position in the map's padding box, which is the origin that
  // absolutely positioned chunks and POIs are laid out from (the container has
  // a 1 px border, so the border-box origin would be off by that border).
  const localPoint = useCallback((clientX: number, clientY: number): Point | null => {
    const container = containerRef.current;
    if (!container) return null;
    const rect = container.getBoundingClientRect();
    return {
      x: clientX - rect.left - container.clientLeft,
      y: clientY - rect.top - container.clientTop,
    };
  }, []);

  const readPinch = useCallback((): PinchState | null => {
    const points = [...pointersRef.current.values()];
    const first = points[0];
    const second = points[1];
    if (!first || !second) return null;
    return {
      distance: Math.max(1, Math.hypot(first.x - second.x, first.y - second.y)),
      midpoint: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
    };
  }, []);

  // Renderer lifecycle: one layer of chunk <img>s for the whole map.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const renderer = new ChunkRenderer(container, { manifest, baseUrl });
    rendererRef.current = renderer;
    draw();
    return () => {
      renderer.destroy();
      if (rendererRef.current === renderer) rendererRef.current = null;
    };
  }, [manifest, baseUrl, draw]);

  // Viewport measurement: first size centres the world on the destinations and
  // later sizes only re-clamp, so a resize never loses the user's position.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      const width = entry ? entry.contentRect.width : container.clientWidth;
      const height = entry ? entry.contentRect.height : container.clientHeight;
      const viewport: Size = {
        width: Math.max(1, Math.round(width)),
        height: Math.max(1, Math.round(height)),
      };
      viewportRef.current = viewport;
      const dpr = readDevicePixelRatio();
      cameraRef.current = initializedRef.current
        ? snapCamera(cameraRef.current, worldSize, viewport, dpr)
        : createCamera(worldSize, viewport, initialCenter, MIN_ZOOM, dpr);
      initializedRef.current = true;
      draw();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [draw, initialCenter, worldSize]);

  // Wheel and trackpad pinch. A non-passive listener is required to keep the
  // page from scrolling while the pointer is over the map.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const handleWheel = (event: WheelEvent) => {
      const viewport = viewportRef.current;
      if (viewport.width <= 0 || viewport.height <= 0) return;
      event.preventDefault();
      const rect = container.getBoundingClientRect();
      const focal = {
        x: event.clientX - rect.left - container.clientLeft,
        y: event.clientY - rect.top - container.clientTop,
      };
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.height : 1;
      // ctrl+wheel is how browsers deliver a trackpad pinch.
      const factor = Math.exp(-event.deltaY * unit * (event.ctrlKey ? 0.012 : 0.0015));
      cameraRef.current = zoomAt(
        cameraRef.current,
        focal,
        cameraRef.current.zoom * factor,
        worldSize,
        viewport,
      );
      scheduleDraw();
      scheduleSettle();
    };
    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => container.removeEventListener('wheel', handleWheel);
  }, [scheduleDraw, scheduleSettle, worldSize]);

  useEffect(
    () => () => {
      if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current);
      if (settleRef.current !== null) window.clearTimeout(settleRef.current);
      pointersRef.current.clear();
    },
    [],
  );

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('button, a, .poi-card')) return;
    const point = localPoint(event.clientX, event.clientY);
    if (!point) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointersRef.current.set(event.pointerId, point);
    pinchRef.current = readPinch();
    if (settleRef.current !== null) {
      window.clearTimeout(settleRef.current);
      settleRef.current = null;
    }
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const previous = pointersRef.current.get(event.pointerId);
    if (!previous) return;
    const point = localPoint(event.clientX, event.clientY);
    if (!point) return;
    pointersRef.current.set(event.pointerId, point);
    const viewport = viewportRef.current;

    if (pointersRef.current.size === 1) {
      cameraRef.current = panBy(
        cameraRef.current,
        { x: point.x - previous.x, y: point.y - previous.y },
        worldSize,
        viewport,
      );
      scheduleDraw();
      return;
    }

    const before = pinchRef.current;
    const after = readPinch();
    pinchRef.current = after;
    if (!before || !after) return;

    // Pinch anchored on the gesture midpoint, then translated with it so the
    // two fingers drag and scale the world in the same motion.
    const scaled = zoomAt(
      cameraRef.current,
      before.midpoint,
      cameraRef.current.zoom * (after.distance / before.distance),
      worldSize,
      viewport,
    );
    cameraRef.current = panBy(
      scaled,
      { x: after.midpoint.x - before.midpoint.x, y: after.midpoint.y - before.midpoint.y },
      worldSize,
      viewport,
    );
    scheduleDraw();
  };

  const handlePointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.delete(event.pointerId)) return;
    pinchRef.current = readPinch();
    if (pointersRef.current.size === 0) {
      cameraRef.current = snapCamera(cameraRef.current, worldSize, viewportRef.current, readDevicePixelRatio());
      scheduleDraw();
    }
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const viewport = viewportRef.current;
    if (viewport.width <= 0 || viewport.height <= 0) return;
    const camera = cameraRef.current;
    const dpr = readDevicePixelRatio();
    const centre = { x: viewport.width / 2, y: viewport.height / 2 };
    let next: Camera;
    switch (event.key) {
      case '+':
      case '=':
        next = zoomByDeviceSteps(camera, 1, dpr, centre, worldSize, viewport);
        break;
      case '-':
      case '_':
        next = zoomByDeviceSteps(camera, -1, dpr, centre, worldSize, viewport);
        break;
      case 'ArrowLeft':
        next = snapCamera(panBy(camera, { x: KEY_PAN_STEP, y: 0 }, worldSize, viewport), worldSize, viewport, dpr);
        break;
      case 'ArrowRight':
        next = snapCamera(panBy(camera, { x: -KEY_PAN_STEP, y: 0 }, worldSize, viewport), worldSize, viewport, dpr);
        break;
      case 'ArrowUp':
        next = snapCamera(panBy(camera, { x: 0, y: KEY_PAN_STEP }, worldSize, viewport), worldSize, viewport, dpr);
        break;
      case 'ArrowDown':
        next = snapCamera(panBy(camera, { x: 0, y: -KEY_PAN_STEP }, worldSize, viewport), worldSize, viewport, dpr);
        break;
      case 'Escape':
        setSelectedId(null);
        return;
      default:
        return;
    }
    event.preventDefault();
    cameraRef.current = next;
    draw();
  };

  return (
    <div
      ref={containerRef}
      className="world-map"
      role="region"
      aria-label="Mapa ilustrado de Zicatela con los destinos"
      tabIndex={0}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onKeyDown={handleKeyDown}
    >
      {destinations.map((destination) => (
        <button
          key={destination.id}
          type="button"
          className="poi"
          data-poi={destination.id}
          ref={(element) => {
            if (element) poiRefs.current.set(destination.id, element);
            else poiRefs.current.delete(destination.id);
          }}
          aria-pressed={selectedId === destination.id}
          aria-label={`${destination.name}, ${destination.categoryLabel}`}
          onClick={() => setSelectedId(destination.id)}
        >
          <span className="poi__dot" aria-hidden="true" />
          <span className="poi__label">{destination.name}</span>
        </button>
      ))}

      {selected ? <PoiCard destination={selected} onClose={() => setSelectedId(null)} /> : null}
    </div>
  );
}
