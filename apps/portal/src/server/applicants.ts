import 'server-only';
import type { ApplicationStatus, InterviewKind, InterviewStatus, JobStatus } from '@samarth/shared';
import { applicantsRpcFilters, type ApplicantFilters } from '@/lib/applicants';
import { logger } from './logger';
import { userClient } from './supabase';

// Employer applicant tracking reads (E6). The RPCs return only applications the caller may see
// (company, role and job assignment, D-95) and only the profile snapshot the candidate shared.

export interface Label {
  en: string;
  te: string | null;
}

export interface ApplicantListItem {
  id: string;
  job_id: string;
  job_title: string | null;
  status: ApplicationStatus;
  applied_at: string;
  status_changed_at: string;
  viewed: boolean;
  full_name: string | null;
  locality: Label | null;
  education_code: string | null;
  experience_code: string | null;
  experience_years: number | null;
  skill_codes: string[];
  has_cv: boolean;
  interview_at: string | null;
}

export interface ApplicantList {
  total: number;
  counts: Partial<Record<ApplicationStatus, number>>;
  items: ApplicantListItem[];
  jobs: { id: string; title: string | null; status: JobStatus }[];
}

export async function getApplicants(filters: ApplicantFilters): Promise<ApplicantList | null> {
  const supabase = await userClient();
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('employer_applicants', { p: applicantsRpcFilters(filters) });
  if (error) {
    logger.error('applicants.list_failed', { code: error.code });
    return null;
  }
  return data as ApplicantList;
}

export interface Interview {
  id: string;
  application_id: string;
  kind: InterviewKind;
  starts_at: string;
  duration_minutes: number;
  location: string | null;
  instructions: string | null;
  notes: string | null;
  status: InterviewStatus;
  cancel_reason: string | null;
  reschedule_count: number;
  updated_at: string;
  created_by: string | null;
}

export interface ApplicationDetail {
  application: {
    id: string;
    status: ApplicationStatus;
    applied_at: string;
    status_changed_at: string;
    interview_at: string | null;
    interview_location: string | null;
    interview_note: string | null;
  };
  job: { id: string; title: string | null; status: JobStatus; locality: Label | null };
  candidate: {
    full_name: string | null;
    mobile_e164: string | null;
    locality: Label | null;
    pincode: string | null;
    education_code: string | null;
    education_stream_code: string | null;
    institution_name: string | null;
    experience_code: string | null;
    experience_years: number | null;
    previous_job_title: string | null;
    previous_sector: Label | null;
    skill_codes: string[];
    skills_other: string[] | string | null;
    preferred_role: string | null;
    preferred_categories: Label[];
    employment_type_codes: string[];
    shift_codes: string[];
    availability_code: string | null;
    available_from: string | null;
    expected_salary_min: number | null;
    expected_salary_max: number | null;
    salary_period: string | null;
    salary_undisclosed: boolean;
  };
  sharing_notice_version: string | null;
  cv: { name: string; mime: string; available: boolean } | null;
  history: {
    from: ApplicationStatus | null;
    to: ApplicationStatus;
    actor_kind: string;
    actor: string | null;
    correction: boolean;
    note: string | null;
    at: string;
  }[];
  notes: { id: string; body: string; at: string; mine: boolean; author: string | null }[];
  interviews: Interview[];
  other_applications: { id: string; job_title: string | null; status: ApplicationStatus; applied_at: string }[];
  can: { manage: boolean; correct: boolean; interviews: boolean; notes: boolean };
  correction_window_days: number;
}

/** One application, or null when it does not exist or the caller may not see it (shown as 404). */
export async function getApplication(id: string): Promise<ApplicationDetail | null | 'error'> {
  const supabase = await userClient();
  if (!supabase) return 'error';
  const { data, error } = await supabase.rpc('employer_application', { p_id: id });
  if (error) {
    logger.error('applicants.detail_failed', { code: error.code });
    return 'error';
  }
  return (data as ApplicationDetail | null) ?? null;
}

export interface InterviewListItem extends Interview {
  candidate_name: string | null;
  job_id: string;
  job_title: string | null;
  application_status: ApplicationStatus;
}

export async function getInterviews(scope: 'upcoming' | 'past', limit = 50): Promise<InterviewListItem[] | null> {
  const supabase = await userClient();
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('employer_interviews', { p_scope: scope, p_limit: limit });
  if (error) {
    logger.error('interviews.list_failed', { code: error.code });
    return null;
  }
  return (data as InterviewListItem[]) ?? [];
}
