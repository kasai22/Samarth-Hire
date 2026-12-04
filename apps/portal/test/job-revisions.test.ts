import { describe, expect, it } from 'vitest';
import {
  jobEditClass,
  JOB_EDIT_MATERIAL,
  JOB_EDIT_MINOR_ELIGIBLE,
  JOB_EDIT_IMMEDIATE,
  roleHasPermission,
} from '@samarth/shared';
import en from '../../../packages/i18n/messages/en.json';
import { dbFieldErrors } from '@/lib/forms';
import { jobPayloadFromForm } from '@/lib/job-form';
import {
  displayChangeValue,
  isRevisionFilter,
  latestDecision,
  REVISION_STATUS_BADGE,
  revisionFieldLabel,
  reviewErrorKey,
  withProposal,
  type JobRevision,
  type JobRevisions,
} from '@/lib/job-revisions';
import { ADMIN_NAV, adminNavFor } from '@/lib/nav';

const rev = (over: Partial<JobRevision>): JobRevision => ({
  id: '00000000-0000-4000-8000-000000000001',
  job_id: '00000000-0000-4000-8000-000000000002',
  classification: 'material',
  status: 'pending',
  changes: {},
  fields: [],
  base_version: 1,
  applied_version: null,
  minor_confirmed: false,
  paused_listing: false,
  submitted_at: '2026-12-01T10:00:00Z',
  submitted_by_name: 'Asha',
  reviewed_at: null,
  review_reason: null,
  clarification_note: null,
  ...over,
});

const get = (key: string): unknown =>
  key.split('.').reduce<unknown>((o, p) => (o as Record<string, unknown>)?.[p], en);

describe('live job edits (D-98)', () => {
  it('classifies every form field the employer can change', () => {
    expect(jobEditClass('vacancies')).toBe('immediate');
    expect(jobEditClass('description')).toBe('minor_eligible');
    expect(jobEditClass('address_text')).toBe('material');
    expect(jobEditClass('contact_phone')).toBe('material');
    expect(jobEditClass('salary_min')).toBe('material');
    expect(jobEditClass('status')).toBeNull();
    const all = [...JOB_EDIT_IMMEDIATE, ...JOB_EDIT_MINOR_ELIGIBLE, ...JOB_EDIT_MATERIAL];
    expect(new Set(all).size).toBe(all.length);
  });

  it('labels every changeable field', () => {
    for (const f of [...JOB_EDIT_IMMEDIATE, ...JOB_EDIT_MINOR_ELIGIBLE, ...JOB_EDIT_MATERIAL]) {
      const label = revisionFieldLabel(f);
      expect(label, f).not.toBe('other');
    }
  });

  it('sends the minor-correction declaration with the form', () => {
    const form = new FormData();
    expect(jobPayloadFromForm(form).minor_correction).toBe(false);
    form.set('minorCorrection', 'on');
    expect(jobPayloadFromForm(form).minor_correction).toBe(true);
  });

  it('maps the database edit codes to messages', () => {
    expect(
      dbFieldErrors({ description: 'not_minor', application_deadline: 'featured_active' }),
    ).toEqual({
      description: 'validation.notMinorCorrection',
      applicationDeadline: 'validation.deadlineFeaturedActive',
    });
    expect(reviewErrorKey('conflict')).toBe('admin.jobEdits.errors.conflict');
    expect(reviewErrorKey('job_not_live')).toBe('admin.jobEdits.errors.jobNotLive');
    expect(reviewErrorKey('whatever')).toBe('errors.unknown');
    expect(reviewErrorKey(undefined)).toBe('errors.unknown');
  });

  it('shows changed values as text', () => {
    const resolve = (f: string, c: string) => `${f}:${c}`;
    const yesNo = (v: boolean) => (v ? 'Yes' : 'No');
    expect(displayChangeValue('description', null, resolve, yesNo)).toBe('—');
    expect(displayChangeValue('description', 'Pack boxes', resolve, yesNo)).toBe('Pack boxes');
    expect(displayChangeValue('salary_min', 15000, resolve, yesNo)).toBe('15,000');
    expect(displayChangeValue('salary_disclosed', true, resolve, yesNo)).toBe('Yes');
    expect(displayChangeValue('skill_codes', ['a', 'b'], resolve, yesNo)).toBe(
      'skill_codes:a, skill_codes:b',
    );
    expect(displayChangeValue('skill_codes', [], resolve, yesNo)).toBe('—');
    expect(displayChangeValue('locality_id', 'x', resolve, yesNo)).toBe('locality_id:x');
  });

  it('overlays the open proposal on the edit form, except fields locked since', () => {
    const job = { title: 'Packer', address_text: 'Old road', salary_min: 10000 };
    const open = rev({
      changes: {
        address_text: { old: 'Old road', new: 'New road' },
        salary_min: { old: 10000, new: 12000 },
      },
    });
    expect(withProposal(job, null)).toBe(job);
    expect(withProposal(job, open)).toEqual({
      title: 'Packer',
      address_text: 'New road',
      salary_min: 12000,
    });
    expect(withProposal(job, open, ['salary_min'])).toEqual({
      title: 'Packer',
      address_text: 'New road',
      salary_min: 10000,
    });
  });

  it('shows the last decision only when nothing is open', () => {
    const rejected = rev({ status: 'rejected', review_reason: 'Unclear pay' });
    const minor = rev({ classification: 'minor', status: 'applied' });
    const base: JobRevisions = { open: null, history: [rejected], can_withdraw: false };
    expect(latestDecision(base)).toBe(rejected);
    expect(latestDecision({ ...base, open: rev({}) })).toBeNull();
    expect(latestDecision({ ...base, history: [rev({ status: 'withdrawn' })] })).toBeNull();
    // Minor corrections are skipped when looking for the last reviewed change.
    expect(latestDecision({ ...base, history: [minor, rejected] })).toBe(rejected);
  });

  it('has a badge and both catalog messages for every revision status', () => {
    for (const s of Object.keys(REVISION_STATUS_BADGE)) {
      expect(typeof get(`employer.jobs.review.status.${s}`), s).toBe('string');
    }
    for (const k of [
      'job_edit_approved',
      'job_edit_rejected',
      'job_edit_clarification',
      'admin_job_edit_submitted',
    ]) {
      expect(typeof get(`notifications.${k}.title`), k).toBe('string');
    }
    expect(get('notifications.job_edit_rejected.body')).toContain('{reason}');
    expect(get('notifications.job_edit_clarification.body')).toContain('{note}');
  });

  it('puts the review queue in the console for moderators only', () => {
    const item = ADMIN_NAV.find((i) => i.href === '/job-edits');
    expect(item?.permission).toBe('jobs.moderate');
    expect(adminNavFor('operations').some((i) => i.href === '/job-edits')).toBe(true);
    expect(adminNavFor('analyst').some((i) => i.href === '/job-edits')).toBe(false);
    expect(roleHasPermission('support', 'jobs.moderate')).toBe(false);
    expect(isRevisionFilter('open')).toBe(true);
    expect(isRevisionFilter('all')).toBe(false);
  });
});
