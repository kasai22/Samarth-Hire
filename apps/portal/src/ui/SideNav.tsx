'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { IconName } from '@samarth/design-tokens/icons';
import { currentNavHref } from '@/lib/nav';
import { Icon } from './Icon';

export type NavEntry =
  /** `badge`: an unread count shown after the label (with a text equivalent for screen readers). */
  | { type: 'link'; href: string; label: string; icon: IconName; badge?: { count: number; label: string } }
  /** Out-of-scope feature: shown with lock + SOON, opens the Coming Soon page (EMPLOYER-017). */
  | { type: 'soon'; href: string; label: string; soonLabel: string }
  | { type: 'group'; label: string };

/** DS SideNav (`sm-snav`): employer and admin web, ≥1024px. */
export function SideNav({
  ariaLabel,
  brand,
  brandSuffix,
  entries,
  footer,
}: {
  ariaLabel: string;
  brand: string;
  brandSuffix: string;
  entries: NavEntry[];
  footer?: React.ReactNode;
}) {
  // Admin pages are rewritten under /admin internally; compare against the public path.
  const pathname = usePathname().replace(/^\/admin(?=\/|$)/, '') || '/';
  const currentHref = currentNavHref(
    pathname,
    entries.flatMap((e) => (e.type === 'group' ? [] : [e.href])),
  );
  return (
    <nav className="sm-snav" aria-label={ariaLabel}>
      <div className="sm-snav__brand">
        {/* Reversed logo (cream + gold) on the dark-green nav-surface. */}
        <Image
          src="/brand/samarth-logo-horizontal-reversed.png"
          alt={brand}
          width={659}
          height={192}
          className="shell-brand-logo"
          loading="eager"
        />
        <span className="shell-brand-suffix">{brandSuffix}</span>
      </div>
      {entries.map((e, i) => {
        if (e.type === 'group') {
          return (
            <div key={`g${i}`} className="sm-snav__label">
              {e.label}
            </div>
          );
        }
        const current = e.href === currentHref ? 'page' : undefined;
        if (e.type === 'soon') {
          return (
            <Link key={e.href} className="sm-snav__item" href={e.href} aria-current={current}>
              <Icon name="lock" />
              {e.label}
              <span className="sm-snav__trail shell-soon">{e.soonLabel}</span>
            </Link>
          );
        }
        return (
          <Link key={e.href} className="sm-snav__item" href={e.href} aria-current={current}>
            <Icon name={e.icon} />
            {e.label}
            {e.badge && e.badge.count > 0 ? (
              <span className="sm-snav__trail sm-counter">
                <span aria-hidden="true">{e.badge.count > 99 ? '99+' : e.badge.count}</span>
                <span className="sm-visually-hidden">{e.badge.label}</span>
              </span>
            ) : null}
          </Link>
        );
      })}
      {footer}
    </nav>
  );
}
