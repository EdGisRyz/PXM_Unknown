/**
 * Loader for the baked world package served from `public/world/` (kept in sync
 * from `design/zicatela-world/.build/world/` by `src/world/sync-map-package.mjs`).
 *
 * The manifest is fetched rather than imported so `dist/` keeps a single,
 * cacheable copy of the package and nothing under `design/` ends up bundled.
 */
import type {
  WorldPackage,
  WorldPackageAnchor,
  WorldPackageChunk,
  WorldPackageGeoref,
  WorldPackageLod,
  WorldPackageManifest,
} from './types.ts';

const EXPECTED_FORMAT = 'pxm-world-package/1';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const readNumber = (value: unknown, field: string): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`El manifiesto del mundo no es válido: "${field}" no es un número.`);
  }
  return value;
};

const readString = (value: unknown, field: string): string => {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`El manifiesto del mundo no es válido: "${field}" no es texto.`);
  }
  return value;
};

const readArray = (value: unknown, field: string): unknown[] => {
  if (!Array.isArray(value)) {
    throw new Error(`El manifiesto del mundo no es válido: "${field}" no es una lista.`);
  }
  return value;
};

function parseChunk(value: unknown, indexPath: string): WorldPackageChunk {
  if (!isRecord(value)) throw new Error(`Chunk inválido en ${indexPath}.`);
  const p8 = value.p8;
  return {
    cx: readNumber(value.cx, `${indexPath}.cx`),
    cy: readNumber(value.cy, `${indexPath}.cy`),
    x: readNumber(value.x, `${indexPath}.x`),
    y: readNumber(value.y, `${indexPath}.y`),
    w: readNumber(value.w, `${indexPath}.w`),
    h: readNumber(value.h, `${indexPath}.h`),
    path: readString(value.path, `${indexPath}.path`),
    bytes: readNumber(value.bytes, `${indexPath}.bytes`),
    sha256: typeof value.sha256 === 'string' ? value.sha256 : '',
    ...(isRecord(p8)
      ? {
          p8: {
            path: readString(p8.path, `${indexPath}.p8.path`),
            bytes: readNumber(p8.bytes, `${indexPath}.p8.bytes`),
            sha256: typeof p8.sha256 === 'string' ? p8.sha256 : '',
          },
        }
      : {}),
  };
}

function parseLod(value: unknown, indexPath: string): WorldPackageLod {
  if (!isRecord(value)) throw new Error(`LOD inválido en ${indexPath}.`);
  const grid = value.grid;
  if (!isRecord(grid)) throw new Error(`El LOD ${indexPath} no declara grid.`);
  return {
    name: readString(value.name, `${indexPath}.name`),
    scale: readNumber(value.scale, `${indexPath}.scale`),
    width: readNumber(value.width, `${indexPath}.width`),
    height: readNumber(value.height, `${indexPath}.height`),
    grid: {
      cols: readNumber(grid.cols, `${indexPath}.grid.cols`),
      rows: readNumber(grid.rows, `${indexPath}.grid.rows`),
      chunk_size: readNumber(grid.chunk_size, `${indexPath}.grid.chunk_size`),
      chunks: readNumber(grid.chunks, `${indexPath}.grid.chunks`),
    },
    chunks: readArray(value.chunks, `${indexPath}.chunks`).map((chunk, index) =>
      parseChunk(chunk, `${indexPath}.chunks[${index}]`),
    ),
  };
}

function parseAnchor(value: unknown, indexPath: string): WorldPackageAnchor {
  if (!isRecord(value)) throw new Error(`Ancla inválida en ${indexPath}.`);
  const shore = value.shore;
  return {
    id: readString(value.id, `${indexPath}.id`),
    name: readString(value.name, `${indexPath}.name`),
    lat: readNumber(value.lat, `${indexPath}.lat`),
    lon: readNumber(value.lon, `${indexPath}.lon`),
    s_m: readNumber(value.s_m, `${indexPath}.s_m`),
    d_m: readNumber(value.d_m, `${indexPath}.d_m`),
    x: readNumber(value.x, `${indexPath}.x`),
    y: readNumber(value.y, `${indexPath}.y`),
    ...(isRecord(shore)
      ? {
          shore: {
            x: readNumber(shore.x, `${indexPath}.shore.x`),
            y: readNumber(shore.y, `${indexPath}.shore.y`),
          },
        }
      : {}),
    ...(typeof value.note === 'string' ? { note: value.note } : {}),
  };
}

function parseGeoref(value: unknown): WorldPackageGeoref | undefined {
  if (!isRecord(value)) return undefined;
  const affine = value.pixel_from_latlon;
  if (!isRecord(affine)) return undefined;
  const nominal = value.nominal_pixel_size_m;
  const controls = Array.isArray(value.control_points) ? value.control_points : [];
  return {
    pixel_from_latlon: {
      a: readNumber(affine.a, 'georef.pixel_from_latlon.a'),
      b: readNumber(affine.b, 'georef.pixel_from_latlon.b'),
      c: readNumber(affine.c, 'georef.pixel_from_latlon.c'),
      d: readNumber(affine.d, 'georef.pixel_from_latlon.d'),
      e: readNumber(affine.e, 'georef.pixel_from_latlon.e'),
      f: readNumber(affine.f, 'georef.pixel_from_latlon.f'),
    },
    nominal_pixel_size_m: {
      x: isRecord(nominal) ? readNumber(nominal.x, 'georef.nominal_pixel_size_m.x') : 1,
      y: isRecord(nominal) ? readNumber(nominal.y, 'georef.nominal_pixel_size_m.y') : 1,
    },
    control_points: controls.flatMap((point, index) => {
      if (!isRecord(point)) return [];
      return [
        {
          name: typeof point.name === 'string' ? point.name : '',
          lat: readNumber(point.lat, `georef.control_points[${index}].lat`),
          lon: readNumber(point.lon, `georef.control_points[${index}].lon`),
          x: readNumber(point.x, `georef.control_points[${index}].x`),
          y: readNumber(point.y, `georef.control_points[${index}].y`),
        },
      ];
    }),
    validity: typeof value.validity === 'string' ? value.validity : '',
  };
}

/** Validate the package manifest and narrow it to the fields the app reads. */
export function parseWorldManifest(value: unknown): WorldPackageManifest {
  if (!isRecord(value)) throw new Error('El manifiesto del mundo no es un objeto JSON.');
  if (value.format !== EXPECTED_FORMAT) {
    throw new Error(`Formato de paquete no soportado: ${String(value.format)}.`);
  }
  const world = value.world;
  const anchors = value.anchors;
  if (!isRecord(world)) throw new Error('El manifiesto del mundo no declara "world".');
  if (!isRecord(anchors)) throw new Error('El manifiesto del mundo no declara "anchors".');
  const georef = parseGeoref(value.georef);

  return {
    format: EXPECTED_FORMAT,
    generator: typeof value.generator === 'string' ? value.generator : '',
    world: {
      width: readNumber(world.width, 'world.width'),
      height: readNumber(world.height, 'world.height'),
      chunk_size: readNumber(world.chunk_size, 'world.chunk_size'),
      tile_size: readNumber(world.tile_size, 'world.tile_size'),
      origin: typeof world.origin === 'string' ? world.origin : '',
    },
    lod: readArray(value.lod, 'lod').map((lod, index) => parseLod(lod, `lod[${index}]`)),
    anchors: {
      frame: typeof anchors.frame === 'string' ? anchors.frame : '',
      source: typeof anchors.source === 'string' ? anchors.source : '',
      points: readArray(anchors.points, 'anchors.points').map((point, index) =>
        parseAnchor(point, `anchors.points[${index}]`),
      ),
    },
    ...(georef ? { georef } : {}),
    notes: Array.isArray(value.notes) ? value.notes.filter((note): note is string => typeof note === 'string') : [],
  };
}

/** Base URL of the package directory for the current deployment base. */
export function worldPackageBaseUrl(): string {
  return `${import.meta.env.BASE_URL}world/`;
}

export async function loadWorldPackage(signal?: AbortSignal): Promise<WorldPackage> {
  const baseUrl = worldPackageBaseUrl();
  // `init` is only passed when a signal exists so older browsers keep working.
  const response = await fetch(`${baseUrl}manifest.json`, signal ? { signal } : undefined);
  if (!response.ok) {
    throw new Error(`No se pudo descargar el manifiesto del mapa (${response.status} ${response.statusText}).`);
  }
  return { manifest: parseWorldManifest(await response.json()), baseUrl };
}
