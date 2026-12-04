// Referral links (brief §9, C-7): samarth://r/{CODE}. Opening one keeps the code on the device until
// the referral step of onboarding, which pre-fills it. The server still decides everything (D-67):
// a code captured here is only a suggestion the new candidate confirms.
import * as Linking from 'expo-linking';
import { Storage as KvStore } from 'expo-sqlite/kv-store';

const KEY = 'samarth.pending_referral';
export const REFERRAL_CODE = /^[A-HJ-NP-Z2-9]{7}$/;

export function normaliseReferralCode(raw: string | null | undefined): string | null {
  const code = (raw ?? '').trim().toUpperCase();
  return REFERRAL_CODE.test(code) ? code : null;
}

/** Remembers a code from a referral link (not sensitive: plain storage is fine). */
export function savePendingReferral(raw: string | null | undefined): void {
  const code = normaliseReferralCode(raw);
  if (code) KvStore.setItemSync(KEY, code);
}

export function pendingReferral(): string | null {
  return normaliseReferralCode(KvStore.getItemSync(KEY));
}

export function clearPendingReferral(): void {
  KvStore.setItemSync(KEY, '');
}

/** The link that opens the app with the code (samarth://r/CODE in builds). */
export function referralLink(code: string): string {
  return Linking.createURL(`/r/${code}`);
}
