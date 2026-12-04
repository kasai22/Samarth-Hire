// Android chrome: AppBar (56px) and BottomNav (64px + gesture inset), per the DS specs
// ("Design System/components/AppBar", ".../BottomNav") and patterns.md "Android (compact)".
import type { IconName } from '@samarth/design-tokens';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { StatusBar } from 'expo-status-bar';
import type { ReactNode } from 'react';
import { Image } from 'expo-image';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslations } from 'use-intl';

import { useTheme } from '@/providers/AppProviders';
import { Icon, Text } from '@/ui/primitives';

/** brand = nav-surface with the Samarth wordmark (Home); standard = surface + title. */
export function AppBar({
  variant,
  title,
  action,
}: {
  variant: 'brand' | 'standard';
  title: string;
  action?: ReactNode;
}) {
  const { name, color, size, space } = useTheme();
  const insets = useSafeAreaInsets();
  const brand = variant === 'brand';
  return (
    <View
      style={{
        paddingTop: insets.top,
        backgroundColor: brand ? color.navSurface : color.surface,
        borderBottomWidth: brand ? 0 : 1,
        borderBottomColor: color.border,
      }}
    >
      <StatusBar style={brand || name === 'dark' ? 'light' : 'dark'} />
      <View
        style={{
          height: size.appbarH,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: space[4],
        }}
      >
        <Text
          variant={brand ? 'h2' : 'h3'}
          tone={brand ? 'onNav' : 'ink'}
          accessibilityRole="header"
          numberOfLines={1}
          weight={brand ? 700 : undefined}
          style={{ flexShrink: 1 }}
        >
          {title}
        </Text>
        {action ? <View style={{ marginLeft: 'auto' }}>{action}</View> : null}
      </View>
    </View>
  );
}

/** Tab name → DS icon and message key. Order follows the route order in (tabs)/_layout. */
export const TAB_ITEMS: Record<string, { icon: IconName; label: string }> = {
  index: { icon: 'home', label: 'home' },
  jobs: { icon: 'search', label: 'findJobs' },
  applications: { icon: 'briefcase', label: 'myApplications' },
  profile: { icon: 'user', label: 'myProfile' },
};

/** sm-bnav: active = green-100 pill + bold label (never colour alone); labels always visible. */
export function BottomNav({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const { color, size, space, radius } = useTheme();
  const insets = useSafeAreaInsets();
  const t = useTranslations('employee.tabs');
  return (
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: 'row',
        height: size.bottomnavH + insets.bottom,
        paddingBottom: insets.bottom,
        backgroundColor: color.surface,
        borderTopWidth: 1,
        borderTopColor: color.border,
      }}
    >
      {state.routes.map((route, index) => {
        const item = TAB_ITEMS[route.name];
        if (!item) return null;
        const focused = state.index === index;
        const label = t(item.label);
        const fg = focused ? color.brandGreen : color.inkMuted;
        return (
          <Pressable
            key={route.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={label}
            testID={`tab-${route.name}`}
            onPress={() => {
              const event = emitter.emit({
                type: 'tabPress',
                target: route.key,
                canPreventDefault: true,
              });
              if (!focused && !event.defaultPrevented) navigateToTab(route.key);
            }}
            style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 }}
          >
            <View
              style={{
                width: 56,
                height: 28,
                borderRadius: radius.pill,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: focused ? color.green100 : 'transparent',
              }}
            >
              <Icon name={item.icon} size={size.iconLg} color={fg} />
            </View>
            <Text
              variant="caption"
              numberOfLines={1}
              // Bold label marks the active tab in addition to the pill (DS rule).
              weight={focused ? 700 : 500}
              style={{ color: fg, paddingHorizontal: space[1] }}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Scrollable screen body on surface-canvas with Android margins (space-4). */
export function Screen({ children }: { children: ReactNode }) {
  const { color, space } = useTheme();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: color.surfaceCanvas }}
      contentContainerStyle={{ padding: space[4], gap: space[4], flexGrow: 1 }}
    >
      {children}
    </ScrollView>
  );
}

/** Aspect ratio of assets/images/samarth-logo-lockup.png (1600 × 498, transparent background). */
const LOCKUP_RATIO = 1600 / 498;

/** Primary logo (D-71): S mark, wordmark and tagline on a transparent background. */
export function BrandLockup({ width = 280 }: { width?: number }) {
  const t = useTranslations('common');
  return (
    <Image
      source={require('../../assets/images/samarth-logo-lockup.png')}
      accessibilityLabel={`${t('appName')}. ${t('tagline')}`}
      contentFit="contain"
      style={{ width, height: width / LOCKUP_RATIO }}
    />
  );
}

/** Screen 1: splash shown while the session and profile state load. */
export function BrandSplash() {
  const { color } = useTheme();
  return (
    <View
      testID="brand-splash"
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: color.surfaceCanvas,
      }}
    >
      <StatusBar style="dark" />
      <BrandLockup width={300} />
    </View>
  );
}

/**
 * Full-screen form layout for sign-in and onboarding: back button, optional progress, title,
 * scrolling body and a sticky footer for the primary action (one per screen).
 */
export function FormScreen({
  title,
  subtitle,
  onBack,
  progress,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  progress?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const { name, color, space, size } = useTheme();
  const insets = useSafeAreaInsets();
  const t = useTranslations('common.actions');
  return (
    <KeyboardAvoidingView
      behavior="height"
      style={{ flex: 1, backgroundColor: color.surfaceCanvas }}
    >
      <StatusBar style={name === 'dark' ? 'light' : 'dark'} />
      <View
        style={{
          paddingTop: insets.top,
          paddingHorizontal: space[2],
          minHeight: size.appbarH + insets.top,
          flexDirection: 'row',
          alignItems: 'center',
        }}
      >
        {onBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('back')}
            onPress={onBack}
            style={{
              width: size.touchMin,
              height: size.touchMin,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon name="arrow-left" color={color.ink} />
          </Pressable>
        ) : null}
      </View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: space[4],
          paddingBottom: space[6],
          gap: space[5],
        }}
      >
        {progress}
        <View style={{ gap: space[2] }}>
          <Text variant="h1" accessibilityRole="header">
            {title}
          </Text>
          {subtitle ? (
            <Text variant="body" tone="inkMuted">
              {subtitle}
            </Text>
          ) : null}
        </View>
        {children}
      </ScrollView>
      {footer ? (
        <View
          style={{
            paddingHorizontal: space[4],
            paddingTop: space[3],
            paddingBottom: insets.bottom + space[3],
            gap: space[2],
            backgroundColor: color.surface,
            borderTopWidth: 1,
            borderTopColor: color.border,
          }}
        >
          {footer}
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

/**
 * DS BottomSheet: scrim, drag handle, title with close, scrolling body and a sticky footer.
 * Used for filters and reports; Android back closes it.
 */
export function Sheet({
  visible,
  title,
  onClose,
  children,
  footer,
  testID,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  testID?: string;
}) {
  const { color, space, radius, size } = useTheme();
  const insets = useSafeAreaInsets();
  const t = useTranslations('common.actions');
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="height" style={{ flex: 1 }}>
        <Pressable
          accessibilityLabel={t('close')}
          onPress={onClose}
          style={{ flex: 1, backgroundColor: color.scrim }}
        />
        <View
          testID={testID}
          style={{
            maxHeight: '92%',
            backgroundColor: color.surface,
            borderTopLeftRadius: radius.lg,
            borderTopRightRadius: radius.lg,
            paddingBottom: insets.bottom + space[3],
          }}
        >
          <View style={{ alignItems: 'center', paddingTop: space[2] }}>
            <View
              style={{ width: 32, height: 4, borderRadius: 2, backgroundColor: color.border }}
            />
          </View>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: space[4],
              paddingVertical: space[2],
            }}
          >
            <Text variant="h3" accessibilityRole="header" style={{ flex: 1 }}>
              {title}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('close')}
              onPress={onClose}
              style={{
                width: size.touchMin,
                height: size.touchMin,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Icon name="x" color={color.ink} />
            </Pressable>
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              paddingHorizontal: space[4],
              gap: space[5],
              paddingBottom: space[4],
            }}
          >
            {children}
          </ScrollView>
          {footer ? (
            <View
              style={{
                paddingHorizontal: space[4],
                paddingTop: space[3],
                borderTopWidth: 1,
                borderTopColor: color.border,
              }}
            >
              {footer}
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
