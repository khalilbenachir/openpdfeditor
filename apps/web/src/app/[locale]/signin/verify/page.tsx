import { VerifyLink } from '@/account/SignIn';
import { AccountShell, accountMetadata, type LocaleParams } from '@/account/shell';

export const generateMetadata = accountMetadata('signin', '/signin/verify');

export default async function Page({ params }: LocaleParams) {
  const { locale } = await params;
  return (
    <AccountShell locale={locale}>
      <VerifyLink />
    </AccountShell>
  );
}
