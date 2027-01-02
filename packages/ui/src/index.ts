export { AuthProvider, useAuth } from './auth/AuthProvider';
export { LoginButton, type LoginButtonRenderProps } from './auth/LoginButton';
export { MemoryApiProvider, useMemoryApi } from './api/MemoryApiProvider';
export { AskApiProvider, useAskApi } from './api/AskApiProvider';
export { CreditsProvider, useCredits } from './api/CreditsProvider';
export { IntegrationsApiProvider, useIntegrationsApi } from './api/IntegrationsApiProvider';
export { OAuthApiProvider, useOAuthApi } from './api/OAuthApiProvider';
export { useOAuthConsent } from './api/useOAuthConsent';
export { useOAuthGrants } from './api/useOAuthGrants';
export { useConnections } from './api/useConnections';
export { useCalendarConnection } from './api/useCalendarConnection';
export { formatGmailSyncNotice, type GmailSyncNotice, type GmailSyncNoticeTone } from './api/gmailSyncNotice';
export { disconnectIntegrationConfirmation } from './api/integrationDisconnectConfirmation';
export {
  formatCalendarSyncNotice,
  type CalendarSyncNotice,
  type CalendarSyncNoticeTone,
} from './api/calendarSyncNotice';
export { connectionsForIntegration } from './integrations';
export { formatEntryType } from './formatEntryType';
export { parseInlineBold, type InlineBoldSegment } from './parseInlineBold';
export { subscribeToBrowserFocus } from './api/subscribeToBrowserFocus';
export { useAskChat, type AskChatPhase, type AskSendOptions, type AskSendResult } from './api/useAskChat';
export {
  PendingAskContextProvider,
  usePendingAskContext,
  type PendingAskMemory,
} from './api/PendingAskContextProvider';
export { formatCreditReset } from './api/useCreditAction';
export { useMemorySearch, type UseMemorySearchResult } from './api/useMemorySearch';
export { useNoteCapture, type CapturedNote } from './api/useNoteCapture';
export { useRecentMemories } from './api/useRecentMemories';
export { signInCopy } from './signInCopy';
export { type AppMode, type ChatMessage } from './AppMode';

export const uiVersion = '0.1.0';
