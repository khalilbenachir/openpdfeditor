import { hasLocale } from 'next-intl';
import { getRequestConfig } from 'next-intl/server';
import en from '../../messages/en.json';
import { routing } from './routing';

type Messages = { [key: string]: string | Messages };

/** Fill keys missing from a translation with the English text. */
function withEnglishFallback(english: Messages, translated: Messages): Messages {
  const result: Messages = {};
  for (const [key, value] of Object.entries(english)) {
    const other = translated[key];
    if (typeof value === 'string') {
      result[key] = typeof other === 'string' ? other : value;
    } else {
      result[key] = withEnglishFallback(value, typeof other === 'object' ? other : {});
    }
  }
  return result;
}

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
  const translated = (await import(`../../messages/${locale}.json`)).default as Messages;
  return { locale, messages: withEnglishFallback(en, translated) };
});
