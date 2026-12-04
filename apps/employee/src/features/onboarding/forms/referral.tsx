// Screen 13 — Referral code (optional, D-67). The server validates everything (no self-referral,
// new accounts only, one attribution, rate-limited); the app only shows the result.
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslations } from 'use-intl';

import * as api from '@/lib/api';
import { clearPendingReferral, pendingReferral } from '@/lib/referral-link';
import { PROFILE_KEY, useErrorMessage, useStepSave } from '@/features/onboarding/hooks';
import { StepFrame, WithProfileData, type StepData } from '@/features/onboarding/StepScreen';
import { TextField } from '@/ui/forms';
import { Banner, Button } from '@/ui/primitives';

function ReferralForm({ profile }: StepData) {
  const t = useTranslations();
  const message = useErrorMessage();
  const queryClient = useQueryClient();
  const save = useStepSave('referral');
  // A code from a referral link arrives as a route param or was kept by the /r/{code} landing.
  const { code: linkCode } = useLocalSearchParams<{ code?: string }>();
  const [code, setCode] = useState(() => (linkCode ?? pendingReferral() ?? '').toUpperCase());
  const [applied, setApplied] = useState<{ name: string | null } | null>(null);
  const apply = useMutation({
    mutationFn: (c: string) => api.applyReferralCode(c),
    onSuccess: async (r) => {
      if (r.ok) {
        clearPendingReferral();
        setApplied({ name: r.referrer_first_name });
        api.track('referral_code_applied');
        await queryClient.invalidateQueries({ queryKey: PROFILE_KEY });
      }
    },
  });
  const result = apply.data;
  const referred = !!applied || !!profile.referral;
  const valid = /^[A-HJ-NP-Z2-9]{7}$/.test(code.trim());
  const fieldError =
    result && !result.ok
      ? t(`onboarding.referral.errors.${result.error}`)
      : apply.error
        ? message(apply.error)
        : null;

  return (
    <StepFrame
      step="referral"
      error={save.error ? message(save.error) : null}
      footer={
        <Button
          label={referred ? t('common.actions.continue') : t('onboarding.referral.skip')}
          variant={referred ? 'primary' : 'secondary'}
          loading={save.isPending}
          disabled={apply.isPending}
          testID="continue"
          onPress={() =>
            save.mutate(async () => {
              clearPendingReferral();
            })
          }
        />
      }
    >
      {referred ? (
        <Banner
          tone="success"
          icon="check"
          title={
            applied?.name
              ? t('onboarding.referral.appliedBy', { name: applied.name })
              : t('onboarding.referral.applied')
          }
        />
      ) : (
        <>
          <TextField
            label={t('onboarding.referral.code')}
            helper={t('onboarding.referral.helper')}
            value={code}
            onChangeText={(v) => {
              setCode(
                v
                  .toUpperCase()
                  .replace(/[^A-Z0-9]/g, '')
                  .slice(0, 7),
              );
              apply.reset();
            }}
            autoCapitalize="characters"
            maxLength={7}
            error={fieldError}
            optional
            testID="referral-code"
          />
          <Button
            variant="secondary"
            label={t('onboarding.referral.apply')}
            disabled={!valid}
            loading={apply.isPending}
            onPress={() => apply.mutate(code.trim())}
            testID="apply-referral"
          />
        </>
      )}
    </StepFrame>
  );
}

export default function ReferralStep() {
  return <WithProfileData>{(d) => <ReferralForm {...d} />}</WithProfileData>;
}
