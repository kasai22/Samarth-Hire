import { colors } from '@samarth/design-tokens';

import { fontFamilyFor, textStyle, themeFor } from './theme';

describe('theme', () => {
  it('uses the design-system palettes for light and dark', () => {
    expect(themeFor('light').color.brandGreen).toBe(colors.light.brandGreen);
    expect(themeFor('dark').color.surfaceCanvas).toBe(colors.dark.surfaceCanvas);
  });

  it('maps weights to the embedded font files', () => {
    expect(fontFamilyFor('sans', 400, 'en')).toBe('NotoSans_400Regular');
    expect(fontFamilyFor('sans', 700, 'en')).toBe('NotoSans_700Bold');
    expect(fontFamilyFor('sans', 600, 'te')).toBe('NotoSansTelugu_600SemiBold');
  });

  it('switches to the Telugu type styles (taller leading) in Telugu', () => {
    const en = textStyle('body', 'en');
    const te = textStyle('body', 'te');
    expect(en.fontFamily).toBe('NotoSans_400Regular');
    expect(te.fontFamily).toBe('NotoSansTelugu_400Regular');
    expect(te.fontSize).toBe(en.fontSize);
    expect(te.lineHeight!).toBeGreaterThan(en.lineHeight!);
  });
});
