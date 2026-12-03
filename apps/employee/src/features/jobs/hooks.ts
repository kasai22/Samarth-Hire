// Job data for Find Jobs, the job detail screen and (S3) Home. All reads go through the gated
// search_jobs / get_public_job / my_saved_jobs RPCs; nothing is cached across sign-outs.
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import { useCallback } from 'react';
import { useTranslations } from 'use-intl';

import * as api from '@/lib/api';
import { formatRupees } from '@/lib/format';

export const JOBS_KEY = ['jobs'] as const;
const SAVED_KEY = [...JOBS_KEY, 'saved'] as const;
const PAGE_SIZE = 20;

export function useJobSearch(filters: api.JobFilters, sort: api.JobSort) {
  return useInfiniteQuery({
    queryKey: [...JOBS_KEY, 'search', filters, sort],
    queryFn: ({ pageParam }) => api.searchJobs(filters, sort, PAGE_SIZE, pageParam),
    initialPageParam: 0,
    // Keep showing the previous results while a new search or filter loads.
    placeholderData: (prev) => prev,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.items.length, 0);
      return loaded < last.total && last.items.length > 0 ? loaded : undefined;
    },
  });
}

/** Number of matches for the filter sheet's "Show N jobs" button. */
export function useJobCount(filters: api.JobFilters, enabled: boolean) {
  return useQuery({
    queryKey: [...JOBS_KEY, 'count', filters],
    queryFn: () => api.searchJobs(filters, 'relevant', 0, 0).then((r) => r.total),
    enabled,
    placeholderData: (prev) => prev,
  });
}

export function useSavedJobs() {
  return useQuery({ queryKey: SAVED_KEY, queryFn: api.fetchSavedJobs });
}

export function useJob(id: string) {
  return useQuery({ queryKey: [...JOBS_KEY, 'detail', id], queryFn: () => api.getJob(id) });
}

/**
 * Save / unsave with an optimistic update of the saved list and the job's detail, rolled back if
 * the server refuses (for example the job closed in the meantime).
 */
export function useToggleSaved() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ job, saved }: { job: api.JobCard | { id: string }; saved: boolean }) =>
      api.setJobSaved(job.id, saved),
    onMutate: async ({ job, saved }) => {
      await queryClient.cancelQueries({ queryKey: SAVED_KEY });
      const previous = queryClient.getQueryData<api.SavedJob[]>(SAVED_KEY);
      queryClient.setQueryData<api.SavedJob[]>(SAVED_KEY, (list = []) => {
        const rest = list.filter((j) => j.id !== job.id);
        if (!saved) return rest;
        if (!('title' in job)) return list;
        return [{ ...job, available: true, saved_at: new Date().toISOString() }, ...rest];
      });
      queryClient.setQueryData<api.JobLookup>([...JOBS_KEY, 'detail', job.id], (d) =>
        d ? { ...d, saved } : d,
      );
      api.track(saved ? 'job_saved' : 'job_unsaved', { job_id: job.id });
      return { previous };
    },
    onError: (_err, { job, saved }, ctx) => {
      queryClient.setQueryData(SAVED_KEY, ctx?.previous);
      queryClient.setQueryData<api.JobLookup>([...JOBS_KEY, 'detail', job.id], (d) =>
        d ? { ...d, saved: !saved } : d,
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: SAVED_KEY }),
  });
}

/** Ids of saved jobs, for bookmark state on cards. */
export function useSavedIds(): Set<string> {
  const saved = useSavedJobs();
  return new Set((saved.data ?? []).map((j) => j.id));
}

/** All items loaded so far in an infinite search. */
export function flattenPages(data: InfiniteData<api.JobPage> | undefined): api.JobCard[] {
  return data?.pages.flatMap((p) => p.items) ?? [];
}

/** Card texts: pay line and posted-ago line, localized. */
export function useJobText() {
  const t = useTranslations('employee.jobs.card');
  const salary = useCallback(
    (j: Pick<api.JobCard, 'salary_disclosed' | 'salary_min' | 'salary_max' | 'salary_period'>) => {
      if (!j.salary_disclosed || (j.salary_min == null && j.salary_max == null)) {
        return t('salaryHidden');
      }
      const period = t(`per.${j.salary_period ?? 'month'}`);
      if (j.salary_min != null && j.salary_max != null && j.salary_max !== j.salary_min) {
        return t('salaryRange', {
          min: formatRupees(j.salary_min),
          max: formatRupees(j.salary_max),
          period,
        });
      }
      return t('salaryFrom', { min: formatRupees((j.salary_min ?? j.salary_max)!), period });
    },
    [t],
  );
  const posted = useCallback(
    (publishedAt: string) => {
      const days = daysAgo(publishedAt);
      return days <= 0
        ? t('postedToday')
        : days === 1
          ? t('postedYesterday')
          : t('postedDaysAgo', { days });
    },
    [t],
  );
  return { salary, posted };
}

/** Whole calendar days between a timestamp and today, in the device's time zone. */
export function daysAgo(ts: string, now = new Date()): number {
  const d = new Date(ts);
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  return Math.round((start(now) - start(d)) / 86_400_000);
}

/** How many filters are set (the search text is not a filter). */
export function filterCount(f: api.JobFilters): number {
  return (
    (f.category_ids?.length ? 1 : 0) +
    (f.locality_ids?.length ? 1 : 0) +
    (f.experience_codes?.length ? 1 : 0) +
    (f.employment_types?.length ? 1 : 0) +
    (f.shift_codes?.length ? 1 : 0) +
    (f.salary_min ? 1 : 0) +
    (f.posted_within_days ? 1 : 0)
  );
}
