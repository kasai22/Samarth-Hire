import { z } from 'zod';
import { SALARY_PERIODS } from '../enums';
import { code, isoDate, msg, nonBlankText, uuid } from './common';

/**
 * Candidate profile (PRD §7.1, D-27). Required to apply: full name, verified mobile (from auth,
 * not editable here), locality, education, ≥1 preferred category, experience, availability.
 * Not collected in MVP: gender, date of birth, photo (D-08, D-10).
 */
const salaryExpectation = z
  .object({
    expectedSalaryMin: z.number().int().min(0).max(10_00_000).nullable(),
    expectedSalaryMax: z.number().int().min(0).max(10_00_000).nullable(),
    salaryPeriod: z.enum(SALARY_PERIODS).nullable(),
    salaryUndisclosed: z.boolean(),
  })
  .refine(
    (v) =>
      v.expectedSalaryMin == null ||
      v.expectedSalaryMax == null ||
      v.expectedSalaryMin <= v.expectedSalaryMax,
    { error: msg.salaryRange, path: ['expectedSalaryMax'] },
  );

export const candidateProfileSchema = z
  .object({
    fullName: nonBlankText(80),
    localityId: uuid,
    educationCode: code,
    experienceCode: code,
    experienceYears: z.number().min(0).max(60).nullable().optional(),
    availabilityCode: code,
    availableFrom: isoDate.nullable().optional(),
    preferredCategoryIds: z.array(uuid).min(1, { error: msg.atLeastOne }).max(5),
    skillCodes: z.array(code).max(30).default([]),
    skillsOther: z.array(nonBlankText(40)).max(10).default([]),
    shiftCodes: z.array(code).max(5).default([]),
  })
  .and(salaryExpectation)
  .refine((v) => v.availabilityCode !== 'other_date' || !!v.availableFrom, {
    error: msg.required,
    path: ['availableFrom'],
  });
export type CandidateProfileInput = z.input<typeof candidateProfileSchema>;
export type CandidateProfile = z.output<typeof candidateProfileSchema>;

/** Fields required before applying (drives completion indicator and apply gate). */
export const CANDIDATE_REQUIRED_FIELDS = [
  'fullName',
  'mobile',
  'localityId',
  'educationCode',
  'preferredCategoryIds',
  'experienceCode',
  'availabilityCode',
] as const;
export const CANDIDATE_OPTIONAL_FIELDS = [
  'skillCodes',
  'expectedSalary',
  'shiftCodes',
  'cv',
] as const;

export interface CandidateProfileSnapshot {
  fullName?: string | null;
  mobile?: string | null;
  localityId?: string | null;
  educationCode?: string | null;
  preferredCategoryIds?: readonly string[] | null;
  experienceCode?: string | null;
  availabilityCode?: string | null;
  skillCodes?: readonly string[] | null;
  expectedSalaryMin?: number | null;
  expectedSalaryMax?: number | null;
  salaryUndisclosed?: boolean | null;
  shiftCodes?: readonly string[] | null;
  hasCv?: boolean;
}

function present(v: unknown): boolean {
  if (v == null) return false;
  if (typeof v === 'string') return v.trim().length > 0;
  if (Array.isArray(v)) return v.length > 0;
  return true;
}

/**
 * Profile strength (EMP-008). Required fields weigh 80%, optional 20%.
 * `missingRequired` is ordered so the UI can name the next best action.
 */
export function profileCompletion(p: CandidateProfileSnapshot): {
  percent: number;
  missingRequired: Array<(typeof CANDIDATE_REQUIRED_FIELDS)[number]>;
  canApply: boolean;
} {
  const req: Record<(typeof CANDIDATE_REQUIRED_FIELDS)[number], unknown> = {
    fullName: p.fullName,
    mobile: p.mobile,
    localityId: p.localityId,
    educationCode: p.educationCode,
    preferredCategoryIds: p.preferredCategoryIds,
    experienceCode: p.experienceCode,
    availabilityCode: p.availabilityCode,
  };
  const missingRequired = CANDIDATE_REQUIRED_FIELDS.filter((f) => !present(req[f]));
  const optional = [
    present(p.skillCodes),
    p.salaryUndisclosed === true || present(p.expectedSalaryMin) || present(p.expectedSalaryMax),
    present(p.shiftCodes),
    p.hasCv === true,
  ];
  const reqScore =
    (CANDIDATE_REQUIRED_FIELDS.length - missingRequired.length) / CANDIDATE_REQUIRED_FIELDS.length;
  const optScore = optional.filter(Boolean).length / optional.length;
  return {
    percent: Math.round(reqScore * 80 + optScore * 20),
    missingRequired,
    canApply: missingRequired.length === 0,
  };
}

/** CV rules (PRD §7.1, PID §16: PDF/DOC/DOCX, max 5 MB — server value in app_settings). */
export const CV_ALLOWED_MIME_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
] as const;
export const CV_ALLOWED_EXTENSIONS = ['pdf', 'doc', 'docx'] as const;
export const CV_DEFAULT_MAX_BYTES = 5 * 1024 * 1024;

export function validateCvFile(
  file: { name: string; mimeType: string | null; sizeBytes: number },
  maxBytes: number = CV_DEFAULT_MAX_BYTES,
):
  | { ok: true; extension: string }
  | { ok: false; error: typeof msg.fileType | typeof msg.fileSize } {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const typeOk =
    (CV_ALLOWED_EXTENSIONS as readonly string[]).includes(ext) &&
    (file.mimeType == null || (CV_ALLOWED_MIME_TYPES as readonly string[]).includes(file.mimeType));
  if (!typeOk) return { ok: false, error: msg.fileType };
  if (file.sizeBytes <= 0 || file.sizeBytes > maxBytes) return { ok: false, error: msg.fileSize };
  return { ok: true, extension: ext };
}
