import { describe, expect, it } from 'vitest';
import { APPLICATION_STATUSES, JOB_STATUSES, msg } from '@samarth/shared';
import { englishMessages, getMessages, withEnglishFallback } from '../src';

describe('i18n', () => {
  it('falls back to English for pending strings and reports the key', () => {
    const missing: string[] = [];
    const partial = { common: { languageName: { te: 'తెలుగు' } }, validation: { required: null } };
    const msgs = withEnglishFallback(partial, (k) => missing.push(k));
    expect(msgs.common.languageName.te).toBe('తెలుగు');
    expect(msgs.validation.required).toBe(englishMessages.validation.required);
    expect(missing).toContain('validation.required');
    expect(missing).not.toContain('common.languageName.te');
  });

  it('has a Telugu string for every user-facing key (machine-translated pending review, D-70)', () => {
    const missing: string[] = [];
    getMessages('te', (k) => missing.push(k));
    // The admin console is staff-only and English-only (D-111); every other key needs Telugu.
    expect(missing.filter((k) => !k.startsWith('admin.'))).toEqual([]);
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
