'use client';

import { useMemo } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { CompressLevel, PageSize } from '@ope/pdf-ops';
import { parsePageRanges } from '@ope/pdf-ops/ranges';
import { SERVER_TOOLS } from '@ope/jobs';
import { baseName, formatBytes, type Output, type ToolFile } from './files';
import {
  Choice,
  Field,
  MB,
  inputClass,
  ToolApp,
  type OptionsProps,
  type ToolDef,
  type ToolId,
} from './ToolApp';
import { OrganizeWorkspace, type OrganizeOptions } from './Organize';

const pdf = (name: string, bytes: Uint8Array): Output => ({
  name,
  bytes,
  mime: 'application/pdf',
});
const first = (files: ToolFile[]) => files[0]!;

// ---------- Merge ----------

const merge: ToolDef<null> = {
  id: 'merge',
  accept: 'pdf',
  multiple: true,
  minFiles: 2,
  maxBytes: 200 * MB,
  initial: null,
  async run(client, files) {
    const out = await client.call(
      'merge',
      files.map((f) => ({ bytes: f.bytes, password: f.password })),
    );
    return { outputs: [pdf('merged.pdf', out)], zipName: 'merged.zip' };
  },
};

// ---------- Split ----------

type SplitOpts = {
  mode: 'ranges' | 'every' | 'size';
  ranges: string;
  merge: boolean;
  every: number;
  sizeMb: number;
};

function rangesOk(o: SplitOpts, files: ToolFile[]) {
  try {
    parsePageRanges(o.ranges, first(files).pages ?? 0);
    return true;
  } catch {
    return false;
  }
}

function SplitOptions({ options: o, setOptions, files }: OptionsProps<SplitOpts>) {
  const t = useTranslations('tools.split');
  const pages = first(files).pages ?? 0;
  return (
    <>
      <Choice
        legend={t('mode')}
        name="split-mode"
        value={o.mode}
        onChange={(mode) => setOptions({ ...o, mode })}
        choices={[
          { value: 'ranges', label: t('byRange'), hint: t('byRangeHint') },
          { value: 'every', label: t('every'), hint: t('everyHint') },
          { value: 'size', label: t('bySize'), hint: t('bySizeHint') },
        ]}
      />
      {o.mode === 'ranges' && (
        <>
          <Field label={t('ranges')}>
            <input
              className={inputClass}
              value={o.ranges}
              inputMode="numeric"
              placeholder={t('rangesPlaceholder', { last: pages })}
              onChange={(e) => setOptions({ ...o, ranges: e.target.value })}
              aria-describedby="ranges-help"
            />
          </Field>
          <p id="ranges-help" className="-mt-2 text-xs text-black/60">
            {t('rangesHelp', { count: pages })}
          </p>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={o.merge}
              onChange={(e) => setOptions({ ...o, merge: e.target.checked })}
              className="h-5 w-5 accent-brand-blue"
            />
            {t('mergeRanges')}
          </label>
        </>
      )}
      {o.mode === 'every' && (
        <Field label={t('everyLabel')}>
          <input
            className={inputClass}
            type="number"
            min={1}
            max={pages}
            value={o.every}
            onChange={(e) => setOptions({ ...o, every: Number(e.target.value) })}
          />
        </Field>
      )}
      {o.mode === 'size' && (
        <Field label={t('sizeLabel')}>
          <input
            className={inputClass}
            type="number"
            min={0.1}
            step={0.1}
            value={o.sizeMb}
            onChange={(e) => setOptions({ ...o, sizeMb: Number(e.target.value) })}
          />
        </Field>
      )}
    </>
  );
}

const split: ToolDef<SplitOpts> = {
  id: 'split',
  accept: 'pdf',
  multiple: false,
  maxBytes: 100 * MB,
  initial: { mode: 'ranges', ranges: '', merge: false, every: 1, sizeMb: 1 },
  Options: SplitOptions,
  check(o, files) {
    if (o.mode === 'ranges') return o.ranges.trim() && rangesOk(o, files) ? null : 'rangesInvalid';
    if (o.mode === 'every') return o.every >= 1 ? null : 'everyInvalid';
    return o.sizeMb > 0 ? null : 'sizeInvalid';
  },
  async run(client, files, o, t) {
    const f = first(files);
    const base = baseName(f.name);
    const options =
      o.mode === 'ranges'
        ? {
            mode: 'ranges' as const,
            ranges: parsePageRanges(o.ranges, f.pages ?? 0),
            merge: o.merge,
          }
        : o.mode === 'every'
          ? { mode: 'every' as const, every: Math.floor(o.every) }
          : { mode: 'size' as const, maxBytes: Math.round(o.sizeMb * MB) };
    const parts = await client.call('split', f.bytes, options, f.password);
    const outputs = parts.map((p) => {
      const [a, b] = p.pages;
      const label =
        o.mode === 'ranges' && o.merge ? 'extract' : a === b ? `${a + 1}` : `${a + 1}-${b + 1}`;
      return pdf(`${base}-${label}.pdf`, p.pdf);
    });
    return {
      outputs,
      zipName: `${base}-split.zip`,
      summary: t('summary', { count: outputs.length }),
    };
  },
};

// ---------- Organize ----------

const organize: ToolDef<OrganizeOptions> = {
  id: 'organize',
  accept: 'pdf',
  multiple: false,
  maxBytes: 100 * MB,
  initial: { fileId: '', pages: [] },
  Workspace: OrganizeWorkspace,
  check: (o) => (o.pages.length ? null : 'empty'),
  async run(client, files, o) {
    const f = first(files);
    const out = await client.call(
      'organize',
      f.bytes,
      o.pages.map((p) =>
        p.source === null
          ? { blank: p.size, rotate: p.rotate }
          : { source: p.source, rotate: p.rotate },
      ),
      f.password,
    );
    return { outputs: [pdf(`${baseName(f.name)}-organized.pdf`, out)], zipName: 'organized.zip' };
  },
};

// ---------- Compress ----------

function CompressOptions({ options, setOptions }: OptionsProps<CompressLevel>) {
  const t = useTranslations('tools.compress');
  return (
    <Choice
      legend={t('level')}
      name="compress-level"
      value={options}
      onChange={setOptions}
      choices={[
        { value: 'extreme', label: t('extreme'), hint: t('extremeHint') },
        { value: 'recommended', label: t('recommended'), hint: t('recommendedHint') },
        { value: 'low', label: t('low'), hint: t('lowHint') },
      ]}
    />
  );
}

function makeCompress(locale: string): ToolDef<CompressLevel> {
  return {
    id: 'compress',
    accept: 'pdf',
    multiple: false,
    maxBytes: 100 * MB,
    initial: 'recommended',
    Options: CompressOptions,
    async run(client, files, level, t) {
      const f = first(files);
      const r = await client.call('compress', f.bytes, level, f.password);
      const saved = Math.max(0, Math.round((1 - r.after / r.before) * 100));
      return {
        outputs: [pdf(`${baseName(f.name)}-compressed.pdf`, r.pdf)],
        zipName: 'compressed.zip',
        summary:
          r.after < r.before
            ? t('summary', {
                percent: saved,
                before: formatBytes(r.before, locale),
                after: formatBytes(r.after, locale),
              })
            : t('noGain'),
      };
    },
  };
}

// ---------- Protect / Unlock ----------

type ProtectOpts = { password: string; repeat: string };

function ProtectOptions({ options: o, setOptions }: OptionsProps<ProtectOpts>) {
  const t = useTranslations('tools.protect');
  return (
    <>
      <Field label={t('password')}>
        <input
          className={inputClass}
          type="password"
          autoComplete="new-password"
          value={o.password}
          onChange={(e) => setOptions({ ...o, password: e.target.value })}
        />
      </Field>
      <Field label={t('repeat')}>
        <input
          className={inputClass}
          type="password"
          autoComplete="new-password"
          value={o.repeat}
          onChange={(e) => setOptions({ ...o, repeat: e.target.value })}
        />
      </Field>
      <p className="text-xs text-black/60">{t('hint')}</p>
    </>
  );
}

const protect: ToolDef<ProtectOpts> = {
  id: 'protect',
  accept: 'pdf',
  multiple: false,
  maxBytes: 100 * MB,
  initial: { password: '', repeat: '' },
  Options: ProtectOptions,
  check(o) {
    if (!o.password) return 'needPassword';
    if (o.password.includes(',')) return 'comma';
    if (o.password !== o.repeat) return 'mismatch';
    return null;
  },
  async run(client, files, o) {
    const f = first(files);
    const out = await client.call('protect', f.bytes, o.password, f.password);
    return { outputs: [pdf(`${baseName(f.name)}-protected.pdf`, out)], zipName: 'protected.zip' };
  },
};

function UnlockOptions({ files }: OptionsProps<null>) {
  const t = useTranslations('tools.unlock');
  const f = first(files);
  if (f.locked) return null;
  return <p className="text-sm text-black/70">{t(f.encrypted ? 'ready' : 'notEncrypted')}</p>;
}

const unlock: ToolDef<null> = {
  id: 'unlock',
  accept: 'pdf',
  multiple: false,
  maxBytes: 100 * MB,
  initial: null,
  Options: UnlockOptions,
  check: (_o, files) => (first(files).encrypted ? null : 'notEncryptedShort'),
  async run(client, files) {
    const f = first(files);
    const out = await client.call('unlock', f.bytes, f.password);
    return { outputs: [pdf(`${baseName(f.name)}-unlocked.pdf`, out)], zipName: 'unlocked.zip' };
  },
};

// ---------- PDF to JPG ----------

type ToJpgOpts = { mode: 'pages' | 'images'; quality: 'normal' | 'high' };

function ToJpgOptions({ options: o, setOptions }: OptionsProps<ToJpgOpts>) {
  const t = useTranslations('tools.pdfToJpg');
  return (
    <>
      <Choice
        legend={t('mode')}
        name="jpg-mode"
        value={o.mode}
        onChange={(mode) => setOptions({ ...o, mode })}
        choices={[
          { value: 'pages', label: t('pages'), hint: t('pagesHint') },
          { value: 'images', label: t('images'), hint: t('imagesHint') },
        ]}
      />
      {o.mode === 'pages' && (
        <Choice
          legend={t('quality')}
          name="jpg-quality"
          value={o.quality}
          onChange={(quality) => setOptions({ ...o, quality })}
          choices={[
            { value: 'normal', label: t('normal'), hint: t('normalHint') },
            { value: 'high', label: t('high'), hint: t('highHint') },
          ]}
        />
      )}
    </>
  );
}

const pdfToJpg: ToolDef<ToJpgOpts> = {
  id: 'pdfToJpg',
  accept: 'pdf',
  multiple: false,
  maxBytes: 100 * MB,
  initial: { mode: 'pages', quality: 'normal' },
  Options: ToJpgOptions,
  async run(client, files, o, t) {
    const f = first(files);
    const base = baseName(f.name);
    const out = await client.call(
      'pdfToJpg',
      f.bytes,
      o.mode === 'pages'
        ? { mode: 'pages', dpi: o.quality === 'high' ? 300 : 150, quality: 90 }
        : { mode: 'images' },
      f.password,
    );
    if (o.mode === 'images' && out.length === 0)
      return { outputs: [], zipName: '', summary: t('noImages') };
    const outputs = out.map((j, i) => ({
      name: o.mode === 'pages' ? `${base}-page-${j.page + 1}.jpg` : `${base}-image-${i + 1}.jpg`,
      bytes: j.jpg,
      mime: 'image/jpeg',
    }));
    return {
      outputs,
      zipName: `${base}-jpg.zip`,
      summary: t('summary', { count: outputs.length }),
    };
  },
};

// ---------- JPG to PDF ----------

type ToPdfOpts = {
  pageSize: PageSize;
  orientation: 'auto' | 'portrait' | 'landscape';
  margin: 'none' | 'small' | 'big';
};

const MARGINS = { none: 0, small: 20, big: 50 };

function ToPdfOptions({ options: o, setOptions }: OptionsProps<ToPdfOpts>) {
  const t = useTranslations('tools.jpgToPdf');
  return (
    <>
      <Choice
        legend={t('pageSize')}
        name="page-size"
        value={o.pageSize}
        onChange={(pageSize) => setOptions({ ...o, pageSize })}
        choices={[
          { value: 'fit', label: t('fit'), hint: t('fitHint') },
          { value: 'a4', label: t('a4') },
          { value: 'letter', label: t('letter') },
        ]}
      />
      {o.pageSize !== 'fit' && (
        <>
          <Choice
            legend={t('orientation')}
            name="orientation"
            value={o.orientation}
            onChange={(orientation) => setOptions({ ...o, orientation })}
            choices={[
              { value: 'auto', label: t('auto') },
              { value: 'portrait', label: t('portrait') },
              { value: 'landscape', label: t('landscape') },
            ]}
          />
          <Choice
            legend={t('margin')}
            name="margin"
            value={o.margin}
            onChange={(margin) => setOptions({ ...o, margin })}
            choices={[
              { value: 'none', label: t('none') },
              { value: 'small', label: t('small') },
              { value: 'big', label: t('big') },
            ]}
          />
        </>
      )}
    </>
  );
}

const jpgToPdf: ToolDef<ToPdfOpts> = {
  id: 'jpgToPdf',
  accept: 'image',
  multiple: true,
  maxBytes: 50 * MB,
  initial: { pageSize: 'fit', orientation: 'auto', margin: 'none' },
  Options: ToPdfOptions,
  async run(client, files, o) {
    const out = await client.call(
      'imagesToPdf',
      files.map((f) => f.bytes),
      { pageSize: o.pageSize, orientation: o.orientation, margin: MARGINS[o.margin] },
    );
    const name = files.length === 1 ? `${baseName(files[0]!.name)}.pdf` : 'images.pdf';
    return { outputs: [pdf(name, out)], zipName: 'images.zip' };
  },
};

// ---------- Word to PDF (server) ----------

const wordToPdf: ToolDef<null> = {
  id: 'wordToPdf',
  accept: 'word',
  multiple: false,
  server: 'always',
  maxBytes: SERVER_TOOLS['word-to-pdf'].maxBytes,
  initial: null,
  async run(_client, files, _o, _t, remote) {
    const f = first(files);
    const [out] = await remote.job('word-to-pdf', {}, [{ name: f.name, bytes: f.bytes }]);
    return { outputs: [pdf(`${baseName(f.name)}.pdf`, out!.bytes)], zipName: 'converted.zip' };
  },
};

const TOOLS = { merge, split, organize, protect, unlock, pdfToJpg, jpgToPdf, wordToPdf } as const;

/** The page for one tool (client side: tool definitions hold functions). */
export function ToolPage({ id }: { id: ToolId }) {
  const locale = useLocale();
  const tool = useMemo(
    () => (id === 'compress' ? makeCompress(locale) : TOOLS[id]) as ToolDef<unknown>,
    [id, locale],
  );
  return <ToolApp tool={tool} />;
}
