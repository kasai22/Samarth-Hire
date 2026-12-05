// Row shapes returned by the admin console RPCs (supabase/migrations/20261206000200_admin_operations.sql).

export interface OrderRow {
  id: string;
  order_number: string;
  company_id: string;
  company_name: string;
  job_id: string | null;
  status: string;
  total_paise: number;
  subtotal_paise: number;
  tax_paise: number;
  currency: string;
  created_at: string;
  paid_at: string | null;
  expires_at: string | null;
  fulfilment_status: string;
  fulfilment_error: string | null;
  exception_state: string;
  exception_note: string | null;
  exception_resolved_at: string | null;
  kinds: string[] | null;
  refunded_paise: number;
}

export interface RefundRow {
  id: string;
  order_id: string;
  amount_paise: number;
  reason: string;
  status: string;
  provider: string | null;
  provider_refund_id: string | null;
  error: string | null;
  revoke_credits: boolean;
  created_at: string;
  reviewed_at: string | null;
  review_note: string | null;
  processed_at: string | null;
  requested_by_name: string | null;
  reviewed_by_name: string | null;
}
