#!/usr/bin/env node
// Guards Supabase phone-auth configuration (supabase/config.jsonc):
//  1. Fixed test OTPs may only map FICTIONAL numbers (91 99999 000xx) — never a real person's phone.
//  2. No SMS-provider secret is written literally in the file (env() substitution only).
//  3. Any production remote must disable test OTPs (explicit {} override, since remotes inherit the
//     base config) and have exactly one way to send SMS: one built-in provider, or an https Send SMS
//     hook (the portal's /api/v1/auth/send-sms route for an Indian DLT provider; INTEGRATIONS.md §2)
//     whose signing secret comes from env().
// Usage: node scripts/check-auth-config.mjs        (run by `pnpm auth:check` and `pnpm check`)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const CONFIG = fileURLToPath(new URL('../supabase/config.jsonc', import.meta.url));
export const TEST_NUMBER = /^9199999000\d{2}$/;
const PROVIDERS = ['twilio', 'twilio_verify', 'messagebird', 'textlocal', 'vonage'];
const SECRET_FIELDS = ['auth_token', 'access_key', 'api_key', 'api_secret'];
const PRODUCTION_REMOTE = /prod/i;

/** Strips // and /* *\/ comments outside strings, then trailing commas, so JSON.parse can read JSONC. */
export function parseJsonc(text) {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const n = text[i + 1];
    if (inString) {
      out += c;
      if (c === '\\') out += text[++i] ?? '';
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
      out += c;
    } else if (c === '/' && n === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && n === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i++;
    } else {
      out += c;
    }
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'));
}

export function checkSms(sms, where, { production, hookSender = false }) {
  const errors = [];
  if (!sms) return production ? [`${where}: production must configure auth.sms`] : [];
  const testOtp = sms.test_otp ?? {};
  for (const [phone, otp] of Object.entries(testOtp)) {
    if (!TEST_NUMBER.test(phone)) {
      errors.push(`${where}: test_otp number ${phone} is outside the fictional range 9199999000xx`);
    }
    if (!/^\d{6}$/.test(String(otp)))
      errors.push(`${where}: test_otp for ${phone} must be 6 digits`);
  }
  for (const p of PROVIDERS) {
    for (const f of SECRET_FIELDS) {
      const v = sms[p]?.[f];
      if (typeof v === 'string' && v !== '' && !/^env\([A-Z0-9_]+\)$/.test(v)) {
        errors.push(`${where}: sms.${p}.${f} must use env(...) substitution, not a literal secret`);
      }
    }
  }
  if (production) {
    if (sms.test_otp === undefined || Object.keys(testOtp).length > 0) {
      errors.push(`${where}: production must set "test_otp": {} (fixed OTPs are a login bypass)`);
    }
    const enabled = PROVIDERS.filter((p) => sms[p]?.enabled === true);
    const senders = enabled.length + (hookSender ? 1 : 0);
    if (senders !== 1) {
      errors.push(
        `${where}: production must have exactly one SMS sender, a provider or an https Send SMS hook (found ${senders})`,
      );
    }
    if (sms.enabled !== true) errors.push(`${where}: production must enable phone sign-in`);
    for (const p of enabled) {
      for (const [f, v] of Object.entries(sms[p])) {
        if (typeof v === 'string' && /placeholder|^[A-Z]{2}0{32}$/i.test(v)) {
          errors.push(
            `${where}: sms.${p}.${f} is a placeholder; production needs real provider settings`,
          );
        }
      }
    }
  }
  return errors;
}

export function checkConfig(config) {
  const errors = checkSms(config.auth?.sms, 'base config', { production: false });
  for (const [name, remote] of Object.entries(config.remotes ?? {})) {
    const production = PRODUCTION_REMOTE.test(name);
    // Remotes inherit the base hook, so production must override the dev "refuse every SMS" hook.
    const sendSms = { ...config.auth?.hook?.send_sms, ...remote.auth?.hook?.send_sms };
    const hookSender = sendSms.enabled === true && /^https:\/\//.test(sendSms.uri ?? '');
    errors.push(...checkSms(remote.auth?.sms, `remotes.${name}`, { production, hookSender }));
    if (
      hookSender &&
      typeof sendSms.secrets === 'string' &&
      !/^env\([A-Z0-9_]+\)$/.test(sendSms.secrets)
    ) {
      errors.push(
        `remotes.${name}: auth.hook.send_sms.secrets must use env(...) substitution, not a literal secret`,
      );
    }
    if (production && sendSms.enabled === true && /sms_disabled_hook/.test(sendSms.uri ?? '')) {
      errors.push(
        `remotes.${name}: production must set auth.hook.send_sms.enabled = false (the dev hook refuses all SMS)`,
      );
    }
  }
  return errors;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const errors = checkConfig(parseJsonc(readFileSync(CONFIG, 'utf8')));
  if (errors.length > 0) {
    for (const e of errors) console.error(`✗ ${e}`);
    process.exit(1);
  }
  console.log('✓ auth config: test OTPs limited to fictional numbers, no literal SMS secrets');
}
