// Home: welcome + the single primary action (find jobs). Personalised content arrives with S2.
import { router } from 'expo-router';
import { useTranslations } from 'use-intl';

import { Screen } from '@/ui/chrome';
import { Button, Text } from '@/ui/primitives';

export default function HomeScreen() {
  const t = useTranslations();
  return (
    <Screen>
      <Text variant="h1" accessibilityRole="header">
        {t('employee.home.title')}
      </Text>
      <Text variant="body" tone="inkMuted">
        {t('employee.home.body')}
      </Text>
      <Button
        label={t('employee.home.findJobs')}
        icon="search"
        onPress={() => router.navigate('/jobs')}
      />
      <Text variant="caption" tone="inkSubtle">
        {t('shell.comingInSlice')}
      </Text>
    </Screen>
  );
}
