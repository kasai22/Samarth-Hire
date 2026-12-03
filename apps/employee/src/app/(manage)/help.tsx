// Help (E-18): common questions and the support contact set by Operations (support.contact).
// Fields that are not set yet are simply not shown.
import * as WebBrowser from 'expo-web-browser';
import { Linking, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { useReferenceData } from '@/features/onboarding/hooks';
import { InfoScreen } from '@/features/profile/InfoScreen';
import { useTheme } from '@/providers/AppProviders';
import { Section } from '@/ui/forms';
import { Button, ListRow, Text } from '@/ui/primitives';

const QUESTIONS = ['free', 'cv', 'number', 'change', 'jobs'] as const;

export default function HelpScreen() {
  const t = useTranslations('employee.help');
  const { space } = useTheme();
  const reference = useReferenceData();
  const support = reference.data?.settings.support;
  const terms = reference.data?.settings.policyUrls.terms ?? null;
  const hasContact = !!(support?.email || support?.phone);
  return (
    <InfoScreen title={t('title')} subtitle={t('subtitle')}>
      <Section title={t('contact')}>
        {hasContact ? (
          <View style={{ marginHorizontal: -space[4] }}>
            {support?.phone ? (
              <ListRow
                icon="phone"
                label={t('phone')}
                value={support.phone}
                onPress={() => void Linking.openURL(`tel:${support.phone!.replace(/\s/g, '')}`)}
              />
            ) : null}
            {support?.email ? (
              <ListRow
                icon="mail"
                label={t('email')}
                value={support.email}
                onPress={() => void Linking.openURL(`mailto:${support.email}`)}
              />
            ) : null}
          </View>
        ) : (
          <Text variant="body" tone="inkMuted">
            {t('contactPending')}
          </Text>
        )}
        {support?.hours ? (
          <Text variant="bodySm" tone="inkMuted">
            {`${t('hours')}: ${support.hours}`}
          </Text>
        ) : null}
      </Section>
      <Section title={t('faq')}>
        {QUESTIONS.map((k) => (
          <View key={k} style={{ gap: space[1] }}>
            <Text variant="label">{t(`questions.${k}.q`)}</Text>
            <Text variant="body" tone="inkMuted">
              {t(`questions.${k}.a`)}
            </Text>
          </View>
        ))}
      </Section>
      {terms ? (
        <Button
          variant="ghost"
          icon="file"
          label={t('terms')}
          onPress={() => void WebBrowser.openBrowserAsync(terms)}
        />
      ) : null}
    </InfoScreen>
  );
}
