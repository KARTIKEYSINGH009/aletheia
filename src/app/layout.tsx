import type { Metadata } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-inter',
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

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-screen bg-[#FFFFFF] text-[#0F172A] antialiased">
        {children}
      </body>
    </html>
  );
}
