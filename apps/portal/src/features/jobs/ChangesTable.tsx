import { getTranslator } from '@/i18n/server';
import { displayChangeValue, revisionFieldLabel, type JobRevision } from '@/lib/job-revisions';
import type { JobFormOptions } from '@/features/jobs/JobForm';
import { labelOf } from '@/server/reference';

type Translator = Awaited<ReturnType<typeof getTranslator>>;

/** Option list for each coded field, to show labels instead of ids and codes. */
export function changeResolver(o: JobFormOptions): (field: string, code: string) => string {
  const lists: Record<string, readonly { value: string; label: string }[]> = {
    sector_id: o.sectors,
    category_id: o.categories,
    locality_id: o.localities,
    employment_type_code: o.employmentTypes,
    education_min_code: o.education,
    experience_code: o.experience,
    shift_codes: o.shifts,
    benefit_codes: o.benefits,
    skill_codes: o.skills,
    salary_period: o.salaryPeriods,
  };
  return (field, code) => labelOf(lists[field] ?? [], code);
}

export function fieldName(t: Translator, field: string): string {
  const label = revisionFieldLabel(field);
  return label === 'other' ? t('employer.jobs.otherField') : t(`employer.jobs.form.${label}`);
}

/** Live value next to the proposed one, for every changed field. */
export async function ChangesTable({
  revision,
  resolve,
  liveLabel,
  newLabel,
}: {
  revision: JobRevision;
  resolve: (field: string, code: string) => string;
  liveLabel?: string;
  newLabel?: string;
}) {
  const t = await getTranslator();
  const yesNo = (v: boolean) => (v ? t('employer.jobs.review.yes') : t('employer.jobs.review.no'));
  return (
    <div className="sm-tablewrap">
      <table className="sm-table">
        <thead>
          <tr>
            <th scope="col">{t('employer.jobs.review.col.field')}</th>
            <th scope="col">{liveLabel ?? t('employer.jobs.review.col.live')}</th>
            <th scope="col">{newLabel ?? t('employer.jobs.review.col.proposed')}</th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(revision.changes).map(([field, c]) => (
            <tr key={field}>
              <th scope="row">{fieldName(t, field)}</th>
              <td className="portal-prewrap">{displayChangeValue(field, c.old, resolve, yesNo)}</td>
              <td className="portal-prewrap">{displayChangeValue(field, c.new, resolve, yesNo)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
