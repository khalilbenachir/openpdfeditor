'use client';

import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@ope/ui';
import { deleteSignature, listSignatures, saveSignature, type SavedSignature } from './drafts';
import { CSS_FAMILY } from './model';

type Picked = SavedSignature['item'];

/** Make near-white pixels transparent, so a photographed signature sits on the page. */
async function removeBackground(file: File): Promise<{ bytes: Uint8Array; aspect: number }> {
  const bitmap = await createImageBitmap(file);
  const max = 1200;
  const k = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * k);
  canvas.height = Math.round(bitmap.height * k);
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const light = (d[i]! + d[i + 1]! + d[i + 2]!) / 3;
    // Fade from opaque at 160 to transparent at 220, keeping anti-aliased edges soft.
    d[i + 3] = Math.round(d[i + 3]! * Math.min(1, Math.max(0, (220 - light) / 60)));
  }
  ctx.putImageData(img, 0, 0);
  const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), 'image/png'));
  return { bytes: new Uint8Array(await blob.arrayBuffer()), aspect: canvas.width / canvas.height };
}

export function SignatureDialog({
  label,
  onPick,
  onClose,
}: {
  label: 'signature' | 'initials';
  onPick: (item: Picked) => void;
  onClose: () => void;
}) {
  const t = useTranslations('editPdf.editor.sign');
  const ref = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<'draw' | 'type' | 'upload'>('draw');
  const [saved, setSaved] = useState<SavedSignature[]>([]);
  const [typed, setTyped] = useState('');
  const [strokes, setStrokes] = useState<[number, number][][]>([]);
  const [remember, setRemember] = useState(true);
  const pad = useRef<SVGSVGElement>(null);
  const drawing = useRef(false);
  const W = 480;
  const H = label === 'initials' ? 140 : 180;

  useEffect(() => {
    ref.current?.showModal();
    void listSignatures().then((all) => setSaved(all.filter((s) => s.label === label)));
  }, [label]);

  const point = (e: PointerEvent<SVGSVGElement>): [number, number] => {
    const r = pad.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H];
  };

  const finish = async (item: Picked) => {
    if (remember) {
      await saveSignature({ id: crypto.randomUUID(), label, item, savedAt: Date.now() }).catch(
        () => undefined,
      );
    }
    onPick(item);
  };

  const useDrawn = () => {
    const pts = strokes.flat();
    if (pts.length < 2) return;
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const x0 = Math.min(...xs);
    const y0 = Math.min(...ys);
    const w = Math.max(Math.max(...xs) - x0, 1);
    const h = Math.max(Math.max(...ys) - y0, 1);
    void finish({
      kind: 'ink',
      strokes: strokes.map((s) =>
        s.map(([x, y]) => [(x - x0) / w, (y - y0) / h] as [number, number]),
      ),
      aspect: w / h,
    });
  };

  const tabClass = (on: boolean) =>
    `rounded-md px-3 py-1.5 text-sm font-semibold ${on ? 'bg-brand-blue text-white' : 'hover:bg-black/5'}`;

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={onClose}
      aria-labelledby="sign-title"
      className="m-auto w-[min(560px,95vw)] rounded-xl p-0 shadow-xl backdrop:bg-black/40"
    >
      <div className="flex flex-col gap-4 p-5">
        <h2 id="sign-title" className="font-display text-xl font-extrabold">
          {label === 'initials' ? t('initialsTitle') : t('title')}
        </h2>

        {saved.length > 0 && (
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold">{t('saved')}</h3>
            <ul className="flex flex-wrap gap-2">
              {saved.map((s) => (
                <li
                  key={s.id}
                  className="flex items-center gap-1 rounded-md border border-black/15 p-1"
                >
                  <button
                    type="button"
                    className="rounded px-2 py-1 text-start hover:bg-black/5"
                    onClick={() => onPick(s.item)}
                    aria-label={t('useSaved')}
                    data-tip={t('useSaved')}
                  >
                    <SavedPreview item={s.item} />
                  </button>
                  <button
                    type="button"
                    className="rounded px-1 text-sm text-black/60 hover:bg-black/5"
                    aria-label={t('deleteSaved')}
                    data-tip={t('deleteSaved')}
                    onClick={() =>
                      void deleteSignature(s.id).then(() =>
                        setSaved((all) => all.filter((x) => x.id !== s.id)),
                      )
                    }
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div role="tablist" className="flex gap-1">
          {(['draw', 'type', 'upload'] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              className={tabClass(tab === k)}
              onClick={() => setTab(k)}
            >
              {t(`tabs.${k}`)}
            </button>
          ))}
        </div>

        {tab === 'draw' && (
          <div className="flex flex-col gap-2">
            <svg
              ref={pad}
              viewBox={`0 0 ${W} ${H}`}
              className="w-full touch-none rounded-lg border border-dashed border-black/30 bg-neutral-50"
              aria-label={t('drawArea')}
              role="img"
              data-testid="signature-pad"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                drawing.current = true;
                setStrokes((s) => [...s, [point(e)]]);
              }}
              onPointerMove={(e) => {
                if (!drawing.current) return;
                const p = point(e);
                setStrokes((s) => [...s.slice(0, -1), [...s[s.length - 1]!, p]]);
              }}
              onPointerUp={() => (drawing.current = false)}
            >
              {strokes.map((s, i) => (
                <polyline
                  key={i}
                  points={s.map((p) => p.join(',')).join(' ')}
                  fill="none"
                  stroke="#0e0f12"
                  strokeWidth={3}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}
            </svg>
            <div className="flex justify-between">
              <button
                type="button"
                className="text-sm font-semibold text-black/60 hover:underline"
                onClick={() => setStrokes([])}
              >
                {t('clear')}
              </button>
              <Button onClick={useDrawn} disabled={strokes.flat().length < 2}>
                {t('use')}
              </Button>
            </div>
          </div>
        )}

        {tab === 'type' && (
          <div className="flex flex-col gap-2">
            <label className="flex flex-col gap-1 text-sm font-semibold" htmlFor="typed-signature">
              {label === 'initials' ? t('typeInitials') : t('typeName')}
            </label>
            <input
              id="typed-signature"
              className="rounded-md border border-black/20 px-3 py-2"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="name"
            />
            <p
              className="min-h-14 rounded-lg bg-neutral-50 px-3 py-2 text-4xl"
              style={{ fontFamily: CSS_FAMILY.handwriting }}
              aria-hidden="true"
            >
              {typed}
            </p>
            <div className="flex justify-end">
              <Button
                onClick={() => typed.trim() && void finish({ kind: 'text', text: typed.trim() })}
                disabled={!typed.trim()}
              >
                {t('use')}
              </Button>
            </div>
          </div>
        )}

        {tab === 'upload' && (
          <label className="flex flex-col gap-2 text-sm">
            <span className="font-semibold">{t('uploadHint')}</span>
            <input
              type="file"
              accept="image/*"
              data-testid="signature-upload"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const { bytes, aspect } = await removeBackground(f);
                void finish({ kind: 'image', bytes, mime: 'image/png', aspect });
              }}
            />
          </label>
        )}

        <div className="flex items-center justify-between border-t border-black/10 pt-3">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-5 w-5 accent-brand-blue"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
            />
            {t('remember')}
          </label>
          <button
            type="button"
            className="min-h-10 rounded-md px-3 font-semibold hover:bg-black/5"
            onClick={() => ref.current?.close()}
          >
            {t('cancel')}
          </button>
        </div>
      </div>
    </dialog>
  );
}

function SavedPreview({ item }: { item: Picked }) {
  if (item.kind === 'text')
    return <span style={{ fontFamily: CSS_FAMILY.handwriting, fontSize: 24 }}>{item.text}</span>;
  if (item.kind === 'image') {
    const url = URL.createObjectURL(
      new Blob([item.bytes as Uint8Array<ArrayBuffer>], { type: item.mime }),
    );
    return <img src={url} alt="" className="h-8" />;
  }
  return (
    <svg
      viewBox="0 0 1 1"
      preserveAspectRatio="none"
      className="h-8"
      style={{ width: 32 * item.aspect }}
      aria-hidden="true"
    >
      {item.strokes.map((s, i) => (
        <polyline
          key={i}
          points={s.map((p) => p.join(',')).join(' ')}
          fill="none"
          stroke="#0e0f12"
          strokeWidth={0.04}
        />
      ))}
    </svg>
  );
}
