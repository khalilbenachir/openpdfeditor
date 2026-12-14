'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';
import type { PageText } from '@ope/pdf-ops/view';
import { useEditor } from './context';
import {
  loadFont,
  originalFontCss,
  pageBlocks,
  sampleBackground,
  subscribeFonts,
  fontsVersion,
  toExistingItem,
  tracking,
} from './existing';
import { toHex } from './geometry';
import { realCovers } from './realFonts';
import { type ExistingItem, type Item, type PageEntry } from './model';

/** With the Edit text tool: an outline over every text block of the page. Click one to edit it. */
export function BlockLayer({ entry, items }: { entry: PageEntry; items: Item[] }) {
  const t = useTranslations('editPdf.editor.existing');
  const api = useEditor();
  const { scale } = api;
  const [text, setText] = useState<PageText | null>(null);

  useEffect(() => {
    if (entry.source === null) return;
    let live = true;
    pageBlocks(api.engine, entry.source)
      .then((r) => {
        if (!live) return;
        setText(r);
        // Load the page's own fonts now, so a click shows the text in its real font.
        const fonts = new Map(r.blocks.map((b) => [b.font.name, b.font]));
        for (const font of fonts.values()) void loadFont(api.engine, entry.source!, font);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [api.engine, entry.source]);

  if (!text) return null;
  if (text.scanned) {
    return (
      <p
        role="status"
        className="absolute inset-x-4 top-4 rounded-md bg-brand-ink/90 px-3 py-2 text-sm text-white"
        data-testid="scanned-notice"
      >
        {t('scanned')}
      </p>
    );
  }
  const taken = new Set(items.flatMap((i) => (i.kind === 'existing' ? [i.original.blockId] : [])));
  return (
    <div className="pointer-events-none absolute inset-0" data-testid={`blocks-${entry.key}`}>
      {text.blocks
        .filter((b) => !taken.has(b.id))
        .map((b) => {
          const [x0, y0, x1, y1] = b.bbox;
          return (
            <button
              key={b.id}
              type="button"
              aria-label={t('edit', { text: b.text.slice(0, 60) })}
              data-block={b.id}
              className="pointer-events-auto absolute cursor-text rounded-sm outline-1 outline-brand-blue/40 hover:bg-brand-blue/10 hover:outline-2 hover:outline-brand-blue focus-visible:outline-2 focus-visible:outline-brand-orange"
              style={{
                left: x0 * scale - 2,
                top: y0 * scale - 2,
                width: (x1 - x0) * scale + 4,
                height: (y1 - y0) * scale + 4,
                outlineStyle: 'dashed',
              }}
              onClick={async () => {
                if (b.unreadable) return api.notify(t('unreadable'));
                const item = toExistingItem(
                  b,
                  entry.key,
                  sampleBackground(entry.key, entry.size[0], b.bbox),
                );
                // Can the file's own font draw this block's text? (Blocks that mix fonts may not.)
                item.fontReplaced =
                  !realCovers(b.font.name, item.text) &&
                  (await api.engine
                    .needsFallback(entry.source!, b.quads, item.text, b.font.name)
                    .catch(() => false));
                api.add(item, { edit: true });
              }}
            />
          );
        })}
    </div>
  );
}

/** Textarea over an existing text block while the user changes it. */
export function ExistingEditor({ item, source }: { item: ExistingItem; source: number | null }) {
  const t = useTranslations('editPdf.editor');
  const api = useEditor();
  const { scale } = api;
  const o = item.original;
  useSyncExternalStore(subscribeFonts, fontsVersion, fontsVersion);
  const single = o.lines === 1;
  const fontCss = originalFontCss(o.font);

  const checks = useRef(0);
  const check = (text: string, notify: boolean) => {
    if (source === null) return;
    const n = ++checks.current;
    void api.engine
      .needsFallback(source, o.quads, text, o.font.name)
      .then((missing) => {
        if (n !== checks.current) return;
        // Letters the file lacks come from the real family when we have it: no look-alike.
        const v = missing && !realCovers(o.font.name, text);
        api.update(item.id, { fontReplaced: v }, false);
        if (v && notify) api.notify(t('props.fontReplaced'));
      })
      .catch(() => undefined);
  };

  const finish = (refocus: boolean) => {
    api.setEditing(null);
    const current = api.doc.items.find((i) => i.id === item.id) as ExistingItem | undefined;
    if (!current) return;
    // An unchanged block stays an item (drawn as the original), so it can be moved or deleted next.
    if (current.text !== o.text) check(current.text, true);
    if (refocus)
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>(`[data-item-id="${item.id}"]`)?.focus(),
      );
  };

  return (
    <div
      className="absolute flex"
      style={{
        left: item.x * scale,
        top: item.y * scale,
        width: item.w * scale,
        justifyContent:
          o.align === 'center' ? 'center' : o.align === 'end' ? 'flex-end' : 'flex-start',
      }}
    >
      <textarea
        autoFocus
        onFocus={(e) => {
          // Start with the caret at the end of the text.
          const n = e.currentTarget.value.length;
          e.currentTarget.setSelectionRange(n, n);
        }}
        dir={o.rtl ? 'rtl' : 'auto'}
        aria-label={t('textInput')}
        value={item.text}
        wrap={single ? 'off' : 'soft'}
        onChange={(e) => {
          api.update(item.id, { text: e.currentTarget.value }, false);
          check(e.currentTarget.value, false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            finish(true);
          }
        }}
        onBlur={() => finish(false)}
        className="shrink-0 resize-none overflow-hidden border-0 p-0 outline-2 outline-offset-2 outline-brand-blue"
        style={
          {
            width: single ? undefined : '100%',
            minWidth: '100%',
            minHeight: item.h * scale,
            fieldSizing: 'content',
            whiteSpace: single ? 'pre' : 'pre-wrap',
            background: toHex(item.background),
            ...fontCss,
            letterSpacing: tracking(o, fontCss) * (item.size / o.size) * scale,
            fontSize: item.size * scale,
            lineHeight: single ? `${o.lineHeight * item.size * scale}px` : o.lineHeight,
            color: toHex(item.color),
            textAlign: o.align,
          } as React.CSSProperties
        }
      />
    </div>
  );
}
