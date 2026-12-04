// DS StatusBadge for application statuses. "rejected" reads "Not selected" (PRD wording).
import { View } from 'react-native';
import { useTranslations } from 'use-intl';

import type * as api from '@/lib/api';
import { useTheme } from '@/providers/AppProviders';
import { Text } from '@/ui/primitives';

export function StatusBadge({ status }: { status: api.ApplicationStatus }) {
  const t = useTranslations('employee.applications.status');
  const { color, space, radius } = useTheme();
  const palette = {
    applied: { bg: color.infoBg, fg: color.info },
    shortlisted: { bg: color.gold100, fg: color.goldText },
    contacted: { bg: color.gold100, fg: color.goldText },
    interview_scheduled: { bg: color.gold100, fg: color.goldText },
    selected: { bg: color.successBg, fg: color.success },
    rejected: { bg: color.surfaceSunken, fg: color.inkMuted },
  }[status];
  return (
    <View
      style={{
        alignSelf: 'flex-start',
        paddingHorizontal: space[2],
        paddingVertical: 2,
        borderRadius: radius.pill,
        backgroundColor: palette.bg,
      }}
    >
      <Text variant="caption" weight={600} style={{ color: palette.fg }}>
        {t(status)}
      </Text>
    </View>
  );
}
