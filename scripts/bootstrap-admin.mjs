#!/usr/bin/env node
// Creates the Admin account (D-108). The MVP has ONE Admin role with full permissions (D-109) and no
// in-console admin management. Admin is web-only (D-107): this creates a login for the admin host;
// nothing here relates to the employee app. Public registration can never create an admin.
//
// Safeguards
//  - Runs only on a trusted operator machine with the portal's server env file (service role key).
//  - Refuses unless the Supabase URL belongs to --project-ref.
//  - Refuses if an active Admin already exists (deactivate the old account first to replace it).
//  - The role is set in app_metadata (service role only; read once by the role trigger). Nothing in
//    user_metadata grants anything.
//  - Never prints the service key or a password. TOTP MFA is enrolled by the admin at first sign-in.
//
// Production / real person:
//   node scripts/bootstrap-admin.mjs --env apps/portal/.env.local --project-ref <ref> \
//     --email <address> --name "<full name>"
//   → no password is set. The Admin opens <admin origin>/forgot-password in their own browser and
//     requests the password-set email. That request uses the portal's PKCE flow, so the emailed link
//     returns to the admin host as ?code=… and /auth/confirm can complete it in that browser. (A link
//     requested here, server-side, would use the implicit flow: its session arrives in the URL
//     fragment, which the server route never sees, so it would fail as "link expired".)
// Development test account (address that cannot receive mail):
//   ... --password-file <path outside the repository>
//   → a generated password is written to that file (mode 600), not printed.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));

export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) throw new Error(`unexpected argument: ${a}`);
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) throw new Error(`--${key} needs a value`);
    out[key] = next;
    i++;
  }
  return out;
}

export function projectRefFromUrl(url) {
  const m = /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec(url ?? '');
  return m ? m[1] : null;
}

/** Throws unless the Supabase URL is the expected hosted project. */
export function assertTarget(url, expectedRef) {
  if (!expectedRef) throw new Error('--project-ref is required');
  const ref = projectRefFromUrl(url);
  if (ref !== expectedRef) {
    throw new Error(
      `refusing: the env file points at ${ref ?? 'a non-Supabase URL'}, not ${expectedRef}`,
    );
  }
}

export function isInsideRepo(path, root = REPO_ROOT) {
  const rel = relative(resolve(root), resolve(path));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

export function generatePassword() {
  // 24 random bytes → 32 URL-safe characters, plus classes some password policies require.
  return `Sa!${randomBytes(24).toString('base64url')}7q`;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The Auth Admin API body. The role lives only in app_metadata. */
export function buildUserPayload({ email, name, password, testAccount, nonce }) {
  if (!EMAIL.test(email ?? '')) throw new Error('--email must be an email address');
  const fullName = (name ?? '').trim().slice(0, 80);
  if (!fullName) throw new Error('--name is required');
  const body = {
    email,
    email_confirm: true,
    app_metadata: {
      role: 'admin',
      bootstrap: true,
      ...(testAccount ? { synthetic_test: true } : {}),
    },
    // The one-time provisioning nonce is what the role trigger checks (D-108); see the migration
    // 20261205001100. It is removed from user_metadata once the account exists.
    user_metadata: { full_name: fullName, ...(nonce ? { admin_provisioning_nonce: nonce } : {}) },
  };
  if (password) body.password = password;
  return body;
}

export function readEnvFile(path) {
  const env = {};
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line);
    if (m) env[m[1]] = m[2].replace(/^"|"$/g, '');
  }
  return env;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.env) throw new Error('--env <server env file> is required');
  const env = readEnvFile(args.env);
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const adminOrigin = env.NEXT_PUBLIC_ADMIN_ORIGIN;
  if (!key) throw new Error('SUPABASE_SERVICE_ROLE_KEY is missing from the env file');
  assertTarget(url, args['project-ref']);

  const passwordFile = args['password-file'];
  if (passwordFile) {
    if (isInsideRepo(passwordFile))
      throw new Error('refusing: --password-file must be outside the repository');
    if (existsSync(passwordFile)) throw new Error('refusing: --password-file already exists');
  } else if (!adminOrigin) {
    throw new Error('NEXT_PUBLIC_ADMIN_ORIGIN is missing (needed for the sign-in instructions)');
  }

  const headers = {
    apikey: key,
    authorization: `Bearer ${key}`,
    'content-type': 'application/json',
  };
  const call = async (path, init = {}) => {
    const r = await fetch(url + path, {
      ...init,
      headers: { ...headers, ...(init.headers ?? {}) },
    });
    const text = await r.text();
    let body;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    return { status: r.status, body };
  };

  const existing = await call('/rest/v1/admin_users?is_active=eq.true&select=user_id');
  if (existing.status !== 200)
    throw new Error(`could not read admin_users (HTTP ${existing.status})`);
  if (existing.body.length > 0) {
    throw new Error(
      'refusing: an active Admin already exists. The MVP has one Admin account (D-109).',
    );
  }

  const password = passwordFile ? generatePassword() : undefined;
  const nonce = randomBytes(32).toString('hex');
  const payload = buildUserPayload({
    email: args.email,
    name: args.name,
    password,
    testAccount: Boolean(passwordFile),
    nonce,
  });
  const claimEmail = payload.email.toLowerCase();
  const dropClaim = () =>
    call(`/rest/v1/admin_provisioning?email=eq.${encodeURIComponent(claimEmail)}`, {
      method: 'DELETE',
    });
  await dropClaim();
  const claim = await call('/rest/v1/admin_provisioning', {
    method: 'POST',
    headers: { prefer: 'return=minimal' },
    body: JSON.stringify({ email: claimEmail, nonce }),
  });
  if (claim.status !== 201) {
    throw new Error(
      `could not register the provisioning claim (HTTP ${claim.status}); is migration 20261205001100 applied?`,
    );
  }
  let created;
  try {
    created = await call('/auth/v1/admin/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  } finally {
    await dropClaim();
  }
  if (created.status !== 200) {
    throw new Error(
      `Auth refused the account (HTTP ${created.status} ${created.body?.error_code ?? created.body?.code ?? ''})`,
    );
  }
  const userId = created.body.id;
  const cleared = await call(`/auth/v1/admin/users/${userId}`, {
    method: 'PUT',
    body: JSON.stringify({ user_metadata: { admin_provisioning_nonce: null } }),
  });
  if (cleared.status !== 200)
    console.warn(
      `note: could not clear the used nonce from user_metadata (HTTP ${cleared.status}); it is single-use and already consumed.`,
    );

  const row = await call(
    `/rest/v1/admin_users?user_id=eq.${userId}&select=admin_role,is_active,mfa_required`,
  );
  const au = row.body?.[0];
  if (!au || au.admin_role !== 'admin' || !au.is_active || !au.mfa_required) {
    throw new Error(
      `account ${userId} was created but its admin record is not an active, MFA-required Admin; investigate before use`,
    );
  }

  if (passwordFile) {
    writeFileSync(
      passwordFile,
      JSON.stringify({ email: payload.email, password, adminOrigin }, null, 2),
      { mode: 0o600 },
    );
    console.log(
      `Admin ${userId} created (test account). Credentials written to the password file; not printed.`,
    );
  } else {
    console.log(`Admin ${userId} created. No password was set.`);
    console.log(
      `Set the password: open ${adminOrigin}/forgot-password in your browser, request the email, and open its link in that same browser.`,
    );
  }
  console.log(
    `admin_users: role=${au.admin_role} active=${au.is_active} mfa_required=${au.mfa_required}`,
  );
  console.log(
    `Next: sign in at ${adminOrigin ?? 'the admin host'}/login; authenticator-app (TOTP) enrolment is required before the console opens.`,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(String(e.message ?? e));
    process.exit(1);
  });
}
