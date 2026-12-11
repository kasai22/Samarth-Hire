// Screen 4 — Mobile number: +91, 10 digits starting 6–9, then Send OTP (EMP-003).
import { normalizeIndianMobile } from '@samarth/shared';
import { useMutation } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslations } from 'use-intl';

import * as api from '@/lib/api';
import { publicConfig } from '@/lib/env';
import { useErrorMessage } from '@/features/onboarding/hooks';
import { FormScreen } from '@/ui/chrome';
import { TextField } from '@/ui/forms';
import { Banner, Button, Text } from '@/ui/primitives';

export default function PhoneScreen() {
  const t = useTranslations();
  const message = useErrorMessage();
  const params = useLocalSearchParams<{ phone?: string }>();
  const [digits, setDigits] = useState(params.phone?.replace(/^\+91/, '') ?? '');
  const [touched, setTouched] = useState(false);
  const e164 = normalizeIndianMobile(digits);
  const send = useMutation({
    mutationFn: (phone: string) => api.sendOtp(phone),
    onSuccess: (challenge, phone) => {
      // Signed in without a code (MSG91 verified the number): the root gate moves on by itself.
      if (challenge.signedIn) return;
      router.push({
        pathname: '/otp',
        params: {
          phone,
          length: String(challenge.length),
          resend: String(challenge.resendSeconds),
        },
      });
    },
  });
  const fieldError = touched && !e164 ? t('validation.invalidMobile') : null;

  return (
    <FormScreen
      title={t('auth.phone.title')}
      subtitle={t('auth.phone.subtitle')}
      onBack={() => router.back()}
      footer={
        <>
          <Button
            label={t('auth.phone.sendOtp')}
            loading={send.isPending}
            disabled={!publicConfig.configured}
            testID="send-otp"
            onPress={() => {
              setTouched(true);
              if (e164) send.mutate(e164);
            }}
          />
          <Text variant="caption" tone="inkMuted" style={{ textAlign: 'center' }}>
            {t('auth.phone.consent')}
          </Text>
        </>
      }
    >
      {!publicConfig.configured ? (
        <Banner tone="warning" icon="alert-triangle" title={t('shell.configRequired')} />
      ) : null}
      {send.error ? (
        <Banner tone="danger" icon="alert-triangle" title={message(send.error)} />
      ) : null}
      <TextField
        label={t('auth.phone.label')}
        value={digits}
        onChangeText={(v) => setDigits(v.replace(/\D/g, '').slice(0, 10))}
        onBlur={() => setTouched(digits.length > 0)}
        prefix="+91"
        keyboardType="phone-pad"
        autoComplete="tel"
        maxLength={10}
        placeholder="98765 43210"
        helper={t('auth.phone.helper')}
        error={fieldError}
        required
        testID="phone-input"
      />
    </FormScreen>
  );
}
