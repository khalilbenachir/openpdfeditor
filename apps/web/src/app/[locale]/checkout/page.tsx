import { Checkout } from '@/account/Checkout';
import { AccountShell, accountMetadata, type LocaleParams } from '@/account/shell';

export const generateMetadata = accountMetadata('checkout', '/checkout');

export default async function Page({ params }: LocaleParams) {
  const { locale } = await params;
  return (
    <AccountShell locale={locale}>
      <Checkout />
    </AccountShell>
  );
}
