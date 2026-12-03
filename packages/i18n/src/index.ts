import en from '../messages/en.json';
import te from '../messages/te.json';

export type Locale = 'en' | 'te';
export const LOCALES: readonly Locale[] = ['en', 'te'];
export const DEFAULT_LOCALE: Locale = 'en';

export type Messages = typeof en;
/** Telugu catalog: same shape, but values may be null while pending native review (D-43). */
type Nullable<T> = { [K in keyof T]: T[K] extends string ? string | null : Nullable<T[K]> };
type TeMessages = Nullable<Messages>;

export function isLocale(v: unknown): v is Locale {
  return v === 'en' || v === 'te';
}

function fill(
  base: Record<string, unknown>,
  over: Record<string, unknown> | undefined,
  path: string,
  onMissing: (key: string) => void,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(base)) {
    const key = path ? `${path}.${k}` : k;
    const o = over?.[k];
    if (v !== null && typeof v === 'object') {
      out[k] = fill(
        v as Record<string, unknown>,
        o as Record<string, unknown> | undefined,
        key,
        onMissing,
      );
    } else if (typeof o === 'string' && o.trim() !== '') {
      out[k] = o;
    } else {
      onMissing(key);
      out[k] = v; // approved fallback: English, never a raw key (PRD §19)
    }
  }
  return out;
}

/** Overlays a (possibly partial) translation on the English catalog, reporting each fallback. */
export function withEnglishFallback(
  translation: unknown,
  onMissing: (key: string) => void = () => {},
): Messages {
  return fill(en, translation as Record<string, unknown>, '', onMissing) as Messages;
}

/**
 * Messages for a locale, with English fallback for any untranslated key.
 * `onMissing` lets apps log missing keys for correction (PRD §19 "log missing localization key").
 */
export function getMessages(locale: Locale, onMissing: (key: string) => void = () => {}): Messages {
  if (locale === 'en') return en;
  return withEnglishFallback(te as TeMessages, onMissing);
}

export { en as englishMessages };
