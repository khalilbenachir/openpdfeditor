import { AccountPage } from '@/account/AccountPage';
import { AccountShell, accountMetadata, type LocaleParams } from '@/account/shell';

export const generateMetadata = accountMetadata('account', '/account');

export default async function Page({ params }: LocaleParams) {
  const { locale } = await params;
  return (
    <AccountShell locale={locale} wide>
      <AccountPage />
    </AccountShell>
  );
}
