// Search field (DS SearchField, filled): Find Jobs searches as you type; Home hands the text over
// to Find Jobs on submit.
import { Pressable, TextInput, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { useLocale, useTheme } from '@/providers/AppProviders';
import { textStyle } from '@/theme/theme';
import { Icon } from '@/ui/primitives';

export function SearchBox({
  value,
  onChange,
  onSubmit,
  testID = 'job-search',
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit?: () => void;
  testID?: string;
}) {
  const t = useTranslations('employee.jobs');
  const { color, space, radius, size } = useTheme();
  const { locale } = useLocale();
  return (
    <View
      style={{
        minHeight: size.touchMin,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[2],
        paddingLeft: space[3],
        borderRadius: radius.pill,
        borderWidth: 1,
        borderColor: color.borderStrong,
        backgroundColor: color.surface,
      }}
    >
      <Icon name="search" size={20} color={color.inkMuted} />
      <TextInput
        accessibilityLabel={t('searchLabel')}
        placeholder={t('searchPlaceholder')}
        placeholderTextColor={color.inkSubtle}
        value={value}
        onChangeText={onChange}
        returnKeyType="search"
        onSubmitEditing={onSubmit}
        maxLength={100}
        testID={testID}
        style={[
          textStyle('body', locale),
          { flex: 1, color: color.ink, paddingVertical: space[2] },
        ]}
      />
      {value ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('clearSearch')}
          onPress={() => onChange('')}
          style={{
            width: size.touchMin,
            height: size.touchMin,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name="x" size={20} color={color.inkMuted} />
        </Pressable>
      ) : null}
    </View>
  );
}
