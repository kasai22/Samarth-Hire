// In-memory stand-in for src/lib/api.ts used by screen tests. It mirrors the server rules that the
// screens depend on (required fields, referral outcomes, OTP check) so the real route tree can be
// driven end to end. The real rules are tested against Postgres in packages/db-tests.
import type * as Real from '@/lib/api';

type Listener = (s: unknown) => void;

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message?: string,
  ) {
    super(message ?? code);
  }
}

const LOC_A = '00000000-0000-4000-8000-00000000000a';
const LOC_B = '00000000-0000-4000-8000-00000000000b';
const SECTOR = '00000000-0000-4000-8000-0000000000c1';
const CAT_A = '00000000-0000-4000-8000-0000000000d1';
const CAT_B = '00000000-0000-4000-8000-0000000000d2';
export const IDS = { LOC_A, LOC_B, SECTOR, CAT_A, CAT_B };
export const TEST_OTP = '123456';
export const VALID_REFERRAL = 'K7M2Q9P';

function emptyProfile(): Real.Profile {
  return {
    user_id: 'user-1',
    mobile_e164: '+919999900001',
    completed_at: null,
    full_name: null,
    locality_id: null,
    pincode: null,
    education_code: null,
    education_stream_code: null,
    institution_name: null,
    preferred_role: null,
    employment_type_codes: [],
    preferred_locality_ids: [],
    experience_code: null,
    experience_years: null,
    previous_job_title: null,
    previous_sector_id: null,
    skill_codes: [],
    expected_salary_min: null,
    expected_salary_max: null,
    salary_period: null,
    availability_code: null,
    available_from: null,
    shift_codes: [],
    onboarding_step: 'personal',
    preferred_category_ids: [],
    age_confirmed: false,
    cv: null,
    referral: null,
  };
}

export const db = {
  session: null as null | { user: { id: string } },
  profile: emptyProfile(),
  calls: [] as string[],
  deletion: null as Real.DeletionRequest | null,
  jobs: [] as (Real.JobDetail & { live: boolean })[],
  saved: [] as string[],
  reports: [] as string[],
  applications: [] as (Real.ApplicationDetail & { key: string })[],
  homeError: false,
  rewards: null as unknown as Real.Rewards,
  notifications: [] as Real.AppNotification[],
  prefs: null as unknown as Real.NotificationPrefs,
  pushTokens: [] as string[],
  listeners: new Set<Listener>(),
};

export function __reset(opts: { signedIn?: boolean; profile?: Partial<Real.Profile> } = {}) {
  db.profile = { ...emptyProfile(), ...opts.profile };
  db.session = opts.signedIn ? { user: { id: db.profile.user_id } } : null;
  db.calls = [];
  db.deletion = null;
  db.jobs = sampleJobs();
  db.saved = [];
  db.reports = [];
  db.applications = [];
  db.homeError = false;
  db.rewards = sampleRewards();
  db.notifications = [];
  db.prefs = {
    push_application_updates: true,
    push_job_alerts: true,
    push_rewards: true,
    push_account: true,
  };
  db.pushTokens = [];
  db.listeners.clear();
}

/** A profile that has every required field and finished onboarding. */
export const COMPLETE: Partial<Real.Profile> = {
  full_name: 'Asha Kumari',
  locality_id: LOC_A,
  education_code: 'class_10',
  experience_code: 'fresher',
  availability_code: 'immediately',
  preferred_category_ids: [CAT_A],
  age_confirmed: true,
  onboarding_step: 'done',
  completed_at: '2026-12-03T10:00:00Z',
};

function missing(p: Real.Profile): string[] {
  const m: string[] = [];
  if (!p.full_name) m.push('full_name');
  if (!p.locality_id) m.push('locality');
  if (!p.education_code) m.push('education');
  if (p.preferred_category_ids.length === 0) m.push('preferred_category');
  if (!p.experience_code) m.push('experience');
  if (!p.availability_code) m.push('availability');
  if (!p.age_confirmed) m.push('age_confirmation');
  return m;
}

const emit = () => db.listeners.forEach((l) => l(db.session));

export async function getSession() {
  return db.session;
}
export function onSessionChange(cb: Listener) {
  db.listeners.add(cb);
  return () => db.listeners.delete(cb);
}
export async function sendOtp(phone: string): Promise<Real.OtpChallenge> {
  db.calls.push(`sendOtp:${phone}`);
  return { length: 6, resendSeconds: 30, signedIn: false };
}
export async function resendOtp(phone: string) {
  db.calls.push(`resendOtp:${phone}`);
}
export async function verifyOtp(phone: string, token: string) {
  db.calls.push(`verifyOtp:${phone}`);
  if (token !== TEST_OTP) throw new ApiError('otp_invalid');
  db.session = { user: { id: db.profile.user_id } };
  emit();
}
export async function signOut() {
  db.session = null;
  emit();
}
export async function fetchProfileStatus(): Promise<Real.ProfileStatus> {
  const m = missing(db.profile);
  return {
    complete: !!db.profile.completed_at && m.length === 0,
    onboarding_step: db.profile.onboarding_step,
    missing: m,
  };
}
export async function fetchProfile() {
  return structuredClone(db.profile);
}
export async function updateProfile(patch: Real.ProfilePatch) {
  db.calls.push(`updateProfile:${Object.keys(patch).sort().join(',')}`);
  Object.assign(db.profile, patch);
}
export async function setPreferredCategories(ids: string[]) {
  db.profile.preferred_category_ids = ids;
}
export async function confirmAge(confirmed: boolean) {
  db.profile.age_confirmed = confirmed;
}
export async function applyReferralCode(code: string): Promise<Real.ReferralResult> {
  if (db.profile.referral) return { ok: false, error: 'already_referred' };
  if (code !== VALID_REFERRAL) return { ok: false, error: 'invalid_referral_code' };
  db.profile.referral = { referrer_first_name: null };
  return { ok: true, referrer_first_name: 'Lakshmi' };
}
export async function completeOnboarding() {
  if (missing(db.profile).length) throw new ApiError('profile_incomplete');
  db.profile.completed_at = new Date().toISOString();
  db.profile.onboarding_step = 'done';
  return { referral_code: 'ABCDEFG' };
}
export async function setPreferredLanguage() {}
export async function fetchReferenceData(): Promise<Real.ReferenceData> {
  const o = (codes: string[]) =>
    codes.map((c) => ({ code: c, label_en: c.replace(/_/g, ' '), label_te: null }));
  return {
    city: {
      id: 'city',
      name_en: 'Visakhapatnam',
      name_te: null,
      state: 'Andhra Pradesh',
      district: 'Visakhapatnam',
    },
    localities: [
      { id: LOC_A, name_en: 'Gajuwaka', name_te: null, pincode: '530026' },
      { id: LOC_B, name_en: 'MVP Colony', name_te: null, pincode: '530017' },
    ],
    sectors: [{ id: SECTOR, slug: 'retail', label_en: 'Retail', label_te: null }],
    categories: [
      {
        id: CAT_A,
        sector_id: SECTOR,
        slug: 'store-helper',
        label_en: 'Store helper',
        label_te: null,
      },
      { id: CAT_B, sector_id: SECTOR, slug: 'cashier', label_en: 'Cashier', label_te: null },
    ],
    options: {
      education: o(['class_10', 'class_12', 'iti']),
      education_stream: o(['general', 'science']),
      experience_band: o(['fresher', 'lt_1_year', 'y1_3']),
      availability: o(['immediately', 'within_7_days', 'other_date']),
      shift: o(['day', 'night']),
      employment_type: o(['full_time', 'part_time']),
      skill: o(['cash_handling', 'packing']),
      benefit: o(['meals', 'transport']),
      report_reason: o(['suspicious', 'asks_for_money', 'other']),
    },
    settings: {
      cvMaxBytes: 5 * 1024 * 1024,
      otpResendSeconds: 30,
      policyUrls: { privacy: null, terms: null },
      support: { email: 'help@example.test', phone: null, hours: null },
    },
  };
}
export async function fetchDeletionRequest() {
  return db.deletion;
}
export async function requestAccountDeletion(reason: string) {
  db.calls.push(`requestAccountDeletion:${reason.trim()}`);
  db.deletion ??= { id: 'req-1', status: 'open', created_at: '2026-12-04T10:00:00Z' };
}
// ---------------- jobs ----------------
export const JOB_IDS = { HELPER: 'job-helper', CASHIER: 'job-cashier', CLOSED: 'job-closed' };

function job(over: Partial<Real.JobDetail> & { id: string; title: string }): Real.JobDetail {
  return {
    company_id: 'co-1',
    company_name: 'Sample Mart',
    company_verified: false,
    sector_id: SECTOR,
    category_id: CAT_A,
    locality_id: LOC_A,
    salary_min: 12000,
    salary_max: 14000,
    salary_period: 'month',
    salary_disclosed: true,
    employment_type_code: 'full_time',
    shift_codes: ['day'],
    experience_code: 'fresher',
    vacancies: 2,
    is_featured: false,
    published_at: new Date(Date.now() - 86_400_000).toISOString(),
    expires_at: new Date(Date.now() + 20 * 86_400_000).toISOString(),
    application_deadline: null,
    description: 'Help customers and keep shelves stocked.',
    address_text: 'Near the bus stand',
    education_min_code: 'class_10',
    shift_timing: '9 AM – 6 PM',
    working_hours: '8 hours a day',
    benefit_codes: ['meals'],
    benefits_other: null,
    skill_codes: ['packing'],
    ...over,
  };
}

function sampleJobs() {
  return [
    { ...job({ id: JOB_IDS.HELPER, title: 'Store helper', is_featured: true }), live: true },
    {
      ...job({
        id: JOB_IDS.CASHIER,
        title: 'Cashier',
        category_id: CAT_B,
        locality_id: LOC_B,
        company_name: 'Bright Retail',
        company_verified: true,
        salary_min: 16000,
        salary_max: 18000,
        published_at: new Date().toISOString(),
      }),
      live: true,
    },
    { ...job({ id: JOB_IDS.CLOSED, title: 'Old packer job' }), live: false },
  ];
}

const card = ({ live: _live, ...j }: Real.JobDetail & { live: boolean }): Real.JobDetail => j;

export async function searchJobs(
  filters: Real.JobFilters,
  sort: Real.JobSort,
  limit: number,
  offset: number,
): Promise<Real.JobPage> {
  db.calls.push(`searchJobs:${JSON.stringify(filters)}:${sort}`);
  const q = filters.q?.toLowerCase();
  const items = db.jobs
    .filter((j) => j.live)
    .filter((j) => !q || `${j.title} ${j.company_name}`.toLowerCase().includes(q))
    .filter((j) => !filters.category_ids?.length || filters.category_ids.includes(j.category_id!))
    .filter((j) => !filters.locality_ids?.length || filters.locality_ids.includes(j.locality_id!))
    .filter((j) => !filters.salary_min || (j.salary_max ?? 0) >= filters.salary_min)
    .sort((a, b) =>
      sort === 'salary'
        ? (b.salary_max ?? 0) - (a.salary_max ?? 0)
        : sort === 'newest'
          ? b.published_at.localeCompare(a.published_at)
          : Number(b.is_featured) - Number(a.is_featured),
    )
    .map(card);
  return { total: items.length, items: items.slice(offset, offset + limit) };
}
export async function getJob(id: string): Promise<Real.JobLookup> {
  const j = db.jobs.find((x) => x.id === id);
  const saved = db.saved.includes(id);
  return j?.live ? { available: true, job: card(j), saved } : { available: false, saved };
}
export async function setJobSaved(id: string, saved: boolean) {
  db.calls.push(`setJobSaved:${id}:${saved}`);
  db.saved = db.saved.filter((x) => x !== id);
  if (saved) db.saved.unshift(id);
}
export async function fetchSavedJobs(): Promise<Real.SavedJob[]> {
  return db.saved.map((id) => {
    const j = db.jobs.find((x) => x.id === id)!;
    const savedAt = '2026-12-04T10:00:00Z';
    return j.live
      ? { ...card(j), available: true as const, saved_at: savedAt }
      : {
          id,
          available: false as const,
          saved_at: savedAt,
          title: j.title,
          company_name: j.company_name,
        };
  });
}
export async function reportJob(id: string, reason: string, description: string) {
  db.reports.push(`${id}:${reason}:${description.trim()}`);
}

// ---------------- home ----------------
export const REFERRAL_CODE = 'ASHA42K';
/** Mirrors home_feed's rules on the sample jobs (the real scoring is tested in db-tests). */
export async function fetchHomeFeed(): Promise<Real.HomeFeed> {
  db.calls.push('fetchHomeFeed');
  if (db.homeError) throw new ApiError('unknown');
  const live = db.jobs.filter((j) => j.live).map(card);
  const p = db.profile;
  const applied = new Set(db.applications.map((a) => a.job_id));
  const recommended = live
    .filter((j) => !applied.has(j.id))
    .map((j) => {
      const reasons: Real.MatchReason[] = [];
      if (p.preferred_category_ids.includes(j.category_id!)) reasons.push('category');
      if (j.locality_id === p.locality_id) reasons.push('area');
      return { ...j, reasons, score: reasons.length * 35 };
    })
    .filter((j) => j.reasons.length)
    .sort((a, b) => b.score - a.score);
  const counts = new Map<string, number>();
  for (const j of live) counts.set(j.category_id!, (counts.get(j.category_id!) ?? 0) + 1);
  return {
    total_jobs: live.length,
    recommended,
    near: live.filter((j) => j.locality_id === p.locality_id),
    recent: [...live].sort((a, b) => b.published_at.localeCompare(a.published_at)),
    featured: live.filter((j) => j.is_featured),
    categories: [...counts].map(([id, jobs]) => ({ id, jobs })),
    rewards: { code: REFERRAL_CODE, amount_per_referral: 20, block_size: 5 },
  };
}

// ---------------- rewards ----------------
export function sampleRewards(over: Partial<Real.Rewards> = {}): Real.Rewards {
  return {
    code: REFERRAL_CODE,
    rules: { amount_per_referral: 20, block_size: 5, hold_days: 7, min_payout: 100 },
    counts: { shared: 3, joined: 6, completed: 5, eligible: 4, in_review: 0 },
    progress: { in_block: 4, remaining: 1, next_unlock_at: null },
    balances: { earned: 180, pending: 80, available: 100, in_review: 0, paid: 0 },
    history: [
      { type: 'block_unlocked', amount: 100, at: '2026-12-01T10:00:00Z', block_no: 1 },
      { type: 'referral_earned', amount: 20, at: '2026-11-20T10:00:00Z', block_no: null },
    ],
    payouts: [],
    open_payout: false,
    ...over,
  };
}
export async function fetchRewards(): Promise<Real.Rewards> {
  return db.rewards;
}
export async function recordReferralShare() {
  db.calls.push('recordReferralShare');
  db.rewards = {
    ...db.rewards,
    counts: { ...db.rewards.counts, shared: db.rewards.counts.shared + 1 },
  };
}
/** Mirrors request_payout's checks on the in-memory balances. */
export async function requestPayout(upi: string) {
  db.calls.push(`requestPayout:${upi}`);
  const r = db.rewards;
  if (!/^[a-z0-9._-]{2,128}@[a-z][a-z0-9]{1,63}$/.test(upi)) throw new ApiError('invalid_upi');
  if (r.open_payout) throw new ApiError('payout_pending');
  const amount = r.balances.available;
  if (amount < r.rules.min_payout) throw new ApiError('nothing_to_withdraw');
  db.rewards = {
    ...r,
    open_payout: true,
    balances: { ...r.balances, available: 0, in_review: amount },
    payouts: [
      {
        id: 'payout-1',
        amount,
        status: 'requested',
        upi: `${upi.slice(0, 2)}***@${upi.split('@')[1]}`,
        requested_at: new Date().toISOString(),
        reviewed_at: null,
        paid_at: null,
        note: null,
      },
    ],
  };
  return { id: 'payout-1', amount };
}

// ---------------- applications ----------------
let keyCounter = 0;
export function newRequestKey() {
  keyCounter += 1;
  return `key-${keyCounter}`;
}
const summary = ({
  key: _k,
  snapshot: _s,
  history: _h,
  interview_location: _l,
  interview_note: _n,
  ...a
}: Real.ApplicationDetail & { key: string }): Real.ApplicationSummary => ({
  ...a,
  job_open: !!db.jobs.find((j) => j.id === a.job_id)?.live,
});
/** Mirrors apply_to_job: same key → same application; same job → existing; closed → job_closed. */
export async function applyToJob(jobId: string, key: string): Promise<Real.ApplyResult> {
  db.calls.push(`applyToJob:${jobId}`);
  const byKey = db.applications.find((a) => a.key === key);
  if (byKey) return { existing: false, application: summary(byKey) };
  const byJob = db.applications.find((a) => a.job_id === jobId);
  if (byJob) return { existing: true, application: summary(byJob) };
  const j = db.jobs.find((x) => x.id === jobId);
  if (!j?.live) throw new ApiError('job_closed');
  const now = new Date().toISOString();
  const p = db.profile;
  const app: Real.ApplicationDetail & { key: string } = {
    key,
    id: `app-${jobId}`,
    job_id: jobId,
    status: 'applied',
    applied_at: now,
    status_changed_at: now,
    interview_at: null,
    interview_location: null,
    interview_note: null,
    job_title: j.title,
    company_name: j.company_name,
    company_verified: j.company_verified,
    locality_id: j.locality_id,
    category_id: j.category_id,
    job_open: true,
    snapshot: {
      full_name: p.full_name,
      mobile_e164: p.mobile_e164,
      locality_id: p.locality_id,
      education_code: p.education_code,
      experience_code: p.experience_code,
      skill_codes: p.skill_codes,
      skills_other: [],
      availability_code: p.availability_code,
      available_from: p.available_from,
      expected_salary_min: p.expected_salary_min,
      expected_salary_max: p.expected_salary_max,
      salary_period: p.salary_period,
      salary_undisclosed: false,
      cv: p.cv ? { file_id: p.cv.id, name: p.cv.original_name } : null,
    },
    history: [{ status: 'applied', at: now }],
  };
  db.applications.unshift(app);
  return { existing: false, application: summary(app) };
}
export async function fetchApplications(): Promise<Real.ApplicationSummary[]> {
  return db.applications.map(summary);
}
export async function fetchApplication(id: string): Promise<Real.ApplicationDetail | null> {
  const a = db.applications.find((x) => x.id === id);
  if (!a) return null;
  const { key: _k, ...rest } = a;
  return { ...rest, job_open: summary(a).job_open };
}

export async function uploadCv() {
  throw new ApiError('upload_failed');
}
export async function openCv() {}
export async function removeCv() {}
export function track(event: string) {
  db.calls.push(`track:${event}`);
}

// ---------------- notifications ----------------
export const APP_UUID = '7d4f9c1e-2b3a-4c5d-8e9f-0a1b2c3d4e5f';
/** Today: an unread shortlist and an unread reward; earlier: a read job alert. */
export function sampleNotifications(now = new Date()): Real.AppNotification[] {
  const earlier = new Date(now.getTime() - 3 * 86400_000).toISOString();
  return [
    {
      id: 'n-shortlisted',
      type: 'application_shortlisted',
      params: { job: 'Warehouse helper', application_id: APP_UUID },
      link: `/application/${APP_UUID}`,
      read_at: null,
      created_at: now.toISOString(),
    },
    {
      id: 'n-reward',
      type: 'reward_unlocked',
      params: { amount: 100 },
      link: '/rewards',
      read_at: null,
      created_at: now.toISOString(),
    },
    {
      id: 'n-jobs',
      type: 'job_alert',
      params: { count: 3 },
      link: '/jobs',
      read_at: earlier,
      created_at: earlier,
    },
  ];
}
export async function fetchNotifications(): Promise<Real.AppNotification[]> {
  return db.notifications;
}
export async function markNotificationsRead(id?: string) {
  db.calls.push(`markNotificationsRead:${id ?? 'all'}`);
  const now = new Date().toISOString();
  db.notifications = db.notifications.map((n) =>
    !n.read_at && (!id || n.id === id) ? { ...n, read_at: now } : n,
  );
}
export async function fetchNotificationPrefs(): Promise<Real.NotificationPrefs> {
  return db.prefs;
}
export async function updateNotificationPrefs(patch: Partial<Real.NotificationPrefs>) {
  db.calls.push(`updateNotificationPrefs:${JSON.stringify(patch)}`);
  db.prefs = { ...db.prefs, ...patch };
}
export async function registerPushToken(token: string) {
  db.calls.push(`registerPushToken:${token}`);
  db.pushTokens.push(token);
}
export async function unregisterPushToken(token: string) {
  db.calls.push(`unregisterPushToken:${token}`);
  db.pushTokens = db.pushTokens.filter((t) => t !== token);
}
