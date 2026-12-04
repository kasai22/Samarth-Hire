// Applications (S6): apply, the applied/closed state shown on every job card, and My Applications.
// Applying goes through apply_to_job only; statuses change only on the employer/admin side.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';

import * as api from '@/lib/api';
import { JOBS_KEY } from '@/features/jobs/hooks';
import { STATUS_KEY } from '@/lib/session';

export const APPLICATIONS_KEY = ['applications'] as const;
/**
 * Jobs the server said were closed when the candidate tried to apply (this session only). Kept
 * outside APPLICATIONS_KEY so refreshing the applications never wipes it.
 */
const CLOSED_KEY = ['closed-jobs'] as const;

export function useApplications() {
  return useQuery({ queryKey: APPLICATIONS_KEY, queryFn: api.fetchApplications });
}

export function useApplication(id: string) {
  return useQuery({
    queryKey: [...APPLICATIONS_KEY, 'detail', id],
    queryFn: () => api.fetchApplication(id),
  });
}

/** The candidate's application for each job they applied to, by job id. */
export function useAppliedJobs(): Map<string, api.ApplicationSummary> {
  const { data } = useApplications();
  return useMemo(() => new Map((data ?? []).map((a) => [a.job_id, a])), [data]);
}

function useClosedJobIds(): Set<string> {
  const { data } = useQuery<string[]>({
    queryKey: CLOSED_KEY,
    queryFn: () => [],
    staleTime: Infinity,
    gcTime: Infinity,
  });
  return useMemo(() => new Set(data ?? []), [data]);
}

/** Today's date in India (YYYY-MM-DD): the last date to apply is an India date. */
export function indiaToday(now = new Date()): string {
  return new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
}

/** A listed job is closed to applications once it expires or its last date to apply has passed. */
export function isPastDeadline(
  job: Pick<api.JobCard, 'expires_at' | 'application_deadline'>,
  now = new Date(),
): boolean {
  return (
    new Date(job.expires_at).getTime() <= now.getTime() ||
    (!!job.application_deadline && job.application_deadline < indiaToday(now))
  );
}

export type ApplyState =
  { kind: 'open' } | { kind: 'applied'; application: api.ApplicationSummary } | { kind: 'closed' };

/** What the primary action of a job card or job detail should be. Applied wins over closed. */
export function useApplyState(): (
  job: Pick<api.JobCard, 'id' | 'expires_at' | 'application_deadline'> | { id: string },
) => ApplyState {
  const applied = useAppliedJobs();
  const closed = useClosedJobIds();
  return (job) => {
    const application = applied.get(job.id);
    if (application) return { kind: 'applied', application };
    if (closed.has(job.id) || !('expires_at' in job) || isPastDeadline(job)) {
      return { kind: 'closed' };
    }
    return { kind: 'open' };
  };
}

/**
 * Sends one application. The caller passes the idempotency key it created when the confirm sheet
 * opened, so retries of the same attempt can never apply twice.
 */
export function useApply() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ jobId, key }: { jobId: string; key: string }) => api.applyToJob(jobId, key),
    onSuccess: ({ application }) => {
      queryClient.setQueryData<api.ApplicationSummary[]>(APPLICATIONS_KEY, (list = []) => [
        application,
        ...list.filter((a) => a.id !== application.id),
      ]);
      void queryClient.invalidateQueries({ queryKey: APPLICATIONS_KEY });
    },
    onError: (err, { jobId }) => {
      const code = (err as api.ApiError).code;
      // The server re-checks the profile gate; re-read it so the app routes to what is missing.
      if (code === 'profile_incomplete')
        void queryClient.invalidateQueries({ queryKey: STATUS_KEY });
      if (code === 'job_closed') {
        queryClient.setQueryData<string[]>(CLOSED_KEY, (ids = []) => [...ids, jobId]);
        void queryClient.invalidateQueries({ queryKey: [...JOBS_KEY, 'detail', jobId] });
      }
    },
  });
}

/**
 * Closed = a final decision, or the job stopped taking applications before the employer acted.
 * Anything the employer is still moving forward (shortlisted, interview…) stays Active.
 */
export function isClosedApplication(a: api.ApplicationSummary): boolean {
  return (
    a.status === 'selected' || a.status === 'rejected' || (!a.job_open && a.status === 'applied')
  );
}
