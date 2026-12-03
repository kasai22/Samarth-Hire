// Android chrome: AppBar (56px) and BottomNav (64px + gesture inset), per the DS specs
// ("Design System/components/AppBar", ".../BottomNav") and patterns.md "Android (compact)".
import type { IconName } from '@samarth/design-tokens';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { StatusBar } from 'expo-status-bar';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslations } from 'use-intl';

import { useTheme } from '@/providers/AppProviders';
import { Icon, Text } from '@/ui/primitives';

/** brand = nav-surface with the Samarth wordmark (Home); standard = surface + title. */
export function AppBar({ variant, title }: { variant: 'brand' | 'standard'; title: string }) {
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
        >
          {title}
        </Text>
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
