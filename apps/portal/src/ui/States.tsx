import type { ReactNode } from 'react';
import type { IconName } from '@samarth/design-tokens/icons';
import { Icon } from './Icon';

/** DS EmptyState (`sm-empty`). */
export function EmptyState({
  icon,
  title,
  body,
  tone,
  action,
}: {
  icon: IconName;
  title: string;
  body: string;
  tone?: 'error' | 'gold';
  action?: ReactNode;
}) {
  return (
    <div className="sm-empty shell-card">
      <div className={tone ? `sm-empty__art sm-empty__art--${tone}` : 'sm-empty__art'}>
        <Icon name={icon} />
      </div>
      <h2 className="sm-empty__title">{title}</h2>
      <p className="sm-empty__body">{body}</p>
      {action}
    </div>
  );
}

/**
 * DS ComingSoonCard (`sm-soon`). Non-interactive by rule (EMPLOYER-017): no search, preview,
 * purchase, export or contact unlock; not a link and not focusable.
 */
export function ComingSoonCard({
  title,
  body,
  badge,
}: {
  title: string;
  body: string;
  badge: string;
}) {
  return (
    <div className="sm-soon" role="note" aria-label={`${title}, ${badge}`}>
      <div className="sm-soon__icon">
        <Icon name="users" size="lg" />
      </div>
      <div>
        <h2 className="sm-soon__title">
          {title}{' '}
          <span className="sm-badge sm-badge--soon">
            <Icon name="star" />
            {badge}
          </span>
        </h2>
        <p className="sm-soon__body">{body}</p>
      </div>
    </div>
  );
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="shell-page-header">
      <h1 className="shell-title">{title}</h1>
      {children}
    </header>
  );
}
