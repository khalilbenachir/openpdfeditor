'use client';

import { useEffect, useState } from 'react';

type Tip = { text: string; x: number; y: number; side: 'below' | 'end' };

/**
 * Hover and focus labels for icon buttons. Any element with `data-tip="…"` gets a
 * small label below it (or beside it with `data-tip-side="end"`, for the tool rail)
 * as soon as the pointer is over it or it gets keyboard focus. One listener for the
 * whole page, so buttons only need the attribute.
 */
export function Tooltips() {
  const [tip, setTip] = useState<Tip | null>(null);

  useEffect(() => {
    let current: HTMLElement | null = null;
    const show = (el: HTMLElement | null) => {
      const target = el?.closest<HTMLElement>('[data-tip]') ?? null;
      if (target === current) return;
      current = target;
      if (!target || !target.dataset.tip) return setTip(null);
      const r = target.getBoundingClientRect();
      const rtl = getComputedStyle(target).direction === 'rtl';
      const side = target.dataset.tipSide === 'end' ? 'end' : 'below';
      setTip({
        text: target.dataset.tip,
        side,
        // Keep labels under buttons at the screen edge on screen.
        x:
          side === 'end'
            ? rtl
              ? r.left - 8
              : r.right + 8
            : Math.min(Math.max(r.left + r.width / 2, 70), window.innerWidth - 70),
        y: side === 'end' ? r.top + r.height / 2 : r.bottom + 6,
      });
    };
    const over = (e: PointerEvent) => e.pointerType !== 'touch' && show(e.target as HTMLElement);
    const focus = (e: FocusEvent) =>
      (e.target as HTMLElement).matches?.(':focus-visible') && show(e.target as HTMLElement);
    const hide = () => {
      current = null;
      setTip(null);
    };
    document.addEventListener('pointerover', over);
    document.addEventListener('focusin', focus);
    document.addEventListener('focusout', hide);
    document.addEventListener('pointerdown', hide);
    window.addEventListener('scroll', hide, true);
    return () => {
      document.removeEventListener('pointerover', over);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('focusout', hide);
      document.removeEventListener('pointerdown', hide);
      window.removeEventListener('scroll', hide, true);
    };
  }, []);

  if (!tip) return null;
  const rtl = typeof document !== 'undefined' && document.documentElement.dir === 'rtl';
  return (
    <div
      role="tooltip"
      data-testid="tooltip"
      className="pointer-events-none fixed z-[100] max-w-64 rounded-md bg-brand-ink px-2 py-1 text-xs font-semibold whitespace-nowrap text-white shadow-lg"
      style={{
        left: tip.x,
        top: tip.y,
        transform:
          tip.side === 'end' ? `translate(${rtl ? '-100%' : '0'}, -50%)` : 'translateX(-50%)',
      }}
    >
      {tip.text}
    </div>
  );
}
