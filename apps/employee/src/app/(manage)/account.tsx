// Delete account (E-19, EMP-020, D-45). Files a request in the admin queue; nothing is deleted or
// switched off automatically, and the screen says so. One open request at a time (server rule).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { useTranslations } from 'use-intl';

import * as api from '@/lib/api';
import { timestampToDisplayDate } from '@/lib/format';
import { useErrorMessage } from '@/features/onboarding/hooks';
import { InfoScreen } from '@/features/profile/InfoScreen';
import { useTheme } from '@/providers/AppProviders';
import { Checkbox, Section, TextField } from '@/ui/forms';
import { Banner, Button, Text } from '@/ui/primitives';

const DELETION_KEY = ['deletionRequest'] as const;

export default function DeleteAccountScreen() {
  const t = useTranslations('employee.account');
  const message = useErrorMessage();
  const { color } = useTheme();
  const queryClient = useQueryClient();
  const existing = useQuery({ queryKey: DELETION_KEY, queryFn: api.fetchDeletionRequest });
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const request = useMutation({
    mutationFn: () => api.requestAccountDeletion(reason),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: DELETION_KEY }),
  });

  const pending = existing.data;
  const footer =
    existing.isPending || pending ? undefined : (
      <Button
        variant="danger"
        icon="trash"
        label={t('submit')}
        loading={request.isPending}
        testID="request-deletion"
        onPress={() => {
          setSubmitted(true);
          if (confirmed) request.mutate();
        }}
      />
    );

  return (
    <InfoScreen title={t('title')} subtitle={t('subtitle')} footer={footer}>
      {existing.isPending ? (
        <ActivityIndicator color={color.brandGreen} />
      ) : existing.error ? (
        <Banner tone="danger" icon="alert-triangle" title={message(existing.error)} />
      ) : pending ? (
        <Banner
          tone="success"
          icon="check"
          title={t('requested')}
          body={t('requestedBody', {
            date: timestampToDisplayDate(pending.created_at),
          })}
        />
      ) : (
        <>
          {request.error ? (
            <Banner tone="danger" icon="alert-triangle" title={message(request.error)} />
          ) : null}
          <Section title={t('what')}>
            <Text variant="body">{t('steps')}</Text>
          </Section>
          <TextField
            label={t('reason')}
            value={reason}
            onChangeText={setReason}
            maxLength={500}
            optional
            multiline
            testID="deletion-reason"
          />
          <Checkbox
            label={t('confirm')}
            checked={confirmed}
            onChange={setConfirmed}
            error={submitted && !confirmed ? t('confirmRequired') : null}
            testID="confirm-deletion"
          />
        </>
      )}
    </InfoScreen>
  );
}
