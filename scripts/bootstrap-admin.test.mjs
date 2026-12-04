// node --test scripts/bootstrap-admin.test.mjs — guards of the Admin account bootstrap (D-108, D-109).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  REPO_ROOT,
  assertTarget,
  buildUserPayload,
  generatePassword,
  isInsideRepo,
  parseArgs,
  projectRefFromUrl,
} from './bootstrap-admin.mjs';

const REF = 'abcdefghijklmnopqrst';

test('only the named hosted project is accepted', () => {
  assert.equal(projectRefFromUrl(`https://${REF}.supabase.co`), REF);
  assert.doesNotThrow(() => assertTarget(`https://${REF}.supabase.co`, REF));
  assert.throws(() => assertTarget(`https://zyxwvutsrqponmlkjihg.supabase.co`, REF), /refusing/);
  assert.throws(() => assertTarget('http://127.0.0.1:54321', REF), /refusing/);
  assert.throws(() => assertTarget(`https://${REF}.supabase.co`, undefined), /project-ref/);
});

test('the role is set only in app_metadata', () => {
  const p = buildUserPayload({ email: 'first.admin@example.org', name: 'First Admin' });
  assert.deepEqual(p.app_metadata, { role: 'admin', bootstrap: true });
  assert.deepEqual(p.user_metadata, { full_name: 'First Admin' });
  assert.equal(p.email_confirm, true);
  assert.equal('password' in p, false);
  const t = buildUserPayload({
    email: 'a@example.com',
    name: 'T',
    password: 'x',
    testAccount: true,
  });
  assert.equal(t.app_metadata.synthetic_test, true);
  assert.equal(t.password, 'x');
  const withNonce = buildUserPayload({ email: 'a@example.org', name: 'A', nonce: 'f'.repeat(64) });
  assert.equal(withNonce.user_metadata.admin_provisioning_nonce, 'f'.repeat(64));
  assert.equal('role' in withNonce.user_metadata, false);
  assert.throws(() => buildUserPayload({ email: 'nope', name: 'X' }), /email/);
  assert.throws(() => buildUserPayload({ email: 'a@b.co', name: ' ' }), /name/);
});

test('password files must live outside the repository', () => {
  assert.equal(isInsideRepo(join(REPO_ROOT, 'apps', 'portal', 'admin.json')), true);
  assert.equal(isInsideRepo(join(tmpdir(), 'samarth-admin.json')), false);
});

test('generated passwords are long and unique', () => {
  const a = generatePassword();
  assert.ok(a.length >= 36);
  assert.notEqual(a, generatePassword());
});

test('arguments need values', () => {
  assert.deepEqual(parseArgs(['--email', 'a@b.co', '--name', 'A B']), {
    email: 'a@b.co',
    name: 'A B',
  });
  assert.throws(() => parseArgs(['--email']), /needs a value/);
  assert.throws(() => parseArgs(['stray']), /unexpected/);
});
