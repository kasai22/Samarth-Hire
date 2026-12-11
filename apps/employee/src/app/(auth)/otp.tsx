// Screen 5 — OTP: one cell per digit, auto-submit, resend countdown, change number (EMP-003/004).
// The code is checked by Supabase phone auth, or by MSG91 when the widget is configured (D-119, the
// length and resend time then come from the widget). There is no bypass in app code. On success the
// session changes and the root gate moves the user to onboarding (or straight to the app).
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

export default function OtpScreen() {
  const t = useTranslations();
  const { space } = useTheme();
  const message = useErrorMessage();
  const params = useLocalSearchParams<{ phone: string; length?: string; resend?: string }>();
  const phone = params.phone ?? '';
  const length = Number(params.length) || 6;
  const resendSeconds = Number(params.resend) || 30;
  const [code, setCode] = useState('');
  const [left, setLeft] = useState(resendSeconds);
  const [resent, setResent] = useState(false);

  useEffect(() => {
    if (left <= 0) return;
    const id = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [left]);

  const verify = useMutation({
    mutationFn: (token: string) => api.verifyOtp(phone, token),
    onSuccess: () => api.track('otp_verified'),
    onError: (e) => {
      // The code can no longer be used: offer a new one straight away.
      const c = (e as api.ApiError).code;
      if (c === 'otp_expired' || c === 'otp_attempts') setLeft(0);
    },
  });
  const resend = useMutation({
    mutationFn: () => api.resendOtp(phone),
    onSuccess: () => {
      setLeft(resendSeconds);
      setCode('');
      setResent(true);
      verify.reset();
    },
  });

  const onChange = (v: string) => {
    setCode(v);
    if (verify.isError) verify.reset();
    if (v.length === length && !verify.isPending) verify.mutate(v);
  };

  const wrongCode = (verify.error as api.ApiError | null)?.code === 'otp_invalid';

  return (
    <FormScreen
      title={t('auth.otp.title')}
      subtitle={t('auth.otp.subtitle', { phone: formatPhone(phone), length })}
      onBack={() => router.back()}
      footer={
        <Button
          label={t('auth.otp.verify')}
          loading={verify.isPending}
          disabled={code.length !== length}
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
      <OtpInput
        value={code}
        onChange={onChange}
        error={wrongCode}
        length={length}
        label={t('auth.otp.label', { length })}
      />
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
