import type { Profile } from '@/lib/api';
import { COMPLETE } from '@/__tests__/fake-api';
import { profileStrength } from './strength';

const base = {
  ...COMPLETE,
  cv: null,
  skill_codes: [],
  shift_codes: [],
  expected_salary_min: null,
  education_stream_code: null,
  institution_name: null,
  preferred_role: null,
  employment_type_codes: [],
} as unknown as Profile;

describe('profileStrength', () => {
  it('starts at 60% for a just-completed profile and suggests the CV first', () => {
    expect(profileStrength(base)).toEqual({ value: 0.6, next: { key: 'cv', target: 'cv' } });
  });

  it('adds each optional detail and moves to the next suggestion', () => {
    const withCv = { ...base, cv: { id: 'f', original_name: 'cv.pdf' } } as unknown as Profile;
    expect(profileStrength(withCv)).toEqual({
      value: 0.75,
      next: { key: 'skills', target: 'experience' },
    });
    const withShifts = { ...withCv, skill_codes: ['packing'], shift_codes: ['day'] };
    expect(profileStrength(withShifts).next).toEqual({ key: 'salary', target: 'salary' });
  });

  it('reaches 100% with nothing left to suggest', () => {
    const full = {
      ...base,
      cv: { id: 'f' },
      skill_codes: ['packing'],
      shift_codes: ['day'],
      expected_salary_min: 12000,
      institution_name: 'ZP High School',
      preferred_role: 'Helper',
    } as unknown as Profile;
    expect(profileStrength(full)).toEqual({ value: 1, next: null });
  });
});
