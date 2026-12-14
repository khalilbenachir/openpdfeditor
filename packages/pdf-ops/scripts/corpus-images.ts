/**
 * Generate gen-images-handmade.pdf: images drawn the ways HTML printers never do,
 * written by hand with MuPDF: an inline image, an image cut by a clipping path, a
 * mirrored image, a rotated image, the same image drawn twice, text over an image.
 * Run from packages/pdf-ops:  node scripts/corpus-images.ts
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as mupdf from 'mupdf';

const out = fileURLToPath(
  new URL('../../../corpus/public/gen-images-handmade.pdf', import.meta.url),
);

/** Diagonal stripes, so a turned or mirrored image is easy to see. */
function stripes(w: number, h: number, a: number[], b: number[]): mupdf.Image {
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, w, h], false);
  const px = pix.getPixels();
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = Math.floor((x + 2 * y) / 8) % 2 ? a : b;
      px.set(c, (y * w + x) * 3);
    }
  return new mupdf.Image(pix);
}

const doc = new mupdf.PDFDocument();
const font = doc.addSimpleFont(new mupdf.Font('Helvetica'));
const res = doc.addObject({
  Font: { F1: font },
  XObject: {
    Blue: doc.addImage(stripes(64, 48, [29, 53, 87], [168, 218, 220])),
    Red: doc.addImage(stripes(48, 48, [230, 57, 70], [241, 250, 238])),
  },
});
const content = [
  'BT /F1 20 Tf 60 780 Td (Images drawn by hand) Tj ET',
  // Plain, then the same image again smaller.
  'q 160 0 0 120 60 620 cm /Blue Do Q',
  'q 80 0 0 60 240 680 cm /Blue Do Q',
  // Text over an image.
  'q 200 0 0 100 340 620 cm /Red Do Q',
  'BT /F1 14 Tf 360 660 Td (Text over a picture) Tj ET',
  // Clipped: a 200 x 120 image cut to a 120 x 120 square.
  'q 60 440 120 120 re W n q 200 0 0 120 60 440 cm /Blue Do Q Q',
  // Mirrored left to right.
  'q -160 0 0 120 400 440 cm /Blue Do Q',
  // Rotated 30 degrees.
  'q 0.866 0.5 -0.5 0.866 300 260 cm q 120 0 0 90 0 0 cm /Red Do Q Q',
  // Inline image (2 x 2, hex encoded).
  'q 60 0 0 60 60 260 cm BI /W 2 /H 2 /CS /RGB /BPC 8 /F /AHx ID E63946F1FAEE1D3557A8DADC> EI Q',
  'BT /F1 11 Tf 60 220 Td (Inline image, clipped image, mirrored image, rotated image.) Tj ET',
].join('\n');
doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, content));
writeFileSync(out, doc.saveToBuffer('compress,garbage').asUint8Array());
console.log('wrote', out);
