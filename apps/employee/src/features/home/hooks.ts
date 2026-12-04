// Home (S3): one gated read (home_feed) for every job section. Kept under the jobs key so a pull to
// refresh or a sign-out treats it like the other job lists.
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';

import * as api from '@/lib/api';
import { JOBS_KEY } from '@/features/jobs/hooks';

export const HOME_KEY = [...JOBS_KEY, 'home'] as const;

export function useHomeFeed() {
  return useQuery({ queryKey: HOME_KEY, queryFn: api.fetchHomeFeed });
}

/** Opens Find Jobs with a search, category, areas, sort or the Saved segment applied. */
export function browseJobs(handoff: {
  q?: string;
  category?: string;
  area?: string;
  sort?: api.JobSort;
  segment?: 'all' | 'saved';
}) {
  router.navigate({ pathname: '/jobs', params: { ...handoff, at: String(Date.now()) } });
}

/** "Good morning" / "Good afternoon" / "Good evening" by the device clock. */
export function greetingKey(now = new Date()): 'morning' | 'afternoon' | 'evening' {
  const h = now.getHours();
  return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening';
}

export function firstName(fullName: string | null | undefined): string {
  return (fullName ?? '').trim().split(/\s+/)[0] ?? '';
}
