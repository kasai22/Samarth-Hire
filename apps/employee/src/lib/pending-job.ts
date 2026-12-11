// A job link (samarth://job/{id}) opened by someone who cannot see jobs yet (signed out, or still in
// onboarding) is kept on the device and opened once the marketplace is available, instead of being
// lost at the sign-in redirect. The id is only a suggestion: the job screen loads it through the
// API like any other job, so a stale, closed or invented id shows the normal unavailable state.
import { Storage as KvStore } from 'expo-sqlite/kv-store';

const KEY = 'samarth.pending_job';
const JOB_ID = /^[A-Za-z0-9-]{1,64}$/;
/** "samarth://job/ID", "samarth-preview://job/ID", "/job/ID" or "job/ID", with an optional query. */
const JOB_LINK = /^(?:[a-z][a-z0-9+.-]*:\/\/)?\/?job\/([^/?#]+)\/?(?:[?#].*)?$/i;

/** The job id in an incoming link, or null when the link is not a job link. */
export function jobIdFromLink(link: string): string | null {
  const id = JOB_LINK.exec(link)?.[1];
  return id && JOB_ID.test(id) ? id : null;
}

/** Remembers the job of an incoming job link (not sensitive: plain storage is fine). */
export function savePendingJob(link: string): void {
  const id = jobIdFromLink(link);
  if (id) KvStore.setItemSync(KEY, id);
}

export function pendingJob(): string | null {
  const id = KvStore.getItemSync(KEY);
  return id && JOB_ID.test(id) ? id : null;
}

export function clearPendingJob(): void {
  KvStore.setItemSync(KEY, '');
}
