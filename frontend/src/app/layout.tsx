import React from 'react';
import type { Metadata, Viewport } from 'next';
import { Manrope } from 'next/font/google';
// @ts-ignore -- Next.js resolves global CSS imports at build time.
import './globals.css';
import { Navigation } from '@/components/Navigation';
import { AppBackground } from '@/components/AppBackground';
import { ThemeProvider } from '@/components/ThemeContext';
import { DepartmentGuard } from '@/components/DepartmentGuard';
import { INSTALL_CAPTURE_SCRIPT } from '@/lib/install-prompt';

// Render pages per request instead of pre-rendering ~200 pages at build time. Pre-rendering hit
// the open-file limit on AWS Amplify's build machines ("EMFILE: too many open files").
export const dynamic = 'force-dynamic';

const manrope = Manrope({
  subsets: ['latin'],
  weight: ['200', '300', '400', '500', '600', '700', '800'],
  variable: '--font-manrope',
  display: 'swap',
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: '#2563EB',
};

export const metadata: Metadata = {
  title: 'Shubham Fabrics | MES',
  description: 'Enterprise Manufacturing Execution System - Shubham Fabrics India Pvt. Ltd.',
  manifest: '/manifest.json',
  icons: {
    icon: '/shubham-logo.jpg',
    shortcut: '/shubham-logo.jpg',
    apple: '/shubham-logo.jpg',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Shubham MES',
  },
  applicationName: 'Shubham Fabrics MES',
  formatDetection: {
    telephone: false,
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={manrope.variable} suppressHydrationWarning>
      <head>
        {/* Catches the browser's "can be installed" event before React loads (see lib/install-prompt.ts). */}
        <script dangerouslySetInnerHTML={{ __html: INSTALL_CAPTURE_SCRIPT }} />
      </head>
      <body className={`${manrope.className} min-h-screen flex flex-col font-sans antialiased`} suppressHydrationWarning>
        <ThemeProvider>
          <AppBackground />
          <Navigation />
          <DepartmentGuard>
            <main className="flex-1 min-h-screen flex flex-col">
              {children}
            </main>
          </DepartmentGuard>
        </ThemeProvider>
      </body>
    </html>
  );
}
