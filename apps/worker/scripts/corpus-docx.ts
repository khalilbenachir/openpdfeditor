/**
 * Writes the Word files of the test corpus (corpus/public/gen-word-*.docx).
 * Run: pnpm --filter worker exec tsx scripts/corpus-docx.ts
 */
import {
  AlignmentType,
  Document,
  HeadingLevel,
  Packer,
  PageBreak,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { writeFile } from 'node:fs/promises';

const OUT = new URL('../../../corpus/public/', import.meta.url);
const font = 'Calibri';

const cell = (text: string, bold = false) =>
  new TableCell({ children: [new Paragraph({ children: [new TextRun({ text, bold, font })] })] });

const report = new Document({
  creator: 'OpenPDFEditor test corpus',
  title: 'Quarterly report',
  styles: { default: { document: { run: { font, size: 22 } } } },
  sections: [
    {
      children: [
        new Paragraph({ text: 'Quarterly report', heading: HeadingLevel.TITLE }),
        new Paragraph({ text: 'Summary', heading: HeadingLevel.HEADING_1 }),
        new Paragraph({
          children: [
            new TextRun('Sales grew in every region this quarter. '),
            new TextRun({ text: 'Europe', bold: true }),
            new TextRun(' led with a '),
            new TextRun({ text: '14% rise', italics: true }),
            new TextRun(', followed by North Africa and the Americas.'),
          ],
        }),
        new Paragraph({ text: 'New customers in three countries', bullet: { level: 0 } }),
        new Paragraph({ text: 'Two products launched on time', bullet: { level: 0 } }),
        new Paragraph({ text: 'Support answers within four hours', bullet: { level: 0 } }),
        new Paragraph({ text: 'Figures', heading: HeadingLevel.HEADING_1 }),
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({ children: [cell('Region', true), cell('Q1', true), cell('Q2', true)] }),
            new TableRow({ children: [cell('Europe'), cell('1 200'), cell('1 368')] }),
            new TableRow({ children: [cell('North Africa'), cell('640'), cell('702')] }),
            new TableRow({ children: [cell('Americas'), cell('910'), cell('955')] }),
          ],
        }),
        new Paragraph({ children: [new PageBreak()] }),
        new Paragraph({ text: 'Next quarter', heading: HeadingLevel.HEADING_1 }),
        new Paragraph({
          alignment: AlignmentType.JUSTIFIED,
          text: 'We will open two offices, hire a support team for the Gulf region, and ship the mobile app. Accents check: café, señor, coração, één.',
        }),
      ],
    },
  ],
});

const arabic = new Document({
  creator: 'OpenPDFEditor test corpus',
  title: 'Arabic letter',
  sections: [
    {
      properties: {},
      children: [
        new Paragraph({
          bidirectional: true,
          alignment: AlignmentType.RIGHT,
          children: [new TextRun({ text: 'رسالة ترحيب', bold: true, rightToLeft: true, size: 32 })],
        }),
        new Paragraph({
          bidirectional: true,
          alignment: AlignmentType.RIGHT,
          children: [
            new TextRun({
              text: 'مرحبا بكم في خدمة تحويل المستندات. هذا النص مكتوب من اليمين إلى اليسار.',
              rightToLeft: true,
            }),
          ],
        }),
        new Paragraph({
          children: [new TextRun('Mixed line: OpenPDFEditor converts Word files.')],
        }),
      ],
    },
  ],
});

await writeFile(new URL('gen-word-report.docx', OUT), await Packer.toBuffer(report));
await writeFile(new URL('gen-word-arabic.docx', OUT), await Packer.toBuffer(arabic));
console.log('wrote gen-word-report.docx, gen-word-arabic.docx');
