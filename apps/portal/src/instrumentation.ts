// Runs once when a Next.js server instance starts, before it serves requests.
// D-106: a production server must not start with the fake payment provider.
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { assertStartupEnv } = await import('./lib/env');
  try {
    assertStartupEnv(process.env);
  } catch (e) {
    console.error((e as Error).message);
    // Fail closed even if the framework would only log an error thrown here.
    process.exit(1);
  }
}
