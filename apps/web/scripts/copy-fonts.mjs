// Copies the fallback fonts from @ope/pdf-ops into public/fonts so the browser
// can draw them on screen and the PDF worker can embed them on download.
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const from = fileURLToPath(new URL('../../../packages/pdf-ops/fonts/', import.meta.url));
const to = fileURLToPath(new URL('../public/fonts/', import.meta.url));
mkdirSync(to, { recursive: true });
const files = readdirSync(from).filter((f) => f.endsWith('.ttf'));
for (const f of files) copyFileSync(from + f, to + f);
console.log(`copied ${files.length} fonts to public/fonts`);
