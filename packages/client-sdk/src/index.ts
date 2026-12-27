export { AskApiClient, type AskApiClientOptions } from './ask-api-client.js';
export { checkAskServiceHealth } from './ask-health.js';
export { InsufficientCreditsError } from './credits-response.js';
export {
  GmailSyncConflictError,
  IntegrationNeedsReauthError,
  IntegrationsApiClient,
  type GmailSyncConflictCode,
  type IntegrationsApiClientOptions,
} from './integrations-api-client.js';
export { MemoryApiClient, type MemoryApiClientOptions } from './memory-api-client.js';
export { checkMemoryServiceHealth } from './memory-health.js';
export type { GetIdToken, HealthCheckResult } from './types.js';
export { UserApiClient, type UserApiClientOptions } from './user-api-client.js';
export { wakeBackendServices } from './wake-backend.js';

export type {
  CalendarListResponse,
  CapturedEmailMemory,
  ConnectionProvider,
  ConnectionStatus,
  ConnectionSummary,
  GmailSyncRequest,
  GmailSyncResponse,
  GmailSyncStatus,
  GmailSyncStoppedReason,
  ListConnectionsResponse,
  MemoryRecord,
  SelectableCalendar,
  StartConnectionRequest,
  StartConnectionResponse,
  UpdateCalendarSelectionRequest,
} from '@second-memory/shared-types';

export interface ListMemoriesResponseLegacy {
  memories: import('@second-memory/shared-types').MemoryRecord[];
}
