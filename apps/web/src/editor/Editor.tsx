'use client';

import { realFontBytes } from './realFonts';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import type { PdfEngine } from '@/viewer/engine';
import {
  PAGE_GAP,
  clamp,
  currentPage,
  pageOffsets,
  scaleFor,
  visibleRange,
  zoomIn,
  zoomOut,
  type Zoom,
} from '@/viewer/layout';
import { EditorContext, type EditorApi, type Style, type Tool } from './context';
import { saveDraft } from './drafts';
import { rotatedSize } from './geometry';
import {
  copyItems,
  historyReducer,
  isBox,
  newId,
  removeItems,
  toOps,
  updateItem,
  type EditorDoc,
  type Item,
} from './model';
import { PageCanvas, clickItem } from './PageCanvas';
import { PagePanel } from './PagePanel';
import { PropertiesPanel } from './PropertiesPanel';
import { SignatureDialog } from './SignatureDialog';
import { usePaywall } from '@/account/Paywall';
import { SaveToFiles } from '@/account/SaveToFiles';

type Props = {
  engine: PdfEngine;
  fileName: string;
  draftId: string;
  bytes: ArrayBuffer;
  pageCount: number;
  /** The file has form fields to fill. */
  hasForm?: boolean;
  initial: EditorDoc;
  password?: string;
  onClose: () => void;
  /** Tools shown in the tool rail (all by default). The Sign tool shows only the signing ones. */
  tools?: readonly Tool[];
  /** Added to the downloaded file name ("-edited" by default). */
  suffix?: string;
};

const DEFAULT_STYLE: Style = {
  color: [0.055, 0.059, 0.071],
  strokeWidth: 2,
  fill: null,
  family: 'sans',
  size: 14,
  bold: false,
  italic: false,
  highlight: [1, 0.85, 0],
};

const TOOLS: { id: Tool; icon: ReactNode }[] = [
  { id: 'select', icon: <path d="M5 3l10 6-4.5 1.5L8.5 15z" /> },
  { id: 'editText', icon: <path d="M3 5h9M7.5 5v10M12 11l4-4 2 2-4 4h-2z" /> },
  { id: 'text', icon: <path d="M4 5V3h12v2M10 3v14M7 17h6" /> },
  { id: 'image', icon: <path d="M3 4h14v12H3zM3 13l4-4 4 4 2-2 4 4M13 7.5h.01" /> },
  { id: 'sign', icon: <path d="M3 15c3-8 5-9 6-6s-1 5 1 4 3-4 4-3 1 2 3 2M3 18h14" /> },
  { id: 'initials', icon: <path d="M5 5v10M9 15V5l6 10V5" /> },
  { id: 'draw', icon: <path d="M3 17c2-4 4-12 7-10s-2 8 1 8 4-6 6-7" /> },
  { id: 'rect', icon: <path d="M3 5h14v10H3z" /> },
  { id: 'ellipse', icon: <ellipse cx="10" cy="10" rx="7" ry="5" /> },
  { id: 'line', icon: <path d="M4 16L16 4" /> },
  { id: 'arrow', icon: <path d="M4 16L16 4M9 4h7v7" /> },
  { id: 'whiteout', icon: <path d="M3 6h14v8H3zM6 9h8" /> },
  { id: 'highlight', icon: <path d="M3 13h14v4H3zM6 10l5-7 3 2-5 7" /> },
  { id: 'underline', icon: <path d="M6 3v6a4 4 0 008 0V3M4 17h12" /> },
  { id: 'strikeout', icon: <path d="M4 10h12M13 5c-1-1-6-2-6 1s6 2 6 5-5 3-7 1" /> },
  { id: 'check', icon: <path d="M4 10l4 4 8-9" /> },
  { id: 'cross', icon: <path d="M5 5l10 10M15 5L5 15" /> },
  { id: 'dot', icon: <circle cx="10" cy="10" r="3.5" /> },
  { id: 'date', icon: <path d="M3 5h14v12H3zM3 8h14M7 3v4M13 3v4" /> },
  { id: 'note', icon: <path d="M3 4h14v9H9l-4 4v-4H3zM6 7.5h8M6 10h5" /> },
];

const KEYBOARD_BOXES: Partial<Record<Tool, [number, number]>> = {
  rect: [120, 80],
  ellipse: [120, 80],
  line: [120, 0],
  arrow: [120, 0],
  whiteout: [120, 30],
};

function isTyping(e: { target: EventTarget | null }) {
  const el = e.target as HTMLElement | null;
  return (
    !!el &&
    (el.tagName === 'INPUT' ||
      el.tagName === 'TEXTAREA' ||
      el.tagName === 'SELECT' ||
      el.isContentEditable)
  );
}

/** Images go into the PDF as JPG or PNG; anything else the browser can decode becomes PNG. */
async function toPdfImage(
  file: File,
): Promise<{ bytes: Uint8Array; mime: string; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const { width, height } = bitmap;
  if (file.type === 'image/jpeg' || file.type === 'image/png') {
    return { bytes: new Uint8Array(await file.arrayBuffer()), mime: file.type, width, height };
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), 'image/png'));
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: 'image/png', width, height };
}

export function Editor({
  engine,
  fileName,
  draftId,
  bytes,
  pageCount,
  hasForm = false,
  initial,
  password,
  onClose,
  tools: shownTools,
  suffix = '-edited',
}: Props) {
  const t = useTranslations('editPdf.viewer');
  const te = useTranslations('editPdf.editor');
  const format = useFormatter();
  const [history, dispatch] = useReducer(historyReducer, { doc: initial, past: [], future: [] });
  const doc = history.doc;
  const [tool, setTool] = useState<Tool>('select');
  const [style, setStyle] = useState<Style>(DEFAULT_STYLE);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditingState] = useState<string | null>(null);
  const [signing, setSigning] = useState<'signature' | 'initials' | null>(null);
  const [status, setStatus] = useState<{
    kind: 'busy' | 'error' | 'done' | 'info';
    text: string;
  } | null>(null);
  const paywall = usePaywall();
  /** The last downloaded file, for "Save to my files". */
  const [lastOut, setLastOut] = useState<Uint8Array | null>(null);
  const [showPages, setShowPages] = useState(true);
  const [showProps, setShowProps] = useState(false);
  const imageInput = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const replaceTarget = useRef<string | null>(null);
  const clipboard = useRef<Item[]>([]);

  // ----- layout (same maths as the viewer) -----
  const scrollRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => setViewport({ width: el.clientWidth, height: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [zoom, setZoom] = useState<Zoom>({ mode: 'fit-width' });
  const [scrollTop, setScrollTop] = useState(0);
  const [pageInput, setPageInput] = useState('1');
  const sizes = useMemo(() => doc.pages.map((p) => rotatedSize(p.size, p.rotation)), [doc.pages]);
  const scale = viewport.width ? scaleFor(zoom, sizes, viewport.width, viewport.height) : 0;
  const { tops, total } = useMemo(() => pageOffsets(sizes, scale || 1), [sizes, scale]);
  const widest = Math.max(...sizes.map(([w]) => w));
  const [first, last] = scale
    ? visibleRange(tops, sizes, scale, scrollTop, viewport.height, 1)
    : [0, -1];
  const current = Math.min(currentPage(tops, scrollTop, viewport.height), doc.pages.length - 1);
  useEffect(() => setPageInput(String(current + 1)), [current]);
  useEffect(() => {
    if (window.matchMedia('(max-width: 767px)').matches) setShowPages(false);
  }, []);

  const anchor = useRef<{ page: number; offset: number } | null>(null);
  const prevScale = useRef(scale);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !scale || prevScale.current === scale) return;
    const a = anchor.current;
    if (a && prevScale.current && tops[a.page] !== undefined) {
      el.scrollTop = tops[a.page]! + a.offset * (scale / prevScale.current);
      setScrollTop(el.scrollTop);
    }
    prevScale.current = scale;
  }, [scale, tops]);
  const changeZoom = useCallback(
    (next: Zoom) => {
      anchor.current = { page: current, offset: scrollTop - (tops[current] ?? 0) };
      setZoom(next);
    },
    [current, scrollTop, tops],
  );
  const goTo = useCallback(
    (page: number) => {
      const p = Math.min(doc.pages.length - 1, Math.max(0, page));
      if (scrollRef.current) scrollRef.current.scrollTop = tops[p]! - PAGE_GAP;
    },
    [doc.pages.length, tops],
  );

  // ----- editor API -----
  const set = useCallback(
    (d: EditorDoc, record = true) => dispatch({ type: 'set', doc: d, record }),
    [],
  );
  const select = useCallback((ids: string[], mode: 'replace' | 'toggle' = 'replace') => {
    setSelected((s) => {
      if (mode === 'replace') return new Set(ids);
      const n = new Set(s);
      for (const id of ids) {
        if (n.has(id)) n.delete(id);
        else n.add(id);
      }
      return n;
    });
  }, []);
  const docRef = useRef(doc);
  docRef.current = doc;
  const today = useMemo(() => format.dateTime(new Date(), { dateStyle: 'medium' }), [format]);

  const api: EditorApi = useMemo(
    () => ({
      engine,
      doc,
      tool,
      setTool,
      style,
      setStyle,
      selected,
      select,
      editing,
      setEditing: (id) => {
        if (id) dispatch({ type: 'checkpoint' });
        setEditingState(id);
      },
      set,
      checkpoint: () => dispatch({ type: 'checkpoint' }),
      update: (id, patch, record = true) =>
        dispatch({ type: 'set', doc: updateItem(docRef.current, id, patch), record }),
      add: (item, opts) => {
        dispatch({
          type: 'set',
          doc: { ...docRef.current, items: [...docRef.current.items, item] },
        });
        setSelected(new Set([item.id]));
        if (opts?.edit) setEditingState(item.id);
      },
      scale,
      today,
      notify: (text, kind = 'info') => setStatus({ kind, text }),
      hasForm,
      replaceImage: (id) => {
        replaceTarget.current = id;
        replaceInput.current?.click();
      },
    }),
    [engine, doc, tool, style, selected, select, editing, set, scale, today, hasForm],
  );

  // ----- autosave -----
  const firstSave = useRef(true);
  useEffect(() => {
    if (firstSave.current) {
      firstSave.current = false;
      return;
    }
    const timer = setTimeout(() => {
      void saveDraft({
        id: draftId,
        name: fileName,
        bytes,
        doc,
        pageCount,
        savedAt: Date.now(),
      }).catch(() => undefined);
    }, 400);
    return () => clearTimeout(timer);
  }, [doc, draftId, fileName, bytes, pageCount]);

  // ----- adding things without a pointer (keyboard), and from dialogs -----
  const centre = (): { page: string; at: [number, number] } => {
    const p = doc.pages[current]!;
    return { page: p.key, at: [p.size[0] / 2, p.size[1] / 2] };
  };

  const addImage = async (file: File | undefined) => {
    if (!file) return;
    try {
      const img = await toPdfImage(file);
      const id = newId();
      const { page, at } = centre();
      const p = doc.pages[current]!;
      const w = Math.min(img.width, p.size[0] * 0.4);
      const h = (w * img.height) / img.width;
      set({
        ...doc,
        assets: { ...doc.assets, [id]: { bytes: img.bytes, mime: img.mime } },
        items: [
          ...doc.items,
          {
            id: newId(),
            page,
            kind: 'image',
            asset: id,
            x: at[0] - w / 2,
            y: at[1] - h / 2,
            w,
            h,
            rotate: 0,
            opacity: 1,
          },
        ],
      });
      setTool('select');
    } catch {
      setStatus({ kind: 'error', text: te('errors.image') });
    }
  };

  /** Put a new picture in place of an image from the file: same centre and width, its own shape. */
  const replaceImage = async (file: File | undefined) => {
    const id = replaceTarget.current;
    replaceTarget.current = null;
    const item = doc.items.find((i) => i.id === id);
    if (!file || item?.kind !== 'pdfImage') return;
    try {
      const img = await toPdfImage(file);
      const asset = newId();
      const h = (item.w * img.height) / img.width;
      set({
        ...doc,
        assets: { ...doc.assets, [asset]: { bytes: img.bytes, mime: img.mime } },
        items: doc.items.map((i) =>
          i.id === item.id ? { ...item, replace: asset, y: item.y + (item.h - h) / 2, h } : i,
        ),
      });
    } catch {
      setStatus({ kind: 'error', text: te('errors.image') });
    }
  };

  const placeSignature = (
    item: Parameters<Parameters<typeof SignatureDialog>[0]['onPick']>[0],
    label: 'signature' | 'initials',
  ) => {
    const { page, at } = centre();
    const width = label === 'initials' ? 70 : 150;
    let added: Item;
    let assets = doc.assets;
    if (item.kind === 'text') {
      const size = label === 'initials' ? 22 : 30;
      added = {
        id: newId(),
        page,
        kind: 'text',
        x: at[0] - width / 2,
        y: at[1] - size * 0.6,
        w: Math.max(width, item.text.length * size * 0.45),
        h: size * 1.2,
        text: item.text,
        family: 'handwriting',
        size,
        color: [0.05, 0.1, 0.35],
        bold: false,
        italic: false,
        align: 'start',
        lineHeight: 1.2,
      };
    } else if (item.kind === 'ink') {
      const h = width / Math.max(item.aspect, 0.2);
      added = {
        id: newId(),
        page,
        kind: 'ink',
        x: at[0] - width / 2,
        y: at[1] - h / 2,
        w: width,
        h,
        strokes: item.strokes,
        color: [0.05, 0.1, 0.35],
        width: 1.6,
      };
    } else {
      const asset = newId();
      assets = { ...assets, [asset]: { bytes: item.bytes, mime: item.mime } };
      const h = width / item.aspect;
      added = {
        id: newId(),
        page,
        kind: 'image',
        asset,
        x: at[0] - width / 2,
        y: at[1] - h / 2,
        w: width,
        h,
        rotate: 0,
        opacity: 1,
      };
    }
    set({ ...doc, assets, items: [...doc.items, added] });
    setSelected(new Set([added.id]));
    setSigning(null);
    setTool('select');
  };

  const chooseTool = (id: Tool, e: MouseEvent) => {
    if (id === 'image') return imageInput.current?.click();
    if (id === 'sign' || id === 'initials')
      return setSigning(id === 'sign' ? 'signature' : 'initials');
    const keyboard = e.detail === 0;
    if (keyboard && id !== 'select') {
      const { page, at } = centre();
      const item = clickItem(id, page, at, api);
      const box = KEYBOARD_BOXES[id];
      if (item) {
        api.add(item, { edit: id === 'text' });
        return;
      }
      if (box) {
        const [bw, bh] = box;
        const r = { x: at[0] - bw / 2, y: at[1] - bh / 2, w: bw, h: bh };
        api.add(
          id === 'whiteout'
            ? { id: newId(), page, kind: 'whiteout', ...r }
            : {
                id: newId(),
                page,
                kind: 'shape',
                shape: id as 'rect',
                ...r,
                stroke: style.color,
                width: style.strokeWidth,
                fill: id === 'rect' || id === 'ellipse' ? style.fill : null,
                flipX: false,
                flipY: false,
              },
        );
        return;
      }
    }
    setTool(id);
  };

  // ----- download -----
  const download = async () => {
    setEditingState(null);
    // The paywall is asked before the changes are applied.
    if (!(await paywall.gate('edit', bytes.byteLength))) return;
    setStatus({ kind: 'busy', text: te('download.busy') });
    try {
      const { ops, assets } = toOps(doc, pageCount, realFontBytes);
      const { pdf } = await engine.apply(ops, assets, password);
      setLastOut(pdf);
      const url = URL.createObjectURL(
        new Blob([pdf as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }),
      );
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName.replace(/\.pdf$/i, '') + suffix + '.pdf';
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setStatus({ kind: 'done', text: te('download.done') });
    } catch (e) {
      console.error(e);
      setStatus({ kind: 'error', text: te('download.failed') });
    }
  };

  const downloadRef = useRef(download);
  downloadRef.current = download;

  // ----- shortcuts -----
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (signing) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (isTyping(e)) (e.target as HTMLElement).blur();
        dispatch({ type: e.shiftKey ? 'redo' : 'undo' });
        return;
      }
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (isTyping(e)) (e.target as HTMLElement).blur();
        void downloadRef.current();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        dispatch({ type: 'redo' });
        return;
      }
      if (isTyping(e)) return;
      const d = docRef.current;
      if (e.key === 'Escape') {
        setTool('select');
        setSelected(new Set());
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selected.size) {
        e.preventDefault();
        set(removeItems(d, selected));
        setSelected(new Set());
      } else if (e.key.startsWith('Arrow') && selected.size) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        set({
          ...d,
          items: d.items.map((it) =>
            selected.has(it.id) && isBox(it) ? { ...it, x: it.x + dx, y: it.y + dy } : it,
          ),
        });
      } else if (mod && e.key.toLowerCase() === 'c' && selected.size) {
        clipboard.current = d.items.filter((i) => selected.has(i.id));
      } else if (mod && (e.key.toLowerCase() === 'v' || e.key.toLowerCase() === 'd')) {
        const source =
          e.key.toLowerCase() === 'd'
            ? d.items.filter((i) => selected.has(i.id))
            : clipboard.current;
        if (!source.length) return;
        e.preventDefault();
        const copies = copyItems(source, 10);
        if (!copies.length) return;
        set({ ...d, items: [...d.items, ...copies] });
        setSelected(new Set(copies.map((c) => c.id)));
      } else if (mod && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        changeZoom({ mode: 'custom', value: zoomIn(scale) });
      } else if (mod && e.key === '-') {
        e.preventDefault();
        changeZoom({ mode: 'custom', value: zoomOut(scale) });
      } else if (mod && e.key === '0') {
        e.preventDefault();
        changeZoom({ mode: 'fit-width' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, set, signing, scale, changeZoom]);

  const onListKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'PageDown') goTo(current + 1);
    else if (e.key === 'PageUp') goTo(current - 1);
    else return;
    e.preventDefault();
  };

  const btn =
    'inline-flex min-h-10 min-w-10 items-center justify-center rounded-md text-brand-ink hover:bg-black/5 disabled:opacity-40';
  const zoomValue = zoom.mode === 'custom' ? String(zoom.value) : zoom.mode;
  const itemsByPage = useMemo(() => {
    const m = new Map<string, Item[]>();
    for (const it of doc.items) m.set(it.page, [...(m.get(it.page) ?? []), it]);
    return m;
  }, [doc.items]);

  return (
    <EditorContext.Provider value={api}>
      <div className="flex h-dvh flex-col">
        <header className="flex flex-wrap items-center gap-2 border-b border-black/10 bg-white px-3 py-2">
          <button
            type="button"
            className={btn}
            onClick={() => setShowPages((s) => !s)}
            aria-pressed={showPages}
            aria-label={t('toggleThumbnails')}
            data-tip={t('toggleThumbnails')}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
              <path
                d="M3 4h4v4H3zM3 12h4v4H3zM10 5h7M10 13h7"
                stroke="currentColor"
                strokeWidth="1.6"
                fill="none"
              />
            </svg>
          </button>
          <p className="min-w-0 flex-1 truncate text-sm font-semibold" title={fileName}>
            {fileName}
          </p>
          <div className="flex items-center gap-1">
            <button
              type="button"
              className={btn}
              onClick={() => dispatch({ type: 'undo' })}
              disabled={!history.past.length}
              aria-label={te('undo')}
              data-tip={te('undo')}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 20 20"
                className="rtl:-scale-x-100"
                aria-hidden="true"
              >
                <path
                  d="M7 5L3 9l4 4M3 9h9a5 5 0 010 10h-2"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  fill="none"
                />
              </svg>
            </button>
            <button
              type="button"
              className={btn}
              onClick={() => dispatch({ type: 'redo' })}
              disabled={!history.future.length}
              aria-label={te('redo')}
              data-tip={te('redo')}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 20 20"
                className="rtl:-scale-x-100"
                aria-hidden="true"
              >
                <path
                  d="M13 5l4 4-4 4M17 9H8a5 5 0 000 10h2"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  fill="none"
                />
              </svg>
            </button>
          </div>
          <nav className="flex items-center gap-1" aria-label={t('pageNavigation')}>
            <button
              type="button"
              className={btn}
              onClick={() => goTo(current - 1)}
              disabled={current === 0}
              aria-label={t('previousPage')}
              data-tip={t('previousPage')}
            >
              <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
                <path d="M5 12l5-5 5 5" stroke="currentColor" strokeWidth="1.8" fill="none" />
              </svg>
            </button>
            <form
              className="flex items-center gap-1 text-sm"
              onSubmit={(e) => {
                e.preventDefault();
                const n = Number.parseInt(pageInput, 10);
                if (Number.isFinite(n)) goTo(n - 1);
              }}
            >
              <label htmlFor="page-number" className="sr-only">
                {t('pageNumber')}
              </label>
              <input
                id="page-number"
                inputMode="numeric"
                className="w-12 rounded-md border border-black/20 px-1 py-1 text-center tabular-nums"
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value)}
                onBlur={() => setPageInput(String(current + 1))}
              />
              <span className="whitespace-nowrap tabular-nums" data-testid="page-count">
                {t('ofPages', { count: doc.pages.length })}
              </span>
            </form>
            <button
              type="button"
              className={btn}
              onClick={() => goTo(current + 1)}
              disabled={current === doc.pages.length - 1}
              aria-label={t('nextPage')}
              data-tip={t('nextPage')}
            >
              <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
                <path d="M5 8l5 5 5-5" stroke="currentColor" strokeWidth="1.8" fill="none" />
              </svg>
            </button>
          </nav>
          <div className="flex items-center gap-1" role="group" aria-label={t('zoom')}>
            <button
              type="button"
              className={btn}
              onClick={() => changeZoom({ mode: 'custom', value: zoomOut(scale) })}
              aria-label={t('zoomOut')}
              data-tip={t('zoomOut')}
            >
              <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
                <path d="M5 10h10" stroke="currentColor" strokeWidth="1.8" />
              </svg>
            </button>
            <label htmlFor="zoom-select" className="sr-only">
              {t('zoom')}
            </label>
            <select
              id="zoom-select"
              className="rounded-md border border-black/20 bg-white px-1 py-1 text-sm"
              value={zoomValue}
              onChange={(e) => {
                const v = e.target.value;
                changeZoom(
                  v === 'fit-width' || v === 'fit-page'
                    ? { mode: v }
                    : { mode: 'custom', value: clamp(Number(v)) },
                );
              }}
            >
              <option value="fit-width">{t('fitWidth')}</option>
              <option value="fit-page">{t('fitPage')}</option>
              {zoom.mode === 'custom' && ![0.5, 0.75, 1, 1.25, 1.5, 2, 3].includes(zoom.value) && (
                <option value={String(zoom.value)}>
                  {format.number(scale || 1, { style: 'percent', maximumFractionDigits: 0 })}
                </option>
              )}
              {[0.5, 0.75, 1, 1.25, 1.5, 2, 3].map((v) => (
                <option key={v} value={String(v)}>
                  {format.number(v, { style: 'percent' })}
                </option>
              ))}
            </select>
            <button
              type="button"
              className={btn}
              onClick={() => changeZoom({ mode: 'custom', value: zoomIn(scale) })}
              aria-label={t('zoomIn')}
              data-tip={t('zoomIn')}
            >
              <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
                <path d="M5 10h10M10 5v10" stroke="currentColor" strokeWidth="1.8" />
              </svg>
            </button>
          </div>
          <button
            type="button"
            className={`${btn} px-3 text-sm font-semibold lg:hidden`}
            onClick={() => setShowProps((v) => !v)}
            aria-pressed={showProps}
          >
            {te('props.title')}
          </button>
          <button type="button" className={`${btn} px-3 text-sm font-semibold`} onClick={onClose}>
            {t('openAnother')}
          </button>
          <button
            type="button"
            className="inline-flex min-h-10 items-center rounded-md bg-brand-orange-strong px-4 text-sm font-bold text-white disabled:opacity-60"
            onClick={() => void download()}
            disabled={status?.kind === 'busy'}
          >
            {te('download.button')}
          </button>
        </header>
        {status && (
          <p
            role={status.kind === 'error' ? 'alert' : 'status'}
            className={`px-4 py-1 text-sm ${status.kind === 'error' ? 'bg-red-50 text-red-800' : 'bg-brand-blue/5'}`}
            data-testid="editor-status"
          >
            {status.text}
            {status.kind === 'done' && lastOut && (
              <SaveToFiles
                className="ms-3"
                get={async () => ({
                  name: fileName.replace(/\.pdf$/i, '') + suffix + '.pdf',
                  bytes: lastOut,
                  type: 'application/pdf',
                })}
              />
            )}
          </p>
        )}
        {paywall.dialog}

        <div className="relative flex min-h-0 flex-1">
          <div
            role="toolbar"
            aria-label={te('tools')}
            aria-orientation="vertical"
            className="flex w-14 shrink-0 flex-col items-center gap-0.5 overflow-y-auto border-e border-black/10 bg-white py-2"
          >
            {TOOLS.filter(({ id }) => !shownTools || shownTools.includes(id)).map(
              ({ id, icon }) => (
                <button
                  key={id}
                  type="button"
                  className={`${btn} ${tool === id ? 'bg-brand-blue/10 text-brand-blue ring-1 ring-brand-blue' : ''}`}
                  aria-pressed={tool === id}
                  aria-label={te(`toolNames.${id}`)}
                  data-tip={te(`toolNames.${id}`)}
                  data-tip-side="end"
                  onClick={(e) => chooseTool(id, e)}
                >
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 20 20"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    {icon}
                  </svg>
                </button>
              ),
            )}
            <input
              ref={imageInput}
              type="file"
              accept="image/*,.heic,.heif"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              data-testid="image-input"
              onChange={(e) => {
                void addImage(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <input
              ref={replaceInput}
              type="file"
              accept="image/*,.heic,.heif"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              data-testid="replace-image-input"
              onChange={(e) => {
                void replaceImage(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </div>

          {showPages && <PagePanel current={current} onSelect={goTo} />}

          <div
            ref={scrollRef}
            className="relative min-w-0 flex-1 overflow-auto bg-neutral-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue"
            tabIndex={0}
            role="region"
            aria-label={t('document')}
            onKeyDown={onListKey}
            onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
            data-testid="page-list"
            data-scale={scale}
          >
            {scale > 0 && (
              <div
                className="relative"
                style={{
                  height: total,
                  width: Math.max(widest * scale + 2 * PAGE_GAP, viewport.width),
                }}
              >
                {Array.from({ length: Math.max(0, last - first + 1) }, (_, k) => first + k).map(
                  (i) => {
                    const entry = doc.pages[i]!;
                    return (
                      <div
                        key={entry.key}
                        className="absolute inset-x-0 flex justify-center"
                        style={{ top: tops[i] }}
                        data-editor-page={i + 1}
                      >
                        <PageCanvas entry={entry} items={itemsByPage.get(entry.key) ?? EMPTY} />
                      </div>
                    );
                  },
                )}
              </div>
            )}
          </div>

          <PropertiesPanel open={showProps} />
        </div>
      </div>
      {signing && (
        <SignatureDialog
          label={signing}
          onPick={(item) => placeSignature(item, signing)}
          onClose={() => setSigning(null)}
        />
      )}
    </EditorContext.Provider>
  );
}

const EMPTY: Item[] = [];
