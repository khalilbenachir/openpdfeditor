import { describe, expect, it } from 'vitest';
import { clientToPage, fromHex, rotatedSize, screenDeltaToPage, toHex } from './geometry';

const rect = (w: number, h: number) => ({ left: 0, top: 0, width: w, height: h });

describe('geometry', () => {
  it('maps clicks on an unrotated page', () => {
    expect(clientToPage(50, 20, rect(200, 100), [100, 50], 0, 2)).toEqual([25, 10]);
  });

  it('maps clicks on a page rotated 90 degrees', () => {
    // Page 100×50 rotated 90° clockwise shows as 50×100. Its top-left corner is now at the top-right.
    const [x, y] = clientToPage(50, 0, rect(50, 100), [100, 50], 90, 1);
    expect(x).toBeCloseTo(0);
    expect(y).toBeCloseTo(0);
  });

  it('rotates drag movement into page space', () => {
    const [x, y] = screenDeltaToPage(0, 10, 90, 1);
    expect(x).toBeCloseTo(10);
    expect(y).toBeCloseTo(0);
    expect(rotatedSize([100, 50], 270)).toEqual([50, 100]);
  });

  it('converts colours', () => {
    expect(toHex([1, 0.5, 0])).toBe('#ff8000');
    expect(fromHex('#1d5bff').map((c) => Math.round(c * 255))).toEqual([29, 91, 255]);
  });
});
