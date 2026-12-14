import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { toolPage, type ToolPageId } from '@/tools/list';
import { pageMetadata } from './seo';
import { SiteFooter } from './SiteFooter';
import { SiteHeader } from './SiteHeader';
import { ToolSeo } from './ToolSeo';

type Params = { params: Promise<{ locale: string }> };

/** generateMetadata for a tool page. */
export function toolMetadata(id: ToolPageId) {
  return async ({ params }: Params): Promise<Metadata> => {
    const { locale } = await params;
    const tool = toolPage(id);
    const t = await getTranslations({ locale });
    return pageMetadata({
      locale,
      path: `/${tool.slug}`,
      title: t(`${tool.ns}.metaTitle`),
      description: t(`seo.${id}.intro`),
      image: `/og/${locale}/${tool.slug}.png`,
    });
  };
}

/** Header, the tool, the text under it and the footer. */
export async function ToolRoute({
  params,
  id,
  render,
}: Params & {
  id: ToolPageId;
  render: (chrome: { header: ReactNode; content: ReactNode; footer: ReactNode }) => ReactNode;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  return render({
    header: <SiteHeader locale={locale} />,
    content: <ToolSeo locale={locale} id={id} />,
    footer: <SiteFooter locale={locale} />,
  });
}
