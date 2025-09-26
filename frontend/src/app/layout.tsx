import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { supabaseServerClient } from '../lib/supabase-server-client';
import Providers from './providers';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL('http://localhost:3000'),
  title: {
    default: 'AI Agents Dashboard',
    template: '%s | AI Agents Dashboard'
  },
  description: 'Monitor, orchestrate, and debug OpenAI Agents with realtime insights.',
  manifest: '/manifest.webmanifest',
  themeColor: '#2563eb',
  icons: {
    icon: '/icons/icon.svg',
    apple: '/icons/icon.svg'
  },
  openGraph: {
    title: 'AI Agents Dashboard',
    description: 'Operate your AI agents safely with guardrails, tracing, and realtime voice routing.',
    url: 'http://localhost:3000',
    type: 'website'
  },
  twitter: {
    card: 'summary_large_image',
    title: 'AI Agents Dashboard',
    description: 'Operate your AI agents safely with guardrails, tracing, and realtime voice routing.'
  }
};

interface RootLayoutProps {
  children: ReactNode;
}

export default async function RootLayout({ children }: RootLayoutProps) {
  const supabase = supabaseServerClient();
  const {
    data: { session }
  } = await supabase.auth.getSession();

  return (
    <html lang="en">
      <body>
        <Providers session={session}>{children}</Providers>
      </body>
    </html>
  );
}
