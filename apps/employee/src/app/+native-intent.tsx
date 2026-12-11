// Every link that opens the app passes through here before routing (Expo Router native intent).
// Job links are remembered so they survive the sign-in and onboarding redirects (lib/pending-job);
// the link itself is routed as before. Must never throw: an error here can close the app.
import { savePendingJob } from '@/lib/pending-job';

export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    savePendingJob(path);
  } catch {
    // Remembering the job is a convenience; routing the link matters more.
  }
  return path;
}
