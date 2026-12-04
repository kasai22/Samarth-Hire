import 'server-only';
import type { CompanyRole, JobStatus } from '@samarth/shared';
import type { JobRevisions } from '@/lib/job-revisions';
import { logger } from './logger';
import { userClient } from './supabase';

export interface JobListItem {
  id: string;
  title: string | null;
  status: JobStatus;
  locality_name: string | null;
  published_at: string | null;
  expires_at: string | null;
  featured_until: string | null;
  application_deadline: string | null;
  updated_at: string;
  created_by_name: string | null;
  applications: number;
  new_applications: number;
  views: number;
  assignees: number;
}

export interface JobList {
  total: number;
  counts: Partial<Record<JobStatus, number>>;
  items: JobListItem[];
}

export async function getEmployerJobs(filters: {
  status?: JobStatus[];
  q?: string;
  mine?: boolean;
  limit?: number;
  offset?: number;
}): Promise<JobList | null> {
  const supabase = await userClient();
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('employer_jobs', { p: filters });
  if (error) {
    logger.error('jobs.list_failed', { code: error.code });
    return null;
  }
  return data as JobList;
}

export interface EmployerJobRow {
  id: string;
  company_id: string;
  status: JobStatus;
  title: string | null;
  sector_id: string | null;
  category_id: string | null;
  description: string | null;
  responsibilities: string | null;
  qualifications: string | null;
  vacancies: number;
  employment_type_code: string | null;
  salary_disclosed: boolean;
  salary_not_disclosed_ack: boolean;
  salary_min: number | null;
  salary_max: number | null;
  salary_period: 'month' | 'week' | 'day' | null;
  locality_id: string | null;
  locality_name: string | null;
  address_text: string | null;
  education_min_code: string | null;
  experience_code: string | null;
  shift_codes: string[];
  shift_timing: string | null;
  working_hours: string | null;
  benefit_codes: string[];
  benefits_other: string | null;
  skill_codes: string[];
  application_deadline: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  contact_email: string | null;
  no_candidate_fees_confirmed: boolean;
  published_at: string | null;
  expires_at: string | null;
  featured_until: string | null;
  closed_reason_code: string | null;
  has_applications: boolean;
  version: number;
  created_by: string;
  created_by_name: string | null;
  created_at: string;
  updated_at: string;
}

export interface EmployerJobDetail {
  job: EmployerJobRow;
  history: { from: JobStatus | null; to: JobStatus; actor_kind: string; actor: string | null; reason: string | null; at: string }[];
  versions: number;
  assignees: { user_id: string; full_name: string; role: CompanyRole }[];
  assignable: { user_id: string; full_name: string; role: CompanyRole }[];
  stats: { applications: number; new_applications: number; views: number };
  can: { manage: boolean; publish: boolean; create: boolean; view_applicants: boolean };
  publish_errors: Record<string, string>;
  locked_fields: string[];
}

/** One job the caller may see, or null (not found or not permitted look the same). */
export async function getEmployerJob(id: string): Promise<EmployerJobDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = await userClient();
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('employer_job', { p_job: id });
  if (error) {
    logger.error('jobs.detail_failed', { code: error.code });
    return null;
  }
  return (data as EmployerJobDetail | null) ?? null;
}

const JOB_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Open revision and edit history of a job (D-98); null when the job is not visible. */
export async function getJobRevisions(jobId: string): Promise<JobRevisions | null> {
  if (!JOB_UUID.test(jobId)) return null;
  const supabase = await userClient();
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('employer_job_revisions', { p_job: jobId });
  if (error) {
    logger.error('jobs.revisions_failed', { code: error.code });
    return null;
  }
  return (data as JobRevisions | null) ?? null;
}
