// Runs once when a Next.js server instance starts, before it serves requests.
// D-106: a production server must not start with the fake payment provider. The check lives in a
// Node-only module so the Edge bundle never sees process.exit.
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await import('./instrumentation-node');
  }
}

/**
 * Unhandled server errors (render, route handlers, server actions) go to the error reporter.
 * Only the route, method and kind are attached: never headers, cookies, bodies or query strings.
 */
export async function onRequestError(
  error: unknown,
  request: { path: string; method: string },
  context: { routePath?: string; routeType?: string },
): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  try {
    const { adapters } = await import('./server/adapters');
    adapters().errors.capture(error, {
      route: context.routePath ?? request.path.split('?')[0],
      method: request.method,
      routeType: context.routeType,
    });
  } catch {
    // Reporting must never turn one error into two.
  }
}
