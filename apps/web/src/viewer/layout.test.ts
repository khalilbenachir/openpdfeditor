import { describe, expect, it } from 'vitest';
import { currentPage, pageOffsets, scaleFor, visibleRange, zoomIn, zoomOut } from './layout';

const a4: [number, number] = [595, 842];
const sizes = Array.from({ length: 500 }, () => a4);

describe('page layout', () => {
  it('stacks pages with gaps', () => {
    const { tops, total } = pageOffsets([a4, a4], 1, 10);
    expect(tops).toEqual([10, 862]);
    expect(total).toBe(1714);
  });

  it('finds the visible pages in a 500-page file', () => {
    const { tops } = pageOffsets(sizes, 1);
    expect(visibleRange(tops, sizes, 1, 0, 900, 0)).toEqual([0, 1]);
    const mid = tops[250]!;
    expect(visibleRange(tops, sizes, 1, mid + 10, 900, 1)).toEqual([249, 252]);
    expect(visibleRange(tops, sizes, 1, tops[499]! + 100, 900, 1)).toEqual([498, 499]);
  });

  it('reports the current page', () => {
    const { tops } = pageOffsets(sizes, 1);
    expect(currentPage(tops, 0, 900)).toBe(0);
    expect(currentPage(tops, tops[10]!, 900)).toBe(10);
  });

  it('computes fit-width and fit-page scales', () => {
    expect(scaleFor({ mode: 'fit-width' }, [a4], 627, 500)).toBeCloseTo(1, 2);
    expect(scaleFor({ mode: 'fit-page' }, [a4], 627, 453)).toBeCloseTo(0.5, 2);
    expect(scaleFor({ mode: 'custom', value: 2 }, [a4], 100, 100)).toBe(2);
  });

  it('steps zoom in and out', () => {
    expect(zoomIn(1)).toBe(1.25);
    expect(zoomIn(1.1)).toBe(1.25);
    expect(zoomOut(1)).toBe(0.75);
    expect(zoomIn(5)).toBe(5);
    expect(zoomOut(0.25)).toBe(0.25);
  });
});
