/**
 * Generate the HTML-made corpus files with Chrome (Playwright). Run from apps/web:
 *   node scripts/corpus-html.mjs
 * Every text here is written by us; fonts are system fonts or the OFL fonts in packages/pdf-ops/fonts.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pw from '@playwright/test';

const out = fileURLToPath(new URL('../../../corpus/public/', import.meta.url));
const fonts = fileURLToPath(new URL('../../../packages/pdf-ops/fonts/', import.meta.url));
const face = (name, file, weight = 400) =>
  `@font-face{font-family:'${name}';src:url('file://${fonts}${file}');font-weight:${weight}}`;
const base = `${face('Naskh', 'NotoNaskhArabic-Regular.ttf')}${face('Naskh', 'NotoNaskhArabic-Bold.ttf', 700)}
body{margin:0;font:11pt Helvetica,Arial,sans-serif;color:#111} h1,h2{margin:0 0 8pt}`;

const para = (n, seed = 0) =>
  Array.from(
    { length: n },
    (_, i) =>
      [
        'The committee met on Tuesday to review the budget for the coming year and agreed on three priorities.',
        'Each team will publish a short report every month, with the figures checked by a second person.',
        'Questions about the new process can be sent to the office, which answers within two working days.',
        'The library extends its opening hours during the exam period and adds forty seats on the first floor.',
        'Visitors should register at the front desk and wear their badge at all times inside the building.',
      ][(i + seed) % 5],
  ).join(' ');

const files = {
  'gen-two-column-article.pdf': {
    css: `body{padding:48pt;font-family:Georgia,serif} .cols{columns:2;column-gap:24pt;text-align:justify}`,
    html: `<h1>Community Garden Opens</h1><p><i>A short report for the neighbourhood newsletter</i></p>
<div class="cols"><p>${para(6)}</p><p>${para(5, 2)}</p><h2>Next steps</h2><p>${para(6, 1)}</p></div>`,
  },
  'gen-table-report.pdf': {
    css: `body{padding:40pt} table{border-collapse:collapse;width:100%} td,th{border:1px solid #888;padding:4pt 6pt;font-size:10pt} th{background:#eee;text-align:left} td.n{text-align:right}`,
    html: `<h1>Quarterly Sales</h1><table><tr><th>Region</th><th>Q1</th><th>Q2</th><th>Q3</th><th>Notes</th></tr>
${['North', 'South', 'East', 'West', 'Central', 'Islands'].map((r, i) => `<tr><td>${r}</td><td class="n">${(1200 + i * 137).toLocaleString('en')}</td><td class="n">${(1310 + i * 91).toLocaleString('en')}</td><td class="n">${(1405 + i * 77).toLocaleString('en')}</td><td>${i % 2 ? 'New store opened in May' : 'Stable'}</td></tr>`).join('')}</table>`,
  },
  'gen-letter-aligned.pdf': {
    css: `body{padding:56pt} .c{text-align:center} .r{text-align:right}`,
    html: `<p class="r">Lyon, 3 March 2026</p><h1 class="c">Letter of Recommendation</h1><p class="c">To whom it may concern</p>
<p>${para(4)}</p><p>${para(3, 3)}</p><p class="r">Yours faithfully,<br>Claire Martin<br>Head of Studies</p>`,
  },
  'gen-resume-sidebar.pdf': {
    css: `body{display:flex;min-height:100vh} aside{width:170pt;background:#1d3557;color:#fff;padding:28pt 18pt} main{flex:1;padding:28pt} h2{font-size:12pt;text-transform:uppercase;letter-spacing:1pt}`,
    html: `<aside><h1>Sam Rivera</h1><p>Product designer</p><h2>Contact</h2><p>sam@example.com<br>+33 1 23 45 67 89</p><h2>Skills</h2><p>Research<br>Prototyping<br>Accessibility</p></aside>
<main><h2>Experience</h2><p><b>Lead designer</b>, Example Studio, 2021–2025</p><p>${para(3)}</p><p><b>Designer</b>, Sample Agency, 2017–2021</p><p><i>${para(2, 2)}</i></p><h2>Education</h2><p>MA Interaction Design, 2017</p></main>`,
  },
  'gen-arabic-letter.pdf': {
    lang: 'ar',
    css: `body{padding:48pt;font-family:Naskh;direction:rtl;font-size:13pt;line-height:1.7}`,
    html: `<h1>إعلان عن ورشة عمل</h1><p>يسرّنا أن ندعوكم إلى ورشة عمل حول تصميم الوثائق الرقمية، تُعقد يوم الأحد في قاعة المكتبة العامة.</p>
<p>تبدأ الورشة في الساعة العاشرة صباحًا وتستمر حتى الظهر، ويُرجى التسجيل مسبقًا لدى مكتب الاستقبال.</p><p>مع أطيب التحيات،<br>إدارة المكتبة</p>`,
  },
  'gen-mixed-ar-en.pdf': {
    lang: 'ar',
    css: `body{padding:48pt;font-family:Naskh,Helvetica;direction:rtl;font-size:12pt;line-height:1.8}`,
    html: `<h1>دليل استخدام PDF</h1><p>يمكنك فتح ملف PDF في المتصفح ثم الضغط على زر Download لحفظ النسخة المعدلة.</p>
<p>رقم الطلب: ORD-2026-118، والمبلغ 250 USD.</p><p dir="ltr" style="text-align:left">Version 2.4 — updated on 12 May 2026</p>`,
  },
  'gen-european-accents.pdf': {
    css: `body{padding:48pt;font-family:'Times New Roman',serif;font-size:12pt}`,
    html: `<h2>Français</h2><p>Le café est déjà prêt ; nous goûterons la crème brûlée à midi.</p><h2>Español</h2><p>El niño pidió una piña y un jamón ibérico en la estación.</p>
<h2>Português</h2><p>A ação começou às três horas, com informações sobre a região.</p><h2>Nederlands</h2><p>Het ijsje kost één euro; de coördinator is tevreden.</p>`,
  },
  'gen-monospace-code.pdf': {
    css: `body{padding:48pt} pre{font:10pt Menlo,Courier,monospace;background:#f4f4f4;padding:10pt}`,
    html: `<h1>Install guide</h1><p>Run these commands in a terminal:</p><pre>npm install --save example-package
npx example init --name demo
npm run build</pre><p>Then open <code style="font-family:Courier">http://localhost:3000</code> in a browser.</p>`,
  },
  'gen-colour-blocks.pdf': {
    css: `body{padding:0} section{padding:24pt 40pt} .a{background:#e63946;color:#fff} .b{background:#f1faee;color:#1d3557} .c{background:#457b9d;color:#f1faee}`,
    html: `<section class="a"><h1>Summer Festival</h1><p>Three days of music, food and workshops.</p></section><section class="b"><h2>Friday</h2><p>${para(2)}</p></section><section class="c"><h2>Saturday</h2><p>${para(2, 1)}</p></section>`,
  },
  'gen-small-print.pdf': {
    css: `body{padding:36pt;font-size:7pt;line-height:1.25;text-align:justify} h2{font-size:9pt}`,
    html: Array.from(
      { length: 12 },
      (_, i) => `<h2>${i + 1}. Terms section ${i + 1}</h2><p>${para(8, i)}</p>`,
    ).join(''),
  },
  'gen-landscape-slides.pdf': {
    landscape: true,
    css: `section{height:100vh;padding:60pt;box-sizing:border-box;page-break-after:always;font-family:Verdana,sans-serif} h1{font-size:32pt} li{font-size:18pt;margin:8pt 0}`,
    html: `<section><h1>Project Update</h1><ul><li>Prototype finished</li><li>Testing with ten users</li><li>Launch planned for June</li></ul></section><section><h1>Next Steps</h1><ul><li>Fix the top three issues</li><li>Translate into five languages</li></ul></section>`,
  },
  'gen-justified-book.pdf': {
    css: `body{padding:60pt 70pt;font-family:Georgia,serif;font-size:11.5pt;line-height:1.5;text-align:justify} p{text-indent:18pt;margin:0}`,
    html: `<h1 style="text-align:center;font-weight:normal;font-size:20pt">Chapter One</h1>${Array.from({ length: 6 }, (_, i) => `<p>${para(4, i)}</p>`).join('')}`,
  },
  'gen-receipt-narrow.pdf': {
    size: { width: '80mm', height: '160mm' },
    css: `body{padding:10pt;font:9pt Menlo,Courier,monospace} .r{float:right}`,
    html: `<p style="text-align:center"><b>CORNER BAKERY</b><br>12 Market Street</p><p>Croissant x2<span class="r">3.20</span></p><p>Coffee<span class="r">2.50</span></p><p>Orange juice<span class="r">3.00</span></p><hr><p><b>TOTAL<span class="r">8.70</span></b></p><p style="text-align:center">Thank you!</p>`,
  },
  'gen-form-labels.pdf': {
    css: `body{padding:48pt} .f{display:flex;gap:8pt;margin:10pt 0;align-items:flex-end} .f span{width:120pt} .f div{flex:1;border-bottom:1px solid #333;height:14pt;font-size:10pt}`,
    html: `<h1>Membership Application</h1>${['Full name', 'Date of birth', 'Address', 'Email', 'Phone'].map((l, i) => `<div class="f"><span>${l}:</span><div>${['Alex Morgan', '1 April 1990', '5 Station Road, Leeds', 'alex@example.com', ''][i]}</div></div>`).join('')}<p style="margin-top:30pt">Signature: ____________________ Date: __________</p>`,
  },
};

const browser = await pw.chromium.launch();
const page = await browser.newPage();
const dir = mkdtempSync(join(tmpdir(), 'ope-corpus-'));
for (const [name, f] of Object.entries(files)) {
  const file = join(dir, name.replace('.pdf', '.html'));
  writeFileSync(
    file,
    `<!doctype html><html lang="${f.lang ?? 'en'}"><meta charset="utf-8"><title>${name}</title><style>${base}${f.css}</style><body>${f.html}</body></html>`,
  );
  await page.goto(`file://${file}`);
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({
    path: join(out, name),
    printBackground: true,
    landscape: !!f.landscape,
    ...(f.size ?? { format: 'A4' }),
    margin: { top: '0', bottom: '0', left: '0', right: '0' },
  });
  console.log('wrote', name);
}
await browser.close();
