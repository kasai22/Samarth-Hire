import { describe, expect, it } from 'vitest';
import { companyProfileSchema, employerRegistrationSchema } from '@samarth/shared';
import { authErrorKey } from '@/lib/auth-errors';
import { companyFormToPayload, readCompanyForm } from '@/lib/company-form';
import { dbFieldErrors, echoValues, formList, safeNext, zodFieldErrors } from '@/lib/forms';
import { fmtPercent, todayInIndia } from '@/lib/format';
import { employerNavFor } from '@/lib/nav';
import {
  canSubmitVerification,
  showsVerifiedBadge,
  verificationDisplay,
} from '@/lib/verification';

const fd = (entries: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) for (const x of [v].flat()) f.append(k, x);
  return f;
};

describe('safeNext (open-redirect guard)', () => {
  it('keeps same-site paths only', () => {
    expect(safeNext('/jobs/1', '/dashboard')).toBe('/jobs/1');
    expect(safeNext('https://evil.test', '/dashboard')).toBe('/dashboard');
    expect(safeNext('//evil.test/x', '/dashboard')).toBe('/dashboard');
    expect(safeNext('/\\evil.test', '/dashboard')).toBe('/dashboard');
    expect(safeNext('/x\r\nSet-Cookie: a', '/dashboard')).toBe('/dashboard');
    expect(safeNext(null, '/dashboard')).toBe('/dashboard');
  });
});

describe('form helpers', () => {
  it('echoes values without secrets and collects multi-values', () => {
    const f = fd({ email: 'a@b.test', password: 'secret123456', shift: ['day', 'night'] });
    expect(echoValues(f, ['password'])).toEqual({ email: 'a@b.test', shift: 'day,night' });
    expect(formList(f, 'shift')).toEqual(['day', 'night']);
  });

  it('maps database field codes to camelCase form errors', () => {
    expect(dbFieldErrors({ contact_phone: 'invalid', locality_id: 'launch_area', name: 'required' })).toEqual({
      contactPhone: 'validation.invalidOption',
      localityId: 'validation.launchArea',
      name: 'validation.required',
    });
  });
});

describe('employer registration schema (D-77)', () => {
  it('requires name, valid email, strong password, Indian mobile and terms', () => {
    const r = employerRegistrationSchema.safeParse({
      fullName: ' ',
      email: 'nope',
      password: 'short',
      mobile: '12345',
      acceptTerms: false,
    });
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(Object.keys(zodFieldErrors(r.error)).sort()).toEqual(
        ['acceptTerms', 'email', 'fullName', 'mobile', 'password'].sort(),
      );
    }
    const ok = employerRegistrationSchema.parse({
      fullName: 'Lakshmi',
      email: ' HR@Company.Test ',
      password: 'abcdefghij1',
      mobile: '99999 00001',
      acceptTerms: true,
    });
    expect(ok.email).toBe('hr@company.test');
    expect(ok.mobile).toBe('+919999900001');
  });
});

describe('company profile form', () => {
  const base = {
    name: 'Coastal Logistics',
    legalName: '',
    sectorId: '11111111-1111-4111-8111-111111111111',
    description: '',
    website: '',
    addressLine: 'Plot 4',
    localityId: '22222222-2222-4222-8222-222222222222',
    pincode: '530026',
    contactPerson: 'Ravi',
    contactEmail: 'hr@coastal.test',
    contactPhone: '9999900009',
    registrationType: '',
    registrationNumber: '',
    gstin: '',
  };

  it('turns empty optional fields into nulls and builds the RPC payload', () => {
    const parsed = companyProfileSchema.parse(readCompanyForm(fd(base)));
    const p = companyFormToPayload(parsed);
    expect(p).toMatchObject({
      name: 'Coastal Logistics',
      legal_name: null,
      website: null,
      gstin: null,
      contact_phone: '+919999900009',
      registration_type: null,
    });
  });

  it('rejects non-http websites and malformed GSTIN', () => {
    const r = companyProfileSchema.safeParse(
      readCompanyForm(fd({ ...base, website: 'javascript:alert(1)', gstin: 'BAD' })),
    );
    expect(r.success).toBe(false);
    if (!r.success) expect(Object.keys(zodFieldErrors(r.error)).sort()).toEqual(['gstin', 'website']);
  });
});

describe('auth error mapping (no enumeration, no provider text)', () => {
  it('maps known codes and hides unknown ones', () => {
    expect(authErrorKey({ code: 'invalid_credentials' })).toBe('auth.errors.invalidCredentials');
    expect(authErrorKey({ code: 'user_not_found' })).toBe('auth.errors.invalidCredentials');
    expect(authErrorKey({ code: 'email_not_confirmed' })).toBe('auth.errors.emailNotConfirmed');
    expect(authErrorKey({ status: 429 })).toBe('errors.rate_limited');
    expect(authErrorKey({ code: 'email_address_invalid', status: 400 })).toBe('validation.invalidEmail');
    expect(authErrorKey({ code: 'over_email_send_rate_limit' })).toBe('errors.rate_limited');
    expect(authErrorKey({ code: 'phone_exists' })).toBe('auth.errors.phoneTaken');
    expect(authErrorKey({ code: 'x', message: 'Error sending SMS' })).toBe('auth.errors.smsUnavailable');
    expect(authErrorKey({ code: 'something_new', message: 'db exploded' })).toBe('errors.unknown');
  });
});

describe('verification display (D-79)', () => {
  it('shows Suspended over any verification state and the badge only when verified + active', () => {
    expect(verificationDisplay('verified', 'suspended')).toBe('suspended');
    expect(verificationDisplay('pending', 'active')).toBe('pending');
    expect(showsVerifiedBadge('verified', 'active')).toBe(true);
    expect(showsVerifiedBadge('verified', 'suspended')).toBe(false);
    expect(showsVerifiedBadge('pending', 'active')).toBe(false);
    expect(canSubmitVerification('unverified')).toBe(true);
    expect(canSubmitVerification('info_requested')).toBe(true);
    expect(canSubmitVerification('under_review')).toBe(false);
    expect(canSubmitVerification('verified')).toBe(false);
  });
});

describe('employer navigation by permission (D-76)', () => {
  it('hides areas a role cannot use', () => {
    const hm = employerNavFor(['company.view', 'team.view', 'applications.view_assigned']);
    const hrefs = [...hm.main, ...hm.account].map((i) => i.href);
    expect(hrefs).toContain('/applicants');
    expect(hrefs).not.toContain('/billing');
    expect(hrefs).not.toContain('/jobs/new');
  });
});

describe('formatting', () => {
  it('formats percentages and India dates', () => {
    expect(fmtPercent(1, 3)).toBe('33.3%');
    expect(fmtPercent(1, 0)).toBe('—');
    expect(todayInIndia(new Date('2026-12-04T20:00:00Z'))).toBe('2026-12-05');
  });
});
