import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import {
  isCompanyRole,
  type CompanyPermission,
  type CompanyRole,
  type VerificationState,
} from '@samarth/shared';
import { requireEmployer } from './auth';
import { logger } from './logger';
import { userClient } from './supabase';

export interface CompanyProfile {
  id: string;
  name: string;
  legal_name: string | null;
  sector_id: string;
  description: string | null;
  website: string | null;
  address_line: string;
  locality_id: string;
  city_id: string;
  pincode: string;
  contact_person: string;
  contact_email: string;
  contact_phone: string;
  registration_type: string | null;
  registration_number: string | null;
  gstin: string | null;
  logo_path: string | null;
  verification_state: VerificationState;
  verification_submitted_at: string | null;
  verified_at: string | null;
  account_status: 'active' | 'suspended' | 'deletion_requested' | 'deleted';
  status_reason: string | null;
  created_at: string;
}

export interface EmployerContext {
  userId: string;
  email: string;
  emailVerified: boolean;
  fullName: string;
  mobile: string | null;
  mobileVerified: boolean;
  company: CompanyProfile | null;
  role: CompanyRole | null;
  companySuspended: boolean;
  /** 'deactivated' when a team manager switched this login off (no company access). */
  memberStatus: 'active' | 'deactivated' | null;
  permissions: CompanyPermission[];
  /** Pending invitations to the user's confirmed email (only while they have no company). */
  invitations: PendingInvitation[];
}

export interface PendingInvitation {
  id: string;
  company_name: string;
  role: CompanyRole;
  expires_at: string;
}

interface EmployerMeRow {
  user_id: string;
  email: string;
  email_verified: boolean;
  full_name: string;
  mobile: string | null;
  mobile_verified: boolean;
  company: CompanyProfile | null;
  role: string | null;
  member_status: string | null;
  company_suspended: boolean;
  permissions: CompanyPermission[];
  invitations?: PendingInvitation[];
}

const SUSPENDED_ALLOWED: readonly CompanyPermission[] = ['company.view', 'billing.view', 'activity.view'];

/**
 * The signed-in employer with their company, role and permissions, from `employer_me()` (memoised
 * per request). Permissions here only decide what to show: every RPC and RLS policy re-checks them.
 */
export const getEmployerContext = cache(async (): Promise<EmployerContext> => {
  const user = await requireEmployer();
  const supabase = await userClient();
  if (!supabase) redirect('/login');
  const { data, error } = await supabase.rpc('employer_me');
  if (error || !data) {
    logger.error('employer.me_failed', { code: error?.code, userId: user.userId });
    throw new Error('employer_context_unavailable');
  }
  const me = data as EmployerMeRow;
  const active = me.member_status === 'active';
  // A suspended company keeps read access to its profile, billing history and activity only (D-50).
  const permissions = me.company_suspended
    ? me.permissions.filter((p) => SUSPENDED_ALLOWED.includes(p))
    : me.permissions;
  return {
    userId: me.user_id,
    email: me.email,
    emailVerified: me.email_verified,
    fullName: me.full_name,
    mobile: me.mobile,
    mobileVerified: me.mobile_verified,
    company: active ? me.company : null,
    role: active && isCompanyRole(me.role) ? me.role : null,
    companySuspended: me.company_suspended,
    memberStatus: me.member_status === 'active' || me.member_status === 'deactivated' ? me.member_status : null,
    permissions: active ? permissions : [],
    invitations: me.invitations ?? [],
  };
});

export function can(ctx: EmployerContext, permission: CompanyPermission): boolean {
  return ctx.permissions.includes(permission);
}

/** Employer pages that need a company: without one the user finishes onboarding first. */
export async function requireCompany(): Promise<EmployerContext & { company: CompanyProfile }> {
  const ctx = await getEmployerContext();
  if (!ctx.company) redirect('/onboarding');
  return ctx as EmployerContext & { company: CompanyProfile };
}

/** Public URL of a company logo in the public `company-logos` bucket. */
export function logoUrl(path: string | null): string | null {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!path || !base) return null;
  return `${base}/storage/v1/object/public/company-logos/${path.split('/').map(encodeURIComponent).join('/')}`;
}
