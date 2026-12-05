import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { ICON_BODIES, colors, shadows, size, space, typeStyleFor, typography } from '../src';

describe('design tokens', () => {
  it('match the design system source exactly (drift check)', () => {
    expect(() =>
      execFileSync(process.execPath, ['../../scripts/sync-design-system.mjs', '--check'], {
        stdio: 'pipe',
      }),
    ).not.toThrow();
  });

  it('keeps brand colours and resolves aliases per theme', () => {
    expect(colors.light.brandGreen).toBe('#013a22');
    expect(colors.light.brandGold).toBe('#fcaa01');
    expect(colors.light.surfaceCanvas).toBe('#fcf7ef');
    expect(colors.light.textLink).toBe('#013a22'); // alias {brand-green}
    expect(colors.dark.textLink).toBe('#4cb880');
    expect(colors.light.onGold).toBe('#1a2420'); // never white on gold
  });

  it('exposes Android sizing rules', () => {
    expect(size.touchMin).toBe(48);
    expect(size.controlLg).toBe(52);
    expect(space[4]).toBe(16);
    expect(shadows.light.sm.elevation).toBe(1);
  });

  it('keeps candidate body copy at or above 16px and Telugu caption at 13px', () => {
    expect(typography.body.fontSize).toBe(16);
    expect(typeStyleFor('caption', 'te').fontSize).toBe(13);
    expect(typeStyleFor('body', 'te').lineHeight).toBeGreaterThan(typography.body.lineHeight);
    expect(typeStyleFor('h2', 'te').family).toBe('telugu');
  });

  it('ships all 49 icons including the status glyphs', () => {
    expect(Object.keys(ICON_BODIES)).toHaveLength(49);
    for (const n of [
      'send',
      'star',
      'phone',
      'calendar',
      'check',
      'minus-circle',
      'shield-check',
      'rupee',
    ] as const) {
      expect(ICON_BODIES[n]).toBeTruthy();
    }
  });
});
