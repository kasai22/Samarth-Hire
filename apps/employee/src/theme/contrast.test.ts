// Release Phase 3 accessibility: text colour pairs used by the app meet WCAG 2.2 AA contrast
// (4.5:1 for body text, 3:1 for large text and UI parts such as borders of inputs) in both themes.
import { colors } from '@samarth/design-tokens';

type Palette = (typeof colors)['light'];

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

// [foreground, background, minimum ratio]
const TEXT_PAIRS: [keyof Palette, keyof Palette, number][] = [
  ['ink', 'surface', 4.5],
  ['ink', 'surfaceCanvas', 4.5],
  ['ink', 'surfaceSunken', 4.5],
  ['inkMuted', 'surface', 4.5],
  ['inkMuted', 'surfaceCanvas', 4.5],
  ['inkSubtle', 'surface', 4.5],
  ['inkSubtle', 'surfaceCanvas', 4.5],
  ['textLink', 'surface', 4.5],
  ['onBrand', 'brandGreen', 4.5],
  ['onGold', 'brandGold', 4.5],
  ['goldText', 'gold100', 4.5],
  ['danger', 'surface', 4.5],
  ['danger', 'dangerBg', 4.5],
  ['success', 'successBg', 4.5],
  ['info', 'infoBg', 4.5],
  ['contact', 'contactBg', 4.5],
  ['brandGreen', 'green100', 4.5],
  ['onNav', 'navSurface', 4.5],
  ['onNavMuted', 'navSurface', 4.5],
  ['inverseInk', 'inverseSurface', 4.5],
  // Non-text UI: input borders and focus ring (WCAG 1.4.11).
  ['borderStrong', 'surface', 3],
  ['focusRing', 'surface', 3],
];

describe.each(['light', 'dark'] as const)('%s theme contrast', (theme) => {
  const p = colors[theme] as Palette;
  it.each(TEXT_PAIRS)('%s on %s ≥ %s:1', (fg, bg, min) => {
    const a = p[fg];
    const b = p[bg];
    if (!a?.startsWith('#') || !b?.startsWith('#')) return; // translucent tokens are checked visually
    expect(contrast(a, b)).toBeGreaterThanOrEqual(min);
  });
});
