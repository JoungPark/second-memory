export { AuthProvider, useAuth } from './auth/AuthProvider';
export { LoginButton, type LoginButtonRenderProps } from './auth/LoginButton';
export { MemoryApiProvider, useMemoryApi } from './api/MemoryApiProvider';
export { AskApiProvider, useAskApi } from './api/AskApiProvider';
export { CreditsProvider, useCredits } from './api/CreditsProvider';
export { subscribeToBrowserFocus } from './api/subscribeToBrowserFocus';
export { useAskChat, type AskChatPhase } from './api/useAskChat';
export { formatCreditReset } from './api/useCreditAction';
export { useNoteCapture } from './api/useNoteCapture';
export { useRecentMemories } from './api/useRecentMemories';
export { SharedWelcome, type SharedWelcomeProps } from './SharedWelcome';
export { type AppMode, type ChatMessage } from './AppMode';

export const uiVersion = '0.1.0';
