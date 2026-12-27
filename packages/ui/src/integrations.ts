import { hasGoogleIntegrationScopes } from '@second-memory/shared-types';
import type { ConnectionSummary, GoogleIntegration } from '@second-memory/shared-types';

export function connectionsForIntegration(
  connections: readonly ConnectionSummary[],
  integration: GoogleIntegration,
): ConnectionSummary[] {
  return connections.filter((connection) => hasGoogleIntegrationScopes(connection.scopes, integration));
}
