-- Orders, payments, refunds and post credits (PRD §10.5, ARCHITECTURE §5.3).
-- No client role can write any of these tables; the payment server (service role) does,
-- through idempotent functions added in slices S6–S7.

create sequence public.order_number_seq;

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique
    default ('SAM-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.order_number_seq')::text, 6, '0')),
  company_id uuid not null references public.companies (id),
  job_id uuid references public.jobs (id),
  status public.order_status not null default 'created',
  currency char(3) not null default 'INR',
  subtotal_paise bigint not null check (subtotal_paise >= 0),
  tax_paise bigint not null check (tax_paise >= 0),
  total_paise bigint not null check (total_paise >= 0),
  tax_mode public.tax_mode not null,
  tax_rate_bps int not null,
  idempotency_key uuid not null unique,
  paid_at timestamptz,
  expires_at timestamptz,
  fulfilment_status public.fulfilment_status not null default 'pending',
  fulfilment_attempts int not null default 0,
  fulfilment_error text,
  exception_state public.order_exception not null default 'none',
  created_by uuid not null references public.profiles (user_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint paid_has_timestamp check (status not in ('paid', 'refund_pending', 'refunded', 'partially_refunded') or paid_at is not null)
);
create index orders_company_idx on public.orders (company_id, created_at desc);
create index orders_job_idx on public.orders (job_id);
create index orders_status_idx on public.orders (status, created_at);
create index orders_exception_idx on public.orders (exception_state) where exception_state <> 'none';

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  package_id uuid not null references public.packages (id),
  -- Price and entitlements as sold; later package edits never change past orders.
  package_snapshot jsonb not null,
  quantity int not null check (quantity between 1 and 10),
  unit_price_paise bigint not null check (unit_price_paise >= 0),
  line_total_paise bigint not null check (line_total_paise = unit_price_paise * quantity)
);
create index order_items_order_idx on public.order_items (order_id);

-- Defence in depth for BRL-10: an order line can never reference the candidate database.
create function app.guard_order_item_package() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.packages p where p.id = new.package_id and (p.kind = 'candidate_database' or not p.is_purchasable)) then
    raise exception 'package is not purchasable' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger order_items_guard before insert or update on public.order_items
  for each row execute function app.guard_order_item_package();

create table public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id),
  provider text not null check (provider in ('razorpay', 'fake')),
  provider_order_id text not null unique,
  provider_payment_id text unique,
  status public.payment_txn_status not null default 'created',
  amount_paise bigint not null check (amount_paise >= 0),
  method text,
  signature_verified boolean not null default false,
  error_code text,
  error_reason text,
  status_history jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index payment_transactions_order_idx on public.payment_transactions (order_id);

-- Webhook inbox: insert-or-ignore on (provider, provider_event_id) makes delivery idempotent.
create table public.payment_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  provider_event_id text not null,
  event_type text not null,
  payload_redacted jsonb not null,
  signature_valid boolean not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  processing_status public.event_processing_status not null default 'received',
  error text,
  unique (provider, provider_event_id)
);
create index payment_events_status_idx on public.payment_events (processing_status, received_at);

create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id),
  transaction_id uuid not null references public.payment_transactions (id),
  amount_paise bigint not null check (amount_paise > 0),
  reason text not null check (length(btrim(reason)) > 0),
  status public.refund_status not null default 'requested',
  provider_refund_id text unique,
  idempotency_key uuid not null unique,
  requested_by uuid not null references public.profiles (user_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.post_credits (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  order_id uuid not null unique references public.orders (id),
  credits_total int not null check (credits_total > 0),
  credits_remaining int not null check (credits_remaining >= 0),
  validity_days_per_post int not null check (validity_days_per_post > 0),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint credits_not_exceeding check (credits_remaining <= credits_total)
);
create index post_credits_company_idx on public.post_credits (company_id, expires_at) where credits_remaining > 0;

create table public.credit_ledger (
  id uuid primary key default gen_random_uuid(),
  post_credit_id uuid not null references public.post_credits (id),
  job_id uuid references public.jobs (id),
  delta int not null check (delta <> 0),
  reason text not null,
  created_at timestamptz not null default now()
);
create trigger credit_ledger_append_only before update or delete on public.credit_ledger
  for each row execute function app.forbid_mutation();

create trigger orders_touch before update on public.orders for each row execute function app.touch_updated_at();
create trigger payment_transactions_touch before update on public.payment_transactions for each row execute function app.touch_updated_at();
create trigger refunds_touch before update on public.refunds for each row execute function app.touch_updated_at();

-- Legal order transitions. Mirrors packages/shared/src/state/order.ts (parity-tested).
create table app.order_transitions (
  from_status public.order_status not null,
  to_status public.order_status not null,
  primary key (from_status, to_status)
);
insert into app.order_transitions (from_status, to_status) values
  ('created', 'pending'), ('created', 'failed'), ('created', 'cancelled'), ('created', 'expired'), ('created', 'paid'),
  ('pending', 'paid'), ('pending', 'failed'), ('pending', 'cancelled'), ('pending', 'expired'),
  ('failed', 'paid'), ('failed', 'pending'),
  ('cancelled', 'paid'),
  ('expired', 'paid'),
  ('paid', 'refund_pending'), ('paid', 'refunded'), ('paid', 'partially_refunded'),
  ('refund_pending', 'refunded'), ('refund_pending', 'partially_refunded'), ('refund_pending', 'paid'),
  ('partially_refunded', 'refund_pending'), ('partially_refunded', 'refunded');

create function app.enforce_order_rules() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.subtotal_paise is distinct from old.subtotal_paise or new.tax_paise is distinct from old.tax_paise
     or new.total_paise is distinct from old.total_paise or new.company_id is distinct from old.company_id
     or new.idempotency_key is distinct from old.idempotency_key then
    raise exception 'order amounts and ownership are immutable' using errcode = 'insufficient_privilege';
  end if;
  if new.status is distinct from old.status and not exists (
    select 1 from app.order_transitions t where t.from_status = old.status and t.to_status = new.status
  ) then
    raise exception 'illegal order transition % -> %', old.status, new.status using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger orders_enforce before update on public.orders
  for each row execute function app.enforce_order_rules();
