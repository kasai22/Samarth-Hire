// Payout request (brief §9 "Payout implementation", D-67): the whole unlocked balance to a UPI ID.
// Nothing is transferred automatically: finance reviews the request and pays outside the app, and
// the app shows "Paid" only after an admin records the payment.
import { useState } from 'react';
import { View } from 'react-native';
import { useTranslations } from 'use-intl';

import { formatRupees } from '@/lib/format';
import { useErrorMessage } from '@/features/onboarding/hooks';
import { useTheme } from '@/providers/AppProviders';
import { Sheet } from '@/ui/chrome';
import { Checkbox, TextField } from '@/ui/forms';
import { Banner, Button, Text } from '@/ui/primitives';
import { isUpiId, useRequestPayout } from './hooks';

export function PayoutSheet({ amount, onClose }: { amount: number; onClose: () => void }) {
  const t = useTranslations('employee.rewards.payout');
  const tc = useTranslations('common.actions');
  const { space } = useTheme();
  const message = useErrorMessage();
  const request = useRequestPayout();
  const [upi, setUpi] = useState('');
  const [mine, setMine] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const upiError = submitted && !isUpiId(upi) ? t('invalidUpi') : null;
  const confirmError = submitted && !mine ? t('confirmRequired') : null;

  return (
    <Sheet
      visible
      title={request.isSuccess ? t('sentTitle') : t('title')}
      onClose={onClose}
      testID="payout-sheet"
      footer={
        request.isSuccess ? (
          <Button label={tc('close')} onPress={onClose} testID="payout-done" />
        ) : (
          <Button
            icon="send"
            label={t('submit', { amount: formatRupees(amount) })}
            loading={request.isPending}
            testID="submit-payout"
            onPress={() => {
              setSubmitted(true);
              if (isUpiId(upi) && mine) request.mutate(upi.trim().toLowerCase());
            }}
          />
        )
      }
    >
      {request.isSuccess ? (
        <View style={{ gap: space[3] }} accessibilityLiveRegion="polite">
          <Banner
            tone="success"
            icon="check"
            title={t('sentBody', { amount: formatRupees(request.data.amount) })}
          />
          <Text variant="bodySm" tone="inkMuted">
            {t('manual')}
          </Text>
        </View>
      ) : (
        <>
          {request.error ? (
            <Banner tone="danger" icon="alert-triangle" title={message(request.error)} />
          ) : null}
          <View style={{ gap: space[1] }}>
            <Text variant="caption" tone="inkMuted">
              {t('amount')}
            </Text>
            <Text variant="h2" tone="brandGreen">
              {formatRupees(amount)}
            </Text>
          </View>
          <TextField
            label={t('upi')}
            helper={t('upiHelper')}
            placeholder="name@bank"
            value={upi}
            onChangeText={(v) => {
              setUpi(v.replace(/\s/g, ''));
              request.reset();
            }}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="off"
            maxLength={150}
            error={upiError}
            required
            testID="upi-id"
          />
          <Checkbox
            label={t('confirm')}
            checked={mine}
            onChange={setMine}
            error={confirmError}
            testID="confirm-upi"
          />
          <Banner tone="info" icon="shield-check" title={t('manual')} />
        </>
      )}
    </Sheet>
  );
}
