// Design-system primitives for Android: Text, Icon, Button, Banner, EmptyState, LanguageSwitch.
// Specs: "Design System/components/<Name>/README.md" + components/bundle.css (sm-* classes).
import { ICON_BODIES, type IconName, type TypeStyleName } from '@samarth/design-tokens';
import { LOCALES, type Locale } from '@samarth/i18n';
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  Text as RNText,
  View,
  type StyleProp,
  type TextProps as RNTextProps,
  type TextStyle,
} from 'react-native';
import { SvgXml } from 'react-native-svg';
import { useTranslations } from 'use-intl';

import { useLocale, useTheme } from '@/providers/AppProviders';
import { textStyle } from '@/theme/theme';

type TextProps = RNTextProps & {
  variant?: TypeStyleName;
  tone?: 'ink' | 'inkMuted' | 'inkSubtle' | 'brandGreen' | 'onBrand' | 'onNav' | 'danger';
  /** Overrides the style's weight (Android picks the embedded font file per weight). */
  weight?: 400 | 500 | 600 | 700;
  style?: StyleProp<TextStyle>;
};

/** Text in a DS type style, with the Telugu twin style when the app is in Telugu. */
export function Text({ variant = 'body', tone = 'ink', weight, style, ...rest }: TextProps) {
  const { locale } = useLocale();
  const { color } = useTheme();
  const base = textStyle(variant, locale, weight);
  return <RNText {...rest} style={[base, { color: color[tone] }, style]} />;
}

/** DS icon (24×24 stroke icons from "Design System/assets/Icons"). Decorative unless labelled. */
export function Icon({ name, size = 24, color }: { name: IconName; size?: number; color: string }) {
  const xml = `<svg viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON_BODIES[name]}</svg>`;
  return (
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <SvgXml xml={xml} width={size} height={size} />
    </View>
  );
}

/**
 * sm-btn: primary (one per screen), secondary, ghost (low-emphasis, e.g. "Skip", "Resend OTP") or
 * danger; lg = 52px, the Android candidate size. Loading keeps the label for screen readers and
 * blocks double taps.
 */
export function Button({
  label,
  onPress,
  variant = 'primary',
  icon,
  loading = false,
  disabled = false,
  testID,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  testID?: string;
  /** Spoken label when the visible one needs context (e.g. "Edit: Location"). */
  accessibilityLabel?: string;
}) {
  const { color, size, space, radius } = useTheme();
  const inactive = disabled || loading;
  const palette = {
    primary: {
      fg: color.onBrand,
      bg: color.brandGreen,
      pressed: color.brandGreenPressed,
      border: color.brandGreen,
    },
    secondary: {
      fg: color.brandGreen,
      bg: color.surface,
      pressed: color.green050,
      border: color.brandGreen,
    },
    ghost: {
      fg: color.brandGreen,
      bg: 'transparent',
      pressed: color.green050,
      border: 'transparent',
    },
    danger: { fg: color.danger, bg: color.surface, pressed: color.dangerBg, border: color.danger },
  }[variant];
  const fg = disabled ? color.disabledFg : palette.fg;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => ({
        minHeight: size.controlLg,
        paddingHorizontal: space[6],
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: disabled ? color.disabledBg : palette.border,
        backgroundColor: disabled
          ? color.disabledBg
          : pressed && !inactive
            ? palette.pressed
            : palette.bg,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: space[2],
      })}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : icon ? (
        <Icon name={icon} size={size.iconMd} color={fg} />
      ) : null}
      <Text variant="button" style={{ color: fg }}>
        {label}
      </Text>
    </Pressable>
  );
}

/** sm-banner (info / success / warning / danger): persistent system message at the top of the content. */
export function Banner({
  tone,
  icon,
  title,
  body,
}: {
  tone: 'info' | 'success' | 'warning' | 'danger';
  icon: IconName;
  title: string;
  body?: string;
}) {
  const { color, space, radius } = useTheme();
  const palette = {
    info: { bg: color.infoBg, fg: color.info },
    success: { bg: color.successBg, fg: color.success },
    warning: { bg: color.gold100, fg: color.goldText },
    danger: { bg: color.dangerBg, fg: color.danger },
  }[tone];
  return (
    <View
      accessibilityRole={tone === 'danger' ? 'alert' : 'summary'}
      style={{
        flexDirection: 'row',
        gap: space[3],
        padding: space[3],
        paddingHorizontal: space[4],
        borderRadius: radius.md,
        backgroundColor: palette.bg,
      }}
    >
      <Icon name={icon} size={20} color={palette.fg} />
      <View style={{ flex: 1 }}>
        <Text variant="label" style={{ color: palette.fg }}>
          {title}
        </Text>
        {body ? <Text variant="bodySm">{body}</Text> : null}
      </View>
    </View>
  );
}

/** sm-empty: icon tile → title (h3) → one-line body (body-sm, muted) → one action. */
export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: IconName;
  title: string;
  body: string;
  action?: ReactNode;
}) {
  const { color, space, radius } = useTheme();
  return (
    <View
      style={{
        alignItems: 'center',
        paddingVertical: space[10],
        paddingHorizontal: space[6],
        maxWidth: 360,
        alignSelf: 'center',
        gap: space[2],
      }}
    >
      <View
        style={{
          width: 72,
          height: 72,
          borderRadius: radius.lg,
          backgroundColor: color.green100,
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: space[2],
        }}
      >
        <Icon name={icon} size={32} color={color.brandGreen} />
      </View>
      <Text variant="h3" accessibilityRole="header" style={{ textAlign: 'center' }}>
        {title}
      </Text>
      <Text variant="bodySm" tone="inkMuted" style={{ textAlign: 'center' }}>
        {body}
      </Text>
      {action ? <View style={{ marginTop: space[4], alignSelf: 'stretch' }}>{action}</View> : null}
    </View>
  );
}

/** sm-lang: each option labelled in its own language ("తెలుగు", never "Telugu"). */
export function LanguageSwitch() {
  const { locale, setLocale } = useLocale();
  const { color, space, radius } = useTheme();
  const t = useTranslations('common.languageName');
  return (
    <View
      accessibilityRole="radiogroup"
      style={{
        flexDirection: 'row',
        alignSelf: 'flex-start',
        padding: 4,
        gap: 4,
        borderRadius: radius.pill,
        borderWidth: 1,
        borderColor: color.border,
        backgroundColor: color.surfaceSunken,
      }}
    >
      {LOCALES.map((option: Locale) => {
        const selected = option === locale;
        return (
          <Pressable
            key={option}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            accessibilityLanguage={option === 'te' ? 'te-IN' : 'en-IN'}
            onPress={() => setLocale(option)}
            hitSlop={{ top: 4, bottom: 4 }}
            style={{
              minHeight: 40,
              minWidth: 72,
              paddingHorizontal: space[4],
              borderRadius: radius.pill,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: selected ? color.brandGreen : 'transparent',
            }}
          >
            <RNText
              style={[
                textStyle('label', option),
                { color: selected ? color.onBrand : color.inkMuted },
              ]}
            >
              {t(option)}
            </RNText>
          </Pressable>
        );
      })}
    </View>
  );
}

/** DS ListItem (Android): leading icon, label, optional value, chevron. One 48dp+ touch target. */
export function ListRow({
  icon,
  label,
  value,
  onPress,
  tone = 'ink',
  testID,
}: {
  icon: IconName;
  label: string;
  value?: string | null;
  onPress: () => void;
  tone?: 'ink' | 'danger';
  testID?: string;
}) {
  const { color, space, size } = useTheme();
  const fg = tone === 'danger' ? color.danger : color.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}, ${value}` : label}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => ({
        minHeight: size.touchMin + 8,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[3],
        paddingHorizontal: space[4],
        paddingVertical: space[2],
        backgroundColor: pressed ? color.surfaceSunken : 'transparent',
      })}
    >
      <Icon name={icon} size={22} color={tone === 'danger' ? color.danger : color.brandGreen} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="body" weight={500} style={{ color: fg }}>
          {label}
        </Text>
        {value ? (
          <Text variant="bodySm" tone="inkMuted" numberOfLines={1}>
            {value}
          </Text>
        ) : null}
      </View>
      <Icon name="chevron-right" size={20} color={color.inkSubtle} />
    </Pressable>
  );
}

/** Segmented control (pill tabs) for switching lists in place, e.g. All / Saved, Active / Closed. */
export function Segments<V extends string>({
  value,
  options,
  onChange,
}: {
  value: V;
  options: { value: V; label: string }[];
  onChange: (v: V) => void;
}) {
  const { color, space, radius } = useTheme();
  return (
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: 'row',
        padding: 4,
        gap: 4,
        borderRadius: radius.pill,
        backgroundColor: color.surfaceSunken,
      }}
    >
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onChange(o.value)}
            hitSlop={{ top: 4, bottom: 4 }}
            testID={`segment-${o.value}`}
            style={{
              flex: 1,
              minHeight: 40,
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: space[3],
              borderRadius: radius.pill,
              backgroundColor: selected ? color.surface : 'transparent',
            }}
          >
            <Text variant="label" style={{ color: selected ? color.brandGreen : color.inkMuted }}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
