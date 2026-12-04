// Navigation structure for the employer portal and admin console (PRD §5, DS SideNav rules).
// Admin items are filtered by the same permission matrix the database enforces; hiding an item is a
// convenience only — pages re-check permissions on the server and RLS checks them again.
import type { IconName } from '@samarth/design-tokens/icons';
import {
  roleHasPermission,
  type AdminRole,
  type CompanyPermission,
  type Permission,
} from '@samarth/shared';

/** Employer sections still served by the placeholder page (removed as each phase lands). */
export const EMPLOYER_SECTIONS = ['applicants', 'support'] as const;
export type EmployerSection = (typeof EMPLOYER_SECTIONS)[number];

export interface EmployerNavItem {
  href: string;
  labelKey: string;
  icon: IconName;
  /** Shown only to roles holding this permission (convenience; pages and the database re-check). */
  permission?: CompanyPermission;
}

export const EMPLOYER_NAV: { main: EmployerNavItem[]; account: EmployerNavItem[] } = {
  main: [
    { href: '/dashboard', labelKey: 'employer.nav.dashboard', icon: 'home' },
    { href: '/jobs', labelKey: 'employer.nav.jobs', icon: 'briefcase' },
    { href: '/jobs/new', labelKey: 'employer.nav.postJob', icon: 'plus', permission: 'jobs.create' },
    {
      href: '/applicants',
      labelKey: 'employer.nav.applicants',
      icon: 'users',
      permission: 'applications.view_assigned',
    },
    {
      href: '/billing',
      labelKey: 'employer.nav.billing',
      icon: 'credit-card',
      permission: 'billing.view',
    },
  ],
  account: [
    { href: '/company', labelKey: 'employer.nav.company', icon: 'settings', permission: 'company.view' },
    { href: '/team', labelKey: 'employer.nav.team', icon: 'users', permission: 'team.view' },
    { href: '/activity', labelKey: 'employer.nav.activity', icon: 'clock', permission: 'activity.view' },
    { href: '/support', labelKey: 'employer.nav.support', icon: 'help-circle' },
  ],
};

export function employerNavFor(permissions: readonly CompanyPermission[]) {
  const allowed = (i: EmployerNavItem) => !i.permission || permissions.includes(i.permission);
  return { main: EMPLOYER_NAV.main.filter(allowed), account: EMPLOYER_NAV.account.filter(allowed) };
}

/** The Candidate Database entry: always "Soon", never a working feature in the MVP (BRL-10). */
export const CANDIDATE_DATABASE_HREF = '/candidate-database';

export const ADMIN_SECTIONS = [
  'candidates',
  'employers',
  'jobs',
  'reports',
  'orders',
  'rewards',
  'analytics',
  'taxonomy',
  'content',
  'audit',
  'data-requests',
] as const;
export type AdminSection = (typeof ADMIN_SECTIONS)[number];

export interface AdminNavItem {
  href: string;
  labelKey: string;
  icon: IconName;
  permission: Permission;
  group: 'operate' | 'configure';
}

export const ADMIN_NAV: AdminNavItem[] = [
  {
    href: '/',
    labelKey: 'admin.nav.dashboard',
    icon: 'bar-chart',
    permission: 'dashboard.view',
    group: 'operate',
  },
  {
    href: '/candidates',
    labelKey: 'admin.nav.candidates',
    icon: 'user',
    permission: 'candidates.read',
    group: 'operate',
  },
  {
    href: '/employers',
    labelKey: 'admin.nav.employers',
    icon: 'briefcase',
    permission: 'employers.read',
    group: 'operate',
  },
  {
    href: '/jobs',
    labelKey: 'admin.nav.jobs',
    icon: 'file',
    permission: 'jobs.read',
    group: 'operate',
  },
  {
    href: '/job-edits',
    labelKey: 'admin.nav.jobEdits',
    icon: 'edit',
    permission: 'jobs.moderate',
    group: 'operate',
  },
  {
    href: '/reports',
    labelKey: 'admin.nav.reports',
    icon: 'flag',
    permission: 'reports.manage',
    group: 'operate',
  },
  {
    href: '/orders',
    labelKey: 'admin.nav.orders',
    icon: 'credit-card',
    permission: 'payments.read',
    group: 'operate',
  },
  {
    href: '/rewards',
    labelKey: 'admin.nav.rewards',
    icon: 'star',
    permission: 'rewards.manage',
    group: 'operate',
  },
  {
    href: '/analytics',
    labelKey: 'admin.nav.analytics',
    icon: 'trend-up',
    permission: 'analytics.view',
    group: 'operate',
  },
  {
    href: '/taxonomy',
    labelKey: 'admin.nav.taxonomy',
    icon: 'filter',
    permission: 'taxonomy.manage',
    group: 'configure',
  },
  {
    href: '/packages',
    labelKey: 'admin.nav.packages',
    icon: 'rupee',
    permission: 'packages.manage',
    group: 'configure',
  },
  {
    href: '/content',
    labelKey: 'admin.nav.content',
    icon: 'edit',
    permission: 'content.manage',
    group: 'configure',
  },
  {
    href: '/admins',
    labelKey: 'admin.nav.admins',
    icon: 'shield-check',
    permission: 'admins.manage',
    group: 'configure',
  },
  {
    href: '/audit',
    labelKey: 'admin.nav.audit',
    icon: 'eye-off',
    permission: 'audit.read',
    group: 'configure',
  },
  {
    href: '/data-requests',
    labelKey: 'admin.nav.dataRequests',
    icon: 'download',
    permission: 'data_requests.manage',
    group: 'configure',
  },
];

export function adminNavFor(role: AdminRole): AdminNavItem[] {
  return ADMIN_NAV.filter((item) => roleHasPermission(role, item.permission));
}

export function adminSectionPermission(section: AdminSection): Permission {
  return ADMIN_NAV.find((i) => i.href === `/${section}`)!.permission;
}

/**
 * The one nav link to mark current for a path: the longest href that equals the path or is a
 * parent of it, so /jobs/new marks "Post a job" and not also "Jobs".
 */
export function currentNavHref(pathname: string, hrefs: readonly string[]): string | undefined {
  let best: string | undefined;
  for (const href of hrefs) {
    const match = pathname === href || (href !== '/' && pathname.startsWith(`${href}/`));
    if (match && (!best || href.length > best.length)) best = href;
  }
  return best;
}
