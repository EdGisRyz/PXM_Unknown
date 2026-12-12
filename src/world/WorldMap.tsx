import { Fragment, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react';

import {
  MIN_ZOOM,
  centreOn,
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
import { createCameraStore } from './cameraStore.ts';
import {
  DRAWN_COAST_LENGTH_M,
  DRAWN_COAST_START_M,
  alongshoreFractionAtCamera,
  createAlongshoreAxis,
} from './alongshore.ts';
import { BeachRail } from './BeachRail.tsx';
import { buildCatalogue, railDestinations } from './catalog.ts';
import { DebugPanel } from './DebugPanel.tsx';
import {
  countPointers,
  createDebugProbe,
  describeTarget,
  readDebugFlag,
  type DebugSnapshot,
  type PointerKind,
  type TargetNode,
} from './diagnostics.ts';
import { asDragTarget, gestureOrigin, pressedMarkerId } from './gestures.ts';
import type { LightMode } from './lightMode.ts';
import {
  consumeMoved,
  createPanSession,
  panPointerCount,
  panPress,
  panRelease,
  panTravel,
  resetPanSession,
  type PanSession,
} from './panGesture.ts';
import { attachPointerListeners } from './pointerListeners.ts';
import { createRailPublisher } from './railSync.ts';
import { ChunkRenderer } from './renderer.ts';
import { destinationsFromAnchors, centralDestination } from './destinations.ts';
import {
  FRAME_MS,
  HERO_HEIGHT,
  HERO_WIDTH,
  SHEET_BREAKPOINT,
  TRAVEL_MS,
  bubbleText,
  heroDelayMs,
  heroWorldPoint,
  initialHero,
  isSheetViewport,
  markerClearShift,
  paintHero,
  placeHeroBubble,
  reduceHero,
  touchBandPadding,
  type HeroTimeline,
} from './hero.ts';
import { FaunaLayer, type FaunaLayerHandle } from './FaunaLayer.tsx';
import {
  LABEL_HEIGHT,
  labelAtPoint,
  labelRect,
  layoutLabels,
  type LabelPlacement,
  type LabelTarget,
} from './labels.ts';
import { PoiCard } from './PoiCard.tsx';
import type { TourStep } from './tour.ts';
import type { WorldPackage } from './types.ts';

/** Idle time after the last wheel event before the camera snaps to the grid. */
const SETTLE_MS = 140;
const KEY_PAN_STEP = 96;

const readDevicePixelRatio = (): number => {
  const ratio = typeof window === 'undefined' ? 1 : window.devicePixelRatio;
  return Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
};

const readReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const readSearch = (): string =>
  typeof window === 'undefined' || typeof window.location === 'undefined'
    ? ''
    : window.location.search;

export interface WorldMapProps {
  world: WorldPackage;
  /** Día · Atardecer · Noche: the grade over the world layer only. */
  lightMode: LightMode;
  /** A real map action happened: the first-visit tour learns by doing. */
  onTourAction?: (step: TourStep) => void;
  /** A destination card opened or closed: the tour pauses while it is up. */
  onCardOpenChange?: (open: boolean) => void;
}

export function WorldMap({ world, lightMode, onTourAction, onCardOpenChange }: WorldMapProps) {
  const { manifest, baseUrl } = world;

  const worldSize = useMemo<Size>(
    () => ({ width: manifest.world.width, height: manifest.world.height }),
    [manifest],
  );
  const catalogue = useMemo(() => {
    if (manifest.georef) return buildCatalogue(manifest.georef, worldSize);
    // Older packages without a georef keep the baked anchors and no bay links.
    return { destinations: destinationsFromAnchors(manifest.anchors.points), crossZone: [] };
  }, [manifest, worldSize]);
  const { destinations, crossZone } = catalogue;
  /**
   * The along-shore axis of the rail, built from the anchors themselves: their
   * recorded metres along the waterline plus the world pixel the georef
   * projected each one to. Nothing here hardcodes a pixel span, so the rail
   * keeps working when the destination list grows.
   *
   * The span is the drawn coast, not the beach: it starts at Bahía de los
   * Poetas (negative metres, the bay now drawn west of the old origin) and ends
   * at Punta Zicatela, so the bay stops land on their own world points instead
   * of collapsing onto 0.
   */
  const axis = useMemo(
    () =>
      createAlongshoreAxis(
        railDestinations(destinations).map((destination) => ({
          id: destination.id,
          sM: destination.sM ?? 0,
          point: destination.point,
        })),
        DRAWN_COAST_START_M,
        DRAWN_COAST_LENGTH_M,
      ),
    [destinations],
  );
  /** Every destination as a rail stop, with its Spanish name. */
  const railStops = useMemo(() => {
    const names = new Map(destinations.map((destination) => [destination.id, destination.name]));
    const stops = new Set(railDestinations(destinations).map((destination) => destination.id));
    return axis.stops
      .filter((stop) => stops.has(stop.id))
      .map((stop) => ({
        id: stop.id,
        name: names.get(stop.id) ?? stop.id,
        fraction: stop.fraction,
      }));
  }, [axis, destinations]);
  /** Vertical span of the drawn coast, for the zoom-out guard. */
  const coastBand = useMemo(() => {
    const ys = destinations.map((destination) => destination.shore.y);
    if (ys.length === 0) return { minY: 0, maxY: worldSize.height };
    return { minY: Math.min(...ys), maxY: Math.max(...ys) };
  }, [destinations, worldSize]);
  const targets = useMemo<LabelTarget[]>(
    () =>
      destinations.map((destination) => ({
        id: destination.id,
        name: destination.name,
        point: destination.point,
      })),
    [destinations],
  );
  /** Shoreline anchor per destination: where the explorer stands. */
  const heroAnchors = useMemo(
    () => new Map(destinations.map((destination) => [destination.id, destination.shore])),
    [destinations],
  );
  /** Spanish name per destination: the explorer's bubble says it while reading. */
  const heroNames = useMemo(
    () => new Map(destinations.map((destination) => [destination.id, destination.name])),
    [destinations],
  );
  const initialCenter = useMemo<Point>(() => {
    // Centre on the corridor's middle destination, not on the mean of the four
    // anchors: at zoom 1 a phone only shows ~390 world pixels, and the mean
    // falls on empty sand, so the map would open with no name in sight.
    const central = centralDestination(destinations);
    if (central) return central.point;
    return { x: worldSize.width / 2, y: worldSize.height / 2 };
  }, [destinations, worldSize]);
  /**
   * Where the explorer starts: the beach of the destination the camera opens
   * on, so it is on screen from the first frame. Anchoring it to
   * `destinations[0]` put it on a shore far west of the initial viewport: the
   * sprite was drawn, correctly sized and correctly placed, at a world point the
   * camera was not looking at, which read as "no character".
   */
  const startDestination = useMemo(
    () => centralDestination(destinations) ?? destinations[0] ?? null,
    [destinations],
  );
  const startPoint = startDestination?.shore ?? initialCenter;
  const startId = startDestination?.id ?? null;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<ChunkRenderer | null>(null);
  /**
   * The camera lives in one store that records *why* it was written, so nothing a
   * re-render does can rewind a drag. It is state only in the sense of being
   * created once: it is never a React state value, so a pointer move can write it
   * inside an animation frame without causing a render.
   */
  const [camera] = useState(() => createCameraStore({ x: 0, y: 0, zoom: MIN_ZOOM }));
  const viewportRef = useRef<Size>({ width: 0, height: 0 });
  const sessionRef = useRef<PanSession>(createPanSession());
  const frameRef = useRef<number | null>(null);
  const settleRef = useRef<number | null>(null);
  const initializedRef = useRef(false);
  /** The gesture had to fall back to `window` listeners at least once. */
  const captureFallbackRef = useRef(false);
  const markerRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const labelRefs = useRef<Map<string, HTMLSpanElement>>(new Map());
  const labelWidthsRef = useRef<Map<string, number>>(new Map());
  const placementsRef = useRef<LabelPlacement[]>([]);
  const heroLayerRef = useRef<HTMLDivElement | null>(null);
  const heroCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const heroBubbleRef = useRef<HTMLDivElement | null>(null);
  const faunaLayerRef = useRef<FaunaLayerHandle | null>(null);
  const travelProgressRef = useRef(1);
  /** Read by the diagnostic panel; the panel is inert when it is off. */
  const railFractionRef = useRef(0);

  const [hero, dispatchHero] = useReducer(reduceHero, startId, initialHero);
  const [reducedMotion, setReducedMotion] = useState<boolean>(readReducedMotion);
  /**
   * A phone (the breakpoint in `hero.ts` and `styles.css`) turns the card into a
   * bottom sheet *outside* this container: `.world-map` owns `touch-action:
   * none`, and an ancestor with that value stops a nested scroll box from
   * scrolling with a thumb. The sheet therefore lives beside the map, in the
   * stage, and its body scrolls on its own. Desktop never leaves this branch.
   */
  const [sheetLayout, setSheetLayout] = useState<boolean>(() =>
    typeof window === 'undefined' ? false : isSheetViewport(window.innerWidth),
  );
  /** Where the camera sits on the rail, 0..1. Published once per frame. */
  const [railFraction, setRailFractionState] = useState<number>(() =>
    axis.fractionAt(initialCenter),
  );
  /** `?depurar=1` only: the probe stores nothing and the panel renders nothing. */
  const [probe] = useState(() => createDebugProbe(readDebugFlag(readSearch())));

  /**
   * The rail readout is published by a coalescing publisher that only calls the
   * setter: it cannot write the camera, and it publishes at most once per frame.
   */
  const railPublisher = useMemo(
    () => createRailPublisher({ setFraction: setRailFractionState }),
    [],
  );

  // The drawing loop is imperative and must stay referentially stable: it runs
  // inside requestAnimationFrame and the chunk renderer is built once.
  const heroTimelineRef = useRef<HeroTimeline>(hero);
  /** Latest draw, so no effect has to depend on it and re-subscribe. */
  const drawRef = useRef<() => void>(() => {});

  /** Clicked destination: thinking already, card not open yet. */
  const selectedId = hero.reading ?? hero.choosing;
  const selectedIdRef = useRef<string | null>(selectedId);
  const card = destinations.find((destination) => destination.id === hero.reading) ?? null;
  /**
   * The explorer's voice for this render, from the same pure rule the placement
   * uses: `pensar` asks where, `leer` says the destination's name, and walking
   * or waiting says nothing because the motion says it.
   */
  const bubbleCopy = bubbleText(
    hero.state,
    hero.reading === null ? null : heroNames.get(hero.reading) ?? null,
  );

  const draw = useCallback(() => {
    const viewport = viewportRef.current;
    if (viewport.width <= 0 || viewport.height <= 0) return;
    const view = camera.read();
    rendererRef.current?.render(view, viewport);

    // The rail's cursor is the camera's position on the along-shore axis. It is
    // published through the coalescing publisher, so drawing several times in
    // one frame still repaints React once, and publishing cannot move the camera.
    const fraction = alongshoreFractionAtCamera(axis, view, viewport);
    railFractionRef.current = fraction;
    railPublisher.publish(fraction);

    // Measure each chip once: the type size and the copy never change, and the
    // chip is screen-sized, so its width does not depend on the camera.
    for (const destination of destinations) {
      if (labelWidthsRef.current.has(destination.id)) continue;
      const element = labelRefs.current.get(destination.id);
      const width = element?.getBoundingClientRect().width ?? 0;
      if (width > 0) labelWidthsRef.current.set(destination.id, width);
    }

    const placements = layoutLabels({
      camera: view,
      viewport,
      targets,
      selectedId: selectedIdRef.current,
      widths: labelWidthsRef.current,
    });
    placementsRef.current = placements;

    for (const placement of placements) {
      const marker = markerRefs.current.get(placement.id);
      if (marker) {
        marker.style.transform = `translate3d(${placement.marker.x}px, ${placement.marker.y}px, 0) translate(-50%, -50%)`;
        marker.style.visibility = placement.visible ? 'visible' : 'hidden';
      }
      const label = labelRefs.current.get(placement.id);
      if (label) {
        label.style.transform = `translate3d(${placement.label.x}px, ${placement.label.y}px, 0) translate(-50%, -50%)`;
        label.dataset.side = placement.side;
        label.style.visibility =
          placement.visible && placement.showLabel ? 'visible' : 'hidden';
      }
    }

    // The explorer is a world-anchored sprite: the camera projection of its
    // world point, scaled with the world like the tiles, under the labels.
    const heroPoint = heroWorldPoint(
      heroTimelineRef.current,
      (id) => heroAnchors.get(id) ?? null,
      startPoint,
      travelProgressRef.current,
    );
    const heroScreen = worldToScreen(view, heroPoint);
    const layer = heroLayerRef.current;
    if (layer) {
      // The sprite's feet sit on the anchor: bottom-centre of the 32x48 frame.
      layer.style.transform = `translate3d(${heroScreen.x}px, ${heroScreen.y}px, 0) translate(-50%, -100%)`;
      layer.style.width = `${HERO_WIDTH * view.zoom}px`;
      layer.style.height = `${HERO_HEIGHT * view.zoom}px`;
    }

    // The explorer's speech bubble: the same anchor, but screen-sized (it never
    // scales with the world) and clamped inside the viewport, pushed past the
    // selected destination's chip so the two can never touch.
    const bubbleElement = heroBubbleRef.current;
    if (bubbleElement) {
      const timeline = heroTimelineRef.current;
      const selected = placements.find((placement) => placement.id === selectedIdRef.current);
      const bubble = placeHeroBubble({
        state: timeline.state,
        destinationName: timeline.reading === null ? null : heroNames.get(timeline.reading) ?? null,
        hero: heroScreen,
        sprite: { width: HERO_WIDTH * view.zoom, height: HERO_HEIGHT * view.zoom },
        viewport,
        chip: selected?.showLabel ? labelRect(selected) : null,
      });
      bubbleElement.style.transform = `translate3d(${bubble.rect.x}px, ${bubble.rect.y}px, 0)`;
      bubbleElement.style.width = bubble.visible ? `${bubble.rect.width}px` : '';
      bubbleElement.style.setProperty('--pxm-bubble-tail', `${bubble.tailX - bubble.rect.x}px`);
      bubbleElement.dataset.side = bubble.side;
      bubbleElement.dataset.visible = bubble.visible ? 'true' : 'false';
    }

    // The animated beach fauna are world-anchored too: the same camera
    // projection, the same zoom, under the explorer and the labels.
    faunaLayerRef.current?.place(view, viewport);
  }, [axis, camera, destinations, heroAnchors, heroNames, railPublisher, startPoint, targets]);

  const scheduleDraw = useCallback(() => {
    if (frameRef.current !== null) return;
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = null;
      drawRef.current();
    });
  }, []);

  // Keep the stable scheduler pointed at the newest draw. This effect does not
  // write the camera: it only publishes the latest closure and asks for a frame.
  useEffect(() => {
    drawRef.current = draw;
    scheduleDraw();
  }, [draw, scheduleDraw]);

  const settleNow = useCallback(() => {
    const viewport = viewportRef.current;
    if (viewport.width <= 0 || viewport.height <= 0) return;
    camera.write(snapCamera(camera.read(), worldSize, viewport, readDevicePixelRatio()), 'settle');
    drawRef.current();
  }, [camera, worldSize]);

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

  // Renderer lifecycle: one layer of chunk <img>s for the whole map.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const renderer = new ChunkRenderer(container, { manifest, baseUrl });
    rendererRef.current = renderer;
    drawRef.current();
    return () => {
      renderer.destroy();
      if (rendererRef.current === renderer) rendererRef.current = null;
    };
  }, [manifest, baseUrl]);

  /**
   * Viewport measurement. This is the ONLY render-triggered path that writes the
   * camera, and it writes it with an explicit `init` or `resize` reason. It does
   * not depend on `draw`, so a re-render can no longer re-subscribe the observer
   * and re-snap the camera in the middle of a gesture.
   */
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
      const initialised = initializedRef.current;
      camera.write(
        initialised
          ? snapCamera(camera.read(), worldSize, viewport, dpr)
          : createCamera(worldSize, viewport, initialCenter, MIN_ZOOM, dpr),
        initialised ? 'resize' : 'init',
      );
      initializedRef.current = true;
      drawRef.current();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [camera, initialCenter, worldSize]);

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
      const previous = camera.read();
      const zoomed = zoomAt(previous, focal, previous.zoom * factor, worldSize, viewport);
      // El zoom se ancla a lo que se está mirando y nunca reencuadra solo:
      // alejar desde el interior no debe devolver la vista a la costa.
      camera.write(zoomed, 'gesture');
      scheduleDraw();
      scheduleSettle();
    };
    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => container.removeEventListener('wheel', handleWheel);
  }, [camera, coastBand, scheduleDraw, scheduleSettle, worldSize]);

  const selectDestination = useCallback((id: string) => {
    dispatchHero({ type: 'seleccionar', id });
  }, []);

  /**
   * A tap on a name or marker, not a rail stop: the tour's `descubrir` step is
   * about the names in the world, so only this path reports it.
   */
  const selectDestinationFromMap = useCallback(
    (id: string) => {
      onTourAction?.('descubrir');
      selectDestination(id);
    },
    [onTourAction, selectDestination],
  );

  const closeCard = useCallback(() => {
    dispatchHero({ type: 'cerrar' });
  }, []);

  /**
   * A name chip is 22 px tall. On a phone its vertical tap band is completed to
   * 44 px (`touchBandPadding`), so a thumb does not have to land on the text:
   * the exact chip still wins, and the nearest chip within half the difference
   * is the fallback. On a wide viewport the hit test is the chip itself.
   */
  const chipTouchPad = touchBandPadding(LABEL_HEIGHT);
  const chipAtPoint = useCallback(
    (point: Point): string | null => {
      const placements = placementsRef.current;
      const exact = labelAtPoint(placements, point);
      if (exact !== null || !sheetLayout) return exact;
      let best: string | null = null;
      let bestDistance = chipTouchPad;
      for (const placement of placements) {
        if (!placement.showLabel) continue;
        const rect = labelRect(placement);
        if (point.x < rect.x || point.x > rect.x + rect.width) continue;
        const distance =
          point.y < rect.y
            ? rect.y - point.y
            : Math.max(0, point.y - (rect.y + rect.height));
        if (distance <= bestDistance) {
          best = placement.id;
          bestDistance = distance;
        }
      }
      return best;
    },
    [chipTouchPad, sheetLayout],
  );

  /**
   * On a phone the card is a bottom sheet over the map, so the destination it
   * talks about must not end up hidden behind it. This is the one deliberate
   * pan: it runs once per opened card, only on a phone, only when the marker is
   * actually behind the sheet, and it moves the map by the smallest distance
   * that brings the marker `SHEET_MARKER_MARGIN` px above the sheet's top edge.
   * A visible marker leaves the map exactly where the visitor left it.
   *
   * The write carries the `rail` reason because selecting a destination from
   * the rail is the same kind of navigation pan: the map is moved to show the
   * place the visitor chose, never by a render.
   */
  const openCardId = card?.id ?? null;
  useEffect(() => {
    if (!sheetLayout || openCardId === null) return;
    const container = containerRef.current;
    const sheet = document.querySelector<HTMLElement>('.poi-card');
    const viewport = viewportRef.current;
    if (!container || !sheet || viewport.width <= 0 || viewport.height <= 0) return;
    const destination = destinations.find((item) => item.id === openCardId);
    if (!destination) return;
    const sheetHeight = sheet.getBoundingClientRect().height;
    // The sheet is pinned to the bottom of the *viewport* and runs over the
    // footer band the open card hides, so its top edge in map coordinates is not
    // `viewport.height - sheetHeight` any more: that was true while it stopped at
    // the stage's own bottom. The height is measured, never the top, because the
    // entrance animation translates the whole box during the first 200 ms while
    // its height is already final.
    const sheetTop =
      window.innerHeight - sheetHeight - (container.getBoundingClientRect().top + container.clientTop);
    const markerY = worldToScreen(camera.read(), destination.point).y;
    const shift = markerClearShift(markerY, sheetTop);
    if (shift <= 0) return;
    camera.write(
      snapCamera(
        panBy(camera.read(), { x: 0, y: -shift }, worldSize, viewport),
        worldSize,
        viewport,
        readDevicePixelRatio(),
      ),
      'rail',
    );
    drawRef.current();
  }, [camera, destinations, openCardId, sheetLayout, worldSize]);

  /**
   * The pan itself: native, non-passive listeners on the container.
   *
   * React's synthetic pointer handlers are gone from this path on purpose. There
   * is no browser here to reproduce the owner's dead drag in, so the gesture must
   * not depend on delegation, on `event.currentTarget`, or on pointer capture
   * succeeding: `pointerdown`, `pointermove`, `pointerup` and `pointercancel` are
   * attached directly, capture is attempted *after* the press is registered, a
   * failed capture continues on `window`, and `pointercancel` ends the gesture
   * exactly like `pointerup` so a touch browser that claims the pan cannot leave
   * a stale pointer behind.
   */
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const session = sessionRef.current;

    const touchActionOf = (target: unknown): string | null => {
      if (!probe.enabled) return null;
      if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return null;
      if (!(target instanceof Element)) return null;
      try {
        return window.getComputedStyle(target).touchAction || null;
      } catch {
        return null;
      }
    };

    const record = (kind: PointerKind, event: PointerEvent) => {
      if (!probe.enabled) return;
      probe.record(
        kind,
        describeTarget(event.target as TargetNode | null),
        Date.now(),
        touchActionOf(event.target),
      );
    };

    const listeners = attachPointerListeners({
      target: container,
      fallback: typeof window === 'undefined' ? null : window,
      onCaptureUnavailable: () => {
        captureFallbackRef.current = true;
      },
      handlers: {
        down: (event) => {
          record('down', event);
          if (event.pointerType === 'mouse' && event.button !== 0) return;
          const point = localPoint(event.clientX, event.clientY);
          if (!point) return;
          const node = asDragTarget(event.target);
          const accepted = panPress(session, {
            pointerId: event.pointerId,
            point,
            origin: gestureOrigin(node),
            markerId: pressedMarkerId(node),
          });
          if (!accepted) return;
          // Own the gesture before the browser can claim it as a scroll: without
          // this a touch drag is cancelled mid-stream and the map never moves.
          if (event.cancelable) event.preventDefault();
          // preventDefault also suppresses the focus a click would give the map;
          // arrow keys and +/- must keep working after a drag.
          container.focus({ preventScroll: true });
          if (settleRef.current !== null) {
            window.clearTimeout(settleRef.current);
            settleRef.current = null;
          }
          // Capture is a nicety, never a precondition: the press is already
          // registered, so a capture that throws still leaves a working drag.
          listeners.capture(event.pointerId);
        },
        move: (event) => {
          record('move', event);
          const point = localPoint(event.clientX, event.clientY);
          if (!point) return;
          const next = panTravel(
            session,
            { pointerId: event.pointerId, point },
            camera.read(),
            { world: worldSize, viewport: viewportRef.current, coastBand },
          );
          if (!next) return;
          // Keep the page from scrolling under the map while the finger drags.
          if (event.cancelable) event.preventDefault();
          camera.write(next, 'gesture');
          scheduleDraw();
        },
        end: (kind, event) => {
          record(kind, event);
          const press = panRelease(session, { pointerId: event.pointerId, kind });
          listeners.release(event.pointerId);
          if (!press.released) return;
          // One real drag satisfies the tour's first step. Reporting on release
          // keeps the drag frames free of React state, exactly like the camera.
          if (kind === 'up' && press.travelled) onTourAction?.('explorar');
          if (press.selected) {
            // A press on a marker without travel still selects it.
            selectDestinationFromMap(press.selected);
          } else if (kind === 'up' && !press.travelled) {
            // A tap on a name selects it too, even if the browser swallowed the
            // compatibility click after the pointer stream.
            const point = localPoint(event.clientX, event.clientY);
            const id = point ? chipAtPoint(point) : null;
            if (id) selectDestinationFromMap(id);
          }
          if (press.remaining === 0) {
            camera.write(
              snapCamera(camera.read(), worldSize, viewportRef.current, readDevicePixelRatio()),
              'settle',
            );
            scheduleDraw();
          }
        },
      },
    });

    return () => listeners.dispose();
  }, [
    camera,
    chipAtPoint,
    coastBand,
    localPoint,
    onTourAction,
    probe,
    scheduleDraw,
    selectDestinationFromMap,
    worldSize,
  ]);

  // The layout follows the viewport: a rotated tablet gains the full desktop
  // card again, and a resized window does not keep a phone sheet on desktop.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(`(max-width: ${SHEET_BREAKPOINT}px)`);
    const onChange = () => setSheetLayout(isSheetViewport(window.innerWidth));
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  // Reduced motion: the poses stay, the bobbing and the walk do not.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReducedMotion(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  // Keep the imperative draw loop in sync with React state.
  useEffect(() => {
    heroTimelineRef.current = hero;
    selectedIdRef.current = selectedId;
    scheduleDraw();
  }, [hero, selectedId, scheduleDraw]);

  useEffect(() => {
    labelWidthsRef.current.clear();
  }, [destinations]);

  // pensar -> abrir la ficha, and caminar -> llegar. One timer at a time, so a
  // click cannot stack delays.
  useEffect(() => {
    const delay = heroDelayMs(hero);
    if (delay === null) return;
    const timer = window.setTimeout(() => {
      dispatchHero({ type: hero.travel !== null ? 'llegar' : 'abrir-ficha' });
    }, delay);
    return () => window.clearTimeout(timer);
  }, [hero]);

  // Walk animation: a short fixed duration along the curve in hero.ts. With
  // reduced motion the character is placed at its destination and only the
  // pose changes.
  useEffect(() => {
    if (hero.travel === null) {
      travelProgressRef.current = 1;
      return;
    }
    travelProgressRef.current = reducedMotion ? 1 : 0;
    scheduleDraw();
    if (reducedMotion) return;
    const startedAt = window.performance.now();
    let raf = 0;
    const step = (now: number) => {
      travelProgressRef.current = Math.min(1, (now - startedAt) / TRAVEL_MS);
      drawRef.current();
      if (travelProgressRef.current < 1) raf = window.requestAnimationFrame(step);
    };
    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [hero.travel, reducedMotion, scheduleDraw]);

  // Sprite animation: one frame every 160 ms while walking, 380 ms otherwise.
  useEffect(() => {
    const canvas = heroCanvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    let spriteFrame = 0;
    paintHero(context, hero.state, spriteFrame, !reducedMotion);
    if (reducedMotion) return;
    const timer = window.setInterval(() => {
      spriteFrame += 1;
      paintHero(context, hero.state, spriteFrame, true);
    }, FRAME_MS[hero.state]);
    return () => window.clearInterval(timer);
  }, [hero.state, reducedMotion]);

  useEffect(
    () => () => {
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
        // The cancelled id must be forgotten too. Leaving it behind made the
        // ref permanently "a frame is already pending", so every later
        // `scheduleDraw` returned early and the map never repainted again.
        // React's StrictMode mount/unmount/remount in development hits this on
        // the very first frame, freezing the whole map after the initial paint;
        // it also stranded the explorer on its start point for ever.
        frameRef.current = null;
      }
      if (settleRef.current !== null) window.clearTimeout(settleRef.current);
      railPublisher.cancel();
      resetPanSession(sessionRef.current);
    },
    [railPublisher],
  );

  /** Rail drag: move the camera to a position on the along-shore axis. */
  const seekRail = useCallback(
    (fraction: number) => {
      const viewport = viewportRef.current;
      if (viewport.width <= 0 || viewport.height <= 0) return;
      onTourAction?.('recorrer');
      camera.write(
        centreOn(camera.read(), axis.pointAtFraction(fraction), worldSize, viewport),
        'rail',
      );
      drawRef.current();
    },
    [axis, camera, onTourAction, worldSize],
  );

  /** Rail stop: centre that destination on the pixel grid and select it. */
  const selectRailStop = useCallback(
    (id: string) => {
      const destination = destinations.find((item) => item.id === id);
      if (!destination) return;
      onTourAction?.('recorrer');
      const viewport = viewportRef.current;
      if (viewport.width > 0 && viewport.height > 0) {
        camera.write(
          snapCamera(
            centreOn(camera.read(), destination.point, worldSize, viewport),
            worldSize,
            viewport,
            readDevicePixelRatio(),
          ),
          'rail',
        );
        drawRef.current();
      }
      selectDestination(id);
    },
    [camera, destinations, onTourAction, selectDestination, worldSize],
  );

  // A tap on a chip selects its destination. It is the compatibility-click
  // fallback: the pointer stream already selects on release, so this only has to
  // stay out of the way of a real drag.
  const handleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (consumeMoved(sessionRef.current)) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('button, a, .poi-card, .beach-rail')) return;
    const point = localPoint(event.clientX, event.clientY);
    if (!point) return;
    const id = chipAtPoint(point);
    if (id) selectDestinationFromMap(id);
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const viewport = viewportRef.current;
    if (viewport.width <= 0 || viewport.height <= 0) return;
    const current = camera.read();
    const dpr = readDevicePixelRatio();
    const centre = { x: viewport.width / 2, y: viewport.height / 2 };
    let next: Camera;
    switch (event.key) {
      case '+':
      case '=':
        next = zoomByDeviceSteps(current, 1, dpr, centre, worldSize, viewport);
        break;
      case '-':
      case '_':
        next = zoomByDeviceSteps(current, -1, dpr, centre, worldSize, viewport);
        break;
      case 'ArrowLeft':
        next = snapCamera(panBy(current, { x: KEY_PAN_STEP, y: 0 }, worldSize, viewport), worldSize, viewport, dpr);
        break;
      case 'ArrowRight':
        next = snapCamera(panBy(current, { x: -KEY_PAN_STEP, y: 0 }, worldSize, viewport), worldSize, viewport, dpr);
        break;
      case 'ArrowUp':
        next = snapCamera(panBy(current, { x: 0, y: KEY_PAN_STEP }, worldSize, viewport), worldSize, viewport, dpr);
        break;
      case 'ArrowDown':
        next = snapCamera(panBy(current, { x: 0, y: -KEY_PAN_STEP }, worldSize, viewport), worldSize, viewport, dpr);
        break;
      case 'Escape':
        closeCard();
        return;
      default:
        return;
    }
    event.preventDefault();
    camera.write(next, 'keyboard');
    if (event.key.startsWith('Arrow')) onTourAction?.('explorar');
    drawRef.current();
  };

  // The tour pauses while a card is open: `App` owns the coach mark and this
  // effect is its only notification, so a card can never share the screen with
  // the bubble.
  useEffect(() => {
    onCardOpenChange?.(card !== null);
  }, [card, onCardOpenChange]);

  /** Live state for the diagnostic panel; it never writes anything. */
  const readSnapshot = useCallback((): DebugSnapshot => {
    const view = camera.read();
    return {
      counts: countPointers(probe.events(), Date.now()),
      dragMoved: sessionRef.current.moved,
      camera: view,
      viewport: viewportRef.current,
      pointers: panPointerCount(sessionRef.current),
      captureFallback: captureFallbackRef.current,
      targets: probe.targets(),
      lastWrite: camera.last()?.reason ?? null,
      railFraction: railFractionRef.current,
      touchAction: probe.touchAction(),
    };
  }, [camera, probe]);

  return (
    <Fragment>
      <div
        ref={containerRef}
        className="world-map"
        data-tour-target="map"
        data-light={lightMode}
        data-sheet={sheetLayout && card ? 'true' : undefined}
        role="region"
        aria-label="Mapa ilustrado de Zicatela con los destinos"
        tabIndex={0}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
      >
        {/* Light modes: multiply tint plus screen glow over the world layer only.
            They sit above the tiles and below the explorer, the labels, the rail
            and the card, which keep their own colours in every mode. */}
        {(['atardecer', 'noche'] as const).map((mode) => (
          <Fragment key={mode}>
            <div
              className={`world-grade world-grade--tint world-grade--${mode}`}
              data-active={lightMode === mode}
              aria-hidden="true"
            />
            <div
              className={`world-grade world-grade--glow world-grade--${mode}`}
              data-active={lightMode === mode}
              aria-hidden="true"
            />
          </Fragment>
        ))}

        {/* The animated fauna stand on the world, above the tiles, under the
            explorer and the labels. They never intercept a pointer. */}
        <FaunaLayer ref={faunaLayerRef} reducedMotion={reducedMotion} />

        {/* The explorer stands on the world, above the tiles and under the labels. */}
        <div className="world-hero" ref={heroLayerRef} aria-hidden="true">
          <canvas ref={heroCanvasRef} width={HERO_WIDTH} height={HERO_HEIGHT} />
        </div>

        {/* The explorer's voice: a cream bubble that says what it is doing, in
            place of the artboard's state panel. It is screen-sized (never scaled
            with the world), placed by the draw loop above the sprite or flipped
            under it at the top edge, and completely inert: `pointer-events:
            none` so it never blocks a drag, and `aria-hidden` because the card
            already gives the same information and must stay the one accessible
            source. */}
        <div
          className="hero-bubble"
          ref={heroBubbleRef}
          data-side="above"
          data-visible="false"
          aria-hidden="true"
        >
          {bubbleCopy}
        </div>

        {destinations.map((destination) => (
          <div
            className="poi"
            key={destination.id}
            data-selected={selectedId === destination.id}
            data-kind={destination.kind}
          >
            <button
              type="button"
              className="poi-marker"
              data-poi={destination.id}
              data-kind={destination.kind}
              ref={(element) => {
                if (element) markerRefs.current.set(destination.id, element);
                else markerRefs.current.delete(destination.id);
              }}
              aria-pressed={selectedId === destination.id}
              aria-label={`${destination.name}, ${destination.typeLabel}`}
              onClick={() => selectDestinationFromMap(destination.id)}
            >
              <span className="poi-dot" aria-hidden="true" />
            </button>

            {/* Permanently visible name; screen-sized and positioned by the camera.
                While its card is open the explorer's bubble already says the
                name, so the chip steps aside instead of printing it twice. */}
            <span
              className="poi-label"
              data-kind={destination.kind}
              data-suppressed={card && card.id === destination.id ? 'true' : undefined}
              ref={(element) => {
                if (element) labelRefs.current.set(destination.id, element);
                else labelRefs.current.delete(destination.id);
              }}
              aria-hidden="true"
            >
              {destination.name}
            </span>
          </div>
        ))}

        {/* Desktop: the anchored card inside the map, exactly as before. On a
            phone the card is rendered below as a bottom sheet, outside this
            container: `.world-map` is `touch-action: none`, and that value on
            an ancestor stops a nested scroll box from scrolling with a finger.
            The rail is parked while the sheet is open (`data-sheet`), because
            the sheet covers it. */}
        {card && !sheetLayout ? <PoiCard destination={card} onClose={closeCard} /> : null}

        <BeachRail
          lengthM={axis.lengthM}
          stops={railStops}
          fraction={railFraction}
          selectedId={selectedId}
          crossZone={crossZone}
          onSeek={seekRail}
          onSeekEnd={settleNow}
          onSelectStop={selectRailStop}
        />
      </div>

      {card && sheetLayout ? <PoiCard destination={card} onClose={closeCard} /> : null}

      <DebugPanel probe={probe} snapshot={readSnapshot} />
    </Fragment>
  );
}
