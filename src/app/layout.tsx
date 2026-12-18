import type { Metadata } from 'next';
import { Fraunces, Nunito_Sans, IBM_Plex_Mono } from 'next/font/google';
import './globals.css';

/*
  Type: Fraunces for warm display headings, Nunito Sans for friendly UI
  and claims, IBM Plex Mono (--font-mono / .meta-mono) only for ledger
  data, numbers, statuses and other metadata labels.
*/
const nunitoSans = Nunito_Sans({
  subsets: ['latin'],
  weight: ['400', '600', '700', '800'],
  variable: '--font-sans',
  display: 'swap',
});

const fraunces = Fraunces({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-display',
  display: 'swap',
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono',
  display: 'swap',
});

const PITCH =
  'The AI answer engine that proves every step from live sources and admits what it cannot verify.';

export const metadata: Metadata = {
  title: 'Aletheia — Every claim traced to its source',
  description: PITCH,
  // Fox head favicon, embedded in SVG: all text, travels through snapshot push.
  icons: [{ url: '/icon.svg', type: 'image/svg+xml' }],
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
  Warm cream paper workspace: a saved choice wins, otherwise light.
  Set before first paint so there is no flash of the wrong mode.
*/
const themeInitScript = `(function(){try{var t=localStorage.getItem('aletheia.theme.v1');if(t!=='light'&&t!=='dark'){t='light';}document.documentElement.dataset.theme=t;}catch(e){document.documentElement.dataset.theme='light';}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${nunitoSans.variable} ${fraunces.variable} ${ibmPlexMono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
