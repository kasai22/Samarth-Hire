// Screen 3 — Language: each option written in its own language; the choice is remembered on the
// device now and on the account after sign-in (EMP-001).
import { router } from 'expo-router';
import { useTranslations } from 'use-intl';

import { track } from '@/lib/api';
import { useLocale } from '@/providers/AppProviders';
import { FormScreen } from '@/ui/chrome';
import { ChoiceGroup } from '@/ui/forms';
import { Button } from '@/ui/primitives';

export default function LanguageScreen() {
  const t = useTranslations();
  const { locale, setLocale } = useLocale();
  return (
    <FormScreen
      title={t('employee.language.title')}
      subtitle={t('employee.language.body')}
      onBack={() => router.back()}
      footer={<Button label={t('common.actions.continue')} onPress={() => router.push('/phone')} />}
    >
      <ChoiceGroup
        options={[
          { value: 'en', label: t('common.languageName.en') },
          { value: 'te', label: t('common.languageName.te') },
        ]}
        value={locale}
        onChange={(v) => {
          setLocale(v);
          track('language_changed', { language: v });
        }}
      />
    </FormScreen>
  );
}
