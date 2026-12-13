/**
 * Generate the structural corpus files: PDFs written by hand with MuPDF
 * (unembedded standard fonts, rotated page, text in a form XObject, offset
 * page box) and by Ghostscript (Type 1 fonts, rotated text).
 * Run from packages/pdf-ops:  node scripts/corpus-structural.ts   (needs `gs`)
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as mupdf from 'mupdf';

const out = fileURLToPath(new URL('../../../corpus/public/', import.meta.url));

function pdfEsc(s: string) {
  return s.replace(/[\\()]/g, (c) => '\\' + c);
}

/** One-page PDF with unembedded Helvetica and Times (WinAnsi), drawn by `content`. */
function handMade(
  name: string,
  mediabox: [number, number, number, number],
  content: (fonts: { sans: string; serif: string }) => string,
  options: {
    rotate?: number;
    cropbox?: [number, number, number, number];
    formXObject?: string;
  } = {},
) {
  const doc = new mupdf.PDFDocument();
  const font = (base: string) =>
    doc.addObject(
      (() => {
        const d = doc.newDictionary();
        d.put('Type', doc.newName('Font'));
        d.put('Subtype', doc.newName('Type1'));
        d.put('BaseFont', doc.newName(base));
        d.put('Encoding', doc.newName('WinAnsiEncoding'));
        return d;
      })(),
    );
  const fontDict = doc.newDictionary();
  fontDict.put('F1', font('Helvetica'));
  fontDict.put('F2', font('Times-Roman'));
  fontDict.put('F3', font('Helvetica-Bold'));
  const resources = doc.newDictionary();
  resources.put('Font', fontDict);
  if (options.formXObject) {
    const formRes = doc.newDictionary();
    formRes.put('Font', fontDict);
    const form = doc.addStream(options.formXObject, {});
    const fd = form.resolve();
    fd.put('Type', doc.newName('XObject'));
    fd.put('Subtype', doc.newName('Form'));
    const bbox = doc.newArray();
    for (const v of [0, 0, 400, 200]) bbox.push(v);
    fd.put('BBox', bbox);
    fd.put('Resources', formRes);
    const xo = doc.newDictionary();
    xo.put('Fm1', form);
    resources.put('XObject', xo);
  }
  const page = doc.addPage(
    mediabox,
    options.rotate ?? 0,
    resources,
    content({ sans: 'F1', serif: 'F2' }),
  );
  if (options.cropbox) {
    const a = doc.newArray();
    for (const v of options.cropbox) a.push(v);
    page.put('CropBox', a);
  }
  doc.insertPage(-1, page);
  writeFileSync(join(out, name), doc.saveToBuffer('compress').asUint8Array().slice());
  console.log('wrote', name);
}

const lines = (
  x: number,
  y: number,
  font: string,
  size: number,
  texts: string[],
  lead = size * 1.3,
) =>
  `BT /${font} ${size} Tf ${lead} TL ${x} ${y} Td ${texts.map((t) => `(${pdfEsc(t)}) Tj T*`).join(' ')} ET`;

const body = [
  'Meeting notes, 4 February 2026',
  'Present: the full project team and two guests from the city office.',
  'The pilot will run for six weeks in two schools before the summer.',
  'Next meeting: Thursday at 10:00 in room 214.',
];

handMade('gen-base14-unembedded.pdf', [0, 0, 612, 792], () =>
  [
    lines(72, 720, 'F3', 18, ['Project Notes']),
    lines(72, 680, 'F1', 11, body),
    lines(72, 560, 'F2', 12, [
      'A serif paragraph in Times, a standard font that is not embedded.',
      'Viewers draw it with their own copy of Times.',
    ]),
  ].join('\n'),
);

// A landscape page stored portrait: /Rotate 90 with content turned the other way, so text reads upright.
handMade(
  'gen-rotated-page.pdf',
  [0, 0, 612, 792],
  () =>
    [
      'q 0 1 -1 0 612 0 cm',
      lines(72, 540, 'F3', 16, ['Landscape page stored with /Rotate 90']),
      lines(72, 510, 'F1', 11, body),
      'Q',
    ].join('\n'),
  { rotate: 90 },
);

handMade(
  'gen-form-xobject-text.pdf',
  [0, 0, 612, 792],
  () =>
    [
      lines(72, 720, 'F3', 16, ['Text inside a form XObject below']),
      'q 1 0 0 1 72 450 cm /Fm1 Do Q',
    ].join('\n'),
  {
    formXObject: lines(10, 170, 'F1', 12, [
      'This paragraph lives in a reusable form XObject,',
      'the way many PDF producers place headers, footers',
      'and stamps on every page.',
    ]),
  },
);

handMade(
  'gen-offset-pagebox.pdf',
  [100, 100, 712, 892],
  () =>
    [
      lines(172, 820, 'F3', 16, ['Page box that does not start at zero']),
      lines(172, 790, 'F1', 11, body),
    ].join('\n'),
  { cropbox: [110, 110, 702, 882] },
);

// Ghostscript: Type 1 fonts embedded by pdfwrite, plus a line of rotated text.
const dir = mkdtempSync(join(tmpdir(), 'ope-gs-'));
const ps = (name: string, src: string) => {
  const file = join(dir, name.replace('.pdf', '.ps'));
  writeFileSync(file, src);
  execFileSync('gs', [
    '-q',
    '-dNOPAUSE',
    '-dBATCH',
    '-dSAFER',
    '-sDEVICE=pdfwrite',
    '-sPAPERSIZE=a4',
    `-sOutputFile=${join(out, name)}`,
    file,
  ]);
  console.log('wrote', name);
};
const psLines = (x: number, y: number, lead: number, texts: string[]) =>
  texts.map((t, i) => `${x} ${y - i * lead} moveto (${pdfEsc(t)}) show`).join('\n');
ps(
  'gen-ghostscript-memo.pdf',
  `%!PS
/Helvetica-Bold findfont 20 scalefont setfont
${psLines(72, 760, 26, ['MEMO'])}
/Times-Roman findfont 12 scalefont setfont
${psLines(72, 720, 16, ['To: All staff', 'From: Facilities', 'Subject: Heating maintenance'])}
${psLines(72, 640, 15, ['The heating in the east wing will be serviced on Monday morning.', 'Please keep the radiators clear and close the windows on Friday evening.', 'The work should be finished by noon.'])}
/Times-Italic findfont 11 scalefont setfont
${psLines(72, 560, 14, ['Thank you for your patience.'])}
showpage`,
);
ps(
  'gen-ghostscript-rotated-text.pdf',
  `%!PS
/Helvetica findfont 12 scalefont setfont
${psLines(72, 760, 16, ['Normal horizontal text at the top of the page.', 'A second horizontal line.'])}
gsave 40 200 translate 90 rotate 0 0 moveto (Text running up the left margin) show grestore
gsave 300 400 translate 30 rotate 0 0 moveto (Text at thirty degrees) show grestore
showpage`,
);
