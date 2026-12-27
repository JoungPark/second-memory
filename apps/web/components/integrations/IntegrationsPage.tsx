'use client';

import { useEffect } from 'react';

import { IntegrationsScreen } from '@/components/integrations/IntegrationsScreen';

type IntegrationsPageProps = {
  initialResult: string | null;
  initialIntegration: string | null;
};

export function IntegrationsPage({ initialResult, initialIntegration }: IntegrationsPageProps) {
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('result') && !url.searchParams.has('integration')) {
      return;
    }
    url.searchParams.delete('result');
    url.searchParams.delete('integration');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  }, []);

  const integration = initialIntegration === 'gmail' || initialIntegration === 'calendar' ? initialIntegration : null;
  return <IntegrationsScreen result={initialResult} integration={integration} />;
}
