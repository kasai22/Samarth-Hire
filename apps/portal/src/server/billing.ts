import 'server-only';
import type { JobStatus, OrderStatus } from '@samarth/shared';
import type { CheckoutPackage } from '@/features/billing/BillingForms';
import { logger } from './logger';
import { userClient } from './supabase';

export interface CatalogPackage {
  code: string;
  kind: 'single_post' | 'featured_addon' | 'bundle' | 'candidate_database';
  name_en: string;
  name_te: string | null;
  description_en: string | null;
  description_te: string | null;
  price_paise: number;
  tax_mode: 'exclusive' | 'inclusive';
  tax_rate_bps: number;
  validity_days: number | null;
  featured_days: number | null;
  credits: number | null;
  is_purchasable?: boolean;
}

/** Posting-credit conditions from the database (D-100). */
export interface CreditTerms {
  expiry_enforced: boolean;
  expiry_months: number;
  reminder_days: number[];
  transfer_allowed: boolean;
  automatic_refund: boolean;
  lot_expires_at_if_bought_now: string | null;
}

export interface CreditLot {
  id: string;
  order_number: string | null;
  bought_at: string;
  total: number;
  remaining: number;
  expires_at: string | null;
  expired: boolean;
}

export interface CheckoutOptions {
  job: {
    id: string;
    title: string | null;
    status: JobStatus;
    expires_at: string | null;
    featured_until: string | null;
    application_deadline: string | null;
    deadline_end: string | null;
  };
  publish_errors: Record<string, string>;
  packages: CatalogPackage[];
  credits_remaining: number;
  credit_terms: CreditTerms;
  credit_lots: CreditLot[];
  open_order: { id: string; order_number: string } | null;
  can: { manage: boolean; publish: boolean; purchase: boolean };
}

export interface OrderDetail {
  order: {
    id: string;
    order_number: string;
    status: OrderStatus;
    subtotal_paise: number;
    tax_paise: number;
    total_paise: number;
    tax_mode: 'exclusive' | 'inclusive';
    tax_rate_bps: number;
    currency: string;
    created_at: string;
    paid_at: string | null;
    expires_at: string | null;
    fulfilment_status: 'not_required' | 'pending' | 'fulfilled' | 'failed';
    exception_state: 'none' | 'paid_unfulfilled' | 'amount_mismatch' | 'late_payment' | 'duplicate_payment';
    created_by_name: string | null;
  };
  items: {
    code: string;
    kind: CatalogPackage['kind'];
    name_en: string;
    name_te: string | null;
    quantity: number;
    unit_price_paise: number;
    line_total_paise: number;
    validity_days: number | null;
    featured_days: number | null;
    credits: number | null;
  }[];
  payment: {
    provider: 'fake' | 'razorpay';
    status: 'created' | 'authorized' | 'captured' | 'failed' | 'refunded';
    method: string | null;
    payment_ref: string | null;
    error_code: string | null;
    error_reason: string | null;
    updated_at: string;
  } | null;
  job: { id: string; title: string | null; status: JobStatus; expires_at: string | null; featured_until: string | null } | null;
  credits: { total: number; remaining: number; expires_at: string | null } | null;
  company: {
    name: string;
    legal_name: string | null;
    address_line: string | null;
    pincode: string | null;
    gstin: string | null;
    locality: string | null;
  };
  can: { pay: boolean; cancel: boolean };
}

export interface BillingOverview {
  credits: { purchased: number; used: number; remaining: number; expired: number; expiry_enforced: boolean };
  credit_terms: CreditTerms;
  lots: CreditLot[];
  ledger: {
    at: string;
    delta: number;
    reason: 'purchase' | 'publish' | 'adjustment' | 'expiry';
    balance_after: number | null;
    job_id: string | null;
    job_title: string | null;
    order_number: string | null;
    actor: string | null;
  }[];
  orders: {
    id: string;
    order_number: string;
    status: OrderStatus;
    total_paise: number;
    created_at: string;
    paid_at: string | null;
    fulfilment_status: string;
    exception_state: string;
    kinds: string[];
    job_title: string | null;
  }[];
  packages: CatalogPackage[];
  can: { purchase: boolean };
}

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T | null> {
  const supabase = await userClient();
  if (!supabase) return null;
  const { data, error } = await supabase.rpc(name, args);
  if (error) {
    logger.error('billing.load_failed', { rpc: name, code: error.code });
    return null;
  }
  return (data as T | null) ?? null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const getCheckoutOptions = (jobId: string) =>
  UUID.test(jobId) ? rpc<CheckoutOptions>('employer_checkout', { p_job: jobId }) : Promise.resolve(null);
export const getOrder = (orderId: string) =>
  UUID.test(orderId) ? rpc<OrderDetail>('employer_order', { p_order: orderId }) : Promise.resolve(null);
export const getBilling = () => rpc<BillingOverview>('employer_billing');

/** Catalogue row → checkout option, named in the user's language (English fallback). */
export function toCheckoutPackage(p: CatalogPackage, locale: string): CheckoutPackage {
  return {
    code: p.code,
    kind: p.kind,
    name: locale === 'te' && p.name_te ? p.name_te : p.name_en,
    description: locale === 'te' && p.description_te ? p.description_te : p.description_en,
    pricePaise: Number(p.price_paise),
    taxMode: p.tax_mode,
    taxRateBps: p.tax_rate_bps,
    validityDays: p.validity_days,
    featuredDays: p.featured_days,
    credits: p.credits,
  };
}
