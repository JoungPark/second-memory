import { IntegrationsPage } from '@/components/integrations/IntegrationsPage';

type IntegrationsRouteProps = {
  searchParams: Promise<{ result?: string | string[] }>;
};

export default async function IntegrationsRoute({ searchParams }: IntegrationsRouteProps) {
  const params = await searchParams;
  const result = typeof params.result === 'string' ? params.result : null;
  return <IntegrationsPage initialResult={result} />;
}
