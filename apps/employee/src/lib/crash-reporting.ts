// Crash and error reporting through Sentry (H-39). Off unless the build has EXPO_PUBLIC_SENTRY_DSN,
// and never in a Metro development session. The DSN is public by design (it only allows sending
// events), so it may be bundled.
//
// Privacy (privacy notice: "fault reports with personal data removed"):
// - no user, IP address or request data (sendDefaultPii off; user and request deleted);
// - no screenshots, view hierarchy, touch breadcrumbs or performance tracing;
// - console breadcrumbs are dropped; network breadcrumbs keep only the method, status and path
//   (no query string; Storage object paths, which name the user and the CV, are cut off);
// - messages, exception values and breadcrumb data pass through redact().
// Native (Java/NDK) crashes are reported by the native SDK with stack traces and device details only.
import type { Breadcrumb, ErrorEvent } from '@sentry/react-native';
import * as Sentry from '@sentry/react-native';

import { publicConfig } from './env';
import { redact, redactString } from './redact';

const DSN = process.env.EXPO_PUBLIC_SENTRY_DSN?.trim() || undefined;

export const crashReportingEnabled = !!DSN && !__DEV__;

/** Network breadcrumb URL: origin and path only; Storage object paths are cut after the bucket. */
export function scrubUrl(raw: string): string {
  try {
    const url = new URL(raw);
    const path = url.pathname.replace(
      /^(\/storage\/v1\/object\/(?:(?:sign|public|authenticated|info)\/)?[^/]+)\/.*$/,
      '$1/[object]',
    );
    return redactString(`${url.origin}${path}`);
  } catch {
    return '[url]';
  }
}

export function scrubBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  if (breadcrumb.category === 'console') return null;
  const data = breadcrumb.data ? { ...breadcrumb.data } : undefined;
  if (data && typeof data.url === 'string') data.url = scrubUrl(data.url);
  return {
    ...breadcrumb,
    message: breadcrumb.message === undefined ? undefined : redactString(breadcrumb.message),
    data: data && (redact(data) as Breadcrumb['data']),
  };
}

export function scrubEvent(event: ErrorEvent): ErrorEvent {
  const scrubbed: ErrorEvent = { ...event };
  delete scrubbed.user;
  delete scrubbed.request;
  if (scrubbed.message) scrubbed.message = redactString(scrubbed.message);
  if (scrubbed.exception?.values) {
    scrubbed.exception = {
      ...scrubbed.exception,
      values: scrubbed.exception.values.map((v) => ({
        ...v,
        value: v.value === undefined ? undefined : redactString(v.value),
      })),
    };
  }
  if (scrubbed.extra) scrubbed.extra = redact(scrubbed.extra) as ErrorEvent['extra'];
  if (scrubbed.breadcrumbs) {
    scrubbed.breadcrumbs = scrubbed.breadcrumbs
      .map(scrubBreadcrumb)
      .filter((b): b is Breadcrumb => b !== null);
  }
  if (scrubbed.contexts?.device) {
    // The phone's name is often its owner's name.
    const { name: _deviceName, ...device } = scrubbed.contexts.device;
    scrubbed.contexts = { ...scrubbed.contexts, device };
  }
  return scrubbed;
}

/** Called once, before the first render. Does nothing without a DSN. */
export function initCrashReporting(): void {
  if (!crashReportingEnabled) return;
  Sentry.init({
    dsn: DSN,
    environment: publicConfig.appEnv,
    sendDefaultPii: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
    enableUserInteractionTracing: false,
    maxBreadcrumbs: 50,
    beforeBreadcrumb: (breadcrumb) => scrubBreadcrumb(breadcrumb),
    beforeSend: (event) => scrubEvent(event),
  });
}

/** A render error that an ErrorBoundary caught (so the global handler never sees it). */
export function reportRenderError(error: unknown): void {
  if (!crashReportingEnabled) return;
  Sentry.captureException(error, { tags: { caught_by: 'error_boundary' } });
}
