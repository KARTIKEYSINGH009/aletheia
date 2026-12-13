import type { Metadata } from 'next';
import { Instrument_Sans, JetBrains_Mono, Newsreader } from 'next/font/google';
import './globals.css';

/*
  Type pairing: Instrument Sans for UI and answers (quiet, precise),
  Newsreader for display moments (wordmark, question, direct answer,
  fetched passages) to give the ledger an editorial voice, and
  JetBrains Mono only where numbers mean something.
*/
const instrumentSans = Instrument_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

const newsreader = Newsreader({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  style: ['normal', 'italic'],
  variable: '--font-display',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Aletheia — Every claim traced to its source',
  description:
    'AI answer engine where every claim is traced directly to a live, verified web source.',
  openGraph: {
    title: 'Aletheia — Every claim traced to its source',
    description:
      'AI answer engine where every claim is traced directly to a live, verified web source.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Aletheia',
    description: 'AI answer engine where every claim is traced to its verified live web source.',
  },
};

/* Set the theme before first paint so there is no flash of the wrong mode. */
const themeInitScript = `(function(){try{var t=localStorage.getItem('aletheia.theme.v1');if(t!=='light'&&t!=='dark'){t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}document.documentElement.dataset.theme=t;}catch(e){document.documentElement.dataset.theme='light';}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${instrumentSans.variable} ${newsreader.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
