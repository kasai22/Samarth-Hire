import 'server-only';
// India SMS through MSG91 (SMS_PROVIDER=msg91). Indian telecom rules (TRAI DLT) require every
// message to use a registered sender header and a registered template; MSG91 holds that mapping per
// template id, and the DLT ids are kept in env so the configuration can be audited. Only Indian
// mobile numbers are accepted. Message parameters (the OTP) are never logged.
import type { Logger } from '../logger';
import type { SmsMessage, SmsSender } from './messaging';

export interface Msg91Options {
  authKey: string;
  /** MSG91 template id per message template (each one registered with DLT). */
  templates: Record<string, string>;
  log: Logger;
  fetchImpl?: typeof fetch;
}

/** "+91 98765 43210" / "919876543210" / "9876543210" → "919876543210"; null when not an Indian mobile. */
export function indianMobile(v: string): string | null {
  const digits = v.replace(/[^\d]/g, '');
  const local = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  return /^[6-9]\d{9}$/.test(local) ? `91${local}` : null;
}

export function msg91SmsSender(o: Msg91Options): SmsSender {
  const fetchImpl = o.fetchImpl ?? fetch;
  return {
    name: 'msg91',
    async send(msg: SmsMessage) {
      const templateId = o.templates[msg.template];
      if (!templateId) throw new Error(`sms_template_not_registered:${msg.template}`);
      const mobile = indianMobile(msg.to);
      if (!mobile) throw new Error('sms_invalid_number');
      const vars = Object.fromEntries(Object.entries(msg.params).map(([k, v]) => [k, String(v).slice(0, 30)]));
      const res = await fetchImpl('https://control.msg91.com/api/v5/flow', {
        method: 'POST',
        headers: { authkey: o.authKey, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ template_id: templateId, short_url: '0', recipients: [{ mobiles: mobile, ...vars }] }),
        signal: AbortSignal.timeout(10_000),
      });
      const body = (await res.json().catch(() => ({}))) as { type?: unknown; message?: unknown };
      if (!res.ok || body.type !== 'success') {
        o.log.warn('sms.send_failed', { template: msg.template, status: res.status });
        throw new Error(`sms_send_failed:http_${res.status}`);
      }
      const id = typeof body.message === 'string' ? body.message.slice(0, 100) : `msg91_${Date.now()}`;
      o.log.info('sms.sent', { template: msg.template, id });
      return { id };
    },
  };
}
