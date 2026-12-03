// Design-system primitives for Android: Text, Icon, Button, Banner, EmptyState, LanguageSwitch.
// Specs: "Design System/components/<Name>/README.md" + components/bundle.css (sm-* classes).
import { ICON_BODIES, type IconName, type TypeStyleName } from '@samarth/design-tokens';
import { LOCALES, type Locale } from '@samarth/i18n';
import type { ReactNode } from 'react';
import {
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

/** sm-btn: primary (one per screen) or secondary; lg = 52px, the Android candidate size. */
export function Button({
  label,
  onPress,
  variant = 'primary',
  icon,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary';
  icon?: IconName;
}) {
  const { color, size, space, radius } = useTheme();
  const fg = variant === 'primary' ? color.onBrand : color.brandGreen;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: size.controlLg,
        paddingHorizontal: space[6],
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: color.brandGreen,
        backgroundColor:
          variant === 'primary'
            ? pressed
              ? color.brandGreenPressed
              : color.brandGreen
            : pressed
              ? color.green050
              : color.surface,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: space[2],
      })}
    >
      {icon ? <Icon name={icon} size={size.iconMd} color={fg} /> : null}
      <Text variant="button" style={{ color: fg }}>
        {label}
      </Text>
    </Pressable>
  );
}

/** sm-banner (info / warning / danger): persistent system message at the top of the content. */
export function Banner({
  tone,
  icon,
  title,
  body,
}: {
  tone: 'info' | 'warning' | 'danger';
  icon: IconName;
  title: string;
  body?: string;
}) {
  const { color, space, radius } = useTheme();
  const palette = {
    info: { bg: color.infoBg, fg: color.info },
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
