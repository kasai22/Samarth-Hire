// My Profile (E-13, brief §11, EMP-020): who you are, profile strength with one next step, every
// profile section with Edit, CV, language, privacy, help, delete account and sign out.
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { View } from 'react-native';
import { useTranslations } from 'use-intl';

import { formatPhone } from '@/lib/format';
import { publicConfig } from '@/lib/env';
import { useSession } from '@/lib/session';
import { useLabel } from '@/features/onboarding/hooks';
import {
  EDITABLE_SECTIONS,
  ProfileSections,
  type EditableSection,
} from '@/features/onboarding/ProfileSections';
import { WithProfileData, type StepData } from '@/features/onboarding/StepScreen';
import { openSection, profileStrength } from '@/features/profile/strength';
import { useTheme } from '@/providers/AppProviders';
import { Screen } from '@/ui/chrome';
import { ProgressBar } from '@/ui/forms';
import { Button, LanguageSwitch, ListRow, Text } from '@/ui/primitives';

function initials(name: string | null): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  return (parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1]![0] : '');
}

function ProfileBody({ profile, reference }: StepData) {
  const t = useTranslations();
  const label = useLabel();
  const { color, space, radius } = useTheme();
  const { signOut } = useSession();
  const strength = profileStrength(profile);
  const locality = reference.localities.find((l) => l.id === profile.locality_id);
  const card = {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.surface,
  } as const;

  return (
    <Screen>
      <View
        style={{
          ...card,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[4],
          padding: space[4],
        }}
      >
        <View
          importantForAccessibility="no-hide-descendants"
          style={{
            width: 56,
            height: 56,
            borderRadius: 28,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: color.brandGreen,
          }}
        >
          <Text variant="h3" tone="onBrand">
            {initials(profile.full_name).toUpperCase()}
          </Text>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="h2" accessibilityRole="header" numberOfLines={1}>
            {profile.full_name ?? ' '}
          </Text>
          <Text variant="bodySm" tone="inkMuted">
            {formatPhone(profile.mobile_e164)}
          </Text>
          {locality ? (
            <Text variant="bodySm" tone="inkMuted">
              {label(locality)}
            </Text>
          ) : null}
        </View>
      </View>

      <View style={{ ...card, gap: space[3], padding: space[4] }}>
        <ProgressBar value={strength.value} label={t('employee.profile.strength')} />
        {strength.next ? (
          <>
            <Text variant="bodySm" tone="inkMuted">
              {t('employee.profile.tipHint')}
            </Text>
            <Button
              variant="secondary"
              icon="plus"
              label={t(`employee.profile.tips.${strength.next.key}`)}
              testID="strength-next"
              onPress={() => openSection(strength.next!.target)}
            />
          </>
        ) : (
          <Text variant="bodySm" tone="inkMuted">
            {t('employee.profile.strengthDone')}
          </Text>
        )}
      </View>

      <Text variant="h3" accessibilityRole="header">
        {t('employee.profile.details')}
      </Text>
      <ProfileSections
        profile={profile}
        reference={reference}
        sections={EDITABLE_SECTIONS}
        onEdit={(step) => openSection(step as EditableSection)}
      />

      <Text variant="h3" accessibilityRole="header">
        {t('employee.profile.settings')}
      </Text>
      <View style={{ ...card, overflow: 'hidden' }}>
        <ListRow
          icon="file"
          label={t('employee.profile.cv')}
          value={profile.cv?.original_name ?? t('employee.profile.cvNone')}
          onPress={() => openSection('cv')}
          testID="open-cv"
        />
        <View style={{ gap: space[2], padding: space[4] }}>
          <Text variant="body" weight={500}>
            {t('employee.profile.language')}
          </Text>
          <LanguageSwitch />
        </View>
        <ListRow
          icon="star"
          label={t('employee.profile.rewards')}
          onPress={() => router.push('/rewards')}
          testID="open-rewards"
        />
        <ListRow
          icon="bell"
          label={t('employee.profile.notifications')}
          onPress={() => router.push('/notification-settings')}
          testID="open-notification-settings"
        />
        <ListRow
          icon="shield-check"
          label={t('employee.profile.privacy')}
          onPress={() => router.push('/privacy')}
        />
        <ListRow
          icon="help-circle"
          label={t('employee.profile.help')}
          onPress={() => router.push('/help')}
        />
        <ListRow
          icon="trash"
          tone="danger"
          label={t('employee.profile.deleteAccount')}
          onPress={() => router.push('/account')}
          testID="open-delete-account"
        />
      </View>

      <Button
        variant="danger"
        icon="logout"
        label={t('common.actions.signOut')}
        onPress={() => void signOut()}
        testID="sign-out"
      />

      <Text variant="caption" tone="inkSubtle" style={{ textAlign: 'center' }}>
        {t('employee.profile.version', {
          version: Constants.expoConfig?.version ?? '—',
          environment: publicConfig.appEnv,
        })}
      </Text>
    </Screen>
  );
}

export default function MyProfileScreen() {
  return <WithProfileData>{(d) => <ProfileBody {...d} />}</WithProfileData>;
}
