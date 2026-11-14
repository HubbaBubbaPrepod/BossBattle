import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import localFont from 'next/font/local';
import '@hackernoon/pixel-icon-library/fonts/iconfont.css';
import './globals.css';
import { resolveHomeLocale } from './home/home-copy';

const bitDaylong = localFont({
  src: './fonts/bit-daylong11.ttf',
  variable: '--font-bit-daylong',
  display: 'swap',
});

const headline = localFont({
  src: './fonts/rubik-glitch-regular.ttf',
  variable: '--font-headline',
  display: 'swap',
});

const vcr = localFont({
  src: './fonts/vcr-osd-mono-rus-by-daymarius.woff2',
  variable: '--font-vcr',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Boss Battle',
  description: 'Interactive boss battles for Twitch streams',
};

export default async function RootLayout({ children }: LayoutProps<'/'>) {
  const locale = resolveHomeLocale((await cookies()).get('bb_locale')?.value);

  return (
    <html
      lang={locale}
      className={`${bitDaylong.variable} ${headline.variable} ${vcr.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
