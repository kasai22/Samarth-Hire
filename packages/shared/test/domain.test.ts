import { describe, expect, it } from 'vitest';
import {
  PricingError,
  ADMIN_ROLES,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  candidateProfileSchema,
  findProhibitedContent,
  formatInr,
  formatSalaryRange,
  jobPublishableSchema,
  normalizeIndianMobile,
  priceOrder,
  profileCompletion,
  roleHasPermission,
  sanitizeEventProps,
  validateCvFile,
  type PricedPackage,
} from '../src';

const PACKAGES: PricedPackage[] = [
  {
    code: 'standard_post',
    kind: 'single_post',
    pricePaise: 39900,
    taxMode: 'exclusive',
    taxRateBps: 1800,
    isPurchasable: true,
  },
  {
    code: 'featured_7d',
    kind: 'featured_addon',
    pricePaise: 19900,
    taxMode: 'exclusive',
    taxRateBps: 1800,
    isPurchasable: true,
  },
  {
    code: 'bundle_5',
    kind: 'bundle',
    pricePaise: 149900,
    taxMode: 'exclusive',
    taxRateBps: 1800,
    isPurchasable: true,
  },
  {
    code: 'candidate_db',
    kind: 'candidate_database',
    pricePaise: 0,
    taxMode: 'exclusive',
    taxRateBps: 1800,
    isPurchasable: false,
  },
];

describe('pricing', () => {
  it('adds 18% GST on exclusive prices with half-up rounding', () => {
    const r = priceOrder(PACKAGES, [{ packageCode: 'standard_post', quantity: 1 }]);
    expect(r).toMatchObject({ subtotalPaise: 39900, taxPaise: 7182, totalPaise: 47082 });
    const both = priceOrder(PACKAGES, [
      { packageCode: 'standard_post', quantity: 1 },
      { packageCode: 'featured_7d', quantity: 1 },
    ]);
    expect(both).toMatchObject({ subtotalPaise: 59800, taxPaise: 10764, totalPaise: 70564 });
  });

  it('extracts tax from inclusive prices', () => {
    const inc = PACKAGES.map((p) => ({ ...p, taxMode: 'inclusive' as const }));
    const r = priceOrder(inc, [{ packageCode: 'standard_post', quantity: 1 }]);
    expect(r.totalPaise).toBe(39900);
    expect(r.taxPaise).toBe(6086); // 39900 * 18 / 118 = 6086.4
  });

  it('refuses the candidate database package and unknown codes', () => {
    expect(() => priceOrder(PACKAGES, [{ packageCode: 'candidate_db', quantity: 1 }])).toThrow(
      PricingError,
    );
    expect(() => priceOrder(PACKAGES, [{ packageCode: 'nope', quantity: 1 }])).toThrow(/Unknown/);
    expect(() => priceOrder(PACKAGES, [])).toThrow(PricingError);
    expect(() => priceOrder(PACKAGES, [{ packageCode: 'standard_post', quantity: 0 }])).toThrow(
      PricingError,
    );
  });

  it('formats rupees with Indian grouping', () => {
    expect(formatInr(12000000)).toBe('₹1,20,000');
    expect(formatInr(47082)).toBe('₹470.82');
    expect(formatSalaryRange(14000, 18000)).toBe('₹14,000 – ₹18,000');
    expect(formatSalaryRange(null, null)).toBeNull();
    expect(formatSalaryRange(13000, null)).toBe('₹13,000');
  });
});

describe('permissions (D-109: one Admin role)', () => {
  it('gives the single Admin every permission except managing other admins', () => {
    expect(ADMIN_ROLES).toEqual(['admin']);
    expect([...ROLE_PERMISSIONS.admin].sort()).toEqual([...PERMISSIONS].sort());
    expect(roleHasPermission('admin', 'payments.refund')).toBe(true);
    expect(roleHasPermission('admin', 'packages.manage')).toBe(true);
    expect(roleHasPermission('admin', 'rewards.manage')).toBe(true);
    expect(roleHasPermission('admin', 'support.manage')).toBe(true);
    expect((PERMISSIONS as readonly string[]).includes('admins.manage')).toBe(false);
    expect(roleHasPermission('super_admin' as never, 'jobs.read')).toBe(false);
  });
});

describe('candidate profile', () => {
  const valid = {
    fullName: '  Lakshmi Devi ',
    localityId: '7f4c9a8e-6a1b-4c1e-9a7d-2f3b4c5d6e7f',
    educationCode: 'class_10',
    experienceCode: 'fresher',
    availabilityCode: 'immediately',
    preferredCategoryIds: ['1f4c9a8e-6a1b-4c1e-9a7d-2f3b4c5d6e7f'],
    expectedSalaryMin: null,
    expectedSalaryMax: null,
    salaryPeriod: null,
    salaryUndisclosed: true,
  };

  it('accepts required fields without a CV and trims names', () => {
    const r = candidateProfileSchema.parse(valid);
    expect(r.fullName).toBe('Lakshmi Devi');
  });

  it('rejects blank names and missing categories with i18n keys', () => {
    const r = candidateProfileSchema.safeParse({
      ...valid,
      fullName: '   ',
      preferredCategoryIds: [],
    });
    expect(r.success).toBe(false);
    const messages = r.error!.issues.map((i) => i.message);
    expect(messages).toContain('validation.required');
    expect(messages).toContain('validation.atLeastOne');
  });

  it('computes completion and apply eligibility', () => {
    const empty = profileCompletion({});
    expect(empty.canApply).toBe(false);
    expect(empty.percent).toBe(0);
    const req = profileCompletion({
      fullName: 'A',
      mobile: '+919876543210',
      localityId: 'x',
      educationCode: 'x',
      preferredCategoryIds: ['x'],
      experienceCode: 'x',
      availabilityCode: 'x',
    });
    expect(req).toMatchObject({ canApply: true, percent: 80, missingRequired: [] });
    expect(profileCompletion({ ...req, fullName: 'A', hasCv: true }).percent).toBeLessThan(100);
  });

  it('normalises Indian mobile numbers', () => {
    expect(normalizeIndianMobile('98765 43210')).toBe('+919876543210');
    expect(normalizeIndianMobile('+91-9876543210')).toBe('+919876543210');
    expect(normalizeIndianMobile('09876543210')).toBe('+919876543210');
    expect(normalizeIndianMobile('5876543210')).toBeNull();
    expect(normalizeIndianMobile('98765')).toBeNull();
  });

  it('validates CV type and size', () => {
    expect(
      validateCvFile({ name: 'cv.PDF', mimeType: 'application/pdf', sizeBytes: 1000 }),
    ).toEqual({ ok: true, extension: 'pdf' });
    expect(
      validateCvFile({ name: 'cv.exe', mimeType: 'application/pdf', sizeBytes: 1000 }),
    ).toMatchObject({ ok: false, error: 'validation.fileType' });
    expect(
      validateCvFile({ name: 'cv.pdf', mimeType: 'image/png', sizeBytes: 1000 }),
    ).toMatchObject({ ok: false });
    expect(
      validateCvFile({ name: 'cv.pdf', mimeType: null, sizeBytes: 6 * 1024 * 1024 }),
    ).toMatchObject({ ok: false, error: 'validation.fileSize' });
  });
});

describe('job publishability', () => {
  const base = {
    title: 'Warehouse Helper',
    sectorId: '1f4c9a8e-6a1b-4c1e-9a7d-2f3b4c5d6e7f',
    categoryId: '2f4c9a8e-6a1b-4c1e-9a7d-2f3b4c5d6e7f',
    description: 'Load and unload goods, keep the stock area clean and help with dispatch.',
    vacancies: 3,
    employmentTypeCode: 'full_time',
    salaryDisclosed: true,
    salaryNotDisclosedAck: false,
    salaryMin: 14000,
    salaryMax: 18000,
    salaryPeriod: 'month' as const,
    localityId: '3f4c9a8e-6a1b-4c1e-9a7d-2f3b4c5d6e7f',
    educationMinCode: 'none',
    experienceCode: 'fresher',
    shiftCodes: ['day'],
    applicationDeadline: '2099-01-01',
    noCandidateFeesConfirmed: true as const,
  };

  it('accepts a complete job', () => {
    expect(jobPublishableSchema.safeParse(base).success).toBe(true);
  });

  it('requires salary or an explicit not-disclosed acknowledgement (D-21)', () => {
    const r = jobPublishableSchema.safeParse({
      ...base,
      salaryDisclosed: false,
      salaryMin: null,
      salaryMax: null,
    });
    expect(r.success).toBe(false);
    expect(
      jobPublishableSchema.safeParse({
        ...base,
        salaryDisclosed: false,
        salaryNotDisclosedAck: true,
        salaryMin: null,
        salaryMax: null,
      }).success,
    ).toBe(true);
  });

  it('rejects inverted ranges, past deadlines and fee requests', () => {
    expect(
      jobPublishableSchema.safeParse({ ...base, salaryMin: 20000, salaryMax: 10000 }).success,
    ).toBe(false);
    expect(
      jobPublishableSchema.safeParse({ ...base, applicationDeadline: '2000-01-01' }).success,
    ).toBe(false);
    const fee = jobPublishableSchema.safeParse({
      ...base,
      description: `${base.description} Registration fee of Rs 500 required.`,
    });
    expect(fee.success).toBe(false);
    expect(fee.error!.issues[0]!.message).toBe('validation.prohibitedContent');
    expect(findProhibitedContent('Free meals and transport provided')).toBe(false);
  });
});

describe('analytics', () => {
  it('drops props that are not allow-listed or look like personal data', () => {
    const out = sanitizeEventProps('application_submitted', {
      application_id: 'a',
      job_id: 'j',
      mobile: '+919876543210',
      full_name: 'X',
      otp: '123456',
    });
    expect(out).toEqual({ application_id: 'a', job_id: 'j' });
  });
});
