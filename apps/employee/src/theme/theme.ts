// Samarth design tokens (packages/design-tokens, generated from "Design System/") mapped to
// React Native. Never hard-code colours, sizes or fonts in screens: take them from here.
import {
  colors,
  radius,
  shadows,
  size,
  space,
  typeStyleFor,
  type ColorTokens,
  type ThemeName,
  type TypeStyleName,
} from '@samarth/design-tokens';
import type { Locale } from '@samarth/i18n';
import type { TextStyle } from 'react-native';

/**
 * Android selects custom fonts by family name, not by fontWeight, so each weight is its own
 * embedded file (app.json → expo-font plugin). Telugu UI leads with Noto Sans Telugu (DS README).
 */
const FONT_FILES = {
  sans: {
    400: 'NotoSans_400Regular',
    500: 'NotoSans_500Medium',
    600: 'NotoSans_600SemiBold',
    700: 'NotoSans_700Bold',
  },
  telugu: {
    400: 'NotoSansTelugu_400Regular',
    500: 'NotoSansTelugu_500Medium',
    600: 'NotoSansTelugu_600SemiBold',
    700: 'NotoSansTelugu_700Bold',
  },
} as const;

type Weight = keyof typeof FONT_FILES.sans;

function nearestWeight(w: number): Weight {
  if (w >= 700) return 700;
  if (w >= 600) return 600;
  if (w >= 500) return 500;
  return 400;
}

export function fontFamilyFor(family: 'sans' | 'telugu', weight: number, locale: Locale): string {
  const script = locale === 'te' || family === 'telugu' ? 'telugu' : 'sans';
  return FONT_FILES[script][nearestWeight(weight)];
}

/** A DS type style as a React Native text style for the active language. */
export function textStyle(name: TypeStyleName, locale: Locale, weight?: number): TextStyle {
  const t = typeStyleFor(name, locale);
  return {
    fontFamily: fontFamilyFor(t.family, weight ?? t.fontWeight, locale),
    fontSize: t.fontSize,
    lineHeight: t.lineHeight,
    letterSpacing: t.letterSpacing,
  };
}

export type Theme = {
  name: ThemeName;
  color: ColorTokens;
  space: typeof space;
  radius: typeof radius;
  size: typeof size;
  shadows: typeof shadows;
};

export function themeFor(name: ThemeName): Theme {
  return { name, color: colors[name], space, radius, size, shadows };
}
