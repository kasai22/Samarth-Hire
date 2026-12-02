import type { PackageKind, TaxMode } from './enums';

/** All money is integer paise (D-57). 1 rupee = 100 paise. */
export type Paise = number;

export interface PricedPackage {
  code: string;
  kind: PackageKind;
  pricePaise: Paise;
  taxMode: TaxMode;
  /** Basis points: 1800 = 18%. */
  taxRateBps: number;
  isPurchasable: boolean;
}

export interface OrderLine {
  packageCode: string;
  quantity: number;
}

export interface PriceBreakdown {
  lines: Array<{
    packageCode: string;
    quantity: number;
    unitPricePaise: Paise;
    lineTotalPaise: Paise;
  }>;
  subtotalPaise: Paise;
  taxPaise: Paise;
  totalPaise: Paise;
}

export class PricingError extends Error {
  constructor(
    readonly code:
      'unknown_package' | 'not_purchasable' | 'invalid_quantity' | 'mixed_tax' | 'empty_order',
    message: string,
  ) {
    super(message);
    this.name = 'PricingError';
  }
}

/** Half-up rounding of a non-negative rational a/b to an integer. */
function roundHalfUp(numerator: number, denominator: number): number {
  return Math.floor((2 * numerator + denominator) / (2 * denominator));
}

/**
 * Computes the order total from **server-side package data only**. Client-supplied
 * amounts are never trusted. Tax is computed once on the order subtotal, rounded half-up.
 *  - exclusive: total = subtotal + round(subtotal * rate)
 *  - inclusive: tax   = round(subtotal * rate / (1 + rate)); total = subtotal
 */
export function priceOrder(
  packages: readonly PricedPackage[],
  lines: readonly OrderLine[],
): PriceBreakdown {
  if (lines.length === 0) throw new PricingError('empty_order', 'Order has no items');
  const byCode = new Map(packages.map((p) => [p.code, p]));
  const resolved = lines.map((l) => {
    const pkg = byCode.get(l.packageCode);
    if (!pkg) throw new PricingError('unknown_package', `Unknown package ${l.packageCode}`);
    // Defence in depth for BRL-10: the candidate database is never sellable in MVP.
    if (!pkg.isPurchasable || pkg.kind === 'candidate_database') {
      throw new PricingError('not_purchasable', `Package ${l.packageCode} is not purchasable`);
    }
    if (!Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > 10) {
      throw new PricingError('invalid_quantity', 'Quantity must be an integer between 1 and 10');
    }
    return { pkg, quantity: l.quantity };
  });
  const first = resolved[0]!.pkg;
  if (
    resolved.some((r) => r.pkg.taxMode !== first.taxMode || r.pkg.taxRateBps !== first.taxRateBps)
  ) {
    throw new PricingError('mixed_tax', 'All items in one order must share a tax treatment');
  }
  const out = resolved.map((r) => ({
    packageCode: r.pkg.code,
    quantity: r.quantity,
    unitPricePaise: r.pkg.pricePaise,
    lineTotalPaise: r.pkg.pricePaise * r.quantity,
  }));
  const subtotal = out.reduce((s, l) => s + l.lineTotalPaise, 0);
  const bps = first.taxRateBps;
  if (first.taxMode === 'exclusive') {
    const tax = roundHalfUp(subtotal * bps, 10_000);
    return { lines: out, subtotalPaise: subtotal, taxPaise: tax, totalPaise: subtotal + tax };
  }
  const tax = roundHalfUp(subtotal * bps, 10_000 + bps);
  return { lines: out, subtotalPaise: subtotal, taxPaise: tax, totalPaise: subtotal };
}

const inrFormatter = new Intl.NumberFormat('en-IN', {
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
});

/** ₹ with Indian digit grouping; paise shown only when non-zero (₹1,20,000 · ₹471.82). Western digits in both languages. */
export function formatInr(paise: Paise): string {
  const rupees = paise / 100;
  const hasPaise = paise % 100 !== 0;
  const text = hasPaise
    ? new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
        rupees,
      )
    : inrFormatter.format(rupees);
  return `₹${text}`;
}

/** Salary display rule (PRD §7.2): never infer or fabricate salary. */
export function formatSalaryRange(min: number | null, max: number | null): string | null {
  if (min == null && max == null) return null;
  const f = (n: number) => `₹${new Intl.NumberFormat('en-IN').format(n)}`;
  if (min != null && max != null && min !== max) return `${f(min)} – ${f(max)}`;
  return f((min ?? max)!);
}
