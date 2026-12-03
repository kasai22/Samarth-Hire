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
  listeners: new Set<Listener>(),
};

export function __reset(opts: { signedIn?: boolean; profile?: Partial<Real.Profile> } = {}) {
  db.profile = { ...emptyProfile(), ...opts.profile };
  db.session = opts.signedIn ? { user: { id: db.profile.user_id } } : null;
  db.calls = [];
  db.deletion = null;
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
export async function sendOtp(phone: string) {
  db.calls.push(`sendOtp:${phone}`);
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
  const o = (codes: string[]) => codes.map((c) => ({ code: c, label_en: c.replace(/_/g, ' '), label_te: null }));
  return {
    city: { id: 'city', name_en: 'Visakhapatnam', name_te: null, state: 'Andhra Pradesh', district: 'Visakhapatnam' },
    localities: [
      { id: LOC_A, name_en: 'Gajuwaka', name_te: null, pincode: '530026' },
      { id: LOC_B, name_en: 'MVP Colony', name_te: null, pincode: '530017' },
    ],
    sectors: [{ id: SECTOR, slug: 'retail', label_en: 'Retail', label_te: null }],
    categories: [
      { id: CAT_A, sector_id: SECTOR, slug: 'store-helper', label_en: 'Store helper', label_te: null },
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
export async function uploadCv() {
  throw new ApiError('upload_failed');
}
export async function openCv() {}
export async function removeCv() {}
export function track(event: string) {
  db.calls.push(`track:${event}`);
}
