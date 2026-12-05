// Admin console operations (release candidate Phase 1): one allow-listed registry of the writes the
// console can make, each mapped to exactly one database RPC. Pure and unit-tested: parsing turns a
// submitted form into {fn, args} or a refusal, and never lets the form choose the function, a
// non-allow-listed value or an off-host return path. The database re-checks permission (aal2),
// state and reasons, and writes the audit log; this layer only shapes input and messages.

export type FieldKind =
  | { kind: 'uuid'; optional?: boolean }
  | { kind: 'text'; max: number; optional?: boolean }
  | { kind: 'enum'; values: readonly string[] }
  | { kind: 'bool' }
  | { kind: 'rupees' };

export interface OpSpec {
  fn: string;
  /** form field → [rpc argument, kind] */
  fields: Record<string, [string, FieldKind]>;
  /** Where to show the outcome when the form gives no (valid) `back`. */
  back: string;
  /** Needs a server step after the RPC (gateway refund). */
  gateway?: boolean;
}

const REASON: FieldKind = { kind: 'text', max: 1000 };
const OPTIONAL_REASON: FieldKind = { kind: 'text', max: 1000, optional: true };
const ID: FieldKind = { kind: 'uuid' };

export const ADMIN_OPS = {
  company_verification: {
    fn: 'admin_set_company_verification',
    fields: {
      id: ['p_company', ID],
      action: ['p_decision', { kind: 'enum', values: ['start_review', 'verify', 'reject', 'request_info'] }],
      reason: ['p_reason', OPTIONAL_REASON],
    },
    back: '/employers',
  },
  company_status: {
    fn: 'admin_set_company_status',
    fields: {
      id: ['p_company', ID],
      action: ['p_action', { kind: 'enum', values: ['suspend', 'reactivate'] }],
      reason: ['p_reason', REASON],
      report: ['p_report', { kind: 'uuid', optional: true }],
    },
    back: '/employers',
  },
  account_status: {
    fn: 'admin_set_account_status',
    fields: {
      id: ['p_user', ID],
      action: ['p_action', { kind: 'enum', values: ['suspend', 'reactivate'] }],
      reason: ['p_reason', REASON],
      report: ['p_report', { kind: 'uuid', optional: true }],
    },
    back: '/candidates',
  },
  job_moderate: {
    fn: 'admin_moderate_job',
    fields: {
      id: ['p_job', ID],
      action: ['p_action', { kind: 'enum', values: ['suspend', 'remove', 'reinstate'] }],
      reason_code: ['p_reason_code', { kind: 'text', max: 60, optional: true }],
      reason: ['p_note', REASON],
      report: ['p_report', { kind: 'uuid', optional: true }],
    },
    back: '/jobs',
  },
  report_update: {
    fn: 'admin_update_report',
    fields: {
      id: ['p_report', ID],
      action: ['p_action', { kind: 'enum', values: ['investigate', 'escalate', 'dismiss', 'resolve', 'reopen'] }],
      reason: ['p_note', OPTIONAL_REASON],
    },
    back: '/reports',
  },
  note_add: {
    fn: 'admin_add_note',
    fields: {
      target_type: [
        'p_target_type',
        { kind: 'enum', values: ['job', 'company', 'candidate', 'employer', 'report', 'order', 'data_request'] },
      ],
      id: ['p_target_id', ID],
      note: ['p_note', { kind: 'text', max: 2000 }],
    },
    back: '/',
  },
  data_request_create: {
    fn: 'admin_create_data_request',
    fields: {
      id: ['p_user', ID],
      type: ['p_type', { kind: 'enum', values: ['deletion', 'correction', 'export'] }],
      reason: ['p_note', REASON],
    },
    back: '/data-requests',
  },
  data_request_update: {
    fn: 'admin_update_data_request',
    fields: {
      id: ['p_request', ID],
      action: [
        'p_action',
        { kind: 'enum', values: ['start', 'verify_identity', 'identity_failed', 'reject', 'complete'] },
      ],
      reason: ['p_note', OPTIONAL_REASON],
    },
    back: '/data-requests',
  },
  order_exception: {
    fn: 'admin_resolve_order_exception',
    fields: {
      id: ['p_order', ID],
      action: ['p_action', { kind: 'enum', values: ['retry_fulfilment', 'resolve'] }],
      reason: ['p_note', REASON],
    },
    back: '/orders',
  },
  refund_request: {
    fn: 'admin_request_refund',
    fields: {
      id: ['p_order', ID],
      amount: ['p_amount_paise', { kind: 'rupees' }],
      reason: ['p_reason', REASON],
      revoke_credits: ['p_revoke_credits', { kind: 'bool' }],
    },
    back: '/orders',
  },
  refund_review: {
    fn: 'admin_review_refund',
    fields: {
      id: ['p_refund', ID],
      action: ['p_decision', { kind: 'enum', values: ['approve', 'reject'] }],
      reason: ['p_note', REASON],
    },
    back: '/refunds',
    gateway: true,
  },
  refund_retry: {
    fn: 'admin_retry_refund',
    fields: { id: ['p_refund', ID], reason: ['p_note', REASON] },
    back: '/refunds',
    gateway: true,
  },
} as const satisfies Record<string, OpSpec>;

export type AdminOp = keyof typeof ADMIN_OPS;

/** Job moderation reasons (taxonomy 'moderation_reason'; the database re-checks the code). */
export const MODERATION_REASONS = [
  'reported_under_review',
  'scam_suspected',
  'asks_for_money',
  'misleading_pay',
  'discriminatory',
  'duplicate',
  'policy_violation',
] as const;

/** Report reasons candidates choose from (taxonomy 'report_reason'). */
export const REPORT_REASONS = [
  'suspicious',
  'asks_for_money',
  'misleading',
  'duplicate',
  'discriminatory',
  'inappropriate',
  'other',
] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

/** Console pages an outcome may return to: `/section` or `/section/<uuid>`, nothing else. */
const BACK = /^\/(?:[a-z][a-z-]{0,30}(?:\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?)?$/;
export const isConsoleBack = (v: unknown): v is string => typeof v === 'string' && BACK.test(v);

/** Whole rupees or rupees with up to two decimals → integer paise; null if not a positive amount. */
export function rupeesToPaise(v: string): number | null {
  const s = v.trim().replace(/,/g, '');
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) return null;
  const [r, p = ''] = s.split('.');
  const paise = Number(r) * 100 + Number((p + '00').slice(0, 2));
  return paise > 0 ? paise : null;
}

export function paiseToRupees(paise: number | string | null | undefined): string {
  const n = Number(paise ?? 0) / 100;
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
}

type Get = (key: string) => FormDataEntryValue | null;

export type ParsedOp =
  | { ok: true; op: AdminOp; fn: string; args: Record<string, unknown>; back: string; gateway: boolean }
  | { ok: false; error: string; back: string };

/** Turns a submitted console form into one allow-listed RPC call. */
export function parseAdminOp(get: Get): ParsedOp {
  const opName = get('op');
  const backRaw = get('back');
  if (typeof opName !== 'string' || !Object.prototype.hasOwnProperty.call(ADMIN_OPS, opName)) {
    return { ok: false, error: 'invalid_request', back: isConsoleBack(backRaw) ? backRaw : '/' };
  }
  const op = opName as AdminOp;
  const spec: OpSpec = ADMIN_OPS[op];
  const back = isConsoleBack(backRaw) ? backRaw : spec.back;
  const args: Record<string, unknown> = {};
  for (const [field, [arg, kind]] of Object.entries(spec.fields)) {
    const raw = get(field);
    const text = typeof raw === 'string' ? raw.trim() : '';
    switch (kind.kind) {
      case 'uuid':
        if (!text && kind.optional) {
          args[arg] = null;
          break;
        }
        if (!isUuid(text)) return { ok: false, error: 'invalid_request', back };
        args[arg] = text;
        break;
      case 'text':
        if (text.length > kind.max) return { ok: false, error: 'too_long', back };
        args[arg] = text || (kind.optional ? null : '');
        break;
      case 'enum':
        if (!kind.values.includes(text)) return { ok: false, error: 'invalid_request', back };
        args[arg] = text;
        break;
      case 'bool':
        args[arg] = text === 'on' || text === 'true' || text === '1';
        break;
      case 'rupees': {
        const paise = rupeesToPaise(text);
        if (paise === null) return { ok: false, error: 'amount_invalid', back };
        args[arg] = paise;
        break;
      }
    }
  }
  // A reinstatement has no moderation reason (the form shows the select for suspend/remove).
  if (op === 'job_moderate' && args.p_action === 'reinstate') args.p_reason_code = null;
  return { ok: true, op, fn: spec.fn, args, back, gateway: Boolean(spec.gateway) };
}

/** Error codes with their own message (admin.ops.errors.*); anything else reads as "unknown". */
export const OP_ERRORS = [
  'invalid_request',
  'too_long',
  'amount_invalid',
  'reason_required',
  'note_required',
  'reason_code_required',
  'amount_over_cap',
  'amount_too_small',
  'setting_invalid',
  'not_found',
  'invalid_state',
  'forbidden',
  'company_suspended',
  'expired',
  'identity_not_verified',
  'erasure_not_done',
  'erasure_not_started',
  'sign_in_not_removed',
  'payout_open',
  'not_erasable',
  'fulfilment_failed',
  'not_paid',
  'no_capture',
  'refund_open',
  'rate_limited',
  'gateway_failed',
  'storage_failed',
  'cv_unavailable',
  'unavailable',
  'unknown',
] as const;
export type OpError = (typeof OP_ERRORS)[number];

export const asOpError = (code: unknown): OpError =>
  (OP_ERRORS as readonly unknown[]).includes(code) ? (code as OpError) : 'unknown';

/** Message code for an RPC result {ok:false, error, fields}. */
export function rpcErrorCode(r: { error?: string; fields?: Record<string, string> }): OpError {
  if (r.error === 'validation' && r.fields) {
    if (r.fields.reason) return 'reason_required';
    if (r.fields.note) return 'note_required';
    if (r.fields.reason_code) return 'reason_code_required';
    if (r.fields.amount === 'over_cap') return 'amount_over_cap';
    if (r.fields.amount) return 'amount_too_small';
    return 'invalid_request';
  }
  return asOpError(r.error);
}

/** Badge tone for the statuses shown in the console (status is always shown as text too). */
export function statusTone(
  status: string,
): 'active' | 'pending' | 'rejected' | 'hidden' | 'expired' | 'draft' | 'selected' {
  switch (status) {
    case 'active':
    case 'verified':
    case 'paid':
    case 'processed':
    case 'completed':
    case 'resolved':
    case 'fulfilled':
      return 'active';
    case 'pending':
    case 'under_review':
    case 'info_requested':
    case 'open':
    case 'investigating':
    case 'in_progress':
    case 'requested':
    case 'processing':
    case 'refund_pending':
    case 'created':
    case 'paused':
    case 'partially_refunded':
      return 'pending';
    case 'rejected':
    case 'suspended':
    case 'removed':
    case 'failed':
    case 'escalated':
    case 'deleted':
      return 'rejected';
    case 'dismissed':
    case 'cancelled':
    case 'refunded':
    case 'deletion_requested':
      return 'hidden';
    case 'expired':
    case 'closed':
      return 'expired';
    default:
      return 'draft';
  }
}
