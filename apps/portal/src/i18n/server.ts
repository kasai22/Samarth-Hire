import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { createTranslator } from 'use-intl/core';
import { DEFAULT_LOCALE, getMessages, isLocale, type Locale, type Messages } from '@samarth/i18n';
import { logger } from '@/server/logger';

/** Cookie holding the UI language. Signed-in users' choice is also saved to profiles (slice S1). */
export const LOCALE_COOKIE = 'sam-locale';

export const getLocale = cache(async (): Promise<Locale> => {
  const value = (await cookies()).get(LOCALE_COOKIE)?.value;
  return isLocale(value) ? value : DEFAULT_LOCALE;
});

const missing = new Set<string>();

/** Catalog for a locale; untranslated Telugu keys fall back to English and are logged once. */
export function messagesFor(locale: Locale): Messages {
  return getMessages(locale, (key) => {
    if (!missing.has(key)) {
      missing.add(key);
      logger.debug('i18n.missing_key', { locale, key });
    }
  });
}

export const getTranslator = cache(async () => {
  const locale = await getLocale();
  return createTranslator({ locale, messages: messagesFor(locale) });
});
