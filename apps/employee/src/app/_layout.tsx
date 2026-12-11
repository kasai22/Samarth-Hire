// Root: providers, the native splash hand-off and the profile-completion gate (D-65).
// Each part of the app is a Stack.Protected group, so a tab, deep link or typed URL that the current
// state does not allow redirects to the first screen that is allowed; when the state itself changes
// (OTP verified, onboarding finished, signed out) useGateTransitions moves the user to that state's
// home. Fonts are embedded at build time (app.json → expo-font plugin).
import { router, Stack, useRootNavigationState, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useTranslations } from 'use-intl';

import { usePushLifecycle } from '@/features/notifications/hooks';
import { initCrashReporting } from '@/lib/crash-reporting';
import { clearPendingJob, pendingJob } from '@/lib/pending-job';
import { DataProviders, useSession, type Gate } from '@/lib/session';
import { AppProviders, useTheme } from '@/providers/AppProviders';
import { BrandSplash } from '@/ui/chrome';
import { Button, EmptyState } from '@/ui/primitives';

initCrashReporting(); // before the first render; does nothing without EXPO_PUBLIC_SENTRY_DSN
void SplashScreen.preventAutoHideAsync().catch(() => undefined);

function GateError({ code, retry }: { code: string; retry: () => void }) {
  const t = useTranslations();
  const { color } = useTheme();
  const { signOut } = useSession();
  const key = `errors.${code}`;
  return (
    <View style={{ flex: 1, justifyContent: 'center', backgroundColor: color.surfaceCanvas }}>
      <EmptyState
        icon="wifi-off"
        title={t('common.states.errorTitle')}
        body={t.has(key) ? t(key) : t('errors.unknown')}
        action={
          <View style={{ gap: 8 }}>
            <Button label={t('common.actions.retry')} onPress={retry} />
            <Button
              variant="ghost"
              label={t('common.actions.signOut')}
              onPress={() => void signOut()}
            />
          </View>
        }
      />
    </View>
  );
}

/** Top-level route segments each gate state may show. */
const ALLOWED: Record<'signedOut' | 'onboarding' | 'ready', readonly string[]> = {
  signedOut: ['(auth)'],
  onboarding: ['onboarding'],
  ready: ['(tabs)', '(manage)', 'onboarding-complete'],
};

function useGateTransitions(gate: Gate) {
  const segments = useSegments();
  const navReady = !!useRootNavigationState()?.key;
  const previous = useRef<Gate['kind']>(gate.kind);
  useEffect(() => {
    if (!navReady || gate.kind === 'loading' || gate.kind === 'error') return;
    const from = previous.current;
    previous.current = gate.kind;
    const top = segments[0] ?? '';
    if (top === '+not-found' || top === 'r' || ALLOWED[gate.kind].includes(top)) return;
    const target =
      gate.kind === 'signedOut'
        ? '/welcome'
        : gate.kind === 'onboarding'
          ? '/onboarding'
          : from === 'onboarding'
            ? '/onboarding-complete'
            : '/';
    // Wait one tick so the navigator has applied the new guards before navigating.
    const timer = setTimeout(() => router.replace(target), 0);
    return () => clearTimeout(timer);
  }, [gate.kind, navReady, segments]);
}

/**
 * Opens a job link that arrived while the marketplace was closed (signed out or onboarding), once
 * the person reaches it. Waits for an allowed screen and skips "onboarding complete", so it never
 * races the gate's own redirect. The job screen clears the link when it shows that job.
 */
function usePendingJob(gate: Gate) {
  const segments = useSegments();
  const navReady = !!useRootNavigationState()?.key;
  useEffect(() => {
    if (!navReady || gate.kind !== 'ready') return;
    const top = segments[0] ?? '';
    if (!ALLOWED.ready.includes(top) || top === 'onboarding-complete') return;
    if (top === '(manage)' && segments[1] === 'job') return;
    const id = pendingJob();
    if (!id) return;
    clearPendingJob();
    router.push({ pathname: '/job/[id]', params: { id } });
  }, [gate.kind, navReady, segments]);
}

const gateKey = (g: Gate) => (g.kind === 'onboarding' ? `onboarding:${g.step}` : g.kind);

function RootStack() {
  const { color } = useTheme();
  const { gate: live } = useSession();
  // The gate briefly returns to 'loading' while it is re-read (after OTP, after finishing
  // onboarding). Unmounting the navigator then would lose the route stack, so once the gate has
  // resolved the last resolved state stays in charge until the new one arrives.
  const [gate, setGate] = useState<Gate>(live);
  if (live.kind !== 'loading' && gateKey(live) !== gateKey(gate)) setGate(live);
  if (live.kind === 'error' && gate.kind === 'error' && live.retry !== gate.retry) setGate(live);
  useGateTransitions(gate);
  usePendingJob(gate);
  usePushLifecycle(gate.kind === 'ready');

  useEffect(() => {
    if (gate.kind !== 'loading') SplashScreen.hide();
  }, [gate.kind]);

  if (gate.kind === 'loading') return <BrandSplash />;
  if (gate.kind === 'error') return <GateError code={gate.code} retry={gate.retry} />;

  return (
    <Stack
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.surfaceCanvas } }}
    >
      <Stack.Protected guard={gate.kind === 'ready'}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="(manage)" />
        <Stack.Screen name="onboarding-complete" options={{ gestureEnabled: false }} />
      </Stack.Protected>
      <Stack.Protected guard={gate.kind === 'onboarding'}>
        <Stack.Screen name="onboarding" />
      </Stack.Protected>
      <Stack.Protected guard={gate.kind === 'signedOut'}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      <Stack.Screen name="r/[code]" />
      <Stack.Screen name="+not-found" />
    </Stack>
  );
}

/** Errors outside the route groups (session providers, root routes) show Try again, not a crash. */
export { RootErrorBoundary as ErrorBoundary } from '@/ui/ErrorScreen';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AppProviders>
        <DataProviders>
          <RootStack />
        </DataProviders>
      </AppProviders>
    </SafeAreaProvider>
  );
}
