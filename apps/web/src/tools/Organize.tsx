'use client';

import { useEffect, useRef } from 'react';
import { useTranslations } from 'next-intl';
import type { OptionsProps } from './ToolApp';
import { IconButton } from './ToolApp';
import { Thumb } from './Thumb';

type Rotation = 0 | 90 | 180 | 270;

export type OrganizePageEntry = {
  key: string;
  /** Page of the file (0-based), or null for a blank page. */
  source: number | null;
  size: [number, number];
  rotate: Rotation;
};
export type OrganizeOptions = { fileId: string; pages: OrganizePageEntry[] };

const THUMB = 140;
const A4: [number, number] = [595.28, 841.89];
let blanks = 0;

/** Page grid: reorder (buttons or drag), rotate, delete, add blank pages. */
export function OrganizeWorkspace({
  options,
  setOptions,
  files,
  client,
}: OptionsProps<OrganizeOptions>) {
  const t = useTranslations('tools.organize');
  const file = files[0]!;
  const dragFrom = useRef<number | null>(null);

  // Start with every page once the file is open.
  useEffect(() => {
    if (file.locked || !file.sizes || options.fileId === file.id) return;
    setOptions({
      fileId: file.id,
      pages: file.sizes.map((size, i) => ({ key: `p${i}`, source: i, size, rotate: 0 })),
    });
  }, [file, options.fileId, setOptions]);

  if (file.locked || options.fileId !== file.id) return null;
  const { pages } = options;
  const set = (next: OrganizePageEntry[]) => setOptions({ ...options, pages: next });
  const move = (from: number, to: number) => {
    if (to < 0 || to >= pages.length || from === to) return;
    const next = [...pages];
    const [p] = next.splice(from, 1);
    next.splice(to, 0, p!);
    set(next);
  };
  const turn = (i: number, by: 90 | -90) =>
    set(
      pages.map((p, k) =>
        k === i ? { ...p, rotate: ((((p.rotate + by) % 360) + 360) % 360) as Rotation } : p,
      ),
    );
  const addBlank = () =>
    set([
      ...pages,
      { key: `b${blanks++}`, source: null, size: pages.at(-1)?.size ?? A4, rotate: 0 },
    ]);
  const turnAll = (by: 90 | -90) =>
    set(pages.map((p) => ({ ...p, rotate: ((((p.rotate + by) % 360) + 360) % 360) as Rotation })));

  const bar = 'min-h-10 rounded-md px-3 text-sm font-semibold hover:bg-black/5';
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-1" role="toolbar" aria-label={t('allPages')}>
        <button type="button" className={bar} onClick={() => turnAll(-90)}>
          {t('rotateAllLeft')}
        </button>
        <button type="button" className={bar} onClick={() => turnAll(90)}>
          {t('rotateAllRight')}
        </button>
        <button type="button" className={bar} onClick={addBlank}>
          {t('addBlank')}
        </button>
        <button type="button" className={bar} onClick={() => setOptions({ fileId: '', pages: [] })}>
          {t('reset')}
        </button>
        <span className="ms-auto text-sm text-black/60" aria-live="polite">
          {t('count', { count: pages.length })}
        </span>
      </div>
      <ol
        className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3"
        data-testid="page-grid"
      >
        {pages.map((p, i) => {
          const n = i + 1;
          const name = p.source === null ? t('blank') : t('page', { number: p.source + 1 });
          const turned = p.rotate % 180 !== 0;
          const [w, h] = turned ? [p.size[1], p.size[0]] : p.size;
          const k = (THUMB - 8) / Math.max(w, h);
          return (
            <li
              key={p.key}
              data-position={n}
              data-source={p.source === null ? 'blank' : p.source + 1}
              data-rotate={p.rotate}
              draggable
              onDragStart={(e) => {
                dragFrom.current = i;
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (dragFrom.current !== null) move(dragFrom.current, i);
                dragFrom.current = null;
              }}
              className="flex cursor-grab flex-col items-center gap-1 rounded-xl bg-white p-2 shadow-sm ring-1 ring-black/10"
            >
              <div
                className="flex items-center justify-center"
                style={{ width: THUMB, height: THUMB }}
                aria-hidden="true"
              >
                {p.source === null ? (
                  <div
                    className="bg-white shadow-sm ring-1 ring-black/20"
                    style={{ width: w * k, height: h * k }}
                  />
                ) : (
                  <Thumb
                    client={client}
                    fileKey={file.id}
                    page={p.source}
                    max={THUMB - 8}
                    rotate={p.rotate}
                  />
                )}
              </div>
              <p className="text-sm">
                <span className="font-semibold tabular-nums">{n}</span>
                <span className="text-black/60"> · {name}</span>
              </p>
              <div className="flex flex-wrap justify-center">
                <IconButton
                  label={t('moveEarlier', { number: n })}
                  icon="left"
                  onClick={() => move(i, i - 1)}
                  disabled={i === 0}
                />
                <IconButton
                  label={t('rotateLeft', { number: n })}
                  icon="rotateLeft"
                  onClick={() => turn(i, -90)}
                />
                <IconButton
                  label={t('rotateRight', { number: n })}
                  icon="rotateRight"
                  onClick={() => turn(i, 90)}
                />
                <IconButton
                  label={t('delete', { number: n })}
                  icon="remove"
                  onClick={() => set(pages.filter((_, k2) => k2 !== i))}
                />
                <IconButton
                  label={t('moveLater', { number: n })}
                  icon="right"
                  onClick={() => move(i, i + 1)}
                  disabled={i === pages.length - 1}
                />
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
