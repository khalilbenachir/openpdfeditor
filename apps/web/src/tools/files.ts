/** Files picked on a tool page, and what the page gives back. */
import { zipSync } from 'fflate';

export type ToolFile = {
  id: string;
  name: string;
  bytes: Uint8Array;
  kind: 'pdf' | 'image' | 'word';
  /** Too large for the device: the tool runs on the server. */
  server?: boolean;
  /** PDFs: page count and page sizes, once the file is open. */
  pages?: number;
  sizes?: [number, number][];
  /** PDFs: has a password or permissions set. */
  encrypted?: boolean;
  /** PDFs: needs a password to open (none given yet, or the one given is wrong). */
  locked?: boolean;
  wrongPassword?: boolean;
  password?: string;
  /** Images: object URL for the preview. */
  url?: string;
};

export type Output = { name: string; bytes: Uint8Array; mime: string };

let counter = 0;
export const newId = () => `f${Date.now().toString(36)}${(counter++).toString(36)}`;

/** File name without its extension. */
export const baseName = (name: string) => name.replace(/\.[^./\\]+$/, '') || 'file';

export const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
export const isWord = (f: File) => /\.(docx|doc|odt|rtf)$/i.test(f.name);
export const isImage = (f: File) =>
  f.type.startsWith('image/') || /\.(jpe?g|png|gif|bmp|webp|tiff?|avif)$/i.test(f.name);

/**
 * Pictures go into the PDF as they are when MuPDF can read them (JPG, PNG, GIF,
 * BMP, TIFF); anything else the browser can show (WebP, AVIF) becomes PNG first.
 */
export async function toPdfImage(file: File): Promise<Uint8Array> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (
    /^image\/(jpeg|png|gif|bmp|tiff)$/.test(file.type) ||
    /\.(jpe?g|png|gif|bmp|tiff?)$/i.test(file.name)
  )
    return bytes;
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  const blob = await new Promise<Blob>((r, reject) =>
    canvas.toBlob((b) => (b ? r(b) : reject(new Error('cannot be read'))), 'image/png'),
  );
  return new Uint8Array(await blob.arrayBuffer());
}

/** Several outputs go in one ZIP (stored, not compressed: PDFs and JPGs are packed already). */
export function bundle(outputs: Output[], zipName: string): Output {
  if (outputs.length === 1) return outputs[0]!;
  const used = new Set<string>();
  const entries: Record<string, [Uint8Array, { level: 0 }]> = {};
  for (const o of outputs) {
    let name = o.name;
    for (let i = 2; used.has(name); i++) name = o.name.replace(/(\.[^.]+)?$/, `-${i}$1`);
    used.add(name);
    entries[name] = [o.bytes, { level: 0 }];
  }
  return { name: zipName, bytes: zipSync(entries), mime: 'application/zip' };
}

export function saveFile(out: Output) {
  const url = URL.createObjectURL(
    new Blob([out.bytes as Uint8Array<ArrayBuffer>], { type: out.mime }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = out.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Bytes as "1.2 MB", in the page's language. */
export function formatBytes(n: number, locale: string): string {
  const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte'] as const;
  let i = 0;
  let v = n;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: units[i],
    unitDisplay: 'short',
    maximumFractionDigits: i === 0 ? 0 : 1,
  }).format(v);
}
