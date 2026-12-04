import Link from 'next/link';
import { getTranslator } from '@/i18n/server';
import { fmtDateTime } from '@/lib/format';
import type { InterviewListItem } from '@/server/applicants';

/** Interviews with the candidate, job, time and place (server component). */
export async function InterviewTable({ items, showStatus }: { items: InterviewListItem[]; showStatus?: boolean }) {
  const t = await getTranslator();
  return (
    <div className="sm-tablewrap">
      <table className="sm-table">
        <thead>
          <tr>
            <th scope="col">{t('employer.interviews.col.when')}</th>
            <th scope="col">{t('employer.interviews.col.candidate')}</th>
            <th scope="col">{t('employer.interviews.col.job')}</th>
            <th scope="col">{t('employer.interviews.col.type')}</th>
            {showStatus ? <th scope="col">{t('employer.interviews.col.status')}</th> : null}
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.id}>
              <td>
                {fmtDateTime(i.starts_at)}
                <div className="sm-table__sub">{t('employer.interviews.minutes', { count: i.duration_minutes })}</div>
              </td>
              <td>
                <Link href={`/applicants/${i.application_id}`} className="sm-link">
                  {i.candidate_name || t('employer.applicants.unnamed')}
                </Link>
              </td>
              <td>{i.job_title || t('employer.jobs.untitled')}</td>
              <td>
                {t(`employer.interviews.kind.${i.kind}`)}
                {i.location ? <div className="sm-table__sub">{i.location}</div> : null}
              </td>
              {showStatus ? <td>{t(`employer.interviews.status.${i.status}`)}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
