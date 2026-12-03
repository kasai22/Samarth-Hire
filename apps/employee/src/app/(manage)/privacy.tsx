// Privacy (E-16, EMP-020 "privacy explanation"). Plain-language summary of what the app collects
// and who sees it, matching D-08…D-12, D-68 and the analytics rules; links to the full policy once
// Legal publishes it (policy.urls, D-44).
import * as WebBrowser from 'expo-web-browser';
import { useTranslations } from 'use-intl';

import { useReferenceData } from '@/features/onboarding/hooks';
import { InfoScreen } from '@/features/profile/InfoScreen';
import { Section } from '@/ui/forms';
import { Button, Text } from '@/ui/primitives';

const TOPICS = ['collect', 'employers', 'cv', 'notCollected', 'analytics', 'choices'] as const;

export default function PrivacyScreen() {
  const t = useTranslations('employee.privacy');
  const reference = useReferenceData();
  const policy = reference.data?.settings.policyUrls.privacy ?? null;
  return (
    <InfoScreen title={t('title')} subtitle={t('subtitle')}>
      {TOPICS.map((k) => (
        <Section key={k} title={t(`${k}.title`)}>
          <Text variant="body">{t(`${k}.body`)}</Text>
        </Section>
      ))}
      {policy ? (
        <Button
          variant="secondary"
          icon="shield-check"
          label={t('policy')}
          onPress={() => void WebBrowser.openBrowserAsync(policy)}
        />
      ) : (
        <Text variant="bodySm" tone="inkMuted">
          {t('policyPending')}
        </Text>
      )}
    </InfoScreen>
  );
}
