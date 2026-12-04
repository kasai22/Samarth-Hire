import 'server-only';
import type { BillingAccess, CompanyRole } from '@samarth/shared';
import type { ActivityItem } from '@/lib/team';
import { logger } from './logger';
import { userClient } from './supabase';

export interface TeamMember {
  user_id: string;
  full_name: string;
  email: string;
  role: CompanyRole;
  /** D-104: billing access the Owner gave an HR Admin (other roles: always 'full', unused). */
  billing_access: BillingAccess;
  status: 'active' | 'deactivated';
  joined_at: string;
  deactivated_at: string | null;
  last_sign_in_at: string | null;
  is_me: boolean;
  assigned_jobs: number;
}

export interface TeamInvitation {
  id: string;
  email: string;
  role: Exclude<CompanyRole, 'owner'>;
  status: 'pending' | 'expired';
  expires_at: string;
  send_count: number;
  last_sent_at: string;
  invited_by: string | null;
  created_at: string;
}

/** Members and (for team managers) invitations, via company_team() (team.view in SQL). */
export async function getTeam(): Promise<{ members: TeamMember[]; invitations: TeamInvitation[] } | null> {
  const supabase = await userClient();
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('company_team');
  if (error) {
    logger.error('team.load_failed', { code: error.code });
    return null;
  }
  return data as { members: TeamMember[]; invitations: TeamInvitation[] };
}

export async function getActivity(limit = 200): Promise<ActivityItem[] | null> {
  const supabase = await userClient();
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('company_activity', { p_limit: limit });
  if (error) {
    logger.error('activity.load_failed', { code: error.code });
    return null;
  }
  return data as ActivityItem[];
}

export interface InvitationPreview {
  ok: boolean;
  error?: 'invalid' | 'used' | 'expired';
  company_name?: string;
  role?: Exclude<CompanyRole, 'owner'>;
  expires_at?: string;
  email_matches?: boolean;
}

export async function previewInvitation(token: string): Promise<InvitationPreview> {
  const supabase = await userClient();
  if (!supabase) return { ok: false, error: 'invalid' };
  const { data, error } = await supabase.rpc('preview_company_invitation', { p_token: token });
  if (error) {
    logger.warn('team.preview_failed', { code: error.code });
    return { ok: false, error: 'invalid' };
  }
  return data as InvitationPreview;
}
