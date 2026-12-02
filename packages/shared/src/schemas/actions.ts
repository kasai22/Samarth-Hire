import { z } from 'zod';
import { APPLICATION_STATUSES, REPORT_TARGETS } from '../enums';
import { code, msg, nonBlankText, uuid } from './common';

export const reportSchema = z.object({
  targetType: z.enum(REPORT_TARGETS),
  targetId: uuid,
  applicationId: uuid.nullable().optional(),
  reasonCode: code,
  description: nonBlankText(1000).nullable().optional(),
});

export const applicationStatusChangeSchema = z
  .object({
    applicationId: uuid,
    toStatus: z.enum(APPLICATION_STATUSES),
    isCorrection: z.boolean().default(false),
    note: nonBlankText(500).nullable().optional(),
    interviewAt: z.iso.datetime({ offset: true }).nullable().optional(),
    interviewLocation: nonBlankText(200).nullable().optional(),
    interviewNote: nonBlankText(500).nullable().optional(),
  })
  .refine((v) => !v.isCorrection || !!v.note, { error: msg.noteRequired, path: ['note'] });

/** Checkout request from the employer portal; prices are computed server-side. */
export const checkoutRequestSchema = z.object({
  jobId: uuid,
  packageCodes: z.array(code).min(1).max(3),
  useCredit: z.boolean().default(false),
  idempotencyKey: z.uuid(),
});

export const adminReasonSchema = z.object({
  reasonCode: code,
  note: nonBlankText(1000).nullable().optional(),
});
