#!/usr/bin/env node
// Guards against privileged Supabase credentials reaching a client bundle (ARCHITECTURE §security,
// employee brief: "No Supabase service-role credentials in the mobile app").
//
//  1. No committed file may contain a Supabase secret key (sb_secret_…) or a service_role JWT.
//  2. The employee app's shipped code may not mention the service role or secret keys at all.
//  3. No public env var (EXPO_PUBLIC_* / NEXT_PUBLIC_*) may be named like a secret.
//
// Test files are exempt from 2 and 3 because they assert that such keys are rejected.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { encoding: 'utf8' })
  .split('\n')
  .filter((f) => f && /\.(m?[jt]sx?|json|ya?ml|toml|env\.example|sql|md)$/.test(f))
  .filter((f) => !f.startsWith('Docs/') && !f.endsWith('pnpm-lock.yaml'));

const isTest = (f) => /(^|\/)(__tests__|test|e2e)\/|\.test\.[cm]?[jt]sx?$/.test(f);

const SECRET_KEY = /\bsb_secret_[A-Za-z0-9_-]{16,}/;
const JWT = /\beyJ[A-Za-z0-9_-]{10,}\.(eyJ[A-Za-z0-9_-]{10,})\.[A-Za-z0-9_-]{10,}/g;
const PUBLIC_SECRET_NAME = /\b(EXPO_PUBLIC|NEXT_PUBLIC)_\w*(SERVICE_ROLE|SECRET|PRIVATE|PASSWORD)\w*/;
const EMPLOYEE_FORBIDDEN = /service_role|SERVICE_ROLE|sb_secret_/;

const problems = [];
for (const file of files) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    continue; // deleted in the working tree
  }
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    const at = `${file}:${i + 1}`;
    if (SECRET_KEY.test(line)) problems.push(`${at}: Supabase secret key literal`);
    for (const m of line.matchAll(JWT)) {
      try {
        const payload = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8'));
        if (payload.role === 'service_role') problems.push(`${at}: service_role JWT literal`);
      } catch {
        // not a JWT
      }
    }
    if (isTest(file)) return;
    if (PUBLIC_SECRET_NAME.test(line)) problems.push(`${at}: public env var named like a secret`);
    if (file.startsWith('apps/employee/') && EMPLOYEE_FORBIDDEN.test(line)) {
      problems.push(`${at}: the mobile app must not reference the service role or secret keys`);
    }
  });
}

if (problems.length) {
  console.error('✗ client secrets check failed:\n  ' + problems.join('\n  '));
  process.exit(1);
}
console.log(`✓ client secrets: ${files.length} files, no privileged Supabase keys in client code`);
