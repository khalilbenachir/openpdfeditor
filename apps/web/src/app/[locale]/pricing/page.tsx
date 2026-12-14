import { getTranslations } from 'next-intl/server';
import { Pricing } from '@/account/Pricing';
import { AccountShell, accountMetadata, type LocaleParams } from '@/account/shell';

export const generateMetadata = accountMetadata('pricing', '/pricing');

export default async function Page({ params }: LocaleParams) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'account.pricing' });
  return (
    <AccountShell locale={locale} wide>
      <h1 className="text-center font-display text-5xl font-black tracking-tight">{t('title')}</h1>
      <p className="mx-auto mt-3 max-w-xl text-center text-lg text-brand-muted">{t('subtitle')}</p>
      <Pricing />
    </AccountShell>
  );
}
