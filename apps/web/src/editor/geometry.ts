import type { Rotation } from './model';

/** Size of a page on screen after the editor's rotation. */
export function rotatedSize([w, h]: [number, number], rotation: Rotation): [number, number] {
  return rotation === 90 || rotation === 270 ? [h, w] : [w, h];
}

/**
 * Convert a pointer position to page points. `rect` is the on-screen box of the
 * rotated page; `size` the page's own size; the page is drawn rotated around its centre.
 */
export function clientToPage(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
  size: [number, number],
  rotation: Rotation,
  scale: number,
): [number, number] {
  const dx = clientX - (rect.left + rect.width / 2);
  const dy = clientY - (rect.top + rect.height / 2);
  const t = (rotation * Math.PI) / 180;
  const x = dx * Math.cos(t) + dy * Math.sin(t);
  const y = -dx * Math.sin(t) + dy * Math.cos(t);
  return [x / scale + size[0] / 2, y / scale + size[1] / 2];
}

/** Rotate a screen-space movement (dx, dy) into page space. */
export function screenDeltaToPage(
  dx: number,
  dy: number,
  rotation: Rotation,
  scale: number,
): [number, number] {
  const t = (rotation * Math.PI) / 180;
  return [
    (dx * Math.cos(t) + dy * Math.sin(t)) / scale,
    (-dx * Math.sin(t) + dy * Math.cos(t)) / scale,
  ];
}

export function normRect(a: [number, number], b: [number, number]) {
  return {
    x: Math.min(a[0], b[0]),
    y: Math.min(a[1], b[1]),
    w: Math.abs(b[0] - a[0]),
    h: Math.abs(b[1] - a[1]),
  };
}

export const toHex = ([r, g, b]: [number, number, number]) =>
  '#' +
  [r, g, b]
    .map((c) =>
      Math.round(c * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');

export const fromHex = (hex: string): [number, number, number] => {
  const n = Number.parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
