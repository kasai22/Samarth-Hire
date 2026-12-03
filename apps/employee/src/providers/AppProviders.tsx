// Theme (light/dark from the system, DS tokens) and language (English/Telugu) for the whole app.
import { DEFAULT_LOCALE, getMessages, isLocale, type Locale } from '@samarth/i18n';
import { getLocales } from 'expo-localization';
import { Storage as KvStore } from 'expo-sqlite/kv-store';
import { createContext, use, useMemo, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import { IntlProvider } from 'use-intl';

import { themeFor, type Theme } from '@/theme/theme';

const LOCALE_KEY = 'samarth.locale';
export const TIME_ZONE = 'Asia/Kolkata';

/** Saved choice first; otherwise Telugu if the phone is set to Telugu; otherwise English. */
export function initialLocale(saved: string | null, deviceLanguage: string | null): Locale {
  if (isLocale(saved)) return saved;
  return deviceLanguage === 'te' ? 'te' : DEFAULT_LOCALE;
}

type LocaleContextValue = { locale: Locale; setLocale: (next: Locale) => void };

const ThemeContext = createContext<Theme | null>(null);
const LocaleContext = createContext<LocaleContextValue | null>(null);

export function AppProviders({ children }: { children: ReactNode }) {
  const scheme = useColorScheme();
  const theme = useMemo(() => themeFor(scheme === 'dark' ? 'dark' : 'light'), [scheme]);

  const [locale, setLocaleState] = useState<Locale>(() =>
    initialLocale(KvStore.getItemSync(LOCALE_KEY), getLocales()[0]?.languageCode ?? null),
  );
  const localeValue = useMemo<LocaleContextValue>(
    () => ({
      locale,
      setLocale: (next) => {
        setLocaleState(next);
        KvStore.setItemSync(LOCALE_KEY, next); // not sensitive: plain storage is fine
      },
    }),
    [locale],
  );
  const messages = useMemo(() => {
    let missing = 0;
    const m = getMessages(locale, () => missing++);
    // English is the approved fallback (PRD §19); one summary line instead of one per key.
    if (__DEV__ && missing > 0) {
      console.info(`[i18n] ${missing} ${locale} strings pending native review; showing English`);
    }
    return m;
  }, [locale]);

  return (
    <ThemeContext value={theme}>
      <LocaleContext value={localeValue}>
        <IntlProvider locale={locale} messages={messages} timeZone={TIME_ZONE}>
          {children}
        </IntlProvider>
      </LocaleContext>
    </ThemeContext>
  );
}

export function useTheme(): Theme {
  const theme = use(ThemeContext);
  if (!theme) throw new Error('useTheme must be used inside <AppProviders>');
  return theme;
}

export function useLocale(): LocaleContextValue {
  const value = use(LocaleContext);
  if (!value) throw new Error('useLocale must be used inside <AppProviders>');
  return value;
}
