import { assertStartupEnv } from './lib/env';

// Imported by instrumentation.ts on the Node.js runtime only (D-106).
try {
  assertStartupEnv(process.env);
} catch (e) {
  console.error((e as Error).message);
  // Fail closed even if the framework would only log an error thrown here.
  process.exit(1);
}
