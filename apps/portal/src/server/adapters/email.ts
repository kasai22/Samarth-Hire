import 'server-only';
// Transactional email through the Resend HTTP API (EMAIL_PROVIDER=resend). Bodies come only from
// the i18n templates under `email.<template>`; parameters are HTML-escaped and links must be
// https (or http on localhost). Nothing personal is logged: the logger redacts addresses.
import { createTranslator } from 'use-intl/core';
import { getMessages, type Locale } from '@samarth/i18n';
import type { Logger } from '../logger';
import type { EmailMessage, EmailSender } from './messaging';

export const EMAIL_TEMPLATES = ['team_invitation'] as const;
export type EmailTemplate = (typeof EMAIL_TEMPLATES)[number];

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export function safeEmailLink(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > 2000) return null;
  try {
    const u = new URL(v);
    if (u.protocol === 'https:' || (u.protocol === 'http:' && /^(localhost|[\w-]+\.localhost|127\.0\.0\.1)$/.test(u.hostname))) {
      return u.toString();
    }
  } catch {
    /* not a URL */
  }
  return null;
}

/** Subject, plain text and HTML for one template. Throws for an unknown template or a bad link. */
export function renderEmail(template: string, params: Record<string, string | number>, locale: Locale = 'en'): RenderedEmail {
  if (!(EMAIL_TEMPLATES as readonly string[]).includes(template)) throw new Error(`unknown_email_template:${template}`);
  const t = createTranslator({ locale, messages: getMessages(locale) }) as unknown as (
    k: string,
    v?: Record<string, string | number>,
  ) => string;
  const values = Object.fromEntries(
    Object.entries(params).map(([k, v]) => [k, typeof v === 'string' ? v.slice(0, 200) : v]),
  ) as Record<string, string | number>;
  const link = params.link === undefined ? null : safeEmailLink(params.link);
  if (params.link !== undefined && !link) throw new Error('unsafe_email_link');
  const k = (part: string) => t(`email.${template}.${part}`, values);
  const subject = k('subject');
  const paragraphs = [k('greeting'), k('body')];
  const cta = link ? k('cta') : null;
  const footer = k('footer');
  const text = [...paragraphs, ...(link ? [`${cta}: ${link}`, k('linkHelp')] : []), '', footer].join('\n\n');
  const esc = (s: string) => escapeHtml(s);
  const html = `<!doctype html><html lang="${locale}"><body style="margin:0;background:#fcf7ef;font-family:'Noto Sans',Arial,sans-serif;color:#1a2420">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e4dccc;border-radius:12px">
<tr><td style="background:#013a22;color:#fcf7ef;padding:16px 24px;border-radius:12px 12px 0 0;font-weight:700;font-size:18px">Samarth Hire</td></tr>
<tr><td style="padding:24px;font-size:16px;line-height:24px">
${paragraphs.map((p) => `<p style="margin:0 0 16px">${esc(p)}</p>`).join('\n')}
${link ? `<p style="margin:24px 0"><a href="${esc(link)}" style="display:inline-block;background:#013a22;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600">${esc(cta!)}</a></p>
<p style="margin:0 0 16px;font-size:14px;color:#4f5a55">${esc(k('linkHelp'))}<br><span style="word-break:break-all">${esc(link)}</span></p>` : ''}
</td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #e4dccc;font-size:13px;color:#4f5a55">${esc(footer)}</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text, html };
}

export interface ResendOptions {
  apiKey: string;
  from: string;
  replyTo?: string;
  log: Logger;
  fetchImpl?: typeof fetch;
}

/** Resend sender. Retried sends reuse the dedupe key as Resend's Idempotency-Key (24 h window). */
export function resendEmailSender(o: ResendOptions): EmailSender {
  const fetchImpl = o.fetchImpl ?? fetch;
  return {
    name: 'resend',
    async send(msg: EmailMessage) {
      const r = renderEmail(msg.template, msg.params);
      const res = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${o.apiKey}`,
          'content-type': 'application/json',
          'idempotency-key': msg.dedupeKey.slice(0, 256),
        },
        body: JSON.stringify({
          from: o.from,
          to: [msg.to],
          subject: r.subject,
          text: r.text,
          html: r.html,
          ...(o.replyTo ? { reply_to: o.replyTo } : {}),
          tags: [{ name: 'template', value: msg.template }],
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const body = (await res.json().catch(() => ({}))) as { id?: unknown; name?: unknown };
      if (!res.ok || typeof body.id !== 'string') {
        const code = typeof body.name === 'string' ? body.name : `http_${res.status}`;
        o.log.warn('email.send_failed', { template: msg.template, code });
        throw new Error(`email_send_failed:${code}`);
      }
      o.log.info('email.sent', { template: msg.template, id: body.id });
      return { id: body.id };
    },
  };
}
