// Screen 5 — OTP: six cells, auto-submit, resend countdown, change number (EMP-003/004).
// Verification is Supabase phone auth only; there is no bypass in app code. On success the session
// changes and the root gate moves the user to onboarding (or straight to the app if complete).
import { useMutation } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useTranslations } from 'use-intl';

import * as api from '@/lib/api';
import { formatPhone } from '@/lib/format';
import { useErrorMessage } from '@/features/onboarding/hooks';
import { useTheme } from '@/providers/AppProviders';
import { FormScreen } from '@/ui/chrome';
import { OtpInput } from '@/ui/forms';
import { Banner, Button, Text } from '@/ui/primitives';

const RESEND_SECONDS = 30;

export default function OtpScreen() {
  const t = useTranslations();
  const { space } = useTheme();
  const message = useErrorMessage();
  const { phone = '' } = useLocalSearchParams<{ phone: string }>();
  const [code, setCode] = useState('');
  const [left, setLeft] = useState(RESEND_SECONDS);
  const [resent, setResent] = useState(false);

  useEffect(() => {
    if (left <= 0) return;
    const id = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [left]);

  const verify = useMutation({
    mutationFn: (token: string) => api.verifyOtp(phone, token),
    onSuccess: () => api.track('otp_verified'),
  });
  const resend = useMutation({
    mutationFn: () => api.sendOtp(phone),
    onSuccess: () => {
      setLeft(RESEND_SECONDS);
      setCode('');
      setResent(true);
      verify.reset();
    },
  });

  const onChange = (v: string) => {
    setCode(v);
    if (verify.isError) verify.reset();
    if (v.length === 6 && !verify.isPending) verify.mutate(v);
  };

  const wrongCode = (verify.error as api.ApiError | null)?.code === 'otp_invalid';

  return (
    <FormScreen
      title={t('auth.otp.title')}
      subtitle={t('auth.otp.subtitle', { phone: formatPhone(phone) })}
      onBack={() => router.back()}
      footer={
        <Button
          label={t('auth.otp.verify')}
          loading={verify.isPending}
          disabled={code.length !== 6}
          testID="verify-otp"
          onPress={() => verify.mutate(code)}
        />
      }
    >
      <Button
        variant="ghost"
        icon="edit"
        label={t('auth.otp.changeNumber')}
        onPress={() => router.dismissTo({ pathname: '/phone', params: { phone } })}
      />
      {verify.error && !wrongCode ? (
        <Banner tone="danger" icon="alert-triangle" title={message(verify.error)} />
      ) : null}
      {resend.error ? (
        <Banner tone="danger" icon="alert-triangle" title={message(resend.error)} />
      ) : null}
      {resent && !resend.error ? (
        <Banner tone="success" icon="check" title={t('auth.otp.resent')} />
      ) : null}
      <OtpInput value={code} onChange={onChange} error={wrongCode} label={t('auth.otp.label')} />
      {wrongCode ? (
        <Text
          variant="bodySm"
          tone="danger"
          accessibilityLiveRegion="polite"
          style={{ textAlign: 'center' }}
        >
          {t('errors.otp_invalid')}
        </Text>
      ) : null}
      <View style={{ alignItems: 'center', gap: space[1] }}>
        {left > 0 ? (
          <Text variant="bodySm" tone="inkMuted" accessibilityLiveRegion="polite">
            {t('auth.otp.resendIn', { seconds: left })}
          </Text>
        ) : (
          <Button
            variant="ghost"
            label={t('auth.otp.resend')}
            loading={resend.isPending}
            onPress={() => resend.mutate()}
          />
        )}
      </View>
    </FormScreen>
  );
}
