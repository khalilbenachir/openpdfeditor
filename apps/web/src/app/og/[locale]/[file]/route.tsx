/* eslint-disable i18next/no-literal-string -- image markup, the words come from the message files */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import { getTranslations } from 'next-intl/server';
import { directionOf, locales, type Locale } from '@/i18n/routing';
import { TOOL_PAGES } from '@/tools/list';

/** Open Graph pictures (1200×630), one per page and language, made at build time. */
export const dynamic = 'force-static';
export const dynamicParams = false;

const PAGES = ['home', 'blog', 'privacy', 'pricing', ...TOOL_PAGES.map((t) => t.slug)] as const;

export function generateStaticParams() {
  return locales.flatMap((locale) => PAGES.map((p) => ({ locale, file: `${p}.png` })));
}

const font = (pkg: string, file: string) =>
  readFileSync(join(process.cwd(), 'node_modules/@fontsource', pkg, 'files', file));

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ locale: string; file: string }> },
) {
  const { locale, file } = await params;
  const page = file.replace(/\.png$/, '');
  const t = await getTranslations({ locale });
  const tool = TOOL_PAGES.find((x) => x.slug === page);
  const title = tool
    ? t(`${tool.ns}.title`)
    : page === 'blog'
      ? t('blog.title')
      : page === 'privacy'
        ? t('privacyPage.title')
        : page === 'pricing'
          ? t('account.pricing.title')
          : t('home.hero.title');
  const subtitle = tool
    ? t(`${tool.ns}.subtitle`)
    : page === 'blog'
      ? t('blog.subtitle')
      : page === 'privacy'
        ? t('privacyPage.metaDescription')
        : page === 'pricing'
          ? t('account.pricing.subtitle')
          : t('home.hero.subtitle');
  const rtl = directionOf(locale as Locale) === 'rtl';
  // The image renderer has no bidi support: lay Arabic out word by word, right to left.
  const words = (text: string, gap: number) =>
    rtl ? (
      <div
        style={{ display: 'flex', flexDirection: 'row-reverse', flexWrap: 'wrap', columnGap: gap }}
      >
        {text.split(/\s+/).map((w, i) => (
          <span key={i}>{w}</span>
        ))}
      </div>
    ) : (
      text
    );

  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        background: '#FFFFFF',
        padding: '64px 72px',
        fontFamily: rtl ? 'IBM Plex Sans Arabic, Inter Tight' : 'Inter Tight',
        color: '#0E0F12',
        borderBottom: '18px solid #1D5BFF',
      }}
    >
      <div
        style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 40, fontWeight: 800 }}
      >
        <svg width="56" height="56" viewBox="0 0 64 64">
          <path fill="#1D5BFF" d="M18 6H36L52 22V52Q52 58 46 58H18Q12 58 12 52V12Q12 6 18 6Z" />
          <path fill="#FFFFFF" d="M36 6V22H52Z" />
        </svg>
        <div style={{ display: 'flex', letterSpacing: '-0.04em', fontFamily: 'Inter Tight' }}>
          <span>Open</span>
          <span style={{ color: '#1D5BFF' }}>PDF</span>
          <span>Editor</span>
        </div>
      </div>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 22,
          alignItems: rtl ? 'flex-end' : 'flex-start',
          textAlign: rtl ? 'right' : 'left',
        }}
      >
        <div
          style={{
            fontSize: tool ? 96 : 72,
            fontWeight: 900,
            lineHeight: rtl ? 1.3 : 1.05,
            letterSpacing: rtl ? 0 : '-0.035em',
            maxWidth: 1050,
            display: 'flex',
          }}
        >
          {words(title, 22)}
        </div>
        {/* Arabic word widths are measured unshaped, so long Arabic lines space badly: title only. */}
        {!rtl && (
          <div
            style={{
              fontSize: 34,
              fontWeight: 700,
              color: '#5C5F66',
              lineHeight: 1.4,
              maxWidth: 1000,
              display: 'flex',
            }}
          >
            {words(subtitle, 10)}
          </div>
        )}
      </div>
      <div style={{ display: 'flex', gap: 10 }}>
        <div style={{ width: 64, height: 10, borderRadius: 5, background: '#FF6B3D' }} />
        <div style={{ width: 28, height: 10, borderRadius: 5, background: '#1D5BFF' }} />
      </div>
    </div>,
    {
      width: 1200,
      height: 630,
      fonts: [
        {
          name: 'Inter Tight',
          data: font('inter-tight', 'inter-tight-latin-800-normal.woff'),
          weight: 800,
        },
        {
          name: 'Inter Tight',
          data: font('inter-tight', 'inter-tight-latin-900-normal.woff'),
          weight: 900,
        },
        {
          name: 'Inter Tight',
          data: font('inter-tight', 'inter-tight-latin-700-normal.woff'),
          weight: 700,
        },
        {
          name: 'IBM Plex Sans Arabic',
          data: font('ibm-plex-sans-arabic', 'ibm-plex-sans-arabic-arabic-700-normal.woff'),
          weight: 900,
        },
        {
          name: 'IBM Plex Sans Arabic',
          data: font('ibm-plex-sans-arabic', 'ibm-plex-sans-arabic-arabic-600-normal.woff'),
          weight: 700,
        },
      ],
    },
  );
}
