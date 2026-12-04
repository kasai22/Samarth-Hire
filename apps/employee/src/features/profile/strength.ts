// "Profile strength" on My Profile (DS ProgressBar + next best action, E-13). Required fields are
// guaranteed by the completion gate (D-65), so they count as the base; the rest rewards optional
// details that help employers, most useful first. Rule-based and explainable — no hidden scoring.
import { router } from 'expo-router';

import type { Profile } from '@/lib/api';
import type { EditableSection } from '@/features/onboarding/ProfileSections';

export type StrengthTip = {
  key: 'cv' | 'skills' | 'salary' | 'shifts' | 'education' | 'preferences';
  /** Where the user adds it: the CV manager or a section editor. */
  target: 'cv' | EditableSection;
};

const BASE = 60;

const OPTIONAL: readonly (StrengthTip & { weight: number; done: (p: Profile) => boolean })[] = [
  { key: 'cv', target: 'cv', weight: 15, done: (p) => !!p.cv },
  { key: 'skills', target: 'experience', weight: 5, done: (p) => p.skill_codes.length > 0 },
  { key: 'salary', target: 'salary', weight: 5, done: (p) => p.expected_salary_min != null },
  { key: 'shifts', target: 'salary', weight: 5, done: (p) => p.shift_codes.length > 0 },
  {
    key: 'education',
    target: 'education',
    weight: 5,
    done: (p) => !!(p.education_stream_code || p.institution_name),
  },
  {
    key: 'preferences',
    target: 'preferences',
    weight: 5,
    done: (p) => !!p.preferred_role || p.employment_type_codes.length > 0,
  },
];

export function profileStrength(p: Profile): { value: number; next: StrengthTip | null } {
  let score = BASE;
  let next: StrengthTip | null = null;
  for (const item of OPTIONAL) {
    if (item.done(p)) score += item.weight;
    else next ??= { key: item.key, target: item.target };
  }
  return { value: score / 100, next };
}

/** Opens where a tip's detail is added: the CV manager or a section editor. */
export const openSection = (target: StrengthTip['target']) =>
  router.push(
    target === 'cv' ? '/cv' : { pathname: '/edit/[section]', params: { section: target } },
  );
