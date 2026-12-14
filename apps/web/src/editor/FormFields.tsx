'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { FieldView } from '@ope/pdf-ops/view';
import type { PdfEngine } from '@/viewer/engine';
import { useEditor } from './context';
import type { EditorDoc, PageEntry } from './model';

/** Fields of each page, read once per open file. */
const cache = new WeakMap<PdfEngine, Map<number, Promise<FieldView[]>>>();
function pageFields(engine: PdfEngine, page: number): Promise<FieldView[]> {
  let m = cache.get(engine);
  if (!m) cache.set(engine, (m = new Map()));
  let p = m.get(page);
  if (!p) {
    p = engine.fields(page);
    m.set(page, p);
    p.catch(() => m!.delete(page));
  }
  return p;
}

/** The value a field shows: the user's change, else the value in the file. */
export function fieldValue(doc: EditorDoc, f: FieldView): string | boolean {
  const v = doc.fields?.[f.name];
  if (v !== undefined) return v;
  if (f.type === 'checkbox') return f.value !== 'Off' && f.value !== '';
  return f.value;
}

/**
 * Form fields of a page as real inputs over the page, like a PDF reader shows them.
 * Values go into the document model; pdf-ops writes them on download.
 */
export function FieldLayer({ entry, active }: { entry: PageEntry; active: boolean }) {
  const t = useTranslations('editPdf.editor.form');
  const api = useEditor();
  const { scale, doc } = api;
  const [fields, setFields] = useState<FieldView[]>([]);

  useEffect(() => {
    if (entry.source === null) return;
    let live = true;
    pageFields(api.engine, entry.source)
      .then((r) => live && setFields(r))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [api.engine, entry.source]);

  if (!fields.length) return null;

  const setValue = (name: string, value: string | boolean, record = true) =>
    api.set({ ...api.doc, fields: { ...api.doc.fields, [name]: value } }, record);

  return (
    <div
      className="absolute inset-0"
      style={{ pointerEvents: 'none' }}
      data-testid={`fields-${entry.key}`}
    >
      {fields.map((f, i) => {
        const [x0, y0, x1, y1] = f.rect;
        const w = (x1 - x0) * scale;
        const h = (y1 - y0) * scale;
        const value = fieldValue(doc, f);
        const label = t('field', { name: f.name });
        const pos = {
          left: x0 * scale,
          top: y0 * scale,
          width: w,
          height: h,
          pointerEvents: active ? ('auto' as const) : ('none' as const),
        };
        const size = (f.fontSize || Math.min((y1 - y0) * 0.7, 12)) * scale;
        const common =
          'absolute m-0 border border-brand-blue/40 bg-[#e8efff] text-brand-ink outline-none focus:border-brand-blue focus:ring-2 focus:ring-brand-blue/40 disabled:opacity-70';
        if (f.type === 'checkbox' || f.type === 'radiobutton') {
          const checked =
            f.type === 'checkbox' ? value === true || value === f.onValue : value === f.onValue;
          return (
            <input
              key={i}
              type={f.type === 'checkbox' ? 'checkbox' : 'radio'}
              name={`${entry.key}:${f.name}`}
              aria-label={label}
              data-field={f.name}
              disabled={f.readOnly}
              checked={checked}
              onChange={(e) =>
                setValue(
                  f.name,
                  f.type === 'checkbox' ? e.currentTarget.checked : (f.onValue ?? 'Yes'),
                )
              }
              className="absolute m-0 cursor-pointer accent-brand-blue"
              style={pos}
            />
          );
        }
        if (f.type === 'combobox' || f.type === 'listbox') {
          return (
            <select
              key={i}
              aria-label={label}
              data-field={f.name}
              disabled={f.readOnly}
              value={String(value)}
              onChange={(e) => setValue(f.name, e.currentTarget.value)}
              className={`${common} p-0`}
              style={{ ...pos, fontSize: Math.max(size, 8) }}
            >
              {!f.options?.includes(String(value)) && <option value={String(value)} />}
              {f.options?.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          );
        }
        const props = {
          'aria-label': label,
          'data-field': f.name,
          disabled: f.readOnly,
          dir: 'auto' as const,
          value: String(value),
          maxLength: f.maxLen,
          // One undo step per field visit, not per letter.
          onFocus: () => api.checkpoint(),
          onChange: (e: { currentTarget: { value: string } }) =>
            setValue(f.name, e.currentTarget.value, false),
          className: `${common} px-0.5 py-0`,
          style: { ...pos, fontSize: Math.max(size, 6), lineHeight: 1.15 },
        };
        return f.multiline ? (
          <textarea key={i} {...props} className={`${props.className} resize-none`} />
        ) : (
          <input key={i} type="text" {...props} />
        );
      })}
    </div>
  );
}
