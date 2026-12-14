/**
 * Small readers for TrueType/OpenType files embedded in PDFs.
 */

function tables(data: Uint8Array): Map<string, { offset: number; length: number }> {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const out = new Map<string, { offset: number; length: number }>();
  if (data.length < 12) return out;
  const count = v.getUint16(4);
  for (let i = 0; i < count && 12 + i * 16 + 16 <= data.length; i++) {
    const at = 12 + i * 16;
    const tag = String.fromCharCode(...data.subarray(at, at + 4));
    out.set(tag, { offset: v.getUint32(at + 8), length: v.getUint32(at + 12) });
  }
  return out;
}

/** Unicode code point → glyph id, from the best Unicode cmap subtable. */
function readCmap(data: Uint8Array, at: number): Map<number, number> {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const map = new Map<number, number>();
  const n = v.getUint16(at + 2);
  let best: { offset: number; score: number } | null = null;
  for (let i = 0; i < n; i++) {
    const platform = v.getUint16(at + 4 + i * 8);
    const encoding = v.getUint16(at + 6 + i * 8);
    const offset = at + v.getUint32(at + 8 + i * 8);
    const score =
      platform === 3 && encoding === 10
        ? 4
        : platform === 0
          ? 3
          : platform === 3 && encoding === 1
            ? 2
            : 0;
    if (score && (!best || score > best.score)) best = { offset, score };
  }
  if (!best) return map;
  const o = best.offset;
  const format = v.getUint16(o);
  if (format === 4) {
    const segs = v.getUint16(o + 6) / 2;
    const ends = o + 14;
    const starts = ends + segs * 2 + 2;
    const deltas = starts + segs * 2;
    const ranges = deltas + segs * 2;
    for (let s = 0; s < segs; s++) {
      const end = v.getUint16(ends + s * 2);
      const start = v.getUint16(starts + s * 2);
      const delta = v.getInt16(deltas + s * 2);
      const rangeAt = ranges + s * 2;
      const range = v.getUint16(rangeAt);
      for (let c = start; c <= end && c !== 0xffff; c++) {
        let gid: number;
        if (range === 0) gid = (c + delta) & 0xffff;
        else {
          const g = rangeAt + range + (c - start) * 2;
          gid = g + 2 <= data.length ? v.getUint16(g) : 0;
          if (gid) gid = (gid + delta) & 0xffff;
        }
        if (gid) map.set(c, gid);
      }
    }
  } else if (format === 12) {
    const groups = v.getUint32(o + 12);
    for (let i = 0; i < groups; i++) {
      const g = o + 16 + i * 12;
      const start = v.getUint32(g);
      const end = Math.min(v.getUint32(g + 4), start + 0x10000);
      const gid = v.getUint32(g + 8);
      for (let c = start; c <= end; c++) map.set(c, gid + c - start);
    }
  } else if (format === 6) {
    const first = v.getUint16(o + 6);
    const count = v.getUint16(o + 8);
    for (let i = 0; i < count; i++) {
      const gid = v.getUint16(o + 10 + i * 2);
      if (gid) map.set(first + i, gid);
    }
  }
  return map;
}

/**
 * The code points a font can really draw: mapped by its cmap to a glyph that has an
 * outline. Subset fonts (Word, browsers) often map every letter but keep only the
 * outlines the document used. Null when the file can't be read.
 */
export function coverage(data: Uint8Array): Set<number> | null {
  try {
    const t = tables(data);
    const cmap = t.get('cmap');
    if (!cmap) return null;
    const map = readCmap(data, cmap.offset);
    const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const head = t.get('head');
    const loca = t.get('loca');
    const glyf = t.get('glyf');
    let empty = (_gid: number) => false;
    if (head && loca && glyf) {
      const long = v.getInt16(head.offset + 50) === 1;
      const at = (gid: number) =>
        long ? v.getUint32(loca.offset + gid * 4) : v.getUint16(loca.offset + gid * 2) * 2;
      const glyphs = loca.length / (long ? 4 : 2) - 1;
      empty = (gid) => gid >= glyphs || at(gid + 1) <= at(gid);
    }
    const out = new Set<number>();
    for (const [c, gid] of map) {
      // Spaces have no outline by nature.
      if (!empty(gid) || /\s/u.test(String.fromCodePoint(c))) out.add(c);
    }
    return out;
  } catch {
    return null;
  }
}

/** CSS unicode-range for a set of code points, e.g. "U+20-7E, U+E9". */
export function unicodeRange(points: Set<number>): string {
  const sorted = [...points].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length;) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j]! + 1) j++;
    const a = sorted[i]!.toString(16).toUpperCase();
    const b = sorted[j]!.toString(16).toUpperCase();
    parts.push(i === j ? `U+${a}` : `U+${a}-${b}`);
    i = j + 1;
  }
  return parts.join(', ');
}

/** CID → text from a ToUnicode CMap (bfchar and bfrange sections). */
export function parseToUnicode(cmap: string): Map<number, string> {
  const out = new Map<number, string>();
  const hex = (h: string) => parseInt(h, 16);
  const text = (h: string) => {
    let s = '';
    for (let i = 0; i + 4 <= h.length; i += 4) s += String.fromCharCode(hex(h.slice(i, i + 4)));
    return s;
  };
  for (const block of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const m of block[1]!.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g))
      out.set(hex(m[1]!), text(m[2]!));
  }
  for (const block of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    const body = block[1]!;
    for (const m of body.matchAll(
      /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<[0-9a-fA-F]+>|\[[^\]]*\])/g,
    )) {
      const lo = hex(m[1]!);
      const hi = Math.min(hex(m[2]!), lo + 0xffff);
      if (m[3]!.startsWith('[')) {
        const items = [...m[3]!.matchAll(/<([0-9a-fA-F]*)>/g)].map((x) => text(x[1]!));
        items.forEach((t, i) => lo + i <= hi && out.set(lo + i, t));
      } else {
        const base = m[3]!.slice(1, -1);
        const head = base.slice(0, -4);
        const last = hex(base.slice(-4));
        for (let c = lo; c <= hi; c++) out.set(c, text(head) + String.fromCharCode(last + c - lo));
      }
    }
  }
  return out;
}

/** A cmap table (Windows Unicode BMP, format 4) mapping code points to glyph ids. */
export function buildCmap(map: Map<number, number>): Uint8Array {
  const points = [...map.keys()].filter((c) => c < 0xffff).sort((a, b) => a - b);
  const segs = points.length + 1;
  const sub = 16 + segs * 8;
  const out = new Uint8Array(12 + sub);
  const v = new DataView(out.buffer);
  v.setUint16(2, 1); // one subtable
  v.setUint16(4, 3);
  v.setUint16(6, 1);
  v.setUint32(8, 12);
  const o = 12;
  v.setUint16(o, 4);
  v.setUint16(o + 2, sub);
  v.setUint16(o + 6, segs * 2);
  let p = 1;
  while (p * 2 <= segs) p *= 2;
  v.setUint16(o + 8, p * 2);
  v.setUint16(o + 10, Math.log2(p));
  v.setUint16(o + 12, segs * 2 - p * 2);
  const ends = o + 14;
  const starts = ends + segs * 2 + 2;
  const deltas = starts + segs * 2;
  points.forEach((c, i) => {
    v.setUint16(ends + i * 2, c);
    v.setUint16(starts + i * 2, c);
    v.setUint16(deltas + i * 2, (map.get(c)! - c) & 0xffff);
  });
  const last = points.length;
  v.setUint16(ends + last * 2, 0xffff);
  v.setUint16(starts + last * 2, 0xffff);
  v.setUint16(deltas + last * 2, 1);
  return out;
}

export function hasTable(data: Uint8Array, tag: string): boolean {
  return tables(data).has(tag);
}

/** A minimal 'post' table (version 3: no glyph names), which browsers require. */
export function minimalPost(): Uint8Array {
  const out = new Uint8Array(32);
  new DataView(out.buffer).setUint32(0, 0x00030000);
  return out;
}

/** The PostScript name of a font (name table, id 6), such as "Poppins-SemiBold". */
export function postscriptName(data: Uint8Array): string | null {
  try {
    const name = tables(data).get('name');
    if (!name) return null;
    const v = new DataView(data.buffer, data.byteOffset + name.offset, name.length);
    const count = v.getUint16(2);
    const strings = v.getUint16(4);
    for (let i = 0; i < count; i++) {
      const r = 6 + i * 12;
      if (v.getUint16(r + 6) !== 6) continue;
      const platform = v.getUint16(r);
      const len = v.getUint16(r + 8);
      const off = strings + v.getUint16(r + 10);
      let s = '';
      if (platform === 3 || platform === 0)
        for (let k = 0; k < len; k += 2) s += String.fromCharCode(v.getUint16(off + k));
      else for (let k = 0; k < len; k++) s += String.fromCharCode(v.getUint8(off + k));
      if (/^[\x21-\x7e]+$/.test(s)) return s;
    }
    return null;
  } catch {
    return null;
  }
}
