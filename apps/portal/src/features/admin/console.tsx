// Building blocks shared by the admin console pages (DS classes only; no new component library).
// Server-renderable except the forms, which use NavigatingForm (client) for the action round trip.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { asOpError, MODERATION_REASONS, statusTone } from '@/lib/admin-ops';
import { fmtDateTime } from '@/lib/format';
import { Icon } from '@/ui/Icon';
import { Badge } from '@/ui/States';
import { NavigatingForm } from './NavigatingForm';
import { adminOp } from '@/app/admin/(console)/ops-actions';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type T = (key: any, values?: any) => string;

/** Translated label for any status the console shows (admin.statuses.*), falling back to the code. */
export function statusLabel(t: T, status: string | null | undefined): string {
  if (!status) return '—';
  const key = `admin.statuses.${status}`;
  const v = t(key);
  return v === key ? status.replace(/_/g, ' ') : v;
}

export function StatusBadge({ t, status }: { t: T; status: string | null | undefined }) {
  return <Badge tone={statusTone(status ?? '')}>{statusLabel(t, status)}</Badge>;
}

/** Outcome of the last console action (?done= / ?error=), announced to screen readers. */
export function OpBanner({ t, done, error }: { t: T; done?: string; error?: string }) {
  if (error) {
    return (
      <div className="sm-banner sm-banner--danger portal-gap" role="alert">
        <div className="sm-banner__body">{t(`admin.ops.errors.${asOpError(error)}`)}</div>
      </div>
    );
  }
  if (done && /^[a-z_]{2,40}(\.[a-z_]{2,30})?$/.test(done)) {
    const [op] = done.split('.');
    return (
      <div className="sm-banner sm-banner--success portal-gap" role="status">
        <div className="sm-banner__body">{t(`admin.ops.done.${op}`)}</div>
      </div>
    );
  }
  return null;
}

export function FilterSelect({
  id,
  name,
  label,
  any,
  value,
  options,
}: {
  id: string;
  name: string;
  label: string;
  any?: string;
  value: string | undefined;
  options: { value: string; label: string }[];
}) {
  return (
    <div className="sm-field">
      <label className="sm-field__label" htmlFor={id}>
        {label}
      </label>
      <div className="sm-select-wrap">
        <select id={id} name={name} className="sm-select" defaultValue={value ?? ''}>
          {any !== undefined ? <option value="">{any}</option> : null}
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <Icon name="chevron-down" />
      </div>
    </div>
  );
}

export function FilterText({
  id,
  name,
  label,
  value,
  placeholder,
  type = 'search',
}: {
  id: string;
  name: string;
  label: string;
  value: string | undefined;
  placeholder?: string;
  type?: string;
}) {
  return (
    <div className="sm-field">
      <label className="sm-field__label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        name={name}
        type={type}
        className="sm-input sm-input--md"
        defaultValue={value ?? ''}
        placeholder={placeholder}
        maxLength={120}
      />
    </div>
  );
}

/** Previous / next links for offset-paged lists. */
export function Pager({
  t,
  total,
  offset,
  limit,
  href,
}: {
  t: T;
  total: number;
  offset: number;
  limit: number;
  href: (offset: number) => string;
}) {
  if (total <= limit) return null;
  const from = total === 0 ? 0 : offset + 1;
  const to = Math.min(offset + limit, total);
  return (
    <nav className="portal-spread portal-pad" aria-label={t('admin.common.pages')}>
      <span className="portal-muted">{t('admin.common.showing', { from, to, total })}</span>
      <span className="portal-actions">
        {offset > 0 ? (
          <Link className="sm-btn sm-btn--secondary sm-btn--sm" href={href(Math.max(offset - limit, 0))}>
            {t('admin.common.previous')}
          </Link>
        ) : null}
        {to < total ? (
          <Link className="sm-btn sm-btn--secondary sm-btn--sm" href={href(offset + limit)}>
            {t('admin.common.next')}
          </Link>
        ) : null}
      </span>
    </nav>
  );
}

/** Query string from defined values only. */
export function qs(params: Record<string, string | number | undefined | null>): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') u.set(k, String(v));
  const s = u.toString();
  return s ? `?${s}` : '';
}

export function ReasonField({
  label,
  helper,
  required = true,
  name = 'reason',
  id,
  rows = 3,
}: {
  label: string;
  helper?: string;
  required?: boolean;
  name?: string;
  id: string;
  rows?: number;
}) {
  return (
    <div className="sm-field portal-field--wide">
      <label className="sm-field__label" htmlFor={id}>
        {label}
        {required ? (
          <span className="sm-req" aria-hidden="true">
            *
          </span>
        ) : null}
      </label>
      <textarea
        id={id}
        name={name}
        className="sm-textarea"
        rows={rows}
        maxLength={1000}
        required={required}
        minLength={required ? 5 : undefined}
        aria-describedby={helper ? `${id}-help` : undefined}
      />
      {helper ? (
        <span id={`${id}-help`} className="sm-field__helper">
          {helper}
        </span>
      ) : null}
    </div>
  );
}

/**
 * A console action form: posts `op` + hidden fields to the allow-listed adminOp action and returns to
 * `back` with the outcome. Buttons pass their `action` value.
 */
export function OpForm({
  op,
  back,
  hidden,
  children,
  className = 'portal-form sm-col portal-gap-sm',
}: {
  op: string;
  back: string;
  hidden?: Record<string, string | undefined | null>;
  children: ReactNode;
  className?: string;
}) {
  return (
    <NavigatingForm action={adminOp} className={className}>
      <input type="hidden" name="op" value={op} />
      <input type="hidden" name="back" value={back} />
      {Object.entries(hidden ?? {}).map(([k, v]) =>
        v ? <input key={k} type="hidden" name={k} value={v} /> : null,
      )}
      {children}
    </NavigatingForm>
  );
}

export function ActionButton({
  value,
  label,
  tone = 'secondary',
}: {
  value: string;
  label: string;
  tone?: 'primary' | 'secondary' | 'destructive' | 'success';
}) {
  return (
    <button type="submit" name="action" value={value} className={`sm-btn sm-btn--${tone} sm-btn--sm`}>
      {label}
    </button>
  );
}

export interface Note {
  id: string;
  note: string;
  at: string;
  by: string;
}

/** Internal notes (append-only) with an add form. */
export function NotesSection({
  t,
  notes,
  targetType,
  targetId,
  back,
}: {
  t: T;
  notes: Note[];
  targetType: string;
  targetId: string;
  back: string;
}) {
  return (
    <section className="shell-card portal-pad portal-gap" aria-labelledby={`notes-${targetId}`}>
      <h2 id={`notes-${targetId}`} className="portal-h2">
        {t('admin.common.notesTitle')}
      </h2>
      <OpForm op="note_add" back={back} hidden={{ target_type: targetType, id: targetId }}>
        <div className="sm-field portal-field--wide">
          <label className="sm-field__label" htmlFor={`note-${targetId}`}>
            {t('admin.common.addNote')}
          </label>
          <textarea
            id={`note-${targetId}`}
            name="note"
            className="sm-textarea"
            rows={2}
            maxLength={2000}
            required
          />
          <span className="sm-field__helper">{t('admin.common.noteHelper')}</span>
        </div>
        <div className="portal-form__actions">
          <button type="submit" className="sm-btn sm-btn--secondary sm-btn--sm">
            {t('admin.common.saveNote')}
          </button>
        </div>
      </OpForm>
      {notes.length ? (
        <ul className="portal-history">
          {notes.map((n) => (
            <li key={n.id}>
              <span className="portal-history__when">
                {fmtDateTime(n.at)} · {n.by}
              </span>
              <p className="portal-prewrap">{n.note}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="portal-muted">{t('admin.common.noNotes')}</p>
      )}
    </section>
  );
}

export interface ModerationEntry {
  id: string;
  action: string;
  reason: string;
  note: string | null;
  at: string;
  by: string;
}

export function ModerationHistory({ t, items }: { t: T; items: ModerationEntry[] }) {
  return (
    <section className="shell-card portal-pad portal-gap" aria-label={t('admin.common.moderationTitle')}>
      <h2 className="portal-h2">{t('admin.common.moderationTitle')}</h2>
      {items.length ? (
        <ul className="portal-history">
          {items.map((m) => (
            <li key={m.id}>
              <span className="portal-history__when">
                {fmtDateTime(m.at)} · {m.by}
              </span>
              <p>
                <strong>{statusLabel(t, m.action)}</strong> · {m.reason}
                {m.note ? <span className="portal-prewrap"> — {m.note}</span> : null}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="portal-muted">{t('admin.common.noModeration')}</p>
      )}
    </section>
  );
}

export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <p className="portal-gap">
      <Link href={href} className="sm-link">
        {label}
      </Link>
    </p>
  );
}

export function Stat({ label, value, href }: { label: string; value: string; href?: string }) {
  const body = (
    <>
      <p className="sm-stat__label">{label}</p>
      <p className="sm-stat__value">{value}</p>
    </>
  );
  return href ? (
    <Link href={href} className="sm-stat portal-stat-link">
      {body}
    </Link>
  ) : (
    <div className="sm-stat">{body}</div>
  );
}

/**
 * Suspend / remove / reinstate one listing (jobs.moderate). Offered only for the moves the
 * database allows from the current status; it re-checks state, company status and expiry.
 */
export function JobModerationForm({
  t,
  jobId,
  status,
  back,
  reportId,
}: {
  t: T;
  jobId: string;
  status: string;
  back: string;
  reportId?: string;
}) {
  const canSuspend = status === 'active' || status === 'paused';
  const canRemove = status !== 'removed' && status !== 'draft';
  const canReinstate = status === 'suspended';
  if (!canSuspend && !canRemove && !canReinstate) {
    return <p className="portal-muted">{t('admin.jobs.noModeration')}</p>;
  }
  const fid = `mod-${jobId}`;
  return (
    <OpForm op="job_moderate" back={back} hidden={{ id: jobId, report: reportId }}>
      {canSuspend || canRemove ? (
        <FilterSelect
          id={`${fid}-code`}
          name="reason_code"
          label={t('admin.jobs.reasonCode')}
          value="reported_under_review"
          options={MODERATION_REASONS.map((r) => ({ value: r, label: t(`admin.jobs.modReason.${r}`) }))}
        />
      ) : null}
      <ReasonField id={`${fid}-note`} label={t('admin.jobs.moderationNote')} helper={t('admin.jobs.moderationHelp')} />
      <div className="portal-actions">
        {canSuspend ? <ActionButton value="suspend" label={t('admin.jobs.suspend')} tone="secondary" /> : null}
        {canReinstate ? <ActionButton value="reinstate" label={t('admin.jobs.reinstate')} tone="success" /> : null}
        {canRemove ? <ActionButton value="remove" label={t('admin.jobs.remove')} tone="destructive" /> : null}
      </div>
    </OpForm>
  );
}

/** Filter tabs as links (same pattern as the employer applicant tabs). */
export function TabNav({
  label,
  current,
  tabs,
}: {
  label: string;
  current: string;
  tabs: { key: string; label: string; href: string }[];
}) {
  return (
    <nav className="sm-tabs portal-gap" aria-label={label}>
      {tabs.map((x) => (
        <Link
          key={x.key}
          href={x.href}
          className="sm-tab"
          aria-selected={x.key === current}
          aria-current={x.key === current ? 'page' : undefined}
        >
          {x.label}
        </Link>
      ))}
    </nav>
  );
}

/** DS checkbox (visually custom box, native input for keyboard and screen readers). */
export function CheckField({ name, label, required }: { name: string; label: string; required?: boolean }) {
  return (
    <label className="sm-check">
      <input type="checkbox" name={name} required={required} />
      <span className="sm-check__box">
        <Icon name="check" />
      </span>
      <span>{label}</span>
    </label>
  );
}
