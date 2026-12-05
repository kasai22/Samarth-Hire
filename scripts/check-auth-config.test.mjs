// node --test scripts/  — tests for the phone-auth configuration guard.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkConfig, parseJsonc } from './check-auth-config.mjs';

const base = { auth: { sms: { enabled: true, test_otp: { 919999900001: '123456' } } } };
const prodSms = (sms) => ({ ...base, remotes: { production: { project_id: 'x', auth: { sms } } } });

test('the committed config passes', () => {
  const file = fileURLToPath(new URL('../supabase/config.jsonc', import.meta.url));
  assert.deepEqual(checkConfig(parseJsonc(readFileSync(file, 'utf8'))), []);
});

test('fixed OTPs may only map fictional test numbers', () => {
  const errors = checkConfig({ auth: { sms: { test_otp: { 919876543210: '123456' } } } });
  assert.match(errors[0], /outside the fictional range/);
});

test('SMS secrets must come from env()', () => {
  const errors = checkConfig({ auth: { sms: { twilio_verify: { auth_token: 'abc123' } } } });
  assert.match(errors[0], /env\(\.\.\.\)/);
});

test('production may not inherit or define test OTPs', () => {
  const inherited = checkConfig(prodSms({ enabled: true, twilio_verify: { enabled: true } }));
  assert.ok(inherited.some((e) => /test_otp/.test(e)));
  const explicit = checkConfig(
    prodSms({
      enabled: true,
      test_otp: { 919999900001: '123456' },
      twilio_verify: { enabled: true },
    }),
  );
  assert.ok(explicit.some((e) => /login bypass/.test(e)));
});

test('production needs exactly one real SMS provider', () => {
  assert.ok(
    checkConfig(prodSms({ enabled: true, test_otp: {} })).some((e) => /exactly one/.test(e)),
  );
});

test('a correct production setup (Twilio Verify, no test OTPs) passes', () => {
  const ok = prodSms({
    enabled: true,
    test_otp: {},
    twilio_verify: { enabled: true, auth_token: 'env(SUPABASE_AUTH_SMS_TWILIO_VERIFY_AUTH_TOKEN)' },
  });
  assert.deepEqual(checkConfig(ok), []);
});

test('production may send SMS through an https Send SMS hook instead of a provider', () => {
  const hook = (send_sms, sms = { enabled: true, test_otp: {} }) => ({
    ...base,
    remotes: { production: { project_id: 'x', auth: { sms, hook: { send_sms } } } },
  });
  const portalHook = {
    enabled: true,
    uri: 'https://app.example.in/api/v1/auth/send-sms',
    secrets: 'env(SUPABASE_AUTH_HOOK_SEND_SMS_SECRETS)',
  };
  assert.deepEqual(checkConfig(hook(portalHook)), []);
  // Not both: a provider and a hook would be two senders.
  const both = hook(portalHook, { enabled: true, test_otp: {}, twilio_verify: { enabled: true } });
  assert.ok(checkConfig(both).some((e) => /exactly one SMS sender/.test(e)));
  // Plain http is not a sender, and the signing secret must not be written in the file.
  assert.ok(
    checkConfig(hook({ ...portalHook, uri: 'http://app.example.in/x' })).some((e) =>
      /found 0/.test(e),
    ),
  );
  assert.ok(
    checkConfig(hook({ ...portalHook, secrets: 'v1,whsec_abc' })).some((e) =>
      /secrets must use env/.test(e),
    ),
  );
});

test('production rejects the dev placeholder provider credentials', () => {
  const errors = checkConfig(
    prodSms({
      enabled: true,
      test_otp: {},
      twilio: { enabled: true, account_sid: 'AC00000000000000000000000000000000' },
    }),
  );
  assert.ok(errors.some((e) => /placeholder/.test(e)));
});

test('production must switch off the development refuse-all SMS hook', () => {
  const devHook = {
    send_sms: { enabled: true, uri: 'pg-functions://postgres/public/sms_disabled_hook' },
  };
  const sms = { enabled: true, test_otp: {}, twilio_verify: { enabled: true } };
  const inherited = {
    auth: { ...base.auth, hook: devHook },
    remotes: { production: { project_id: 'x', auth: { sms } } },
  };
  assert.ok(checkConfig(inherited).some((e) => /send_sms/.test(e)));
  inherited.remotes.production.auth.hook = { send_sms: { enabled: false } };
  assert.deepEqual(checkConfig(inherited), []);
});

test('JSONC parsing keeps // inside strings', () => {
  assert.deepEqual(parseJsonc('{ "u": "http://x", // c\n "a": [1,], }'), { u: 'http://x', a: [1] });
});
