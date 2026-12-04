// Runs once when a Next.js server instance starts, before it serves requests.
// D-106: a production server must not start with the fake payment provider. The check lives in a
// Node-only module so the Edge bundle never sees process.exit.
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await import('./instrumentation-node');
  }
}
