// Samarth Rewards (S7): the dashboard read, sharing the code (WhatsApp or the Android share sheet)
// and payout requests. All amounts come from my_rewards; the app never computes a reward.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Linking, Share } from 'react-native';
import { useTranslations } from 'use-intl';

import * as api from '@/lib/api';
import { PLAY_STORE_URL } from '@/lib/store-link';

export const REWARDS_KEY = ['rewards'] as const;

export function useRewards() {
  return useQuery({ queryKey: REWARDS_KEY, queryFn: api.fetchRewards });
}

export function useRequestPayout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (upi: string) => api.requestPayout(upi),
    onSettled: () => queryClient.invalidateQueries({ queryKey: REWARDS_KEY }),
  });
}

/** Client-side check only, to catch typos early; the server validates again. */
export function isUpiId(v: string): boolean {
  return /^[a-z0-9._-]{2,128}@[a-z][a-z0-9]{1,63}$/.test(v.trim().toLowerCase());
}

/** Shares the code with the Play Store link, then counts the share ("Total invited"). */
export function useShareReferral() {
  const t = useTranslations('employee.rewards');
  const queryClient = useQueryClient();
  return async (code: string | null | undefined, via: 'whatsapp' | 'native') => {
    const message = code
      ? t('shareMessage', { code, link: PLAY_STORE_URL })
      : t('shareMessageNoCode');
    if (via === 'whatsapp') {
      // wa.me opens WhatsApp when installed and the web version otherwise; no package query needed.
      await Linking.openURL(`https://wa.me/?text=${encodeURIComponent(message)}`);
    } else {
      const r = await Share.share({ message });
      if (r.action === Share.dismissedAction) return;
    }
    api.track('referral_link_shared', { via });
    if (code) {
      await api.recordReferralShare().catch(() => undefined);
      void queryClient.invalidateQueries({ queryKey: REWARDS_KEY });
    }
  };
}
