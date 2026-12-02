import { describe, expect, it } from 'vitest';
import { APPLICATION_STATUSES, JOB_STATUSES, msg } from '@samarth/shared';
import { englishMessages, getMessages } from '../src';

describe('i18n', () => {
  it('falls back to English for pending Telugu strings and reports the key', () => {
    const missing: string[] = [];
    const te = getMessages('te', (k) => missing.push(k));
    expect(te.common.languageName.te).toBe('తెలుగు');
    expect(te.validation.required).toBe(englishMessages.validation.required);
    expect(missing).toContain('validation.required');
    expect(missing).not.toContain('common.languageName.te');
  });

  it('has a message for every shared validation key', () => {
    for (const key of Object.values(msg)) {
      const [ns, name] = key.split('.') as ['validation', keyof typeof englishMessages.validation];
      expect(ns).toBe('validation');
      expect(englishMessages.validation[name], key).toBeTruthy();
    }
  });

  it('labels every application and job status', () => {
    for (const s of APPLICATION_STATUSES)
      expect(englishMessages.status.application[s]).toBeTruthy();
    for (const s of JOB_STATUSES) expect(englishMessages.status.job[s]).toBeTruthy();
    expect(englishMessages.status.application.rejectedCandidate).toBe('Not selected');
  });
});
