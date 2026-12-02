import { APPLICATION_STATUSES, type ApplicationStatus } from '../enums';

/**
 * Applicant status rules (ARCHITECTURE §5.3). Mirrors SQL `app.enforce_application_transition`.
 *  - Forward-only along the standard order; skipping forward is allowed.
 *  - `rejected` reachable from any non-terminal status.
 *  - `selected` / `rejected` are terminal.
 *  - Re-setting `interview_scheduled` is allowed (updates interview details).
 *  - Anything else requires an explicit correction (note mandatory, audited).
 */
export const FORWARD_ORDER: readonly ApplicationStatus[] = [
  'applied',
  'shortlisted',
  'contacted',
  'interview_scheduled',
  'selected',
];

export const TERMINAL_APPLICATION_STATUSES: readonly ApplicationStatus[] = ['selected', 'rejected'];

export function isTerminal(status: ApplicationStatus): boolean {
  return TERMINAL_APPLICATION_STATUSES.includes(status);
}

export function isStandardApplicationTransition(
  from: ApplicationStatus,
  to: ApplicationStatus,
): boolean {
  if (isTerminal(from)) return false;
  if (to === 'rejected') return true;
  if (from === 'interview_scheduled' && to === 'interview_scheduled') return true;
  const fromIdx = FORWARD_ORDER.indexOf(from);
  const toIdx = FORWARD_ORDER.indexOf(to);
  return toIdx > fromIdx && fromIdx >= 0;
}

/** Statuses an employer can choose next without a correction (drives the Menu, DS: "only allowed transitions"). */
export function allowedNextStatuses(from: ApplicationStatus): ApplicationStatus[] {
  return APPLICATION_STATUSES.filter((to) => isStandardApplicationTransition(from, to));
}

/** A correction is any change that is not a standard transition and not a no-op. */
export function isCorrection(from: ApplicationStatus, to: ApplicationStatus): boolean {
  return from !== to && !isStandardApplicationTransition(from, to);
}

/** Default correction window (days after the last status change); server value comes from app_settings. */
export const DEFAULT_CORRECTION_WINDOW_DAYS = 7;

/** Candidate-facing statuses that trigger a push (PRD §10.2: all employer changes are "Visible; push"). */
export function shouldNotifyCandidate(from: ApplicationStatus, to: ApplicationStatus): boolean {
  return from !== to || to === 'interview_scheduled';
}

/**
 * Timeline steps for the candidate's Application detail (DS ApplicationTimeline):
 * visited steps are drawn, skipped steps are not, `rejected` ends the timeline.
 */
export function timelineSteps(
  history: ReadonlyArray<{ toStatus: ApplicationStatus; at: string }>,
): Array<{ status: ApplicationStatus; at: string; state: 'done' | 'current' | 'ended' }> {
  if (history.length === 0) return [];
  const last = history[history.length - 1]!;
  // Collapse corrections: keep only the latest occurrence of each status that is still <= current.
  const seen = new Map<ApplicationStatus, string>();
  for (const h of history) seen.set(h.toStatus, h.at);
  const current = last.toStatus;
  const currentIdx = FORWARD_ORDER.indexOf(current);
  const steps: Array<{
    status: ApplicationStatus;
    at: string;
    state: 'done' | 'current' | 'ended';
  }> = [];
  for (const s of FORWARD_ORDER) {
    const at = seen.get(s);
    if (!at) continue;
    const idx = FORWARD_ORDER.indexOf(s);
    if (current !== 'rejected' && idx > currentIdx) continue;
    steps.push({ status: s, at, state: s === current ? 'current' : 'done' });
  }
  if (current === 'rejected') steps.push({ status: 'rejected', at: last.at, state: 'ended' });
  return steps;
}
