import type { Metadata } from 'next';
import { IBM_Plex_Mono, Inter } from 'next/font/google';
import { PersonaProvider } from '@/components/PersonaContext';
import { Shell } from '@/components/Shell';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-sans',
  display: 'swap',
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Tarnfield Commercial Insurance — Underwriting Intake & Triage Workbench',
  description:
    'Operational underwriting workbench for commercial property and general liability submission intake, agent preparation, human decisioning, and regulatory audit records.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${ibmPlexMono.variable}`}>
      <body>
        <PersonaProvider>
          <Shell>{children}</Shell>
        </PersonaProvider>
      </body>
    </html>
  );
}
