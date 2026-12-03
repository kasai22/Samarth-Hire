// Onboarding step building blocks:
//  - <WithProfileData> loads the profile + reference data once and owns loading / error states;
//  - <StepFrame> renders the Stepper, title, body and the sticky footer action.
// A step screen = WithProfileData → a form component that keeps its own state → StepFrame.
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useTranslations } from 'use-intl';

import type { Profile, ReferenceData } from '@/lib/api';
import { useTheme } from '@/providers/AppProviders';
import { FormScreen } from '@/ui/chrome';
import { Stepper } from '@/ui/forms';
import { Banner, Button, EmptyState } from '@/ui/primitives';
import { useErrorMessage, useProfile, useReferenceData, useStepMode } from './hooks';
import { stepNumber, type ProfileStep } from './steps';

export type StepData = { profile: Profile; reference: ReferenceData };

export function WithProfileData({ children }: { children: (data: StepData) => ReactNode }) {
  const tc = useTranslations('common');
  const { color } = useTheme();
  const profile = useProfile();
  const reference = useReferenceData();
  const message = useErrorMessage();
  if (profile.isPending || reference.isPending) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: color.surfaceCanvas,
        }}
      >
        <ActivityIndicator
          size="large"
          color={color.brandGreen}
          accessibilityLabel={tc('states.loading')}
        />
      </View>
    );
  }
  if (profile.error || reference.error) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: color.surfaceCanvas }}>
        <EmptyState
          icon="wifi-off"
          title={tc('states.errorTitle')}
          body={message(profile.error ?? reference.error)}
          action={
            <Button
              label={tc('actions.retry')}
              onPress={() => {
                void profile.refetch();
                void reference.refetch();
              }}
            />
          }
        />
      </View>
    );
  }
  return <>{children({ profile: profile.data, reference: reference.data })}</>;
}

export function StepFrame({
  step,
  children,
  footer,
  error,
}: {
  step: ProfileStep;
  children: ReactNode;
  footer: ReactNode;
  /** A submit error shown above the form (already translated). */
  error?: string | null;
}) {
  const t = useTranslations('onboarding');
  const editing = useStepMode() === 'edit';
  const { current, total } = stepNumber(step);
  return (
    <FormScreen
      title={t(`${step}.title`)}
      subtitle={t(`${step}.subtitle`)}
      onBack={router.canGoBack() ? () => router.back() : undefined}
      progress={
        editing ? null : <Stepper current={current} total={total} label={t(`${step}.short`)} />
      }
      footer={footer}
    >
      {error ? <Banner tone="danger" icon="alert-triangle" title={error} /> : null}
      {children}
    </FormScreen>
  );
}
