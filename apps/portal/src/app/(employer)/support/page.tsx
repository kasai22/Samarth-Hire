import type { Metadata } from 'next';
import { getTranslator } from '@/i18n/server';
import { getEmployerContext } from '@/server/employer';
import { getPolicyUrls, getSupportContact } from '@/server/settings';
import { Icon } from '@/ui/Icon';
import { PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Support' };
export const dynamic = 'force-dynamic';

/**
 * Help for employers: the support contact maintained by Samarth (admin setting `support.contact`,
 * else the SUPPORT_* deployment variables) and the published policies. When nothing is configured
 * the page says so plainly instead of showing a made-up address.
 */
export default async function SupportPage() {
  await getEmployerContext();
  const [t, contact, policies] = await Promise.all([getTranslator(), getSupportContact(), getPolicyUrls()]);
  const tel = contact.phone ? contact.phone.replace(/[^+0-9]/g, '') : null;
  const policyLinks = (
    [
      ['employer_terms', policies.employer_terms],
      ['privacy', policies.privacy],
      ['refunds', policies.refunds],
    ] as const
  ).filter(([, url]) => url);

  return (
    <>
      <PageHeader title={t('employer.support.title')} />
      <p className="portal-muted portal-gap">{t('employer.support.intro')}</p>

      <div className="portal-grid-2">
        <section className="shell-card portal-pad portal-gap" aria-labelledby="support-contact">
          <h2 id="support-contact" className="portal-h2">
            {t('employer.support.contactTitle')}
          </h2>
          {contact.source === 'none' ? (
            <div className="sm-banner sm-banner--info" role="status">
              <div className="sm-banner__body">
                <strong>{t('employer.support.notConfiguredTitle')}</strong> {t('employer.support.notConfiguredBody')}
              </div>
            </div>
          ) : (
            <dl className="portal-dl">
              {contact.email ? (
                <>
                  <dt>
                    <Icon name="mail" /> {t('employer.support.email')}
                  </dt>
                  <dd>
                    <a className="sm-link" href={`mailto:${contact.email}`}>
                      {contact.email}
                    </a>
                  </dd>
                </>
              ) : null}
              {contact.phone && tel ? (
                <>
                  <dt>
                    <Icon name="phone" /> {t('employer.support.phone')}
                  </dt>
                  <dd>
                    <a className="sm-link" href={`tel:${tel}`}>
                      {contact.phone}
                    </a>
                  </dd>
                </>
              ) : null}
              {contact.hours ? (
                <>
                  <dt>
                    <Icon name="clock" /> {t('employer.support.hours')}
                  </dt>
                  <dd>{contact.hours}</dd>
                </>
              ) : null}
            </dl>
          )}
        </section>

        <section className="shell-card portal-pad portal-gap" aria-labelledby="support-tips">
          <h2 id="support-tips" className="portal-h2">
            {t('employer.support.tipsTitle')}
          </h2>
          <ul className="portal-list">
            <li>{t('employer.support.tipCompany')}</li>
            <li>{t('employer.support.tipOrder')}</li>
            <li>{t('employer.support.tipJob')}</li>
          </ul>
          <div className="sm-banner sm-banner--warning portal-gap" role="note">
            <div className="sm-banner__body">{t('employer.support.neverShare')}</div>
          </div>
        </section>
      </div>

      <section className="shell-card portal-pad portal-gap" aria-labelledby="support-policies">
        <h2 id="support-policies" className="portal-h2">
          {t('employer.support.policiesTitle')}
        </h2>
        {policyLinks.length ? (
          <ul className="portal-list">
            {policyLinks.map(([key, url]) => (
              <li key={key}>
                <a className="sm-link" href={url!} target="_blank" rel="noopener noreferrer">
                  {t(`employer.support.policy.${key}`)}
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="portal-muted">{t('employer.support.policiesPending')}</p>
        )}
      </section>
    </>
  );
}
