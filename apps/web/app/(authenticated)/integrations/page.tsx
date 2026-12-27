import { IntegrationsPage } from '@/components/integrations/IntegrationsPage';

type IntegrationsRouteProps = {
  searchParams: Promise<{ result?: string | string[]; integration?: string | string[] }>;
};

export default async function IntegrationsRoute({ searchParams }: IntegrationsRouteProps) {
  const params = await searchParams;
  const result = typeof params.result === 'string' ? params.result : null;
  const integration = typeof params.integration === 'string' ? params.integration : null;
  return <IntegrationsPage initialResult={result} initialIntegration={integration} />;
}
