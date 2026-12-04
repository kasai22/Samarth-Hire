import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applicantsHref,
  applicantsRpcFilters,
  atsErrorKey,
  cvNotice,
  hasActiveFilters,
  indiaLocalToIso,
  interviewPayloadFromForm,
  isCorrectionMove,
  isoToIndiaLocal,
  parseApplicantFilters,
  statusChoices,
} from '@/lib/applicants';
import { EMPLOYER_SECTIONS, employerNavFor } from '@/lib/nav';

// E6 applicant tracking (brief §9): portal helpers, the CV download route and the server actions.
// The database enforces scope, permissions and transitions (packages/db-tests applicant-tracking).

const rpc = vi.fn();
const createSignedUrl = vi.fn();
const revalidatePath = vi.fn();
vi.mock('@/server/supabase', () => ({
  userClient: async () => ({ rpc }),
  serviceClient: () => ({ storage: { from: () => ({ createSignedUrl }) } }),
}));
vi.mock('@/server/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/server/employer', () => ({ getEmployerContext: async () => ({ userId: 'u1' }) }));
vi.mock('next/cache', () => ({ revalidatePath: (p: string) => revalidatePath(p) }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`unexpected redirect(${to})`);
  },
}));

const APP = '00000000-0000-4000-8000-0000000000a1';
const IV = '00000000-0000-4000-8000-0000000000b1';
const JOB = '00000000-0000-4000-8000-0000000000c1';

beforeEach(() => {
  rpc.mockReset();
  createSignedUrl.mockReset();
  revalidatePath.mockReset();
});

describe('applicant filters', () => {
  it('keeps valid filters and drops malformed ones', () => {
    const f = parseApplicantFilters({
      job: JOB,
      status: 'shortlisted',
      education: 'class_10',
      experience: 'fresher',
      skill: 'driving',
      q: '  Ravi  ',
      from: '2026-12-01',
      to: '2026-12-31',
      page: '2',
    });
    expect(f).toEqual({
      job: JOB,
      status: 'shortlisted',
      education: 'class_10',
      experience: 'fresher',
      skill: 'driving',
      q: 'Ravi',
      from: '2026-12-01',
      to: '2026-12-31',
      page: 2,
    });
    const bad = parseApplicantFilters({
      job: 'x',
      status: 'hired',
      education: 'DROP TABLE',
      skill: "a'b",
      from: '2026-02-30',
      to: '31/12/2026',
      page: '-3',
    });
    expect(bad).toEqual({ page: 1, job: undefined, status: undefined, education: undefined, experience: undefined, skill: undefined, q: undefined, from: undefined, to: undefined });
    expect(hasActiveFilters(bad)).toBe(false);
    expect(hasActiveFilters(f)).toBe(true);
  });

  it('builds the RPC payload and URLs', () => {
    const f = parseApplicantFilters({ status: 'applied', page: '3', skill: 'driving' });
    expect(applicantsRpcFilters(f)).toMatchObject({ status: ['applied'], skill: 'driving', limit: 25, offset: 50, job_id: null });
    expect(applicantsHref(f)).toBe('/applicants?status=applied&skill=driving&page=3');
    expect(applicantsHref({ page: 1 })).toBe('/applicants');
  });
});

describe('status menu (shared state machine)', () => {
  it('offers standard moves, never Interview scheduled (set by scheduling)', () => {
    expect(statusChoices('applied', false)).toEqual({
      standard: ['shortlisted', 'contacted', 'selected', 'rejected'],
      corrections: [],
    });
    expect(statusChoices('interview_scheduled', true).standard).toEqual(['selected', 'rejected']);
  });

  it('offers corrections only to roles with applications.correct', () => {
    expect(statusChoices('rejected', false)).toEqual({ standard: [], corrections: [] });
    expect(statusChoices('rejected', true)).toEqual({
      standard: [],
      corrections: ['applied', 'shortlisted', 'contacted', 'selected'],
    });
    expect(statusChoices('contacted', true).corrections).toEqual(['applied', 'shortlisted']);
    expect(isCorrectionMove('contacted', 'shortlisted')).toBe(true);
    expect(isCorrectionMove('contacted', 'selected')).toBe(false);
  });
});

describe('interview times are India time', () => {
  it('converts datetime-local values to and from IST instants', () => {
    expect(indiaLocalToIso('2026-12-08T10:30')).toBe('2026-12-08T05:00:00.000Z');
    expect(indiaLocalToIso('2026-12-08T03:00')).toBe('2026-12-07T21:30:00.000Z');
    for (const bad of ['2026-02-30T10:00', '2026-12-08 10:30', '2026-12-08T24:00', 'tomorrow']) {
      expect(indiaLocalToIso(bad), bad).toBeNull();
    }
    expect(isoToIndiaLocal('2026-12-08T05:00:00.000Z')).toBe('2026-12-08T10:30');
    expect(isoToIndiaLocal(null)).toBe('');
  });

  it('builds the interview payload; malformed times reach the database for a field error', () => {
    const f = new FormData();
    f.set('kind', 'video');
    f.set('startsAt', '2026-12-08T10:30');
    f.set('durationMinutes', '45');
    f.set('location', ' https://meet.example.test/abc ');
    f.set('notes', '');
    expect(interviewPayloadFromForm(f)).toEqual({
      kind: 'video',
      starts_at: '2026-12-08T05:00:00.000Z',
      duration_minutes: '45',
      location: 'https://meet.example.test/abc',
      instructions: null,
      notes: null,
    });
    f.set('startsAt', 'soon');
    expect(interviewPayloadFromForm(f).starts_at).toBe('soon');
  });
});

describe('messages', () => {
  it('maps every RPC error to an i18n key and ignores unknown CV notices', () => {
    expect(atsErrorKey('correction_window')).toBe('employer.applicants.errors.correctionWindow');
    expect(atsErrorKey('forbidden')).toBe('employer.errors.forbidden');
    expect(atsErrorKey('weird')).toBe('errors.unknown');
    expect(cvNotice('rate_limited')).toBe('rate_limited');
    expect(cvNotice('<script>')).toBeNull();
  });
});

describe('navigation (D-76 roles)', () => {
  it('Applicants and Interviews are real pages, shown to roles that see applicants', () => {
    expect(EMPLOYER_SECTIONS as readonly string[]).not.toContain('applicants');
    const hrefs = (p: Parameters<typeof employerNavFor>[0]) => employerNavFor(p).main.map((i) => i.href);
    expect(hrefs(['applications.view_assigned'])).toEqual(expect.arrayContaining(['/applicants', '/interviews']));
    expect(hrefs(['billing.view'])).not.toContain('/applicants');
    expect(hrefs(['billing.view'])).not.toContain('/interviews');
  });
});

describe('CV download route (POST, same origin, signed 60 s link)', () => {
  const post = (fields: Record<string, string>, origin: string | null = 'http://localhost:3000') => {
    const body = new FormData();
    for (const [k, v] of Object.entries(fields)) body.set(k, v);
    const headers = new Headers({ host: 'localhost:3000' });
    if (origin) headers.set('origin', origin);
    return new Request('http://localhost:3000/api/v1/files/cv', { method: 'POST', body, headers });
  };

  it('refuses cross-site or origin-less posts before touching the database', async () => {
    const { downloadCv } = await import('@/server/cv-download');
    expect((await downloadCv(post({ applicationId: APP }, 'https://evil.example'))).status).toBe(403);
    expect((await downloadCv(post({ applicationId: APP }, null))).status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('authorises through the RPC, then redirects to a 60-second signed download link', async () => {
    const { downloadCv } = await import('@/server/cv-download');
    rpc.mockResolvedValue({ data: { ok: true, path: 'cand/cv.pdf', name: 'My CV.pdf' }, error: null });
    createSignedUrl.mockResolvedValue({ data: { signedUrl: 'https://storage.example.test/signed?token=t' }, error: null });
    const res = await downloadCv(post({ applicationId: APP }));
    expect(rpc).toHaveBeenCalledWith('employer_cv_access', { p_application: APP });
    expect(createSignedUrl).toHaveBeenCalledWith('cand/cv.pdf', 60, { download: 'My CV.pdf' });
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('https://storage.example.test/signed?token=t');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  });

  it('never signs a link when the database refuses, and explains why on the same host', async () => {
    const { downloadCv } = await import('@/server/cv-download');
    for (const code of ['not_found', 'no_cv', 'cv_unavailable', 'rate_limited']) {
      rpc.mockResolvedValueOnce({ data: { ok: false, error: code }, error: null });
      const res = await downloadCv(post({ applicationId: APP }));
      expect(res.headers.get('location')).toBe(`/applicants/${APP}?cv=${code}`);
    }
    rpc.mockResolvedValueOnce({ data: null, error: { code: '42501' } });
    expect((await downloadCv(post({ applicationId: APP }))).headers.get('location')).toBe('/login');
    expect((await downloadCv(post({ applicationId: 'nope' }))).headers.get('location')).toBe('/applicants');
    expect(createSignedUrl).not.toHaveBeenCalled();
  });

  it('reports an unavailable CV when signing fails', async () => {
    const { downloadCv } = await import('@/server/cv-download');
    rpc.mockResolvedValue({ data: { ok: true, path: 'cand/cv.pdf', name: 'My CV.pdf' }, error: null });
    createSignedUrl.mockResolvedValue({ data: null, error: { name: 'StorageError' } });
    expect((await downloadCv(post({ applicationId: APP }))).headers.get('location')).toBe(`/applicants/${APP}?cv=cv_unavailable`);
  });
});

describe('server actions', () => {
  const form = (fields: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.set(k, v);
    return f;
  };

  it('status change: success refreshes the pages; a correction without a note is a field error', async () => {
    const { changeApplicationStatus } = await import('@/features/applicants/actions');
    rpc.mockResolvedValueOnce({ data: { ok: true, status: 'shortlisted', correction: false }, error: null });
    expect(await changeApplicationStatus({ status: 'idle' }, form({ applicationId: APP, status: 'shortlisted' }))).toEqual({
      status: 'success',
      message: 'employer.applicants.statusChanged',
    });
    expect(rpc).toHaveBeenCalledWith('employer_set_application_status', {
      p_application: APP,
      p_status: 'shortlisted',
      p_note: null,
    });
    expect(revalidatePath).toHaveBeenCalledWith(`/applicants/${APP}`);
    rpc.mockResolvedValueOnce({ data: { ok: false, error: 'note_required' }, error: null });
    expect(await changeApplicationStatus({ status: 'idle' }, form({ applicationId: APP, status: 'applied' }))).toMatchObject({
      status: 'error',
      fields: { note: 'employer.applicants.errors.noteRequired' },
    });
    rpc.mockResolvedValueOnce({ data: { ok: false, error: 'correction_window' }, error: null });
    expect(
      await changeApplicationStatus({ status: 'idle' }, form({ applicationId: APP, status: 'applied', note: 'Mistake here' })),
    ).toMatchObject({ status: 'error', error: 'employer.applicants.errors.correctionWindow' });
  });

  it('interviews: database field errors land on the form fields; reschedule uses the interview id', async () => {
    const { saveInterview, cancelInterview } = await import('@/features/applicants/actions');
    rpc.mockResolvedValueOnce({
      data: { ok: false, error: 'validation', fields: { starts_at: 'past', duration_minutes: 'range', location: 'required' } },
      error: null,
    });
    expect(await saveInterview({ status: 'idle' }, form({ applicationId: APP, kind: 'in_person', startsAt: '2020-01-01T10:00' }))).toMatchObject({
      status: 'error',
      fields: {
        startsAt: 'employer.interviews.errors.past',
        durationMinutes: 'employer.interviews.errors.duration',
        location: 'employer.interviews.errors.locationRequired',
      },
    });
    expect(rpc.mock.calls[0]![0]).toBe('schedule_interview');
    rpc.mockResolvedValueOnce({ data: { ok: true, interview_id: IV }, error: null });
    expect(
      await saveInterview({ status: 'idle' }, form({ applicationId: APP, interviewId: IV, kind: 'phone', startsAt: '2030-01-01T10:00' })),
    ).toEqual({ status: 'success', message: 'employer.interviews.rescheduled' });
    expect(rpc.mock.calls[1]![0]).toBe('reschedule_interview');
    expect(await cancelInterview({ status: 'idle' }, form({ applicationId: APP, interviewId: IV, reason: 'x' }))).toMatchObject({
      fields: { reason: 'employer.interviews.errors.reasonRequired' },
    });
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('notes: empty notes are refused before the database; forbidden is reported', async () => {
    const { addApplicationNote } = await import('@/features/applicants/actions');
    expect(await addApplicationNote({ status: 'idle' }, form({ applicationId: APP, body: '  ' }))).toMatchObject({
      fields: { body: 'validation.required' },
    });
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValueOnce({ data: null, error: { code: '42501' } });
    expect(await addApplicationNote({ status: 'idle' }, form({ applicationId: APP, body: 'Good call' }))).toMatchObject({
      error: 'employer.errors.forbidden',
    });
  });
});
