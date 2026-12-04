'use client';

import { useEffect } from 'react';
import { navigationTarget } from '@/lib/action-navigation';
import type { FormState } from '@/lib/forms';

/**
 * Follows a { status: 'redirect' } form state with a full browser navigation (see
 * lib/action-navigation.ts). A full load, not a client transition: after sign-in or an MFA upgrade
 * the next page must be rendered with the new session cookie, through the proxy, on this host.
 */
export function useActionNavigation(state: FormState): boolean {
  const to = navigationTarget(state);
  useEffect(() => {
    if (to) window.location.assign(to);
  }, [state, to]);
  return to !== null;
}
