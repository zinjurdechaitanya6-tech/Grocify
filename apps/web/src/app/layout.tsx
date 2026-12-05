import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { SwRegister } from '@/components/SwRegister';
import './globals.css';

export const metadata: Metadata = {
  title: 'Grocify — Kitchen & Pantry Shell',
  description: 'Next.js PWA shell for Grocify.',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icon.svg' },
};

export const viewport: Viewport = {
  themeColor: '#1e293b',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-stone-50 text-slate-900 antialiased">
        <SwRegister />
        {children}
      </body>
    </html>
  );
}
