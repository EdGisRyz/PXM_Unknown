/**
 * Destination label layout contract tests. Pure math, no browser:
 *   node --test src/world/labels.test.ts
 *
 * The owner's report after opening the app: "no hay nombre en los lugares, los
 * tengo que encontrar dando clicks al mapa". The label layer therefore has to
 * be permanently visible, screen-sized (never scaled with the world), fully
 * inside the viewport at zooms 1..3, and it must not pile up on a phone.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createCamera, centreOn, worldToScreen, type Camera, type Size } from './camera.ts';
import {
  CHIP_OFFSET,
  LABEL_GAP,
  LABEL_HEIGHT,
  LABEL_MARGIN,
  MARKER_RADIUS,
  NARROW_LABEL_LIMIT,
  estimateLabelWidth,
  labelAtPoint,
  labelRect,
  layoutLabels,
  markerRect,
  type LabelPlacement,
  type LabelRect,
  type LabelTarget,
} from './labels.ts';
import { buildCatalogue } from './catalog.ts';
import { centralDestination, destinationsFromAnchors } from './destinations.ts';
import { parseWorldManifest } from './worldPackage.ts';

// The real package: the labels are placed over the baked anchors, not over
// fixtures, so the numbers below are the ones a visitor sees.
const manifest = parseWorldManifest(
  JSON.parse(
    readFileSync(
      new URL('../../design/zicatela-world/.build/world/manifest.json', import.meta.url),
      'utf8',
    ),
  ),
);
const world: Size = { width: manifest.world.width, height: manifest.world.height };
const destinations = destinationsFromAnchors(manifest.anchors.points);
const targets: LabelTarget[] = destinations.map((destination) => ({
  id: destination.id,
  name: destination.name,
  point: destination.point,
}));

const insideViewport = (placement: LabelPlacement, viewport: Size): boolean => {
  const rect = labelRect(placement);
  return (
    rect.x >= LABEL_MARGIN - 1e-9 &&
    rect.y >= LABEL_MARGIN - 1e-9 &&
    rect.x + rect.width <= viewport.width - LABEL_MARGIN + 1e-9 &&
    rect.y + rect.height <= viewport.height - LABEL_MARGIN + 1e-9
  );
};

const overlaps = (a: LabelPlacement, b: LabelPlacement): boolean => {
  const ra = labelRect(a);
  const rb = labelRect(b);
  return (
    ra.x < rb.x + rb.width && rb.x < ra.x + ra.width && ra.y < rb.y + rb.height && rb.y < ra.y + ra.height
  );
};

test('at zoom 1 every destination shows a non-empty label inside the viewport', () => {
  // A viewport wide enough for the whole corridor: camera (0, 0) at 1:1.
  const viewport: Size = world;
  const camera: Camera = { x: 0, y: 0, zoom: 1 };
  const placements = layoutLabels({ camera, viewport, targets });

  assert.equal(placements.length, targets.length);
  const report: string[] = [];
  for (const placement of placements) {
    const target = targets.find((entry) => entry.id === placement.id);
    assert.ok(target, `objetivo ${placement.id} ausente`);

    // The marker is the camera projection of the manifest anchor, exactly.
    const marker = worldToScreen(camera, target.point);
    assert.deepEqual(placement.marker, marker, `${placement.id}: el marcador no es la proyección`);

    assert.ok(placement.visible, `${placement.id}: el marcador debe estar en el encuadre`);
    assert.ok(placement.showLabel, `${placement.id}: la etiqueta debe verse sin hacer clic`);
    assert.ok(placement.width > 0, `${placement.id}: ancho de etiqueta vacío`);
    assert.equal(placement.height, LABEL_HEIGHT, `${placement.id}: alto de etiqueta`);

    const rect = labelRect(placement);
    assert.ok(insideViewport(placement, viewport), `${placement.id}: etiqueta recortada ${JSON.stringify(rect)}`);
    report.push(
      `${placement.id} marker=(${marker.x.toFixed(1)}, ${marker.y.toFixed(1)}) ` +
        `chip=(${rect.x.toFixed(1)}, ${rect.y.toFixed(1)}, ${rect.width}x${rect.height}) side=${placement.side}`,
    );
  }

  // Labels never pile up over each other, not even the two anchors that really
  // are 48 world pixels apart (Piedra de la Iguana / Cactus Beach Club).
  for (const [index, a] of placements.entries()) {
    for (const b of placements.slice(index + 1)) {
      assert.ok(!overlaps(a, b), `${a.id} y ${b.id} se solapan`);
    }
  }

  console.log(`etiquetas a zoom 1 (mundo ${world.width}x${world.height}):\n  ${report.join('\n  ')}`);
});

test('labels stay screen-sized and inside the viewport at zooms 1, 2 and 3', () => {
  const viewport: Size = { width: 800, height: 600 };
  const sizes = new Map<string, { width: number; height: number }>();
  const report: string[] = [];

  for (const zoom of [1, 2, 3]) {
    for (const target of targets) {
      const camera = createCamera(world, viewport, target.point, zoom, 1);
      const [placement] = layoutLabels({ camera, viewport, targets: [target] });
      assert.ok(placement, `${target.id} a zoom ${zoom}: sin colocación`);
      assert.ok(placement.showLabel, `${target.id} a zoom ${zoom}: etiqueta oculta`);
      assert.ok(
        insideViewport(placement, viewport),
        `${target.id} a zoom ${zoom}: etiqueta fuera del encuadre ${JSON.stringify(labelRect(placement))}`,
      );

      const known = sizes.get(target.id);
      if (known) {
        assert.deepEqual(
          { width: placement.width, height: placement.height },
          known,
          `${target.id}: la etiqueta no puede escalar con el mundo`,
        );
      } else {
        sizes.set(target.id, { width: placement.width, height: placement.height });
      }
      report.push(`${target.id}@${zoom}x ${placement.width}x${placement.height} side=${placement.side}`);
    }
  }

  console.log(`tamaños de etiqueta (px CSS, constantes):\n  ${report.join('\n  ')}`);
});

test('a label near a viewport edge flips sides instead of being clipped', () => {
  const viewport: Size = { width: 600, height: 400 };
  const target = targets[0];
  assert.ok(target);

  const nearRight = layoutLabels({
    camera: { x: target.point.x - 590, y: target.point.y - 200, zoom: 1 },
    viewport,
    targets: [target],
  })[0];
  assert.ok(nearRight);
  assert.equal(nearRight.marker.x, 590);
  assert.equal(nearRight.side, 'left', 'pegada al borde derecho, la etiqueta va a la izquierda');
  assert.ok(insideViewport(nearRight, viewport));

  const nearLeft = layoutLabels({
    camera: { x: target.point.x - 6, y: target.point.y - 200, zoom: 1 },
    viewport,
    targets: [target],
  })[0];
  assert.ok(nearLeft);
  assert.equal(nearLeft.marker.x, 6);
  assert.equal(nearLeft.side, 'right', 'pegada al borde izquierdo, la etiqueta va a la derecha');
  assert.ok(insideViewport(nearLeft, viewport));
});

test('on a narrow screen only the nearest few keep a label, and they never pile up', () => {
  const viewport: Size = { width: 340, height: 640 };
  const narrowTargets: LabelTarget[] = [
    { id: 'a', name: 'Columpios Zicatela', point: { x: 20, y: 320 } },
    { id: 'b', name: 'Piedra de la Iguana', point: { x: 90, y: 320 } },
    { id: 'c', name: 'Cactus Beach Club', point: { x: 170, y: 320 } },
    { id: 'd', name: 'Arco de Piedra', point: { x: 260, y: 320 } },
  ];
  const placements = layoutLabels({
    camera: { x: 0, y: 0, zoom: 1 },
    viewport,
    targets: narrowTargets,
    selectedId: 'd',
  });

  const labelled = placements.filter((placement) => placement.showLabel);
  assert.ok(labelled.length > 0, 'la pantalla estrecha no puede quedarse sin nombres');
  assert.ok(
    labelled.length <= NARROW_LABEL_LIMIT,
    `una pantalla estrecha no admite ${labelled.length} etiquetas`,
  );
  assert.ok(
    labelled.some((placement) => placement.id === 'd'),
    'el destino seleccionado siempre conserva su etiqueta',
  );
  assert.ok(
    placements.length - labelled.length >= 1,
    'los destinos lejanos bajan a solo marcador',
  );

  for (const placement of placements) {
    assert.ok(placement.visible, `${placement.id}: el marcador debe seguir en el encuadre`);
    if (placement.showLabel) assert.ok(insideViewport(placement, viewport), `${placement.id}: etiqueta recortada`);
  }
  for (const [index, a] of labelled.entries()) {
    for (const b of labelled.slice(index + 1)) {
      assert.ok(!overlaps(a, b), `${a.id} y ${b.id} se apilan en pantalla estrecha`);
    }
  }
});

test('a marker outside the viewport hides its label and itself', () => {
  const viewport: Size = { width: 400, height: 300 };
  const target = targets[targets.length - 1];
  assert.ok(target);
  const [placement] = layoutLabels({
    camera: { x: 0, y: 0, zoom: 1 },
    viewport,
    targets: [target],
  });
  assert.ok(placement);
  assert.ok(placement.marker.x > viewport.width || placement.marker.y > viewport.height);
  assert.equal(placement.visible, false);
  assert.equal(placement.showLabel, false);
});

test('a point inside a visible chip resolves to its destination', () => {
  const viewport: Size = world;
  const placements = layoutLabels({ camera: { x: 0, y: 0, zoom: 1 }, viewport, targets });

  for (const placement of placements) {
    assert.equal(
      labelAtPoint(placements, placement.label),
      placement.id,
      `${placement.id}: el centro de su etiqueta debe seleccionarlo`,
    );
  }
  assert.equal(labelAtPoint(placements, { x: 0, y: 0 }), null);
});

test('the width estimate is positive, monotonic and independent of the camera', () => {
  const short = estimateLabelWidth('Arco');
  const long = estimateLabelWidth('Piedra de la Iguana');
  assert.ok(short >= 44);
  assert.ok(long > short);
  assert.equal(estimateLabelWidth('Arco'), short, 'la estimación es determinista');
});

// --------------------------------------------------------------- the catalogue

/**
 * The catalogue the app actually draws, not the fixture anchors: the owner's
 * nine inside-world destinations projected through the manifest georef.
 */
assert.ok(manifest.georef, 'el manifiesto debe publicar georef.pixel_from_latlon');
const catalogue = buildCatalogue(manifest.georef, world);
const catalogueTargets: LabelTarget[] = catalogue.destinations.map((destination) => ({
  id: destination.id,
  name: destination.name,
  point: destination.point,
}));
/** Widths before the DOM is measured, and a 15 % wider set to stand in for them. */
const estimatedWidths = new Map(
  catalogueTargets.map((target) => [target.id, estimateLabelWidth(target.name)]),
);
const measuredWidths = new Map(
  [...estimatedWidths].map(([id, width]) => [id, Math.round(width * 1.15)]),
);
const rectsIntersect = (a: LabelRect, b: LabelRect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * The owner's Defect 2: "Columpio de Zicatela"'s chip looked detached from its
 * diamond and "Letras de Zicatela" crowded the neighbouring marker. The labels
 * therefore have to obey three rules at every zoom: a chip never covers another
 * chip, a chip never covers any marker (its own included), and a chip sits at
 * one fixed gap from its own marker — never dragged away by a clamp.
 */
test('no chip covers another chip or any marker at zoom 1, 2 and 3', () => {
  // The map box the app really has at 1440x900 and at 412x924.
  const viewports: readonly Size[] = [
    { width: 1414, height: 733 },
    { width: 396, height: 640 },
  ];
  const problems: string[] = [];
  let layouts = 0;
  let chips = 0;
  const seenOnDesktop = new Set<string>();

  for (const viewport of viewports) {
    for (const widths of [estimatedWidths, measuredWidths]) {
      for (const zoom of [1, 2, 3]) {
        const centreDestination = centralDestination(catalogue.destinations);
        assert.ok(centreDestination);
        const cameras: Camera[] = [
          // The camera the app opens with, then every destination centred on it.
          createCamera(world, viewport, centreDestination.point, zoom, 1),
          ...catalogueTargets.map((target) =>
            centreOn({ x: 0, y: 0, zoom }, target.point, world, viewport),
          ),
        ];

        for (const camera of cameras) {
          layouts += 1;
          const placements = layoutLabels({ camera, viewport, targets: catalogueTargets, widths });
          const shown = placements.filter((placement) => placement.showLabel);
          chips += shown.length;
          if (viewport.width > 600 && zoom === 1) {
            for (const placement of shown) seenOnDesktop.add(placement.id);
          }

          const markers = placements
            .filter((placement) => placement.visible)
            .map((placement) => ({ id: placement.id, rect: markerRect(placement.marker) }));

          for (const placement of shown) {
            const rect = labelRect(placement);
            const where = `${placement.id}@zoom${zoom}/${viewport.width}x${viewport.height}`;

            if (!insideViewport(placement, viewport)) {
              problems.push(`${where}: recortada ${JSON.stringify(rect)}`);
            }
            for (const other of shown) {
              if (other.id === placement.id) continue;
              if (rectsIntersect(rect, labelRect(other))) {
                problems.push(`${where}: se solapa con la etiqueta ${other.id}`);
              }
            }
            for (const marker of markers) {
              if (rectsIntersect(rect, marker.rect)) {
                problems.push(`${where}: tapa el marcador ${marker.id}`);
              }
            }

            // The chip's near edge sits exactly one fixed gap from its marker
            // centre, on the axis of the side it was placed on: the gap is a
            // constant, never the leftover of a clamp.
            const gap =
              placement.side === 'right'
                ? rect.x - placement.marker.x
                : placement.side === 'left'
                  ? placement.marker.x - (rect.x + rect.width)
                  : placement.side === 'above'
                    ? placement.marker.y - (rect.y + rect.height)
                    : rect.y - placement.marker.y;
            assert.ok(
              Math.abs(gap - CHIP_OFFSET) < 1e-9,
              `${where}: hueco ${gap} en vez de ${CHIP_OFFSET}`,
            );
            assert.equal(CHIP_OFFSET, MARKER_RADIUS + LABEL_GAP, 'el hueco suma radio y separación');
          }
        }
      }
    }
  }

  assert.deepEqual(problems, [], 'ningún chip puede tapar a otro ni a un marcador');
  assert.ok(layouts >= 100, `se probaron ${layouts} encuadres`);
  assert.ok(chips > 100, `se colocaron ${chips} etiquetas`);
  assert.deepEqual(
    [...seenOnDesktop].sort(),
    catalogueTargets.map((target) => target.id).sort(),
    'a 1440 px de ancho todo el corredor conserva su nombre',
  );
});

/**
 * A chip may fall back to marker-only when no slot is free, but the destination
 * the visitor selected must never lose its name: the chip is what they clicked.
 */
test('the selected destination keeps its chip in every framing', () => {
  for (const viewport of [
    { width: 1414, height: 733 },
    { width: 396, height: 640 },
  ] as const) {
    for (const zoom of [1, 2, 3]) {
      for (const target of catalogueTargets) {
        const camera = centreOn({ x: 0, y: 0, zoom }, target.point, world, viewport);
        const placements = layoutLabels({
          camera,
          viewport,
          targets: catalogueTargets,
          selectedId: target.id,
          widths: measuredWidths,
        });
        const selected = placements.find((placement) => placement.id === target.id);
        assert.ok(selected, `${target.id} a zoom ${zoom}: sin colocación`);
        assert.equal(selected.showLabel, true, `${target.id} a zoom ${zoom}: perdió su nombre`);
      }
    }
  }
});
