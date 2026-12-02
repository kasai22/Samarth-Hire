import { z } from 'zod';
import { SALARY_PERIODS } from '../enums';
import { code, email, indianMobile, isoDate, msg, nonBlankText, password, pincode, todayIst, uuid } from './common';

export const employerRegistrationSchema = z.object({
  email,
  password,
  acceptTerms: z.literal(true, { error: msg.required }),
});

/** Company profile (PRD EMPLOYER-004). Location must be an active launch-city locality (enforced in SQL too). */
export const companyProfileSchema = z.object({
  name: nonBlankText(120, 2),
  sectorId: uuid,
  contactPerson: nonBlankText(80),
  contactEmail: email,
  contactPhone: indianMobile,
  addressLine: nonBlankText(200),
  localityId: uuid,
  pincode,
  website: z.url({ error: msg.invalidOption }).max(200).nullable().optional(),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, { error: msg.invalidOption })
    .nullable()
    .optional(),
});

/**
 * Basic automated content checks (PID BR-06): block listings that ask candidates for money.
 * Not exhaustive — reports and admin moderation remain the primary control.
 */
const PROHIBITED_PATTERNS: readonly RegExp[] = [
  /\b(registration|joining|security|training|processing|interview)\s+(fee|fees|charge|charges|deposit)\b/i,
  /\bpay\s+(us|rs\.?|₹|inr)\s*\d/i,
  /\bdeposit\s+(of\s+)?(rs\.?|₹|inr)/i,
];
export function findProhibitedContent(text: string): boolean {
  return PROHIBITED_PATTERNS.some((p) => p.test(text));
}

const jobFields = {
  title: nonBlankText(80, 3),
  sectorId: uuid,
  categoryId: uuid,
  description: nonBlankText(4000, 30),
  vacancies: z.number({ error: msg.positiveInteger }).int({ error: msg.positiveInteger }).min(1, { error: msg.positiveInteger }).max(500),
  employmentTypeCode: code,
  salaryDisclosed: z.boolean(),
  salaryNotDisclosedAck: z.boolean(),
  salaryMin: z.number().int().min(0).max(10_00_000).nullable(),
  salaryMax: z.number().int().min(0).max(10_00_000).nullable(),
  salaryPeriod: z.enum(SALARY_PERIODS).nullable(),
  localityId: uuid,
  addressText: nonBlankText(200).nullable().optional(),
  educationMinCode: code,
  experienceCode: code,
  shiftCodes: z.array(code).min(1, { error: msg.atLeastOne }).max(4),
  shiftTiming: nonBlankText(80).nullable().optional(),
  workingHours: nonBlankText(80).nullable().optional(),
  benefitCodes: z.array(code).max(10).default([]),
  benefitsOther: nonBlankText(200).nullable().optional(),
  skillCodes: z.array(code).max(20).default([]),
  applicationDeadline: isoDate,
  noCandidateFeesConfirmed: z.literal(true, { error: msg.required }),
};

/** Drafts may be incomplete (EMPLOYER-006) but each present field must be well-formed. */
export const jobDraftSchema = z.object(jobFields).partial();

/** Full validation before checkout (EMPLOYER-008). SQL `app.job_is_publishable()` re-checks server-side. */
export const jobPublishableSchema = z
  .object(jobFields)
  .superRefine((v, ctx) => {
    if (v.salaryDisclosed) {
      if (v.salaryMin == null && v.salaryMax == null) {
        ctx.addIssue({ code: 'custom', message: msg.salaryRequired, path: ['salaryMin'] });
      }
      if (v.salaryPeriod == null) ctx.addIssue({ code: 'custom', message: msg.required, path: ['salaryPeriod'] });
      if (v.salaryMin != null && v.salaryMax != null && v.salaryMin > v.salaryMax) {
        ctx.addIssue({ code: 'custom', message: msg.salaryRange, path: ['salaryMax'] });
      }
    } else if (!v.salaryNotDisclosedAck) {
      // D-21: "Not disclosed" requires explicit acknowledgement.
      ctx.addIssue({ code: 'custom', message: msg.salaryRequired, path: ['salaryNotDisclosedAck'] });
    }
    if (v.applicationDeadline < todayIst()) {
      ctx.addIssue({ code: 'custom', message: msg.deadlinePast, path: ['applicationDeadline'] });
    }
    for (const field of ['title', 'description', 'benefitsOther'] as const) {
      const value = v[field];
      if (typeof value === 'string' && findProhibitedContent(value)) {
        ctx.addIssue({ code: 'custom', message: msg.prohibitedContent, path: [field] });
      }
    }
  });
export type JobPublishable = z.output<typeof jobPublishableSchema>;
