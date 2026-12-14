import type { ReactNode } from 'react';
import type { ToolPageId } from '@/tools/list';

const INK = '#0E0F12';
const BLUE = '#1D5BFF';
const ORANGE = '#FF6B3D';

type Glyph = { d: string; accent: ReactNode };

/** Outline icons with one blue or orange accent (the landing page's icon style). */
const GLYPHS: Record<ToolPageId, Glyph> = {
  edit: {
    d: 'M17 3H7a2 2 0 0 0-2 2v22a2 2 0 0 0 2 2h15a2 2 0 0 0 2-2v-3M17 3v7h7l-7-7ZM9 15h7M9 19h3M15 22l1-5L26 7l4 4-10 10-5 1Z',
    accent: <path d="m22 13 3-3 2 2-3 3Z" fill={ORANGE} />,
  },
  merge: {
    d: 'M3 4h6l4 4v7H3V4ZM19 4h6l4 4v7H19V4ZM9 18v2a4 4 0 0 0 4 4h6a4 4 0 0 0 4-4v-2M16 24v5M12 25l4 4 4-4',
    accent: <rect x="13" y="18" width="6" height="3" rx="1.5" fill={ORANGE} />,
  },
  split: {
    d: 'M3 6h7l3 3v17H3V6ZM10 6v3h3M19 6h7l3 3v17H19V6ZM26 6v3h3M6 14h4M6 18h4M22 14h4M22 18h4',
    accent: <rect x="15" y="3" width="2" height="26" rx="1" fill={ORANGE} />,
  },
  organize: {
    d: 'M17 6h6a3 3 0 0 1 3 3v3M22 9l4 4 4-4M15 26H9a3 3 0 0 1-3-3v-3M2 23l4-4 4 4',
    accent: (
      <>
        <rect x="3" y="4" width="10" height="12" rx="2" fill="none" stroke={INK} strokeWidth="2" />
        <rect
          x="19"
          y="16"
          width="10"
          height="12"
          rx="2"
          fill="none"
          stroke={INK}
          strokeWidth="2"
        />
        <rect x="6" y="7" width="4" height="5" rx="1" fill={BLUE} />
      </>
    ),
  },
  compress: {
    d: 'M3 10V5a2 2 0 0 1 2-2h5M22 3h5a2 2 0 0 1 2 2v5M29 22v5a2 2 0 0 1-2 2h-5M10 29H5a2 2 0 0 1-2-2v-5M5 5l7 7M7 12h5V7M27 5l-7 7M20 7v5h5M5 27l7-7M7 20h5v5M27 27l-7-7M20 25v-5h5',
    accent: <rect x="13" y="13" width="6" height="6" rx="1.5" fill={ORANGE} />,
  },
  sign: {
    d: 'M17 3H7a2 2 0 0 0-2 2v22a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2V13M17 3v7h7l-7-7ZM9 22c3-8 7-10 6-5-1 4-5 7-4 3 1-3 4-3 6 0 1 1 3 1 5-1',
    accent: <rect x="9" y="25" width="14" height="2" rx="1" fill={BLUE} />,
  },
  pdfToJpg: {
    d: 'M4 3h8l4 4v8M4 3v18h8M12 3v4h4M15 15h14v13H15V15ZM17 26l4-5 3 3 2-2 3 4',
    accent: <circle cx="25" cy="19" r="1.8" fill={ORANGE} />,
  },
  jpgToPdf: {
    d: 'M3 4h14v12H3V4ZM5 14l4-4 3 3 2-2 3 3M17 14h8l4 4v11H17V14ZM25 14v4h4',
    accent: <rect x="20" y="21" width="6" height="4" rx="1" fill={BLUE} />,
  },
  protect: {
    d: 'M15 29H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h10l7 7v5M17 3v7h7M17 19h12v10H17V19ZM19 19v-3a4 4 0 0 1 8 0v3',
    accent: <rect x="22" y="22" width="2" height="4" rx="1" fill={ORANGE} />,
  },
  unlock: {
    d: 'M15 29H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h10l7 7v5M17 3v7h7M17 19h12v10H17V19ZM19 19v-4a4 4 0 0 1 7.5-2',
    accent: <rect x="22" y="22" width="2" height="4" rx="1" fill={BLUE} />,
  },
  wordToPdf: {
    d: 'M3 4h7l4 4v10H3V4ZM10 4v4h4M18 14h7l4 4v10H18V14ZM25 14v4h4M18 5h5a3 3 0 0 1 3 3v2M23 7l3 3 3-3M14 27H9a3 3 0 0 1-3-3v-2M3 25l3-3 3 3',
    accent: <rect x="21" y="21" width="5" height="3" rx="1" fill={BLUE} />,
  },
};

export function ToolIcon({
  id,
  size = 30,
  className,
}: {
  id: ToolPageId;
  size?: number;
  className?: string;
}) {
  const g = GLYPHS[id];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      className={`block flex-none ${className ?? ''}`}
    >
      <path
        d={g.d}
        fill="none"
        stroke={INK}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {g.accent}
    </svg>
  );
}
