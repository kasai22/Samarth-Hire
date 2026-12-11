// Every Supabase call the employee app makes lives here, so screens stay declarative and tests can
// swap this module for an in-memory fake (src/__tests__/fake-api.ts). The database is the authority
// for every rule (RLS + RPCs, supabase/migrations/*_onboarding.sql); nothing here grants access.
import type { Session } from '@supabase/supabase-js';
import Constants from 'expo-constants';
import { randomUUID } from 'expo-crypto';
import { File, UploadType } from 'expo-file-system';
import * as WebBrowser from 'expo-web-browser';

import { msg91Config, publicConfig } from './env';
import * as msg91 from './msg91';
import { supabase } from './supabase';

// ---------------- types ----------------
export type OnboardingStep =
  | 'personal'
  | 'location'
  | 'education'
  | 'preferences'
  | 'experience'
  | 'salary'
  | 'cv'
  | 'referral'
  | 'review'
  | 'done';

export type ProfileStatus = {
  complete: boolean;
  onboarding_step: OnboardingStep;
  missing: string[];
};

/** Columns of candidate_profiles the candidate may edit (column grants in the migrations). */
export type ProfilePatch = Partial<{
  full_name: string | null;
  locality_id: string | null;
  pincode: string | null;
  education_code: string | null;
  education_stream_code: string | null;
  institution_name: string | null;
  preferred_role: string | null;
  employment_type_codes: string[];
  preferred_locality_ids: string[];
  experience_code: string | null;
  experience_years: number | null;
  previous_job_title: string | null;
  previous_sector_id: string | null;
  skill_codes: string[];
  expected_salary_min: number | null;
  expected_salary_max: number | null;
  salary_period: 'month' | 'week' | 'day' | null;
  availability_code: string | null;
  available_from: string | null;
  shift_codes: string[];
  onboarding_step: OnboardingStep;
}>;

export type CvFile = {
  id: string;
  original_name: string;
  size_bytes: number;
  storage_path: string;
  created_at: string;
};

export type Profile = Required<ProfilePatch> & {
  user_id: string;
  mobile_e164: string;
  completed_at: string | null;
  preferred_category_ids: string[];
  age_confirmed: boolean;
  cv: CvFile | null;
  referral: { referrer_first_name: string | null } | null;
};

export type Option = { code: string; label_en: string; label_te: string | null };
export type Locality = {
  id: string;
  name_en: string;
  name_te: string | null;
  pincode: string | null;
};
export type Sector = { id: string; slug: string; label_en: string; label_te: string | null };
export type Category = Sector & { sector_id: string };
export type City = {
  id: string;
  name_en: string;
  name_te: string | null;
  state: string;
  district: string | null;
};

export type ReferenceData = {
  city: City | null;
  localities: Locality[];
  sectors: Sector[];
  categories: Category[];
  options: Record<
    | 'education'
    | 'education_stream'
    | 'experience_band'
    | 'availability'
    | 'shift'
    | 'employment_type'
    | 'skill'
    | 'benefit'
    | 'report_reason',
    Option[]
  >;
  settings: {
    cvMaxBytes: number;
    otpResendSeconds: number;
    /** Policy links (D-44); null until Legal publishes them. */
    policyUrls: { privacy: string | null; terms: string | null };
    /** Support contact set by Operations; null fields are not shown. */
    support: { email: string | null; phone: string | null; hours: string | null };
  };
};

export type DeletionRequest = { id: string; status: string; created_at: string };

export type ReferralResult =
  | { ok: true; referrer_first_name: string | null }
  | {
      ok: false;
      error:
        | 'invalid_referral_code'
        | 'self_referral'
        | 'already_referred'
        | 'referral_window_closed'
        | 'rate_limited';
    };

/** A failure with a stable code that screens turn into an i18n message (src/lib/errors.ts). */
export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message?: string,
  ) {
    super(message ?? code);
    this.name = 'ApiError';
  }
}

// ---------------- helpers ----------------
function db() {
  if (!supabase) throw new ApiError('not_configured');
  return supabase;
}

/** Normalises Supabase/PostgREST/auth errors into an ApiError with a stable code. */
function raise(
  err: { message?: string; code?: string; status?: number } | null | undefined,
): never {
  const message = err?.message ?? 'unknown';
  // RPCs raise their codes as the exception message (e.g. 'profile_incomplete').
  const known = /^[a-z_]+$/.test(message) ? message : null;
  if (known) throw new ApiError(known, message);
  if (
    err?.code === 'over_sms_send_rate_limit' ||
    err?.code === 'over_request_rate_limit' ||
    err?.status === 429
  )
    throw new ApiError('rate_limited', message);
  if (err?.code === 'otp_expired') throw new ApiError('otp_invalid', message);
  if (err?.code === 'sms_send_failed' || err?.code === 'hook_payload_invalid')
    throw new ApiError('sms_failed', message);
  if (err?.code === 'phone_provider_disabled') throw new ApiError('not_configured', message);
  if (/network|fetch|timeout/i.test(message)) throw new ApiError('network', message);
  throw new ApiError('unknown', message);
}

async function uid(): Promise<string> {
  const { data } = await db().auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new ApiError('signed_out');
  return id;
}

// ---------------- session and OTP ----------------
export async function getSession(): Promise<Session | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session;
}

export function onSessionChange(cb: (session: Session | null) => void): () => void {
  if (!supabase) return () => undefined;
  const { data } = supabase.auth.onAuthStateChange((_event, session) => cb(session));
  return () => data.subscription.unsubscribe();
}

/** What the code screen needs after a code was sent. */
export interface OtpChallenge {
  /** Digits in the code. */
  length: number;
  /** Seconds before "Resend OTP" is offered. */
  resendSeconds: number;
  /** True when MSG91 verified the number without a code: the user is already signed in. */
  signedIn: boolean;
}

const SUPABASE_OTP: OtpChallenge = { length: 6, resendSeconds: 30, signedIn: false };

// MSG91 widget sign-in state, in memory only: the request id of the code on screen, and the access
// token of a code MSG91 accepted whose Supabase sign-in has not finished (so a retry can reuse it).
const msg91Requests = new Map<string, string>();
const msg91Tokens = new Map<string, string>();

async function viaMsg91<T>(fn: (cfg: Extract<typeof msg91Config, { enabled: true }>) => Promise<T>): Promise<T> {
  if (!msg91Config.enabled) throw new ApiError('not_configured');
  try {
    return await fn(msg91Config);
  } catch (e) {
    if (e instanceof msg91.Msg91Error) throw new ApiError(e.code, e.message);
    throw e;
  }
}

/**
 * Turns an MSG91 access token into a Supabase session (D-119): the portal checks the token with
 * MSG91 and arms a bridge for the number; Supabase Auth's OTP for that number is then kept by the
 * Send SMS hook instead of being texted, claimed here once, and used to sign in as usual.
 */
async function finishMsg91SignIn(
  cfg: Extract<typeof msg91Config, { enabled: true }>,
  phone: string,
  accessToken: string,
): Promise<void> {
  await msg91.bridge(cfg, 'arm', phone, accessToken);
  const sent = await db().auth.signInWithOtp({ phone, options: { channel: 'sms' } });
  if (sent.error) raise(sent.error);
  let claimed = await msg91.bridge(cfg, 'claim', phone, accessToken);
  for (let i = 0; claimed.notReady && i < 2; i++) {
    await new Promise((r) => setTimeout(r, 500));
    claimed = await msg91.bridge(cfg, 'claim', phone, accessToken);
  }
  if (!claimed.otp) throw new ApiError('unknown', 'bridge_claim_empty');
  const { error } = await db().auth.verifyOtp({ phone, token: claimed.otp, type: 'sms' });
  if (error) raise(error);
}

/**
 * Sends a sign-in code by SMS. `phone` is E.164 (+91XXXXXXXXXX). With the MSG91 widget configured
 * MSG91 sends and checks the code; otherwise Supabase Auth does (6 digits).
 */
export async function sendOtp(phone: string): Promise<OtpChallenge> {
  if (!msg91Config.enabled) {
    const { error } = await db().auth.signInWithOtp({ phone, options: { channel: 'sms' } });
    if (error) raise(error);
    return SUPABASE_OTP;
  }
  return viaMsg91(async (cfg) => {
    db(); // fail early when Supabase itself is not configured
    const [settings, sent] = await Promise.all([msg91.widgetSettings(cfg), msg91.sendCode(cfg, phone)]);
    msg91Tokens.delete(phone);
    if ('accessToken' in sent) {
      msg91Requests.delete(phone);
      await finishMsg91SignIn(cfg, phone, sent.accessToken);
      return { ...settings, signedIn: true };
    }
    msg91Requests.set(phone, sent.reqId);
    return { ...settings, signedIn: false };
  });
}

/** Sends a new code to the same number ("Resend OTP"). */
export async function resendOtp(phone: string): Promise<void> {
  if (!msg91Config.enabled) {
    await sendOtp(phone);
    return;
  }
  await viaMsg91(async (cfg) => {
    const reqId = msg91Requests.get(phone);
    if (!reqId) throw new ApiError('otp_expired');
    msg91Tokens.delete(phone);
    msg91Requests.set(phone, await msg91.resendCode(cfg, reqId));
  });
}

export async function verifyOtp(phone: string, token: string): Promise<void> {
  if (!msg91Config.enabled) {
    const { error } = await db().auth.verifyOtp({ phone, token, type: 'sms' });
    if (error) raise(error);
    return;
  }
  await viaMsg91(async (cfg) => {
    let accessToken = msg91Tokens.get(phone);
    if (!accessToken) {
      const reqId = msg91Requests.get(phone);
      if (!reqId) throw new ApiError('otp_expired');
      accessToken = await msg91.verifyCode(cfg, reqId, token);
      msg91Tokens.set(phone, accessToken);
    }
    try {
      await finishMsg91SignIn(cfg, phone, accessToken);
    } catch (e) {
      // A used token cannot be bridged again: the next try needs a new code.
      if (e instanceof msg91.Msg91Error && e.code === 'otp_expired') msg91Tokens.delete(phone);
      throw e;
    }
    msg91Requests.delete(phone);
    msg91Tokens.delete(phone);
  });
}

export async function signOut(): Promise<void> {
  if (!supabase) return;
  await supabase.auth.signOut({ scope: 'local' });
}

// ---------------- profile and onboarding ----------------
export async function fetchProfileStatus(): Promise<ProfileStatus> {
  const { data, error } = await db().rpc('my_profile_status');
  if (error) raise(error);
  return data as ProfileStatus;
}

export async function fetchProfile(): Promise<Profile> {
  const me = await uid();
  const client = db();
  const [profile, cats, cv, age, referral] = await Promise.all([
    client.from('candidate_profiles').select('*').eq('user_id', me).single(),
    client.from('candidate_preferred_categories').select('category_id').eq('candidate_id', me),
    client
      .from('candidate_files')
      .select('id, original_name, size_bytes, storage_path, created_at')
      .eq('candidate_id', me)
      .eq('status', 'active')
      .maybeSingle(),
    client
      .from('consents')
      .select('granted')
      .eq('user_id', me)
      .eq('purpose', 'age_18_plus')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    client.from('referral_attributions').select('referrer_id').eq('referee_id', me).maybeSingle(),
  ]);
  for (const r of [profile, cats, cv, age, referral]) if (r.error) raise(r.error);
  return {
    ...(profile.data as Omit<
      Profile,
      'preferred_category_ids' | 'age_confirmed' | 'cv' | 'referral'
    >),
    preferred_category_ids: (cats.data ?? []).map((c: { category_id: string }) => c.category_id),
    age_confirmed: (age.data as { granted: boolean } | null)?.granted === true,
    cv: (cv.data as CvFile | null) ?? null,
    // The referrer's name is shown once, right after applying the code; afterwards only "referred".
    referral: referral.data ? { referrer_first_name: null } : null,
  };
}

export async function updateProfile(patch: ProfilePatch): Promise<void> {
  const me = await uid();
  const { error } = await db().from('candidate_profiles').update(patch).eq('user_id', me);
  if (error) raise(error);
}

export async function setPreferredCategories(ids: string[]): Promise<void> {
  const { error } = await db().rpc('set_preferred_categories', { p_category_ids: ids });
  if (error) raise(error);
}

export async function confirmAge(confirmed: boolean): Promise<void> {
  const { error } = await db().rpc('confirm_age_18_plus', { p_confirmed: confirmed });
  if (error) raise(error);
}

export async function applyReferralCode(code: string): Promise<ReferralResult> {
  const { data, error } = await db().rpc('apply_referral_code', { p_code: code });
  if (error) raise(error);
  return data as ReferralResult;
}

export async function completeOnboarding(): Promise<{ referral_code: string }> {
  const { data, error } = await db().rpc('complete_onboarding');
  if (error) raise(error);
  return data as { referral_code: string };
}

export async function setPreferredLanguage(locale: 'en' | 'te'): Promise<void> {
  const me = await uid();
  const { error } = await db()
    .from('profiles')
    .update({ preferred_language: locale })
    .eq('user_id', me);
  if (error) raise(error);
}

// ---------------- jobs (S4/S5, supabase/migrations/*_discovery.sql) ----------------
/** Fields shown on a job card. Pay is null when the employer does not disclose it. */
export type JobCard = {
  id: string;
  title: string;
  company_id: string;
  company_name: string;
  company_verified: boolean;
  sector_id: string | null;
  category_id: string | null;
  locality_id: string | null;
  salary_min: number | null;
  salary_max: number | null;
  salary_period: 'month' | 'week' | 'day' | null;
  salary_disclosed: boolean;
  employment_type_code: string | null;
  shift_codes: string[];
  experience_code: string | null;
  vacancies: number;
  is_featured: boolean;
  published_at: string;
  expires_at: string;
  application_deadline: string | null;
};

export type JobDetail = JobCard & {
  description: string | null;
  address_text: string | null;
  education_min_code: string | null;
  shift_timing: string | null;
  working_hours: string | null;
  benefit_codes: string[];
  benefits_other: string | null;
  skill_codes: string[];
};

export type JobFilters = {
  q?: string;
  category_ids?: string[];
  locality_ids?: string[];
  experience_codes?: string[];
  employment_types?: string[];
  shift_codes?: string[];
  /** Monthly rupees; jobs that hide pay are left out when set. */
  salary_min?: number;
  posted_within_days?: number;
};
export type JobSort = 'relevant' | 'newest' | 'salary';
export type JobPage = { total: number; items: JobCard[] };
export type JobLookup =
  { available: true; job: JobDetail; saved: boolean } | { available: false; saved: boolean };
export type SavedJob =
  | (JobCard & { available: true; saved_at: string })
  | {
      id: string;
      available: false;
      saved_at: string;
      title: string | null;
      company_name: string;
    };

export async function searchJobs(
  filters: JobFilters,
  sort: JobSort,
  limit: number,
  offset: number,
): Promise<JobPage> {
  const { data, error } = await db().rpc('search_jobs', {
    p_filters: filters,
    p_sort: sort,
    p_limit: limit,
    p_offset: offset,
  });
  if (error) raise(error);
  return data as JobPage;
}

export async function getJob(id: string): Promise<JobLookup> {
  const { data, error } = await db().rpc('get_public_job', { p_id: id });
  if (error) raise(error);
  return data as JobLookup;
}

export async function setJobSaved(id: string, saved: boolean): Promise<void> {
  const { data, error } = await db().rpc('set_job_saved', { p_job_id: id, p_saved: saved });
  if (error) raise(error);
  const r = data as { ok: boolean; error?: string };
  if (!r.ok) throw new ApiError(r.error ?? 'unknown');
}

export async function fetchSavedJobs(): Promise<SavedJob[]> {
  const { data, error } = await db().rpc('my_saved_jobs');
  if (error) raise(error);
  return (data ?? []) as SavedJob[];
}

export async function reportJob(id: string, reason: string, description: string): Promise<void> {
  const { data, error } = await db().rpc('report_job', {
    p_job_id: id,
    p_reason_code: reason,
    p_description: description.trim() || null,
  });
  if (error) raise(error);
  const r = data as { ok: boolean; error?: string };
  if (!r.ok) throw new ApiError(r.error ?? 'unknown');
}

// ---------------- home (S3, supabase/migrations/*_home.sql) ----------------
/** Why a job was recommended; each reason is shown to the candidate (D-73). */
export type MatchReason =
  | 'category'
  | 'area'
  | 'preferred_area'
  | 'skills'
  | 'education'
  | 'experience'
  | 'job_type'
  | 'shift';

export type HomeFeed = {
  total_jobs: number;
  recommended: (JobCard & { score: number; reasons: MatchReason[] })[];
  near: JobCard[];
  recent: JobCard[];
  featured: JobCard[];
  categories: { id: string; jobs: number }[];
  rewards: { code: string | null; amount_per_referral: number; block_size: number };
};

export async function fetchHomeFeed(): Promise<HomeFeed> {
  const { data, error } = await db().rpc('home_feed');
  if (error) raise(error);
  return data as HomeFeed;
}

// ---------------- rewards (S7, supabase/migrations/*_rewards.sql, D-67/D-74) ----------------
export type RewardEntryType =
  'referral_earned' | 'block_unlocked' | 'payout_requested' | 'payout_rejected' | 'payout_paid';
export type PayoutStatus = 'requested' | 'approved' | 'rejected' | 'paid';

/** Everything on the Samarth Rewards dashboard. Amounts are rupees, computed on the server only. */
export type Rewards = {
  code: string;
  rules: { amount_per_referral: number; block_size: number; hold_days: number; min_payout: number };
  counts: {
    shared: number;
    joined: number;
    completed: number;
    eligible: number;
    in_review: number;
  };
  progress: { in_block: number; remaining: number; next_unlock_at: string | null };
  balances: { earned: number; pending: number; available: number; in_review: number; paid: number };
  history: { type: RewardEntryType; amount: number; at: string; block_no: number | null }[];
  payouts: {
    id: string;
    amount: number;
    status: PayoutStatus;
    upi: string;
    requested_at: string;
    reviewed_at: string | null;
    paid_at: string | null;
    note: string | null;
  }[];
  open_payout: boolean;
};

export async function fetchRewards(): Promise<Rewards> {
  const { data, error } = await db().rpc('my_rewards');
  if (error) raise(error);
  return data as Rewards;
}

/** Counts one share of the referral code ("Total invited"). Never fails the share itself. */
export async function recordReferralShare(): Promise<void> {
  const { error } = await db().rpc('record_referral_share');
  if (error) raise(error);
}

/**
 * Asks for a payout of the whole available balance. Nothing is transferred automatically: finance
 * reviews it and pays outside the app. Errors: invalid_upi | payout_pending | nothing_to_withdraw.
 */
export async function requestPayout(upiId: string): Promise<{ id: string; amount: number }> {
  const { data, error } = await db().rpc('request_payout', { p_upi_id: upiId });
  if (error) raise(error);
  const r = data as { ok: boolean; error?: string; id?: string; amount?: number };
  if (!r.ok || !r.id) throw new ApiError(r.error ?? 'unknown');
  return { id: r.id, amount: r.amount ?? 0 };
}

// ---------------- notifications (S8, supabase/migrations/*_notifications.sql) ----------------
export type NotificationType =
  | 'application_submitted'
  | 'application_shortlisted'
  | 'application_contacted'
  | 'application_interview_scheduled'
  | 'application_selected'
  | 'application_rejected'
  | 'application_updated'
  | 'job_alert'
  | 'referral_registered'
  | 'referral_eligible'
  | 'reward_unlocked'
  | 'payout_approved'
  | 'payout_rejected'
  | 'payout_paid';

/** One inbox entry. Params hold ids and labels only (job title, amount, count). */
export type AppNotification = {
  id: string;
  type: NotificationType;
  params: { job?: string; amount?: number; count?: number; application_id?: string };
  link: string | null;
  read_at: string | null;
  created_at: string;
};

export type NotificationPrefs = {
  push_application_updates: boolean;
  push_job_alerts: boolean;
  push_rewards: boolean;
  push_account: boolean;
};

/** The newest 100 notifications (RLS: own rows only). */
export async function fetchNotifications(): Promise<AppNotification[]> {
  const { data, error } = await db()
    .from('notifications')
    .select('id, type, params, link, read_at, created_at')
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) raise(error);
  return (data ?? []) as AppNotification[];
}

/** Marks one notification, or every unread one when no id is given, as read. */
export async function markNotificationsRead(id?: string): Promise<void> {
  let q = db()
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .is('read_at', null);
  if (id) q = q.eq('id', id);
  const { error } = await q;
  if (error) raise(error);
}

export async function fetchNotificationPrefs(): Promise<NotificationPrefs> {
  const me = await uid();
  const { data, error } = await db()
    .from('notification_preferences')
    .select('push_application_updates, push_job_alerts, push_rewards, push_account')
    .eq('user_id', me)
    .single();
  if (error) raise(error);
  return data as NotificationPrefs;
}

export async function updateNotificationPrefs(patch: Partial<NotificationPrefs>): Promise<void> {
  const me = await uid();
  const { error } = await db().from('notification_preferences').update(patch).eq('user_id', me);
  if (error) raise(error);
}

/** Links this phone's Expo push token to the signed-in user (a shared phone moves to them). */
export async function registerPushToken(token: string, appVersion: string): Promise<void> {
  const { data, error } = await db().rpc('register_push_token', {
    p_token: token,
    p_app_version: appVersion,
  });
  if (error) raise(error);
  const r = data as { ok: boolean; error?: string };
  if (!r.ok) throw new ApiError(r.error ?? 'unknown');
}

export async function unregisterPushToken(token: string): Promise<void> {
  const { error } = await db().rpc('unregister_push_token', { p_token: token });
  if (error) raise(error);
}

// ---------------- applications (S6, supabase/migrations/*_apply.sql) ----------------
export type ApplicationStatus =
  'applied' | 'shortlisted' | 'contacted' | 'interview_scheduled' | 'selected' | 'rejected';

/** One of the candidate's applications, as listed in My Applications. */
export type ApplicationSummary = {
  id: string;
  job_id: string;
  status: ApplicationStatus;
  applied_at: string;
  status_changed_at: string;
  interview_at: string | null;
  job_title: string;
  company_name: string;
  company_verified: boolean;
  locality_id: string | null;
  category_id: string | null;
  /** Whether the job still takes applications. */
  job_open: boolean;
};

/** What the employer received, frozen when the candidate applied (codes resolved in the app). */
export type ApplicationSnapshot = {
  full_name: string | null;
  mobile_e164: string;
  locality_id: string | null;
  education_code: string | null;
  experience_code: string | null;
  skill_codes: string[];
  skills_other: string[];
  availability_code: string | null;
  available_from: string | null;
  expected_salary_min: number | null;
  expected_salary_max: number | null;
  salary_period: 'month' | 'week' | 'day' | null;
  salary_undisclosed: boolean;
  cv: { file_id: string; name: string } | null;
};

export type ApplicationDetail = ApplicationSummary & {
  interview_location: string | null;
  interview_note: string | null;
  snapshot: ApplicationSnapshot;
  history: { status: ApplicationStatus; at: string }[];
};

/** A fresh idempotency key for one apply attempt. */
export function newRequestKey(): string {
  return randomUUID();
}

export type ApplyResult = { existing: boolean; application: ApplicationSummary };

/**
 * Sends an application with the current profile and CV. `key` must stay the same for retries of
 * one attempt so a double tap or a timeout can never create two applications.
 * Errors: profile_incomplete | job_closed | rate_limited | invalid_request.
 */
export async function applyToJob(jobId: string, key: string): Promise<ApplyResult> {
  const { data, error } = await db().rpc('apply_to_job', {
    p_job_id: jobId,
    p_idempotency_key: key,
  });
  if (error) raise(error);
  const r = data as { ok: boolean; error?: string } & Partial<ApplyResult>;
  if (!r.ok || !r.application) throw new ApiError(r.error ?? 'unknown');
  return { existing: !!r.existing, application: r.application };
}

export async function fetchApplications(): Promise<ApplicationSummary[]> {
  const { data, error } = await db().rpc('my_applications');
  if (error) raise(error);
  return (data ?? []) as ApplicationSummary[];
}

export async function fetchApplication(id: string): Promise<ApplicationDetail | null> {
  const { data, error } = await db().rpc('my_application', { p_id: id });
  if (error) raise(error);
  return (data ?? null) as ApplicationDetail | null;
}

// ---------------- account (EMP-020, D-45) ----------------
/** The candidate's open account-deletion request, if any (RLS: own rows only). */
export async function fetchDeletionRequest(): Promise<DeletionRequest | null> {
  const { data, error } = await db()
    .from('data_requests')
    .select('id, status, created_at')
    .eq('type', 'deletion')
    .in('status', ['open', 'in_progress'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) raise(error);
  return (data as DeletionRequest | null) ?? null;
}

/** Puts a deletion request in the admin queue. Nothing is deleted automatically. */
export async function requestAccountDeletion(reason: string): Promise<void> {
  const { data, error } = await db().rpc('request_account_deletion', {
    p_reason: reason.trim() || null,
  });
  if (error) raise(error);
  const r = data as { ok: boolean; error?: string };
  if (!r.ok) throw new ApiError(r.error ?? 'unknown');
}

// ---------------- reference data ----------------
export async function fetchReferenceData(): Promise<ReferenceData> {
  const client = db();
  const [cities, localities, sectors, categories, options, settings] = await Promise.all([
    client
      .from('cities')
      .select('id, name_en, name_te, state, district')
      .eq('is_launch_city', true),
    client
      .from('localities')
      .select('id, name_en, name_te, pincode')
      .order('sort_order')
      .order('name_en'),
    client.from('sectors').select('id, slug, label_en, label_te').order('sort_order'),
    client
      .from('job_categories')
      .select('id, slug, sector_id, label_en, label_te')
      .order('sort_order'),
    client.from('taxonomy_options').select('kind, code, label_en, label_te').order('sort_order'),
    client
      .from('app_settings')
      .select('key, value')
      .in('key', ['cv.max_bytes', 'otp.resend_cooldown_seconds', 'policy.urls', 'support.contact']),
  ]);
  for (const r of [cities, localities, sectors, categories, options, settings])
    if (r.error) raise(r.error);
  const byKind = {
    education: [],
    education_stream: [],
    experience_band: [],
    availability: [],
    shift: [],
    employment_type: [],
    skill: [],
    benefit: [],
    report_reason: [],
  } as ReferenceData['options'];
  for (const o of (options.data ?? []) as (Option & { kind: string })[]) {
    if (o.kind in byKind) byKind[o.kind as keyof typeof byKind].push(o);
  }
  const raw = (key: string): unknown =>
    (settings.data ?? []).find((s: { key: string }) => s.key === key)?.value;
  const setting = (key: string, fallback: number) => {
    const v = raw(key);
    return typeof v === 'number' ? v : fallback;
  };
  const text = (key: string, field: string): string | null => {
    const v = (raw(key) as Record<string, unknown> | undefined)?.[field];
    return typeof v === 'string' && v.trim() ? v.trim() : null;
  };
  // Only http(s) links are opened from the app.
  const url = (field: string) => {
    const v = text('policy.urls', field);
    return v && /^https?:\/\//.test(v) ? v : null;
  };
  return {
    city: ((cities.data ?? [])[0] as City | undefined) ?? null,
    localities: (localities.data ?? []) as Locality[],
    sectors: (sectors.data ?? []) as Sector[],
    categories: (categories.data ?? []) as Category[],
    options: byKind,
    settings: {
      cvMaxBytes: setting('cv.max_bytes', 5 * 1024 * 1024),
      otpResendSeconds: setting('otp.resend_cooldown_seconds', 30),
      policyUrls: { privacy: url('privacy'), terms: url('terms') },
      support: {
        email: text('support.contact', 'email'),
        phone: text('support.contact', 'phone'),
        hours: text('support.contact', 'hours'),
      },
    },
  };
}

// ---------------- CV (private bucket `candidate-files`) ----------------
export type PickedFile = { uri: string; name: string; mimeType: string; sizeBytes: number };

/**
 * Uploads a CV with progress straight to private storage under {uid}/{fileId}.{ext}, then asks the
 * database to activate it (which checks the object exists and retires the previous CV).
 */
export async function uploadCv(
  file: PickedFile,
  extension: string,
  onProgress: (fraction: number) => void,
): Promise<void> {
  if (!publicConfig.configured) throw new ApiError('not_configured');
  const client = db();
  const { data } = await client.auth.getSession();
  const session = data.session;
  if (!session) throw new ApiError('signed_out');
  const id = randomUUID();
  const path = `${session.user.id}/${id}.${extension}`;
  const insert = await client.from('candidate_files').insert({
    id,
    candidate_id: session.user.id,
    storage_path: path,
    original_name: file.name.slice(0, 200),
    mime: file.mimeType,
    size_bytes: file.sizeBytes,
  });
  if (insert.error) raise(insert.error);

  const task = new File(file.uri).createUploadTask(
    `${publicConfig.supabaseUrl}/storage/v1/object/candidate-files/${path}`,
    {
      httpMethod: 'POST',
      uploadType: UploadType.BINARY_CONTENT,
      mimeType: file.mimeType,
      headers: {
        authorization: `Bearer ${session.access_token}`,
        apikey: publicConfig.supabaseKey,
        'content-type': file.mimeType,
        'x-upsert': 'false',
      },
      onProgress: ({ bytesSent, totalBytes }) => {
        if (totalBytes > 0) onProgress(Math.min(1, bytesSent / totalBytes));
      },
    },
  );
  let result;
  try {
    result = await task.uploadAsync();
  } catch {
    throw new ApiError('network');
  } finally {
    task.release();
  }
  if (result.status < 200 || result.status >= 300) {
    throw new ApiError(result.status === 413 ? 'file_too_large' : 'upload_failed');
  }
  const { error } = await client.rpc('activate_cv', { p_file_id: id });
  if (error) raise(error);
}

/** Opens the candidate's own CV through a 60-second signed URL (never a public link). */
export async function openCv(cv: CvFile): Promise<void> {
  const { data, error } = await db()
    .storage.from('candidate-files')
    .createSignedUrl(cv.storage_path, 60);
  if (error || !data) raise(error ?? { message: 'unknown' });
  await WebBrowser.openBrowserAsync(data.signedUrl);
}

/**
 * Removes the CV from the profile. The stored object is deleted too unless an application still
 * uses it (storage policy, D-11) — then it stays for that employer only.
 */
export async function removeCv(cv: CvFile): Promise<void> {
  const client = db();
  const { error } = await client
    .from('candidate_files')
    .update({ status: 'deleted', deleted_at: new Date().toISOString() })
    .eq('id', cv.id);
  if (error) raise(error);
  await client.storage.from('candidate-files').remove([cv.storage_path]);
}

// ---------------- analytics (fire and forget) ----------------
export type TrackedEvent =
  | 'onboarding_started'
  | 'otp_verified'
  | 'onboarding_step_completed'
  | 'onboarding_completed'
  | 'profile_updated'
  | 'cv_uploaded'
  | 'referral_code_applied'
  | 'language_changed'
  | 'job_search_performed'
  | 'job_filter_applied'
  | 'job_viewed'
  | 'job_saved'
  | 'job_unsaved'
  | 'application_started'
  | 'referral_link_shared';

export function track(
  event: TrackedEvent,
  props: Record<string, string | number | boolean> = {},
): void {
  if (!supabase) return;
  // The installed build's version (app.json "version"), so events from each release can be told apart.
  const appVersion = Constants.expoConfig?.version ?? 'unknown';
  void supabase
    .rpc('track_event', { p_event: event, p_props: props, p_app_version: appVersion })
    .then(
      () => undefined,
      () => undefined,
    );
}
