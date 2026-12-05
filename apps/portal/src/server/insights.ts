import 'server-only';
import { logger } from './logger';
import { userClient } from './supabase';

// Employer dashboard (E3) and analytics (E7). The RPCs scope everything to the caller's role
// (D-95); a figure the caller may not see comes back as null and is shown as "not available".

export interface DashboardData {
  generated_at: string;
  company: { verification_state: string; account_status: string } | null;
  jobs: Record<'active' | 'paused' | 'draft' | 'payment_pending' | 'suspended' | 'expiring_7d' | 'ended_30d', number>;
  applications: Record<'total' | 'new_7d' | 'unviewed' | 'shortlisted' | 'interview_scheduled' | 'selected', number> | null;
  interviews_upcoming: number | null;
  credits: number | null;
  expiring_jobs: { id: string; title: string | null; status: string; expires_at: string; applications: number | null }[];
  recent_applications:
    | { id: string; job_id: string; job_title: string | null; name: string | null; status: string; applied_at: string; viewed: boolean }[]
    | null;
  recent_job_events: { job_id: string; job_title: string | null; from: string | null; to: string; actor_kind: string; at: string }[];
}

export interface AnalyticsJob {
  id: string;
  title: string | null;
  status: string;
  published_at: string;
  expires_at: string | null;
  views: number | null;
  views_partial: boolean;
  apply_starts: number | null;
  applications: number | null;
  first_application_hours: number | null;
  shortlisted: number | null;
  interviewed: number | null;
  selected: number | null;
}

export interface AnalyticsData {
  generated_at: string;
  days: number;
  from: string;
  views_since: string | null;
  applications_visible: boolean;
  jobs: AnalyticsJob[];
  funnel: Record<'views' | 'applied' | 'shortlisted' | 'contacted' | 'interviewed' | 'selected', number | null> | null;
  time_to_first_application: {
    average_hours: number | null;
    median_hours: number | null;
    jobs_with_applications: number;
    jobs_without: number;
  } | null;
  posting: { month: string; published: number }[];
  spending: {
    paid_orders: number;
    paid_paise: number;
    refunded_paise: number;
    paid_orders_all_time: number;
    paid_paise_all_time: number;
    purchase_months: number;
    repeat_purchaser: boolean;
    first_paid_at: string | null;
    last_paid_at: string | null;
    bundles: number;
    featured: number;
  } | null;
}

async function read<T>(fn: string, args: Record<string, unknown> = {}): Promise<T | null> {
  const supabase = await userClient();
  if (!supabase) return null;
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    logger.error('insights.read_failed', { fn, code: error.code });
    return null;
  }
  return data as T;
}

export const getDashboard = () => read<DashboardData>('employer_dashboard');

/** Periods the analytics page offers (days). */
export const ANALYTICS_PERIODS = [30, 90, 180, 365] as const;
export const getAnalytics = (days: number) => read<AnalyticsData>('employer_analytics', { p_days: days });
