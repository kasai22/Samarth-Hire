// My Applications: Active / Closed lists with status updates arrive with slice S4.
import { router } from 'expo-router';
import { useTranslations } from 'use-intl';

import { Screen } from '@/ui/chrome';
import { Button, EmptyState } from '@/ui/primitives';

export default function MyApplicationsScreen() {
  const t = useTranslations('employee.applications');
  return (
    <Screen>
      <EmptyState
        icon="briefcase"
        title={t('emptyTitle')}
        body={t('emptyBody')}
        action={<Button label={t('browseJobs')} onPress={() => router.navigate('/jobs')} />}
      />
    </Screen>
  );
}
