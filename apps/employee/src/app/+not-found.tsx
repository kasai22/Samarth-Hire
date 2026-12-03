import { router } from 'expo-router';
import { View } from 'react-native';
import { useTranslations } from 'use-intl';

import { useTheme } from '@/providers/AppProviders';
import { Button, EmptyState } from '@/ui/primitives';

export default function NotFoundScreen() {
  const t = useTranslations('common');
  const { color } = useTheme();
  return (
    <View style={{ flex: 1, justifyContent: 'center', backgroundColor: color.surfaceCanvas }}>
      <EmptyState
        icon="help-circle"
        title={t('states.notFoundTitle')}
        body={t('states.notFoundBody')}
        action={<Button label={t('actions.back')} onPress={() => router.replace('/')} />}
      />
    </View>
  );
}
