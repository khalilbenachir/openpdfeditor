'use client';

import { memo, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useTranslations } from 'next-intl';
import { PageView } from '@/viewer/PageView';
import { useEditor, type Tool } from './context';
import { clientToPage, normRect, rotatedSize, screenDeltaToPage } from './geometry';
import { BlockLayer, ExistingEditor } from './ExistingText';
import { ImageLayer } from './ExistingImages';
import { FieldLayer } from './FormFields';
import { ItemView } from './ItemView';
import {
  CSS_FAMILY,
  NOTE_SIZE,
  isBox,
  isImageChanged,
  newId,
  type BoxItem,
  type ExistingItem,
  type Item,
  type NoteItem,
  type PageEntry,
  type TextItem,
} from './model';
import { toHex } from './geometry';

type Drag =
  | {
      kind: 'create';
      tool: Tool;
      start: [number, number];
      now: [number, number];
      points: [number, number][];
    }
  | { kind: 'move'; start: [number, number]; origin: Map<string, [number, number]>; moved: boolean }
  | {
      kind: 'resize';
      id: string;
      corner: 'nw' | 'ne' | 'sw' | 'se';
      start: [number, number];
      box: { x: number; y: number; w: number; h: number; flipX?: boolean; flipY?: boolean };
    };

const BOX_TOOLS: Tool[] = ['rect', 'ellipse', 'line', 'arrow', 'whiteout'];
const MARK_TOOLS: Tool[] = ['highlight', 'underline', 'strikeout'];
const CLICK_TOOLS: Tool[] = ['text', 'check', 'cross', 'dot', 'date', 'note'];

/** A new item made by a click tool, centred on `at`. Shared with keyboard creation. */
export function clickItem(
  tool: Tool,
  page: string,
  at: [number, number],
  api: ReturnType<typeof useEditor>,
): Item | null {
  const { style } = api;
  if (tool === 'text' || tool === 'date') {
    const text: TextItem = {
      id: newId(),
      page,
      kind: 'text',
      x: at[0],
      y: at[1] - (style.size * 1.2) / 2,
      w: tool === 'date' ? style.size * 7 : 220,
      h: style.size * 1.2,
      text: tool === 'date' ? api.today : '',
      family: style.family,
      size: style.size,
      color: style.color,
      bold: style.bold,
      italic: style.italic,
      align: 'start',
      lineHeight: 1.2,
    };
    return text;
  }
  if (tool === 'note') {
    const note: NoteItem = {
      id: newId(),
      page,
      kind: 'note',
      x: at[0] - NOTE_SIZE / 2,
      y: at[1] - NOTE_SIZE / 2,
      w: NOTE_SIZE,
      h: NOTE_SIZE,
      text: '',
      color: [1, 0.82, 0.2],
    };
    return note;
  }
  if (tool === 'check' || tool === 'cross' || tool === 'dot') {
    const s = 16;
    return {
      id: newId(),
      page,
      kind: 'symbol',
      symbol: tool,
      x: at[0] - s / 2,
      y: at[1] - s / 2,
      w: s,
      h: s,
      color: style.color,
    };
  }
  return null;
}

function PageCanvasImpl({ entry, items }: { entry: PageEntry; items: Item[] }) {
  const t = useTranslations('editPdf.editor');
  const api = useEditor();
  const { scale, tool, selected, editing, doc } = api;
  const inner = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [w, h] = entry.size;
  const [rw, rh] = rotatedSize(entry.size, entry.rotation);

  const toPage = (e: { clientX: number; clientY: number }): [number, number] => {
    const outer = inner.current!.parentElement!.getBoundingClientRect();
    return clientToPage(e.clientX, e.clientY, outer, entry.size, entry.rotation, scale);
  };

  // ----- creating with a tool -----
  const onSurfaceDown = (e: PointerEvent<HTMLDivElement>) => {
    if (tool === 'select' || tool === 'editText' || e.button !== 0) {
      if (tool === 'select' && e.target === e.currentTarget) api.select([]);
      return;
    }
    const at = toPage(e);
    if (CLICK_TOOLS.includes(tool)) {
      const item = clickItem(tool, entry.key, at, api);
      if (item) api.add(item, { edit: tool === 'text' || tool === 'note' });
      if (tool !== 'check' && tool !== 'cross' && tool !== 'dot') api.setTool('select');
      e.preventDefault();
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ kind: 'create', tool, start: at, now: at, points: [at] });
  };

  const onSurfaceMove = (e: PointerEvent<HTMLDivElement>) => {
    if (drag?.kind !== 'create') return;
    const now = toPage(e);
    setDrag({ ...drag, now, points: drag.tool === 'draw' ? [...drag.points, now] : drag.points });
  };

  const onSurfaceUp = async () => {
    if (drag?.kind !== 'create') return;
    setDrag(null);
    const { tool: tl, start, now, points } = drag;
    const { style } = api;
    const r = normRect(start, now);
    if (tl === 'draw') {
      if (points.length < 2) return;
      const xs = points.map((p) => p[0]);
      const ys = points.map((p) => p[1]);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      const bw = Math.max(Math.max(...xs) - x, 1);
      const bh = Math.max(Math.max(...ys) - y, 1);
      api.add({
        id: newId(),
        page: entry.key,
        kind: 'ink',
        x,
        y,
        w: bw,
        h: bh,
        strokes: [points.map(([px, py]) => [(px - x) / bw, (py - y) / bh] as [number, number])],
        color: style.color,
        width: style.strokeWidth,
      });
      return;
    }
    if (BOX_TOOLS.includes(tl)) {
      if (r.w < 2 && r.h < 2) return;
      if (tl === 'whiteout') {
        api.add({ id: newId(), page: entry.key, kind: 'whiteout', ...r });
      } else {
        api.add({
          id: newId(),
          page: entry.key,
          kind: 'shape',
          shape: tl as 'rect' | 'ellipse' | 'line' | 'arrow',
          ...r,
          stroke: style.color,
          width: style.strokeWidth,
          fill: tl === 'rect' || tl === 'ellipse' ? style.fill : null,
          flipX: now[0] < start[0],
          flipY: now[1] < start[1],
        });
      }
      api.setTool('select');
      return;
    }
    if (MARK_TOOLS.includes(tl) && entry.source !== null) {
      const quads = await api.engine.highlight(entry.source, start, now);
      if (quads.length === 0) return;
      api.add({
        id: newId(),
        page: entry.key,
        kind: 'mark',
        mark: tl as 'highlight' | 'underline' | 'strikeout',
        quads,
        color: tl === 'highlight' ? style.highlight : style.color,
      });
    }
  };

  // ----- moving and resizing -----
  const startMove = (e: PointerEvent<HTMLElement>, item: Item) => {
    if ((tool !== 'select' && tool !== 'editText') || e.button !== 0 || editing === item.id) return;
    e.stopPropagation();
    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    if (additive) {
      api.select([item.id], 'toggle');
      return;
    }
    const ids = selected.has(item.id) ? selected : new Set([item.id]);
    if (!selected.has(item.id)) api.select([item.id]);
    if (!isBox(item)) return;
    const origin = new Map<string, [number, number]>();
    for (const it of doc.items) if (ids.has(it.id) && isBox(it)) origin.set(it.id, [it.x, it.y]);
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ kind: 'move', start: [e.clientX, e.clientY], origin, moved: false });
  };

  const startResize = (
    e: PointerEvent<HTMLElement>,
    item: BoxItem,
    corner: 'nw' | 'ne' | 'sw' | 'se',
  ) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    api.checkpoint();
    const flip = item.kind === 'shape' ? { flipX: item.flipX, flipY: item.flipY } : {};
    setDrag({
      kind: 'resize',
      id: item.id,
      corner,
      start: toPage(e),
      box: { x: item.x, y: item.y, w: item.w, h: item.h, ...flip },
    });
  };

  const onItemMove = (e: PointerEvent<HTMLElement>) => {
    if (drag?.kind === 'move') {
      const [dx, dy] = screenDeltaToPage(
        e.clientX - drag.start[0],
        e.clientY - drag.start[1],
        entry.rotation,
        scale,
      );
      if (!drag.moved) {
        if (Math.hypot(dx, dy) * scale < 3) return;
        api.checkpoint();
        setDrag({ ...drag, moved: true });
      }
      api.set(
        {
          ...doc,
          items: doc.items.map((it) => {
            const o = drag.origin.get(it.id);
            return o && isBox(it) ? { ...it, x: o[0] + dx, y: o[1] + dy } : it;
          }),
        },
        false,
      );
    } else if (drag?.kind === 'resize') {
      const [px, py] = toPage(e);
      const b = drag.box;
      const left = drag.corner.includes('w') ? px : b.x;
      const right = drag.corner.includes('e') ? px : b.x + b.w;
      const top = drag.corner.includes('n') ? py : b.y;
      const bottom = drag.corner.includes('s') ? py : b.y + b.h;
      const item = doc.items.find((i) => i.id === drag.id);
      const patch: Partial<BoxItem> & { flipX?: boolean; flipY?: boolean } = {
        x: Math.min(left, right),
        y: Math.min(top, bottom),
        w: Math.max(Math.abs(right - left), 2),
        h: Math.max(Math.abs(bottom - top), 2),
      };
      if (item?.kind === 'text') {
        delete patch.h;
        delete patch.y;
      }
      if (item?.kind === 'shape' && b.flipX !== undefined) {
        patch.flipX = right < left ? !b.flipX : b.flipX;
        patch.flipY = bottom < top ? !b.flipY : b.flipY;
      }
      api.update(drag.id, patch, false);
    }
  };

  const onItemUp = () => {
    if (drag?.kind === 'move' || drag?.kind === 'resize') setDrag(null);
  };

  // ----- keyboard on an item -----
  const onItemKey = (e: KeyboardEvent<HTMLElement>, item: Item) => {
    if (
      e.key === 'Enter' &&
      (item.kind === 'text' || item.kind === 'existing' || item.kind === 'note') &&
      !(item.kind === 'existing' && item.deleted)
    ) {
      e.preventDefault();
      api.select([item.id]);
      api.setEditing(item.id);
    }
  };

  const preview = drag?.kind === 'create' ? drag : null;
  const surfaceActive = tool !== 'select' && tool !== 'editText';
  const single =
    selected.size === 1
      ? items.find(
          (i) =>
            selected.has(i.id) &&
            isBox(i) &&
            i.kind !== 'existing' &&
            i.kind !== 'note' &&
            !(i.kind === 'pdfImage' && i.deleted),
        )
      : undefined;
  const editingItem = editing ? items.find((i) => i.id === editing) : undefined;
  // Images from the file that the editor draws itself (moved, turned, replaced or deleted).
  const hideImages = useMemo(
    () =>
      items.flatMap((i) => (i.kind === 'pdfImage' && isImageChanged(i) ? [i.original.index] : [])),
    [items],
  );
  const selectedNote = items.find(
    (i): i is NoteItem => i.kind === 'note' && selected.has(i.id) && selected.size === 1,
  );

  return (
    // The PDF page is never mirrored on right-to-left pages: positions are the file's.
    <div
      dir="ltr"
      className="relative bg-white shadow-sm ring-1 ring-black/10"
      style={{ width: rw * scale, height: rh * scale }}
      data-page-key={entry.key}
    >
      <div
        ref={inner}
        className="absolute"
        style={{
          width: w * scale,
          height: h * scale,
          left: (rw * scale - w * scale) / 2,
          top: (rh * scale - h * scale) / 2,
          transform: entry.rotation ? `rotate(${entry.rotation}deg)` : undefined,
        }}
      >
        {entry.source !== null ? (
          <PageView
            engine={api.engine}
            index={entry.source}
            size={entry.size}
            scale={scale}
            withText={tool === 'select'}
            hideImages={hideImages}
          />
        ) : (
          <div className="absolute inset-0 bg-white" data-rendered="true" />
        )}

        <div className="absolute inset-0" data-items>
          {items.map((item) => (
            <ItemView
              key={item.id}
              item={item}
              scale={scale}
              asset={
                item.kind === 'image'
                  ? doc.assets[item.asset]
                  : item.kind === 'pdfImage'
                    ? doc.assets[item.replace ?? item.preview]
                    : undefined
              }
            />
          ))}
        </div>

        {/* Form fields under the items, so things added on top of a field stay clickable. */}
        {entry.source !== null && api.hasForm && (
          <FieldLayer entry={entry} active={tool === 'select'} />
        )}

        {/* Hit areas: one focusable element per item. */}
        <div
          className={`absolute inset-0 ${surfaceActive ? 'pointer-events-none' : ''}`}
          // Without fields the layer takes clicks on empty space too (as before); with
          // fields, clicks between items reach the fields below.
          style={{ pointerEvents: surfaceActive || api.hasForm ? 'none' : undefined }}
        >
          {items.map((item) => {
            const b = isBox(item) ? item : null;
            const bounds = b
              ? {
                  x: b.x,
                  y: b.y,
                  w: b.w,
                  h: item.kind === 'text' ? Math.max(item.h, item.size * item.lineHeight) : b.h,
                }
              : markBounds(item);
            const isSel = selected.has(item.id);
            if (editing === item.id) return null;
            if (item.kind === 'existing' && item.deleted) return null;
            if (item.kind === 'pdfImage' && item.deleted) return null;
            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                aria-pressed={isSel}
                aria-label={t(
                  `items.${item.kind === 'shape' ? item.shape : item.kind === 'mark' ? item.mark : item.kind === 'symbol' ? item.symbol : item.kind}`,
                )}
                data-item={item.kind}
                data-item-id={item.id}
                className={`pointer-events-auto absolute cursor-move touch-none outline-none ${isSel ? 'ring-2 ring-brand-blue' : 'hover:ring-1 hover:ring-brand-blue/60'} focus-visible:ring-2 focus-visible:ring-brand-orange`}
                style={{
                  left: bounds.x * scale - 2,
                  top: bounds.y * scale - 2,
                  width: bounds.w * scale + 4,
                  height: bounds.h * scale + 4,
                }}
                onPointerDown={(e) => startMove(e, item)}
                onPointerMove={onItemMove}
                onPointerUp={onItemUp}
                onDoubleClick={() =>
                  (item.kind === 'text' || item.kind === 'existing' || item.kind === 'note') &&
                  api.setEditing(item.id)
                }
                onFocus={() => !isSel && api.select([item.id])}
                onKeyDown={(e) => onItemKey(e, item)}
              />
            );
          })}
          {single && isBox(single) && !editing && (
            <Handles
              item={single}
              scale={scale}
              onDown={startResize}
              onMove={onItemMove}
              onUp={onItemUp}
              label={t('resize')}
            />
          )}
        </div>

        {tool === 'editText' && entry.source !== null && <ImageLayer entry={entry} items={items} />}
        {tool === 'editText' && entry.source !== null && <BlockLayer entry={entry} items={items} />}

        {editingItem?.kind === 'text' && <TextEditor item={editingItem} />}
        {editingItem?.kind === 'note' && <NoteEditor item={editingItem} />}
        {!editing && selectedNote && selectedNote.text && <NoteBubble item={selectedNote} />}
        {editingItem?.kind === 'existing' && (
          <ExistingEditor item={editingItem as ExistingItem} source={entry.source} />
        )}

        {/* Drawing surface for creation tools. */}
        <div
          className={`absolute inset-0 touch-none ${surfaceActive ? (tool === 'text' ? 'cursor-text' : 'cursor-crosshair') : 'pointer-events-none'}`}
          onPointerDown={onSurfaceDown}
          onPointerMove={onSurfaceMove}
          onPointerUp={() => void onSurfaceUp()}
          data-testid={`surface-${entry.key}`}
        >
          {preview && <Preview drag={preview} scale={scale} color={toHex(api.style.color)} />}
        </div>
      </div>
    </div>
  );
}

function markBounds(item: Item) {
  if (item.kind !== 'mark') return { x: 0, y: 0, w: 0, h: 0 };
  const xs = item.quads.flatMap((q) => [q[0]!, q[2]!, q[4]!, q[6]!]);
  const ys = item.quads.flatMap((q) => [q[1]!, q[3]!, q[5]!, q[7]!]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

function Preview({
  drag,
  scale,
  color,
}: {
  drag: Extract<Drag, { kind: 'create' }>;
  scale: number;
  color: string;
}) {
  if (drag.tool === 'draw') {
    return (
      <svg
        className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
        aria-hidden="true"
      >
        <polyline
          points={drag.points.map(([x, y]) => `${x * scale},${y * scale}`).join(' ')}
          fill="none"
          stroke={color}
          strokeWidth={2}
        />
      </svg>
    );
  }
  const r = normRect(drag.start, drag.now);
  return (
    <div
      className="pointer-events-none absolute border-2 border-dashed border-brand-blue bg-brand-blue/10"
      style={{ left: r.x * scale, top: r.y * scale, width: r.w * scale, height: r.h * scale }}
    />
  );
}

function Handles({
  item,
  scale,
  onDown,
  onMove,
  onUp,
  label,
}: {
  item: BoxItem;
  scale: number;
  onDown: (e: PointerEvent<HTMLElement>, item: BoxItem, corner: 'nw' | 'ne' | 'sw' | 'se') => void;
  onMove: (e: PointerEvent<HTMLElement>) => void;
  onUp: () => void;
  label: string;
}) {
  const h = item.kind === 'text' ? Math.max(item.h, item.size * item.lineHeight) : item.h;
  const corners = (item.kind === 'text' ? ['ne', 'se'] : ['nw', 'ne', 'sw', 'se']) as (
    'nw' | 'ne' | 'sw' | 'se'
  )[];
  return (
    <>
      {corners.map((c) => (
        <div
          key={c}
          aria-label={label}
          data-handle={c}
          className="pointer-events-auto absolute size-3 touch-none rounded-sm border-2 border-brand-blue bg-white"
          style={{
            left: (c.includes('w') ? item.x : item.x + item.w) * scale - 6,
            top: (c.includes('n') ? item.y : item.y + h) * scale - 6,
            cursor: c === 'nw' || c === 'se' ? 'nwse-resize' : 'nesw-resize',
          }}
          onPointerDown={(e) => onDown(e, item, c)}
          onPointerMove={onMove}
          onPointerUp={onUp}
        />
      ))}
    </>
  );
}

function TextEditor({ item }: { item: TextItem }) {
  const t = useTranslations('editPdf.editor');
  const api = useEditor();
  const { scale } = api;
  const finish = (refocus: boolean) => {
    api.setEditing(null);
    if (!item.text.trim()) {
      api.set({ ...api.doc, items: api.doc.items.filter((i) => i.id !== item.id) }, false);
      return;
    }
    // After Escape, keep keyboard focus on the box, so arrow keys move it next.
    if (refocus)
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>(`[data-item-id="${item.id}"]`)?.focus(),
      );
  };
  return (
    <textarea
      autoFocus
      dir="auto"
      aria-label={t('textInput')}
      value={item.text}
      onChange={(e) => {
        const el = e.currentTarget;
        api.update(item.id, { text: el.value, h: el.scrollHeight / scale }, false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          finish(true);
        }
      }}
      onBlur={() => finish(false)}
      rows={1}
      className="absolute resize-none overflow-hidden border-0 bg-transparent p-0 outline-2 outline-offset-2 outline-brand-blue"
      style={{
        left: item.x * scale,
        top: item.y * scale,
        width: item.w * scale,
        height: Math.max(item.h, item.size * item.lineHeight) * scale,
        fontFamily: CSS_FAMILY[item.family],
        fontSize: item.size * scale,
        lineHeight: item.lineHeight,
        color: toHex(item.color),
        fontWeight: item.bold ? 700 : 400,
        fontStyle: item.italic ? 'italic' : 'normal',
        textAlign: item.align,
        caretColor: toHex(item.color),
      }}
    />
  );
}

/** Where a note's comment box goes: beside the icon, inside the page when it can. */
function bubbleStyle(item: NoteItem, scale: number) {
  return {
    left: (item.x + item.w + 4) * scale,
    top: item.y * scale,
    width: Math.max(180, 200 * Math.min(scale, 1.5)),
  };
}

function NoteBubble({ item }: { item: NoteItem }) {
  const { scale } = useEditor();
  return (
    <div
      className="pointer-events-none absolute z-10 rounded-md border border-black/10 bg-amber-50 p-2 text-sm whitespace-pre-wrap text-brand-ink shadow-md"
      style={bubbleStyle(item, scale)}
      dir="auto"
      data-testid="note-bubble"
    >
      {item.text}
    </div>
  );
}

function NoteEditor({ item }: { item: NoteItem }) {
  const t = useTranslations('editPdf.editor');
  const api = useEditor();
  const finish = (refocus: boolean) => {
    api.setEditing(null);
    if (refocus)
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>(`[data-item-id="${item.id}"]`)?.focus(),
      );
  };
  return (
    <textarea
      autoFocus
      dir="auto"
      aria-label={t('props.noteText')}
      placeholder={t('note.placeholder')}
      value={item.text}
      onChange={(e) => api.update(item.id, { text: e.currentTarget.value }, false)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          finish(true);
        }
      }}
      onBlur={() => finish(false)}
      rows={4}
      className="absolute z-10 resize-none rounded-md border border-black/20 bg-amber-50 p-2 text-sm text-brand-ink shadow-md outline-2 outline-brand-blue"
      style={bubbleStyle(item, api.scale)}
    />
  );
}

export const PageCanvas = memo(PageCanvasImpl);
