'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'use-intl';
import { formatInr, priceOrder, PricingError, type PackageKind, type PricedPackage, type TaxMode } from '@samarth/shared';
import { IDLE, type FormState } from '@/lib/forms';
import { FormAlert, SubmitButton } from '@/ui/form';
import { Icon } from '@/ui/Icon';

type Action = (prev: FormState, form: FormData) => Promise<FormState>;

export interface CheckoutPackage {
  code: string;
  kind: PackageKind;
  name: string;
  description: string | null;
  pricePaise: number;
  taxMode: TaxMode;
  taxRateBps: number;
  validityDays: number | null;
  featuredDays: number | null;
  credits: number | null;
}

const priced = (p: CheckoutPackage): PricedPackage => ({
  code: p.code,
  kind: p.kind,
  pricePaise: p.pricePaise,
  taxMode: p.taxMode,
  taxRateBps: p.taxRateBps,
  isPurchasable: true,
});

/** Estimated total shown while choosing; the database prices the order again when it is created. */
function Breakdown({ packages, codes }: { packages: CheckoutPackage[]; codes: string[] }) {
  const t = useTranslations();
  if (codes.length === 0) return null;
  let b;
  try {
    b = priceOrder(packages.map(priced), codes.map((code) => ({ packageCode: code, quantity: 1 })));
  } catch (e) {
    if (e instanceof PricingError) return null;
    throw e;
  }
  const rate = packages[0] ? packages[0].taxRateBps / 100 : 18;
  return (
    <dl className="portal-dl portal-totals" aria-live="polite">
      <dt>{t('billing.subtotal')}</dt>
      <dd>{formatInr(b.subtotalPaise)}</dd>
      <dt>{t('billing.gst', { rate })}</dt>
      <dd>{formatInr(b.taxPaise)}</dd>
      <dt>
        <strong>{t('billing.total')}</strong>
      </dt>
      <dd>
        <strong>{formatInr(b.totalPaise)}</strong>
      </dd>
    </dl>
  );
}

/** Job checkout: standard post, a bundle that also publishes this job, or one of the company's credits. */
export function JobCheckoutForm({
  action,
  jobId,
  mode,
  packages,
  credits,
  creditsExpireOn,
  canPurchase,
  idempotencyKey,
}: {
  action: Action;
  jobId: string;
  mode: 'publish' | 'feature';
  packages: CheckoutPackage[];
  credits: number;
  /** Earliest expiry among the company's usable credits, already formatted. */
  creditsExpireOn: string | null;
  canPurchase: boolean;
  idempotencyKey: string;
}) {
  const t = useTranslations();
  const [state, formAction] = useActionState(action, IDLE);
  const plans = packages.filter((p) => p.kind === 'single_post' || p.kind === 'bundle');
  const featuredPkg = packages.find((p) => p.kind === 'featured_addon');
  const initial = mode === 'feature' ? 'featured_only' : credits > 0 ? 'credit' : canPurchase ? (plans[0]?.code ?? '') : '';
  const [plan, setPlan] = useState(initial);
  const [featured, setFeatured] = useState(mode === 'feature');
  const featuredOk = Boolean(featuredPkg) && plan !== 'credit' && canPurchase;
  const codes =
    plan === 'credit' ? [] : [...(plan && plan !== 'featured_only' ? [plan] : []), ...(featured && featuredOk ? [featuredPkg!.code] : [])];

  return (
    <form action={formAction} className="portal-form sm-col portal-gap-sm">
      <input type="hidden" name="jobId" value={jobId} />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <FormAlert state={state} />
      {mode === 'publish' ? (
        <fieldset className="sm-fieldset">
          <legend className="portal-form__legend">{t('billing.checkout.choosePlan')}</legend>
          <div className="sm-col portal-gap-sm">
            {credits > 0 ? (
              <label className="sm-check portal-plan">
                <input type="radio" name="plan" value="credit" checked={plan === 'credit'} onChange={() => setPlan('credit')} />
                <span>
                  <strong>{t('billing.checkout.useCredit')}</strong>
                  <span className="sm-field__helper">
                    {t('billing.checkout.creditsLeft', { count: credits })}
                    {creditsExpireOn ? ` ${t('billing.checkout.creditsExpire', { date: creditsExpireOn })}` : null}
                  </span>
                </span>
              </label>
            ) : null}
            {canPurchase
              ? plans.map((p) => (
                  <label key={p.code} className="sm-check portal-plan">
                    <input type="radio" name="plan" value={p.code} checked={plan === p.code} onChange={() => setPlan(p.code)} />
                    <span>
                      <strong>
                        {p.name} · {formatInr(p.pricePaise)} {t('billing.plusGst')}
                      </strong>
                      <span className="sm-field__helper">
                        {p.kind === 'bundle'
                          ? t('billing.checkout.bundleHelper', { credits: p.credits ?? 0, days: p.validityDays ?? 0, left: (p.credits ?? 1) - 1 })
                          : t('billing.checkout.postHelper', { days: p.validityDays ?? 0 })}
                      </span>
                    </span>
                  </label>
                ))
              : null}
          </div>
          {!canPurchase && credits === 0 ? <p className="portal-muted">{t('billing.checkout.askOwner')}</p> : null}
        </fieldset>
      ) : (
        <input type="hidden" name="plan" value="featured_only" />
      )}

      {featuredPkg && canPurchase ? (
        <label className="sm-check">
          <input
            type="checkbox"
            name="featured"
            value={featuredPkg.code}
            checked={featured && featuredOk}
            disabled={!featuredOk || mode === 'feature'}
            onChange={(e) => setFeatured(e.target.checked)}
          />
          <span className="sm-check__box">
            <Icon name="check" />
          </span>
          <span>
            {t('billing.checkout.addFeatured', { price: formatInr(featuredPkg.pricePaise), days: featuredPkg.featuredDays ?? 0 })}
            <span className="sm-field__helper">
              {plan === 'credit' ? t('billing.checkout.featuredAfterCredit') : t('billing.checkout.featuredHelper')}
            </span>
          </span>
        </label>
      ) : null}
      {mode === 'feature' && featured && featuredPkg ? <input type="hidden" name="featured" value={featuredPkg.code} /> : null}

      <Breakdown packages={packages} codes={codes} />
      <p className="portal-muted">{t('billing.checkout.publishRule')}</p>
      {plan ? (
        <div className="portal-form__actions">
          <SubmitButton>{plan === 'credit' ? t('billing.checkout.publishWithCredit') : t('billing.checkout.continueToPay')}</SubmitButton>
        </div>
      ) : null}
    </form>
  );
}

/** Buy a credit bundle on the billing page. */
export function BuyBundleForm({ action, pkg, idempotencyKey }: { action: Action; pkg: CheckoutPackage; idempotencyKey: string }) {
  const t = useTranslations();
  const [state, formAction] = useActionState(action, IDLE);
  return (
    <form action={formAction} className="sm-col portal-gap-sm">
      <input type="hidden" name="code" value={pkg.code} />
      <input type="hidden" name="quantity" value="1" />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <FormAlert state={state} />
      <Breakdown packages={[pkg]} codes={[pkg.code]} />
      <SubmitButton variant="secondary">{t('billing.buyBundle', { name: pkg.name })}</SubmitButton>
    </form>
  );
}

/** One button that posts a hidden form (cancel, fake-provider steps). */
export function OrderButton({
  action,
  orderId,
  label,
  mode,
  variant = 'secondary',
}: {
  action: Action;
  orderId: string;
  label: string;
  mode?: string;
  variant?: 'primary' | 'secondary' | 'destructive' | 'ghost';
}) {
  const [state, formAction] = useActionState(action, IDLE);
  return (
    <form action={formAction} className="sm-col portal-gap-sm">
      <input type="hidden" name="orderId" value={orderId} />
      {mode ? <input type="hidden" name="mode" value={mode} /> : null}
      <FormAlert state={state} />
      <SubmitButton variant={variant} size="sm">
        {label}
      </SubmitButton>
    </form>
  );
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open(): void; on(event: string, cb: (r: unknown) => void): void };
  }
}

/** Razorpay Checkout (TEST mode). The success handler only records a verified callback. */
export function RazorpayPayButton({
  orderId,
  keyId,
  providerOrderId,
  amountPaise,
  companyName,
  confirm,
}: {
  orderId: string;
  keyId: string;
  providerOrderId: string;
  amountPaise: number;
  companyName: string;
  confirm: (input: {
    orderId: string;
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }) => Promise<{ ok: boolean; error?: string }>;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const open = async () => {
    setError(null);
    setBusy(true);
    if (!window.Razorpay) {
      await new Promise<void>((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://checkout.razorpay.com/v1/checkout.js';
        s.onload = () => resolve();
        s.onerror = () => reject(new Error('load'));
        document.body.appendChild(s);
      }).catch(() => setError(t('billing.errors.provider')));
    }
    if (!window.Razorpay) {
      setBusy(false);
      return;
    }
    const rzp = new window.Razorpay({
      key: keyId,
      order_id: providerOrderId,
      amount: amountPaise,
      currency: 'INR',
      name: 'Samarth Hire',
      description: companyName,
      handler: async (r: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
        const res = await confirm({
          orderId,
          razorpayOrderId: r.razorpay_order_id,
          razorpayPaymentId: r.razorpay_payment_id,
          razorpaySignature: r.razorpay_signature,
        });
        if (!res.ok) setError(t('billing.errors.signature'));
        router.refresh();
      },
      modal: { ondismiss: () => setBusy(false) },
    });
    rzp.on('payment.failed', () => router.refresh());
    rzp.open();
  };

  return (
    <div className="sm-col portal-gap-sm">
      {error ? (
        <div className="sm-banner sm-banner--danger" role="alert">
          <div className="sm-banner__body">{error}</div>
        </div>
      ) : null}
      <button type="button" className="sm-btn sm-btn--primary" onClick={open} disabled={busy}>
        {t('billing.order.payNow')}
      </button>
    </div>
  );
}

/** Refreshes the order page while a payment is being confirmed (up to ~2 minutes). */
export function ConfirmationPoller() {
  const router = useRouter();
  const t = useTranslations();
  const count = useRef(0);
  const [done, setDone] = useState(false);
  useEffect(() => {
    const id = setInterval(() => {
      count.current += 1;
      if (count.current > 40) {
        setDone(true);
        clearInterval(id);
        return;
      }
      router.refresh();
    }, 3000);
    return () => clearInterval(id);
  }, [router]);
  return (
    <p className="portal-muted" role="status">
      {done ? t('billing.order.stillConfirming') : t('billing.order.confirming')}
    </p>
  );
}
