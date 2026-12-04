// The profile-completion gate (D-65). One place decides which part of the app a person may see:
//   signedOut  → welcome, language, mobile number, OTP
//   onboarding → profile steps only (resumes at the saved step)
//   ready      → the marketplace (tabs)
// The root layout turns this into Stack.Protected guards; the database enforces the same rule
// (public_jobs + RPCs check app.is_profile_complete), so a deep link or a modified app gains nothing.
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Session } from '@supabase/supabase-js';
import { createContext, use, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { useLocale } from '@/providers/AppProviders';
import * as api from './api';
import { disablePushOnThisDevice } from './push';

export type Gate =
  | { kind: 'loading' }
  | { kind: 'signedOut' }
  | { kind: 'onboarding'; step: api.OnboardingStep }
  | { kind: 'ready' }
  | { kind: 'error'; code: string; retry: () => void };

type SessionValue = {
  gate: Gate;
  session: Session | null;
  /** Re-reads the gate from the database (after completing onboarding, for example). */
  refreshGate: () => Promise<void>;
  signOut: () => Promise<void>;
};

const SessionContext = createContext<SessionValue | null>(null);

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: (count, err) => count < 2 && (err as api.ApiError).code === 'network',
        staleTime: 30_000,
      },
      mutations: { retry: false },
    },
  });
}

export const STATUS_KEY = ['profileStatus'] as const;

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { locale } = useLocale();
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    void api.getSession().then((s) => alive && setSession((cur) => (cur === undefined ? s : cur)));
    const unsubscribe = api.onSessionChange((s) => {
      setSession(s);
      if (!s) queryClient.clear();
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [queryClient]);

  const userId = session?.user.id ?? null;
  const status = useQuery({
    queryKey: [...STATUS_KEY, userId],
    queryFn: api.fetchProfileStatus,
    enabled: !!userId,
    staleTime: Infinity,
  });

  // Remember the chosen language on the account once signed in (EMP-001).
  const syncedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!userId || syncedFor.current === `${userId}:${locale}`) return;
    syncedFor.current = `${userId}:${locale}`;
    void api.setPreferredLanguage(locale).catch(() => {
      syncedFor.current = null;
    });
  }, [userId, locale]);

  // An account that is not a candidate (e.g. an employer email login) cannot use this app.
  useEffect(() => {
    if ((status.error as api.ApiError | null)?.code === 'not_a_candidate') void api.signOut();
  }, [status.error]);

  const gate: Gate = useMemo(() => {
    if (session === undefined) return { kind: 'loading' };
    if (!session) return { kind: 'signedOut' };
    if (status.isPending) return { kind: 'loading' };
    if (status.error) {
      return {
        kind: 'error',
        code: (status.error as api.ApiError).code ?? 'unknown',
        retry: () => void status.refetch(),
      };
    }
    return status.data.complete
      ? { kind: 'ready' }
      : { kind: 'onboarding', step: status.data.onboarding_step };
  }, [session, status]);

  const value = useMemo<SessionValue>(
    () => ({
      gate,
      session: session ?? null,
      refreshGate: async () => {
        await queryClient.invalidateQueries({ queryKey: STATUS_KEY });
      },
      signOut: async () => {
        await disablePushOnThisDevice(); // while the session can still call the server
        await api.signOut();
        queryClient.clear();
      },
    }),
    [gate, session, queryClient],
  );
  return <SessionContext value={value}>{children}</SessionContext>;
}

export function DataProviders({ children, client }: { children: ReactNode; client?: QueryClient }) {
  const [qc] = useState(() => client ?? createQueryClient());
  return (
    <QueryClientProvider client={qc}>
      <SessionProvider>{children}</SessionProvider>
    </QueryClientProvider>
  );
}

export function useSession(): SessionValue {
  const v = use(SessionContext);
  if (!v) throw new Error('useSession must be used inside <DataProviders>');
  return v;
}
