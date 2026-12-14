/**
 * Generate the HTML-made corpus files with Chrome (Playwright). Run from apps/web:
 *   node scripts/corpus-html.mjs [file.pdf …]   (no names: all files)
 * Set CHROME_PATH to use an installed Chrome instead of Playwright's.
 * Every text here is written by us; fonts are system fonts or the OFL fonts in packages/pdf-ops/fonts.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pw from '@playwright/test';
import * as mupdf from 'mupdf';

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

/**
 * A made-up "photo" (soft gradient sky, a sun, hills) as a data URL, drawn with
 * MuPDF so the corpus needs no image files. `alpha` gives a PNG with a transparent
 * background (a logo).
 */
function picture(w, h, seed, { format = 'jpeg', alpha = false } = {}) {
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, w, h], alpha);
  const px = pix.getPixels();
  const n = alpha ? 4 : 3;
  const hue = (seed * 67) % 360;
  const rgb = (hh, l) => {
    const k = (m) => (m + hh / 30) % 12;
    const a = 0.6 * Math.min(l, 1 - l);
    return [0, 8, 4].map((m) =>
      Math.round(255 * (l - a * Math.max(-1, Math.min(k(m) - 3, 9 - k(m), 1)))),
    );
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * n;
      const hill = h * (0.65 + 0.12 * Math.sin((x / w) * 6 + seed));
      const sun = Math.hypot(x - w * 0.7, y - h * 0.3) < h * 0.12;
      let c;
      if (alpha) {
        const r = Math.hypot(x - w / 2, y - h / 2);
        const inside = r < h * 0.45;
        c = inside ? rgb(hue, 0.35 + 0.3 * (y / h)) : [0, 0, 0];
        px[i + 3] = inside ? 255 : 0;
        if (!inside) c = [0, 0, 0];
      } else if (sun) c = [255, 214, 90];
      else if (y > hill) c = rgb((hue + 120) % 360, 0.25 + 0.2 * (y / h));
      else c = rgb(hue, 0.85 - 0.35 * (y / h));
      px[i] = c[0];
      px[i + 1] = c[1];
      px[i + 2] = c[2];
    }
  }
  const bytes = format === 'png' ? pix.asPNG() : pix.asJPEG(85);
  return `data:image/${format};base64,${Buffer.from(bytes).toString('base64')}`;
}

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
  'gen-photo-resume.pdf': {
    css: `body{padding:40pt} header{display:flex;gap:18pt;align-items:center} header img{width:90pt;height:90pt;border-radius:50%;object-fit:cover} .logo{position:absolute;right:40pt;top:40pt;width:48pt}`,
    html: `<img class="logo" src="${picture(160, 160, 5, { format: 'png', alpha: true })}"><header><img src="${picture(300, 240, 1)}"><div><h1>Jordan Lee</h1><p>Photographer and editor</p></div></header>
<h2>Experience</h2><p>${para(3)}</p><h2>Portfolio</h2><p><img src="${picture(320, 200, 2)}" style="width:160pt"> <img src="${picture(320, 200, 3)}" style="width:160pt"></p>`,
  },
  'gen-letterhead-logo.pdf': {
    css: `body{padding:48pt} .head{display:flex;justify-content:space-between;border-bottom:2px solid #1d3557;padding-bottom:8pt} .head img{height:46pt} .sig{width:120pt;display:block;margin-top:8pt}`,
    html: `<div class="head"><img src="${picture(200, 200, 8, { format: 'png', alpha: true })}"><p style="text-align:right">Blue River Ltd<br>4 Mill Lane, Bristol</p></div>
<p>Dear customer,</p><p>${para(5)}</p><p>${para(3, 2)}</p><p>Kind regards,</p><img class="sig" src="${picture(240, 80, 11, { format: 'png' })}"><p>Morgan Hale, Director</p>`,
  },
  'gen-product-catalogue.pdf': {
    css: `body{padding:36pt} .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14pt} .grid img{width:100%;height:110pt;object-fit:cover;border-radius:6pt} .grid p{margin:4pt 0 0;font-size:10pt}`,
    html: `<h1>Spring Catalogue</h1><div class="grid">${[
      'Garden chair',
      'Lamp',
      'Teapot',
      'Rug',
      'Planter',
      'Clock',
    ]
      .map(
        (t, i) =>
          `<div><img src="${picture(300, 260, 20 + i)}"><p><b>${t}</b><br>${(19 + i * 7).toFixed(2)} EUR</p></div>`,
      )
      .join('')}</div>`,
  },
  'gen-rotated-images.pdf': {
    css: `body{padding:60pt} img{width:150pt;margin:30pt} .r{transform:rotate(12deg)} .f{transform:scaleX(-1)} .bg{position:absolute;left:0;top:0;width:100%;height:220pt;margin:0;opacity:.35;z-index:-1}`,
    html: `<img class="bg" src="${picture(400, 200, 30)}"><h1>Holiday Snapshots</h1><p>${para(2)}</p><img class="r" src="${picture(300, 200, 31)}"><img class="f" src="${picture(300, 200, 32)}"><p>${para(2, 3)}</p>`,
  },
};

const only = process.argv.slice(2);
const browser = await pw.chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
);
const page = await browser.newPage();
const dir = mkdtempSync(join(tmpdir(), 'ope-corpus-'));
for (const [name, f] of Object.entries(files)) {
  if (only.length && !only.includes(name)) continue;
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
