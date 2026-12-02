/**
 * Analytics event catalog (TRACEABILITY §6, D-42). Every event declares an allow-list of
 * properties; `sanitizeEventProps` drops anything else, so OTPs, phone numbers, emails,
 * names and CV contents can never be sent even by mistake.
 */
export const ANALYTICS_EVENTS = {
  employee_signup_started: ['language', 'app_version'],
  employee_signup_completed: ['result', 'duration_ms', 'is_new_user'],
  profile_started: ['step'],
  profile_completed: ['completion_percent', 'fields_completed'],
  cv_uploaded: ['size_bucket', 'mime'],
  job_feed_viewed: ['language', 'locality_id', 'is_guest'],
  job_search: ['query_present', 'result_count'],
  job_filter_used: ['filter_keys'],
  job_viewed: ['job_id', 'source', 'sector_id'],
  application_started: ['job_id'],
  application_submitted: ['application_id', 'job_id'],
  application_status_changed: ['application_id', 'old_status', 'new_status', 'actor_kind'],
  employer_signup_completed: ['sector_id'],
  company_profile_completed: ['sector_id'],
  job_draft_created: ['sector_id', 'category_id'],
  job_checkout_started: ['order_id', 'package_codes', 'amount_paise'],
  payment_succeeded: ['order_id', 'provider', 'amount_paise'],
  payment_failed: ['order_id', 'provider', 'amount_paise', 'error_code'],
  job_published: ['job_id', 'package_code'],
  job_paused: ['job_id'],
  job_closed: ['job_id'],
  applicant_list_viewed: ['job_id', 'applicant_count'],
  job_reported: ['target_type', 'reason_code'],
  admin_moderation_action: ['actor_role', 'action', 'target_type', 'reason_code'],
  employer_repeat_purchase: ['order_id', 'prior_paid_orders'],
  candidate_contact_clicked: ['application_id'],
} as const satisfies Record<string, readonly string[]>;

export type AnalyticsEvent = keyof typeof ANALYTICS_EVENTS;
export type AnalyticsProps<E extends AnalyticsEvent> = Partial<
  Record<(typeof ANALYTICS_EVENTS)[E][number], string | number | boolean | string[] | null>
>;

/** Property names that must never appear in analytics, regardless of the allow-list. */
const FORBIDDEN = /otp|password|token|phone|mobile|email|name|cv_content|signature|secret/i;

export function sanitizeEventProps<E extends AnalyticsEvent>(
  event: E,
  props: Record<string, unknown>,
): AnalyticsProps<E> {
  const allowed = new Set<string>(ANALYTICS_EVENTS[event]);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(props)) {
    if (!allowed.has(k) || FORBIDDEN.test(k)) continue;
    if (v === null || ['string', 'number', 'boolean'].includes(typeof v) || Array.isArray(v))
      out[k] = v;
  }
  return out as AnalyticsProps<E>;
}

export interface AnalyticsAdapter {
  track<E extends AnalyticsEvent>(event: E, props?: AnalyticsProps<E>): void;
}
