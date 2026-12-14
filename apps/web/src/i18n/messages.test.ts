import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { locales } from './routing';

const dir = join(import.meta.dirname, '../../messages');

function keys(obj: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    v !== null && typeof v === 'object'
      ? keys(v as Record<string, unknown>, `${prefix}${k}.`)
      : [`${prefix}${k}`],
  );
}

const load = (locale: string) =>
  JSON.parse(readFileSync(join(dir, `${locale}.json`), 'utf8')) as Record<string, unknown>;

describe('message files', () => {
  it('has exactly one file per locale', () => {
    const files = readdirSync(dir)
      .map((f) => f.replace(/\.json$/, ''))
      .sort();
    expect(files).toEqual([...locales].sort());
  });

  const englishKeys = keys(load('en'));
  for (const locale of locales.filter((l) => l !== 'en')) {
    it(`${locale} has every English key`, () => {
      const missing = englishKeys.filter((k) => !keys(load(locale)).includes(k));
      expect(missing).toEqual([]);
    });
  }
});

// Pricing changes after launch: no message may promise the site is free (docs/PLAN.md, Phase 9).
const FREE = /\b(free|gratuit\w*|gratis|gratuit[oa]s?|grátis|gratuita?)\b|مجان/i;

describe('no "free" wording', () => {
  for (const locale of locales) {
    it(`${locale} never says free`, () => {
      const hits = keys(load(locale))
        .map((k) => [
          k,
          k.split('.').reduce<unknown>((o, p) => (o as Record<string, unknown>)[p], load(locale)),
        ])
        .filter(([, v]) => FREE.test(String(v)));
      expect(hits).toEqual([]);
    });
  }
});
