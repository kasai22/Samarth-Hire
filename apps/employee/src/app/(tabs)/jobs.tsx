// Find Jobs: search, filters and the job list arrive with slice S2.
import { useTranslations } from 'use-intl';

import { Screen } from '@/ui/chrome';
import { EmptyState, Text } from '@/ui/primitives';

export default function FindJobsScreen() {
  const t = useTranslations();
  return (
    <Screen>
      <EmptyState
        icon="search"
        title={t('employee.jobs.emptyTitle')}
        body={t('employee.jobs.emptyBody')}
      />
      <Text variant="caption" tone="inkSubtle" style={{ textAlign: 'center' }}>
        {t('shell.comingInSlice')}
      </Text>
    </Screen>
  );
}
