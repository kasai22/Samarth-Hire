import 'server-only';
import type { T } from '@/features/admin/console';
import { getTranslator } from '@/i18n/server';
import { logger } from './logger';
import { userClient } from './supabase';

/**
 * Reads console data as the signed-in Admin (aal2 JWT; the RPC checks the permission). Returns
 * { data } or { error } so pages can show the DS load-error state instead of crashing.
 */
export async function adminRead<T>(
  fn: string,
  args: Record<string, unknown> = {},
): Promise<{ data: T; error?: undefined } | { data?: undefined; error: string }> {
  const supabase = await userClient();
  if (!supabase) return { error: 'unavailable' };
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    logger.error('admin.read_failed', { fn, code: error.code });
    return { error: error.code === '42501' ? 'forbidden' : 'unknown' };
  }
  return { data: data as T };
}

/** Bounded integer from a query-string value. */
export function intParam(v: string | undefined, min: number, max: number, fallback: number): number {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}

/**
 * Translator for the admin console. Console labels are looked up from status and reason codes the
 * database returns, so keys are built at runtime; admin-i18n.test.ts checks every key the console
 * uses exists in en.json (the console is English-only, D-111).
 */
export async function adminT(): Promise<T> {
  return (await getTranslator()) as unknown as T;
}
