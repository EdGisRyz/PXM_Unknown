/**
 * The build stamp: a short identifier of the bundle that is actually running.
 *
 * The owner reported a drag that "does not work" while looking at a tab that
 * still ran an old bundle (a restart of the dev server cannot reach a page that
 * was already open). A visible stamp makes that impossible to misdiagnose: it
 * changes with every build and every dev-server start, so a screenshot always
 * says which code produced it.
 *
 * `vite.config.ts` injects the value through `define`
 * (`__PXM_BUILD_STAMP__`), so the string is a build-time constant, not a clock
 * read: it never changes while the page runs, and it is identical in two
 * screenshots of the same bundle.
 */
declare const __PXM_BUILD_STAMP__: string | undefined;

const INJECTED = typeof __PXM_BUILD_STAMP__ === 'string' ? __PXM_BUILD_STAMP__ : '';

/** Shown when nothing was injected (for example a bare Node import). */
export const UNSTAMPED = 'sin compilar';

/** The build timestamp, `AAAA-MM-DD HH:MM:SS`. */
export const BUILD_STAMP = INJECTED.length > 0 ? INJECTED : UNSTAMPED;

/** Compact label for the footer: `compilación 2026-06-10 22:13:45`. */
export function buildStampLabel(stamp: string = BUILD_STAMP): string {
  return `compilación ${stamp}`;
}
