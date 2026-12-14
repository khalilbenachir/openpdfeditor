'use client';

import { useSyncExternalStore, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { useEditor } from './context';
import { fromHex, toHex } from './geometry';
import {
  realCovers,
  realFontSource,
  realFontsVersion,
  setUploadedFont,
  subscribeRealFonts,
} from './realFonts';
import {
  align,
  isBox,
  removeItems,
  reorder,
  type FontFamily,
  type Item,
  type RGB,
  type TextItem,
} from './model';

const field = 'flex flex-col gap-1 text-xs font-semibold text-black/70';
const input =
  'rounded-md border border-black/20 bg-white px-2 py-1 text-sm font-normal text-brand-ink';
const toggle = (on: boolean) =>
  `min-h-9 min-w-9 rounded-md border px-2 text-sm font-semibold ${on ? 'border-brand-blue bg-brand-blue/10 text-brand-blue' : 'border-black/20 bg-white'}`;

function Row({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-end gap-2">{children}</div>;
}

/** Right panel: style of the selected items, or of new items when nothing is selected. */
export function PropertiesPanel({ open }: { open: boolean }) {
  const t = useTranslations('editPdf.editor.props');
  const tf = useTranslations('editPdf.editor.form');
  const api = useEditor();
  const { doc, selected, style, setStyle } = api;
  const items = doc.items.filter((i) => selected.has(i.id));
  const first = items[0];
  useSyncExternalStore(subscribeRealFonts, realFontsVersion, realFontsVersion);

  const uploadFont = async (file: File | undefined) => {
    if (!file || first?.kind !== 'existing') return;
    const font = first.original.font;
    const ok = await setUploadedFont(font, new Uint8Array(await file.arrayBuffer()));
    if (!ok) return api.notify(t('fontBad'), 'error');
    // Every block in this font now has its missing letters drawn in the real family.
    for (const i of api.doc.items) {
      if (i.kind === 'existing' && i.original.font.name === font.name && i.fontReplaced)
        api.update(i.id, { fontReplaced: !realCovers(font.name, i.text) }, false);
    }
    api.notify(t('fontUploaded', { name: font.name.replace(/^[A-Z]{6}\+/, '') }), 'info');
  };

  // Apply a patch to every selected item (one undo step), or to the default style.
  const patch = (p: Partial<Item> & Record<string, unknown>) => {
    if (items.length === 0) return;
    api.set({
      ...doc,
      items: doc.items.map((i) => (selected.has(i.id) ? ({ ...i, ...p } as Item) : i)),
    });
  };

  const text = first?.kind === 'text' ? first : null;
  const colorOf = (i: Item | undefined): RGB =>
    !i ? style.color : i.kind === 'shape' ? i.stroke : 'color' in i ? i.color : style.color;
  const showColor =
    !first ||
    items.every((i) => i.kind !== 'image' && i.kind !== 'whiteout' && i.kind !== 'pdfImage');
  const showStroke = !first || first.kind === 'shape' || first.kind === 'ink';
  const showText = !first || first.kind === 'text';

  const setColor = (hex: string) => {
    const c = fromHex(hex);
    if (!first) return setStyle({ ...style, color: c });
    api.set({
      ...doc,
      items: doc.items.map((i) => {
        if (!selected.has(i.id)) return i;
        if (i.kind === 'shape') return { ...i, stroke: c };
        if ('color' in i) return { ...i, color: c } as Item;
        return i;
      }),
    });
  };

  const textValue = <K extends keyof TextItem>(k: K): TextItem[K] =>
    (text ? text[k] : (style as unknown as Record<string, unknown>)[k]) as TextItem[K];
  const setText = (p: Partial<TextItem>) =>
    text ? patch(p) : setStyle({ ...style, ...(p as object) });

  return (
    <aside
      aria-label={t('title')}
      className={`${open ? 'flex' : 'hidden'} absolute end-0 bottom-0 start-14 z-30 max-h-[45%] flex-col gap-4 overflow-y-auto border-t border-black/10 bg-white p-3 shadow-lg lg:static lg:flex lg:max-h-none lg:w-60 lg:shrink-0 lg:border-s lg:border-t-0 lg:shadow-none`}
      data-testid="properties"
    >
      <h2 className="text-sm font-bold">
        {items.length ? t('selected', { count: items.length }) : t('newItems')}
      </h2>

      {showColor && (
        <label className={field}>
          {t('color')}
          <input
            type="color"
            className="h-9 w-full cursor-pointer rounded-md border border-black/20"
            value={toHex(colorOf(first))}
            onChange={(e) => setColor(e.target.value)}
          />
        </label>
      )}

      {showStroke && (
        <Row>
          <label className={field}>
            {t('strokeWidth')}
            <input
              type="number"
              min={0}
              max={30}
              step={0.5}
              className={`${input} w-20`}
              value={
                first && (first.kind === 'shape' || first.kind === 'ink')
                  ? first.width
                  : style.strokeWidth
              }
              onChange={(e) => {
                const v = Number(e.target.value);
                if (first) patch({ width: v });
                else setStyle({ ...style, strokeWidth: v });
              }}
            />
          </label>
          {(!first ||
            (first.kind === 'shape' && (first.shape === 'rect' || first.shape === 'ellipse'))) && (
            <label className={field}>
              {t('fill')}
              <span className="flex items-center gap-3">
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-brand-blue"
                  checked={(first?.kind === 'shape' ? first.fill : style.fill) !== null}
                  onChange={(e) => {
                    const f: RGB | null = e.target.checked ? [1, 1, 0.6] : null;
                    if (first) patch({ fill: f });
                    else setStyle({ ...style, fill: f });
                  }}
                />
                <input
                  type="color"
                  aria-label={t('fillColor')}
                  className="h-8 w-12 rounded border border-black/20"
                  value={toHex((first?.kind === 'shape' ? first.fill : style.fill) ?? [1, 1, 1])}
                  onChange={(e) =>
                    first
                      ? patch({ fill: fromHex(e.target.value) })
                      : setStyle({ ...style, fill: fromHex(e.target.value) })
                  }
                />
              </span>
            </label>
          )}
        </Row>
      )}

      {showText && (
        <>
          <Row>
            <label className={`${field} flex-1`}>
              {t('font')}
              <select
                className={input}
                value={textValue('family')}
                onChange={(e) => setText({ family: e.target.value as FontFamily })}
              >
                <option value="sans">{t('fonts.sans')}</option>
                <option value="serif">{t('fonts.serif')}</option>
                <option value="mono">{t('fonts.mono')}</option>
                <option value="handwriting">{t('fonts.handwriting')}</option>
              </select>
            </label>
            <label className={field}>
              {t('size')}
              <input
                type="number"
                min={4}
                max={200}
                className={`${input} w-16`}
                value={textValue('size')}
                onChange={(e) => {
                  const size = Number(e.target.value);
                  if (size > 0) setText({ size });
                }}
              />
            </label>
          </Row>
          <Row>
            <button
              type="button"
              className={toggle(textValue('bold'))}
              aria-pressed={textValue('bold')}
              onClick={() => setText({ bold: !textValue('bold') })}
            >
              {t('bold')}
            </button>
            <button
              type="button"
              className={toggle(textValue('italic'))}
              aria-pressed={textValue('italic')}
              onClick={() => setText({ italic: !textValue('italic') })}
            >
              {t('italic')}
            </button>
          </Row>
          {text && (
            <>
              <div role="group" aria-label={t('align')} className="flex gap-1">
                {(['start', 'center', 'end'] as const).map((a) => (
                  <button
                    key={a}
                    type="button"
                    className={toggle(text.align === a)}
                    aria-pressed={text.align === a}
                    onClick={() => patch({ align: a })}
                  >
                    {t(`alignText.${a}`)}
                  </button>
                ))}
              </div>
              <label className={field}>
                {t('lineHeight')}
                <select
                  className={input}
                  value={String(text.lineHeight)}
                  onChange={(e) => patch({ lineHeight: Number(e.target.value) })}
                >
                  {[1, 1.15, 1.2, 1.5, 2].map((v) => (
                    <option key={v} value={String(v)}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
        </>
      )}

      {first?.kind === 'existing' && !first.deleted && (
        <>
          <label className={field}>
            {t('size')}
            <input
              type="number"
              min={4}
              max={200}
              step={0.5}
              className={`${input} w-20`}
              value={first.size}
              onChange={(e) => {
                const size = Number(e.target.value);
                if (size > 0) patch({ size });
              }}
            />
          </label>
          {first.fontReplaced && (
            <p
              className="rounded-md bg-amber-50 px-2 py-1.5 text-xs font-normal text-amber-900"
              data-testid="font-replaced"
            >
              {t('fontReplaced')}
            </p>
          )}
          <div className="flex flex-col gap-1 text-xs text-black/70" data-testid="font-source">
            <span>
              {t('fontName', { name: first.original.font.name.replace(/^[A-Z]{6}\+/, '') })}
              {realFontSource(first.original.font.name) === 'web' && ` · ${t('fontWeb')}`}
              {realFontSource(first.original.font.name) === 'upload' && ` · ${t('fontYours')}`}
            </span>
            <label className="cursor-pointer font-semibold text-brand-blue underline-offset-2 hover:underline">
              {t('uploadFont')}
              <input
                type="file"
                accept=".ttf,.otf,font/ttf,font/otf"
                className="sr-only"
                data-testid="upload-font"
                onChange={(e) => {
                  void uploadFont(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        </>
      )}

      {first?.kind === 'image' && (
        <>
          <label className={field}>
            {t('opacity')}
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={first.opacity}
              onChange={(e) => patch({ opacity: Number(e.target.value) })}
            />
          </label>
          <label className={field}>
            {t('rotate')}
            <input
              type="number"
              step={15}
              className={`${input} w-20`}
              value={first.rotate}
              onChange={(e) => patch({ rotate: Number(e.target.value) })}
            />
          </label>
        </>
      )}

      {first?.kind === 'pdfImage' && !first.deleted && (
        <>
          <label className={field}>
            {t('rotate')}
            <input
              type="number"
              step={15}
              className={`${input} w-20`}
              value={Math.round(first.rotate * 100) / 100}
              onChange={(e) => patch({ rotate: Number(e.target.value) })}
            />
          </label>
          <button
            type="button"
            className={toggle(false)}
            onClick={() => api.replaceImage(first.id)}
          >
            {t('replaceImage')}
          </button>
        </>
      )}

      {first?.kind === 'note' && (
        <label className={field}>
          {t('noteText')}
          <textarea
            className={`${input} min-h-20`}
            dir="auto"
            value={first.text}
            onFocus={() => api.checkpoint()}
            onChange={(e) => api.update(first.id, { text: e.target.value }, false)}
          />
        </label>
      )}

      {!first && api.hasForm && (
        <label
          className="flex items-center gap-2 text-sm text-brand-ink"
          data-tip={tf('flattenHelp')}
        >
          <input
            type="checkbox"
            className="h-5 w-5 accent-brand-blue"
            checked={!!doc.flatten}
            onChange={(e) => api.set({ ...doc, flatten: e.target.checked })}
          />
          {tf('flatten')}
        </label>
      )}

      {items.length > 1 && items.every(isBox) && (
        <div className={field}>
          {t('alignItems')}
          <div className="grid grid-cols-3 gap-1">
            {(['left', 'center', 'right', 'top', 'middle', 'bottom'] as const).map((a) => (
              <button
                key={a}
                type="button"
                className={toggle(false)}
                onClick={() => api.set(align(doc, selected, a))}
              >
                {t(`alignTo.${a}`)}
              </button>
            ))}
          </div>
        </div>
      )}

      {items.length > 0 && (
        <div className={field}>
          {t('order')}
          <div className="grid grid-cols-2 gap-1">
            <button
              type="button"
              className={toggle(false)}
              onClick={() => api.set(reorder(doc, selected, 'front'))}
            >
              {t('toFront')}
            </button>
            <button
              type="button"
              className={toggle(false)}
              onClick={() => api.set(reorder(doc, selected, 'back'))}
            >
              {t('toBack')}
            </button>
            <button
              type="button"
              className={toggle(false)}
              onClick={() => api.set(reorder(doc, selected, 'forward'))}
            >
              {t('forward')}
            </button>
            <button
              type="button"
              className={toggle(false)}
              onClick={() => api.set(reorder(doc, selected, 'backward'))}
            >
              {t('backward')}
            </button>
          </div>
          <button
            type="button"
            className="mt-2 min-h-9 rounded-md border border-red-300 px-2 text-sm font-semibold text-red-700 hover:bg-red-50"
            onClick={() => {
              api.set(removeItems(doc, selected));
              api.select([]);
            }}
          >
            {t('delete')}
          </button>
        </div>
      )}
    </aside>
  );
}
