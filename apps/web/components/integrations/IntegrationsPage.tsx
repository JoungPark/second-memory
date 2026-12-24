'use client';

import { useEffect } from 'react';

import { AuthenticatedLayout } from '@/components/AuthenticatedLayout';
import { IntegrationsScreen } from '@/components/integrations/IntegrationsScreen';

type IntegrationsPageProps = {
  initialResult: string | null;
};

export function IntegrationsPage({ initialResult }: IntegrationsPageProps) {
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('result')) {
      return;
    }
    url.searchParams.delete('result');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  }, []);

  return <AuthenticatedLayout>{() => <IntegrationsScreen result={initialResult} />}</AuthenticatedLayout>;
}
