import type { Metadata } from 'next';
import { Instrument_Sans, JetBrains_Mono } from 'next/font/google';
import './globals.css';

/*
  Type: one precise sans for claims and UI, mono for receipts, numbers,
  statuses and tickers. Tabular numerals throughout the mono voice.
*/
const instrumentSans = Instrument_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-mono',
  display: 'swap',
});

const PITCH =
  'The AI answer engine that proves every step from live sources and admits what it cannot verify.';

export const metadata: Metadata = {
  title: 'Aletheia — Every claim traced to its source',
  description: PITCH,
  openGraph: {
    title: 'Aletheia — Every claim traced to its source',
    description: PITCH,
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Aletheia',
    description: PITCH,
  },
};

/*
  Dark-first instrument canvas: a saved choice wins, otherwise dark.
  Set before first paint so there is no flash of the wrong mode.
*/
const themeInitScript = `(function(){try{var t=localStorage.getItem('aletheia.theme.v1');if(t!=='light'&&t!=='dark'){t='dark';}document.documentElement.dataset.theme=t;}catch(e){document.documentElement.dataset.theme='dark';}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${instrumentSans.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
