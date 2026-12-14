'use client';

import { useRef, useState, type DragEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { handOff } from './handoff';

/** The home page's upload boxes: a PDF dropped or picked here opens in Edit PDF. */
export function HeroDrop({ variant = 'blue' }: { variant?: 'blue' | 'orange' }) {
  const t = useTranslations('home');
  const locale = useLocale();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  const go = (file: File | undefined) => {
    if (!file) return;
    handOff(file);
    router.push(`/${locale}/edit-pdf`);
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    go(e.dataTransfer.files[0]);
  };

  const orange = variant === 'orange';
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
      data-testid={orange ? 'cta-drop' : 'hero-drop'}
      className={`group flex flex-col items-center gap-4 rounded-md border px-5 text-center transition-colors ${
        orange
          ? `border-[1.5px] border-dashed py-12 ${over ? 'border-brand-orange-strong bg-[#FFEDE5]' : 'border-brand-orange bg-[#FFF6F2] hover:bg-[#FFEDE5]'}`
          : `border-dashed pt-11 pb-8 ${over ? 'border-brand-blue bg-[#F6F9FF]' : 'border-[#C4C4C0] bg-white hover:border-brand-blue hover:bg-[#F6F9FF]'}`
      }`}
    >
      <svg
        width="48"
        height="48"
        viewBox="0 0 32 32"
        aria-hidden="true"
        className="ope-bob block flex-none"
      >
        <path
          d="M9 14H7a3 3 0 0 0-3 3v8a3 3 0 0 0 3 3h18a3 3 0 0 0 3-3v-8a3 3 0 0 0-3-3h-2M16 21V5M10 11l6-6 6 6"
          fill="none"
          stroke="#0E0F12"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect x="12" y="24" width="8" height="2" rx="1" fill={orange ? '#FF6B3D' : '#1D5BFF'} />
      </svg>
      <p className="text-[19px] font-bold">{t(orange ? 'cta.drop' : 'hero.drop')}</p>
      <button
        type="button"
        onClick={() => input.current?.click()}
        className={`rounded-md px-8 py-3 text-[15px] font-bold text-white transition-[background,transform] hover:-translate-y-px active:translate-y-px ${
          orange
            ? 'bg-brand-orange-strong hover:bg-[#b33a0b]'
            : 'bg-brand-blue hover:bg-brand-blue-dark'
        }`}
      >
        {t(orange ? 'cta.select' : 'hero.select')}
      </button>
      <p className="mt-2 text-[13px] text-[#5F636A]">{t(orange ? 'cta.note' : 'hero.note')}</p>
      <input
        ref={input}
        type="file"
        accept="application/pdf,.pdf"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-testid={orange ? 'cta-file-input' : 'hero-file-input'}
        onChange={(e) => go(e.target.files?.[0])}
      />
    </div>
  );
}
