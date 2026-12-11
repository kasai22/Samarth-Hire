import type { Metadata } from 'next';
import { Noto_Sans, Noto_Sans_Telugu } from 'next/font/google';
import { getLocale, getTranslator, messagesFor } from '@/i18n/server';
import { IntlClientProvider } from '@/i18n/IntlClientProvider';
import './globals.css';
import './portal.css';

const notoSans = Noto_Sans({ subsets: ['latin'], variable: '--font-noto-sans', display: 'swap' });
// Not preloaded: the face is ~120 KB and its unicode-range already makes the browser fetch it only
// when Telugu text is on the page, so English pages do not pay for it.
const notoTelugu = Noto_Sans_Telugu({
  subsets: ['telugu'],
  variable: '--font-noto-telugu',
  display: 'swap',
  preload: false,
});

export const metadata: Metadata = {
  title: { default: 'Samarth Hire', template: '%s · Samarth Hire' },
  robots: { index: false, follow: false }, // authenticated portal: never indexed
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  const t = await getTranslator();
  return (
    <html lang={locale} className={`${notoSans.variable} ${notoTelugu.variable}`}>
      <body className="sm-root">
        <a className="shell-skip" href="#main">
          {t('shell.skipToContent')}
        </a>
        <IntlClientProvider locale={locale} messages={messagesFor(locale)}>
          {children}
        </IntlClientProvider>
      </body>
    </html>
  );
}
