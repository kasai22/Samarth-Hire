import { describe, expect, it } from 'vitest';
import { JOB_LOCKED_AFTER_APPLICATIONS } from '@samarth/shared';
import { dbFieldErrors } from '@/lib/forms';
import {
  JOB_FIELD_LABEL,
  jobFormDefaults,
  jobPayloadFromForm,
  lockedFormFields,
  parseJobListTab,
  parsePage,
  publishChecklist,
  toE164,
} from '@/lib/job-form';
import { employerNavFor } from '@/lib/nav';

const form = (entries: [string, string][]) => {
  const f = new FormData();
  for (const [k, v] of entries) f.append(k, v);
  return f;
};

describe('job form payload (E4)', () => {
  it('converts the form to the save_job payload in snake_case', () => {
    const p = jobPayloadFromForm(
      form([
        ['title', '  Store helper '],
        ['sectorId', 's1'],
        ['vacancies', '3'],
        ['salaryDisclosed', 'true'],
        ['salaryMin', '12,000'],
        ['salaryMax', '₹15000'],
        ['salaryPeriod', 'month'],
        ['shiftCodes', 'day'],
        ['shiftCodes', 'night'],
        ['contactPhone', '98765 43210'],
        ['noCandidateFeesConfirmed', 'on'],
      ]),
    );
    expect(p).toMatchObject({
      title: 'Store helper',
      sector_id: 's1',
      vacancies: 3,
      salary_disclosed: true,
      salary_not_disclosed_ack: false,
      salary_min: 12000,
      salary_max: 15000,
      salary_period: 'month',
      shift_codes: ['day', 'night'],
      contact_phone: '+919876543210',
      no_candidate_fees_confirmed: true,
    });
  });

  it('drops pay values when pay is hidden and passes bad numbers through for the database to reject', () => {
    const hidden = jobPayloadFromForm(
      form([
        ['salaryDisclosed', 'false'],
        ['salaryNotDisclosedAck', 'on'],
        ['salaryMin', '5000'],
        ['salaryPeriod', 'month'],
      ]),
    );
    expect(hidden).toMatchObject({ salary_disclosed: false, salary_not_disclosed_ack: true, salary_min: null, salary_period: '' });
    expect(jobPayloadFromForm(form([['vacancies', 'many']])).vacancies).toBe('many');
    expect(jobPayloadFromForm(form([])).vacancies).toBeNull();
  });

  it('normalises Indian mobile numbers only', () => {
    expect(toE164('9876543210')).toBe('+919876543210');
    expect(toE164('+91 98765-43210')).toBe('+919876543210');
    expect(toE164('919876543210')).toBe('+919876543210');
    expect(toE164('12345')).toBe('12345');
    expect(toE164('5876543210')).toBe('5876543210');
  });
});

describe('job form defaults and locks (E4)', () => {
  it('maps a saved job row to camelCase defaults with a 10-digit phone', () => {
    expect(
      jobFormDefaults({ title: 'Cook', salary_min: 9000, shift_codes: ['day'], contact_phone: '+919876543210' }),
    ).toEqual({ title: 'Cook', salaryMin: 9000, shiftCodes: ['day'], contactPhone: '9876543210' });
  });

  it('maps every database-locked column onto a locked form field (D-16)', () => {
    const db = [
      'title',
      'sector_id',
      'category_id',
      'salary_min',
      'salary_max',
      'salary_period',
      'salary_disclosed',
      'locality_id',
      'employment_type_code',
      'shift_codes',
    ];
    const fields = lockedFormFields(db);
    for (const f of JOB_LOCKED_AFTER_APPLICATIONS) expect(fields).toContain(f);
    expect(fields).toContain('salaryDisclosed');
  });
});

describe('job list and publish checklist (E4)', () => {
  it('accepts only known status tabs and sane page numbers', () => {
    expect(parseJobListTab('paused')).toBe('paused');
    expect(parseJobListTab('removed')).toBe('all');
    expect(parseJobListTab("'; drop table jobs")).toBe('all');
    expect(parseJobListTab(undefined)).toBe('all');
    expect(parsePage('3')).toBe(3);
    expect(parsePage('0')).toBe(1);
    expect(parsePage('-2')).toBe(1);
    expect(parsePage('1.5')).toBe(1);
    expect(parsePage('abc')).toBe(1);
  });

  it('turns publish errors into labelled checklist rows', () => {
    expect(publishChecklist({ title: 'required', salary_min: 'salary_required', mystery: 'invalid' })).toEqual([
      { field: 'title', label: 'title', message: 'validation.required' },
      { field: 'salary_min', label: 'salaryMin', message: 'validation.salaryRequired' },
      { field: 'mystery', label: 'other', message: 'validation.invalidOption' },
    ]);
    expect(Object.keys(JOB_FIELD_LABEL)).toContain('no_candidate_fees_confirmed');
  });

  it('maps the new database error codes to messages', () => {
    expect(
      dbFieldErrors({ vacancies: 'range', category_id: 'category_sector', title: 'locked', application_deadline: 'extend_only' }),
    ).toEqual({
      vacancies: 'validation.outOfRange',
      categoryId: 'validation.categorySector',
      title: 'validation.lockedAfterApplications',
      applicationDeadline: 'validation.deadlineExtendOnly',
    });
  });

  it('links Post a job to the job form only for roles that can create jobs', () => {
    const hrefs = (p: Parameters<typeof employerNavFor>[0]) => employerNavFor(p).main.map((i) => i.href);
    expect(hrefs(['jobs.create'])).toContain('/jobs/new');
    expect(hrefs([])).not.toContain('/jobs/new');
    expect(hrefs([])).toContain('/jobs');
  });
});
