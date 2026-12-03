import { furthest, nextStep, PROFILE_STEPS, resumeHref, stepNumber } from './steps';

describe('onboarding steps', () => {
  it('walks the eight profile steps in order, then Review', () => {
    expect(PROFILE_STEPS).toHaveLength(8);
    expect(nextStep('personal')).toBe('location');
    expect(nextStep('cv')).toBe('referral');
    expect(nextStep('referral')).toBe('review');
    expect(stepNumber('education')).toEqual({ current: 3, total: 8 });
  });

  it('never moves saved progress backwards', () => {
    expect(furthest('salary', 'location')).toBe('salary');
    expect(furthest('personal', 'location')).toBe('location');
    expect(furthest('done', 'review')).toBe('done');
  });

  it('resumes at the saved step, or Review once everything was entered', () => {
    expect(resumeHref('experience')).toBe('/onboarding/experience');
    expect(resumeHref('done')).toBe('/onboarding/review');
  });
});
