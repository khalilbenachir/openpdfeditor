/** Pure layout maths for the page list: positions, visible range, zoom. Unit-tested. */

export const PAGE_GAP = 16;
export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 5;
export const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 5];

export type Zoom = { mode: 'fit-width' } | { mode: 'fit-page' } | { mode: 'custom'; value: number };

/** Top offset of every page plus the total height, at a given scale (CSS pixels per point). */
export function pageOffsets(sizes: [number, number][], scale: number, gap = PAGE_GAP) {
  const tops: number[] = [];
  let y = gap;
  for (const [, h] of sizes) {
    tops.push(y);
    y += h * scale + gap;
  }
  return { tops, total: y };
}

/** First and last page index that intersect [scrollTop, scrollTop + viewport], plus `overscan` pages each side. */
export function visibleRange(
  tops: number[],
  sizes: [number, number][],
  scale: number,
  scrollTop: number,
  viewport: number,
  overscan = 1,
): [number, number] {
  if (tops.length === 0) return [0, -1];
  // Last page whose top is above the viewport's top edge.
  let lo = 0;
  let hi = tops.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (tops[mid]! <= scrollTop) lo = mid;
    else hi = mid - 1;
  }
  let first = lo;
  if (tops[first]! + sizes[first]![1] * scale < scrollTop && first < tops.length - 1) first++;
  let last = first;
  while (last < tops.length - 1 && tops[last + 1]! < scrollTop + viewport) last++;
  return [Math.max(0, first - overscan), Math.min(tops.length - 1, last + overscan)];
}

/** The page that fills most of the viewport's upper half: the "current page" shown in the toolbar. */
export function currentPage(tops: number[], scrollTop: number, viewport: number): number {
  const probe = scrollTop + viewport / 3;
  let current = 0;
  for (let i = 0; i < tops.length; i++) {
    if (tops[i]! <= probe) current = i;
    else break;
  }
  return current;
}

/** Scale for a zoom setting, given the widest page and the viewport size. */
export function scaleFor(
  zoom: Zoom,
  sizes: [number, number][],
  viewportWidth: number,
  viewportHeight: number,
): number {
  if (zoom.mode === 'custom') return zoom.value;
  const widest = Math.max(...sizes.map(([w]) => w), 1);
  const fitWidth = (viewportWidth - 2 * PAGE_GAP) / widest;
  if (zoom.mode === 'fit-width') return clamp(fitWidth);
  const tallest = Math.max(...sizes.map(([, h]) => h), 1);
  return clamp(Math.min(fitWidth, (viewportHeight - 2 * PAGE_GAP) / tallest));
}

export function clamp(scale: number) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale));
}

export function zoomIn(scale: number): number {
  return ZOOM_STEPS.find((s) => s > scale + 0.001) ?? MAX_ZOOM;
}

export function zoomOut(scale: number): number {
  return [...ZOOM_STEPS].reverse().find((s) => s < scale - 0.001) ?? MIN_ZOOM;
}
