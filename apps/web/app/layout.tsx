import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import { AskApiProvider, IntegrationsApiProvider, MemoryApiProvider, OAuthApiProvider } from '@second-memory/ui';

import { AuthProvider } from '@/components/auth/AuthProvider';
import {
  getAskApiBaseUrl,
  getIntegrationsApiBaseUrl,
  getMemoryApiBaseUrl,
  getOAuthApiBaseUrl,
} from '@/lib/api/base-url';

import './globals.css';

const memoryApiBaseUrl = getMemoryApiBaseUrl();
const askApiBaseUrl = getAskApiBaseUrl();
const integrationsApiBaseUrl = getIntegrationsApiBaseUrl();
const oauthApiBaseUrl = getOAuthApiBaseUrl();

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: 'Second Memory',
  description: 'Capture today, remember forever.',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <AuthProvider>
          <MemoryApiProvider baseUrl={memoryApiBaseUrl}>
            <AskApiProvider baseUrl={askApiBaseUrl}>
              <IntegrationsApiProvider baseUrl={integrationsApiBaseUrl}>
                <OAuthApiProvider baseUrl={oauthApiBaseUrl}>{children}</OAuthApiProvider>
              </IntegrationsApiProvider>
            </AskApiProvider>
          </MemoryApiProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
