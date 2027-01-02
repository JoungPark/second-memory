export { AskApiClient, type AskApiClientOptions } from './ask-api-client.js';
export { checkAskServiceHealth } from './ask-health.js';
export { InsufficientCreditsError } from './credits-response.js';
export {
  CalendarSyncConflictError,
  GmailSyncConflictError,
  IntegrationNeedsReauthError,
  IntegrationsApiClient,
  type CalendarSyncConflictCode,
  type GmailSyncConflictCode,
  type IntegrationsApiClientOptions,
} from './integrations-api-client.js';
export { MemoryApiClient, type MemoryApiClientOptions } from './memory-api-client.js';
export { OAuthApiClient, OAuthConsentRequestUnavailableError, type OAuthApiClientOptions } from './oauth-api-client.js';
export { checkMemoryServiceHealth } from './memory-health.js';
export type { GetIdToken, HealthCheckResult } from './types.js';
export { UserApiClient, type UserApiClientOptions } from './user-api-client.js';
export { wakeBackendServices } from './wake-backend.js';

export {
  GMAIL_READONLY_SCOPE,
  GOOGLE_CALENDAR_EVENTS_OWNED_READONLY_SCOPE,
  GOOGLE_CALENDAR_LIST_READONLY_SCOPE,
} from '@second-memory/shared-types';

export { OAUTH_SCOPES } from '@second-memory/shared-types';

export type {
  OAuthConsentDecisionRequest,
  OAuthConsentDecisionResponse,
  OAuthConsentDetails,
  OAuthGrantListResponse,
  OAuthGrantSummary,
  OAuthScope,
} from '@second-memory/shared-types';

export type {
  CalendarListResponse,
  CalendarSyncCalendarResult,
  CalendarSyncCalendarStatus,
  CalendarSyncRequest,
  CalendarSyncResponse,
  CapturedCalendarMemory,
  CapturedEmailMemory,
  ConnectionProvider,
  ConnectionStatus,
  ConnectionSummary,
  GmailSyncRequest,
  GmailSyncResponse,
  GmailSyncStatus,
  GmailSyncStoppedReason,
  GoogleIntegration,
  ListConnectionsResponse,
  MemoryRecord,
  RemoveConnectionIntegrationResponse,
  SelectableCalendar,
  StartConnectionRequest,
  StartConnectionResponse,
  UpdateCalendarSelectionRequest,
} from '@second-memory/shared-types';

export interface ListMemoriesResponseLegacy {
  memories: import('@second-memory/shared-types').MemoryRecord[];
}
