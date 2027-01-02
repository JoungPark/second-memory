import {
  GOOGLE_INTEGRATIONS,
  hasGoogleIntegrationScopes,
  type ConnectionSummary,
  type GoogleIntegration,
} from '@second-memory/shared-types';

const INTEGRATION_LABELS: Record<GoogleIntegration, string> = {
  gmail: 'Gmail',
  calendar: 'Google Calendar',
};

function remainingIntegrations(connection: ConnectionSummary, integration: GoogleIntegration): GoogleIntegration[] {
  return GOOGLE_INTEGRATIONS.filter(
    (candidate) => candidate !== integration && hasGoogleIntegrationScopes(connection.scopes, candidate),
  );
}

export function disconnectIntegrationConfirmation(
  connection: ConnectionSummary,
  integration: GoogleIntegration,
): { title: string; message: string } {
  const label = INTEGRATION_LABELS[integration];
  const remaining = remainingIntegrations(connection, integration);
  const title = `Disconnect ${label}?`;
  if (remaining.length === 0) {
    return {
      title,
      message: `This is the last connected service on ${connection.email}, so Second Memory's access to this Google account will be revoked. ${label} sync stops and captured memories are kept.`,
    };
  }
  const remainingLabels = remaining.map((candidate) => INTEGRATION_LABELS[candidate]).join(' and ');
  return {
    title,
    message: `${label} sync stops for ${connection.email} and its settings are removed. ${remainingLabels} stays connected. Captured memories are kept.`,
  };
}
