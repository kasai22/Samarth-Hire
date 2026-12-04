import 'server-only';
import { getTranslator } from '@/i18n/server';
import type { JobFormOptions } from '@/features/jobs/JobForm';
import { getCategories, getLaunchLocalities, getSectors, getTaxonomy } from './reference';

/** Every option list the job form needs, labelled in the user's language. */
export async function getJobFormOptions(): Promise<JobFormOptions> {
  const t = await getTranslator();
  const [sectors, categories, localities, employmentTypes, education, experience, shifts, benefits, skills] =
    await Promise.all([
      getSectors(),
      getCategories(),
      getLaunchLocalities(),
      getTaxonomy('employment_type'),
      getTaxonomy('education'),
      getTaxonomy('experience_band'),
      getTaxonomy('shift'),
      getTaxonomy('benefit'),
      getTaxonomy('skill'),
    ]);
  return {
    sectors,
    categories,
    localities,
    employmentTypes,
    education,
    experience,
    shifts,
    benefits,
    skills,
    salaryPeriods: (['month', 'week', 'day'] as const).map((p) => ({
      value: p,
      label: t(`employer.jobs.salaryPeriod.${p}`),
    })),
  };
}
