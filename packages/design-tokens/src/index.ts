import { generatedTokens } from './generated/tokens';

export { ICON_BODIES, type IconName } from './generated/icons';

export type ThemeName = 'light' | 'dark';
export type ColorTokens = { [K in keyof typeof generatedTokens.colors.light]: string };
export type TypeStyleName = keyof typeof generatedTokens.typography;

export const space = generatedTokens.space;
export const radius = generatedTokens.radius;
export const size = generatedTokens.size;
export const breakpoint = generatedTokens.breakpoint;
export const zIndex = generatedTokens.zIndex;
export const opacity = generatedTokens.opacity;
export const borderWidth = generatedTokens.borderWidth;
export const duration = generatedTokens.duration;
export const easing = generatedTokens.easing;
export const typography = generatedTokens.typography;
export const fontFamilies = generatedTokens.fontFamilies;

export const colors: Record<ThemeName, ColorTokens> = generatedTokens.colors;
export const shadows = generatedTokens.shadows;

/**
 * Telugu variants (DS: "Telugu uses the te- styles: same sizes, leading 1.6–1.75";
 * te-caption floors at 13px). Styles without a te- twin keep their size and take
 * the nearest te- leading ratio.
 */
const TE_TWIN: Partial<Record<TypeStyleName, TypeStyleName>> = {
  h1: 'teH1',
  h3: 'teH3',
  body: 'teBody',
  label: 'teLabel',
  button: 'teLabel',
  caption: 'teCaption',
};

export function typeStyleFor(name: TypeStyleName, language: 'en' | 'te') {
  const base = typography[name];
  if (language !== 'te' || name.startsWith('te')) return base;
  const twin = TE_TWIN[name];
  if (twin) {
    const t = typography[twin];
    // Buttons keep their 16px size but take Telugu leading.
    return name === 'button' ? { ...t, fontSize: base.fontSize, lineHeight: 28 } : t;
  }
  // display / h2 / body-lg / body-sm: same size, Telugu leading ≈ 1.6×.
  return { ...base, family: 'telugu' as const, lineHeight: Math.ceil(base.fontSize * 1.6) };
}
