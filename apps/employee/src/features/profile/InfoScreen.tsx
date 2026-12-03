// Read-only content screen (privacy, help): back button, title, sections.
import { router } from 'expo-router';
import type { ReactNode } from 'react';

import { FormScreen } from '@/ui/chrome';

export function InfoScreen({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <FormScreen
      title={title}
      subtitle={subtitle}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/profile'))}
      footer={footer}
    >
      {children}
    </FormScreen>
  );
}
