/** Node-only helpers (workers, tests). Not imported by the browser bundle. */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { isFontFile, type FontLoader } from './fonts';

const FONTS_DIR = fileURLToPath(new URL('../fonts/', import.meta.url));

export const nodeFontLoader: FontLoader = async (file) => {
  if (!isFontFile(file)) throw new Error(`Unknown font file ${file}`);
  return new Uint8Array(await readFile(FONTS_DIR + file));
};
