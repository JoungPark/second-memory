import type { EntryType, SearchMemoriesRequest } from './memory';

export interface AskCitation {
  memoryId: string;
  entryType: EntryType;
  excerpt: string;
}

export interface AskMessageRequest {
  sessionId?: string;
  message: string;
  topK?: number;
  filters?: SearchMemoriesRequest['filters'];
  memoryIds?: string[];
}

export interface AskMessageResponse {
  sessionId: string;
  answer: string;
  citations: AskCitation[];
  confidence: number;
  lowConfidenceFlag: boolean;
}

export interface AskEndRequest {
  sessionId: string;
}

export interface AskEndResponse {
  summaryId: string;
  summaryText: string;
  references: string[];
}

export interface SummaryBySessionResponse {
  summary: AskEndResponse | null;
}

export interface AskCloseRequest {
  sessionId: string;
}
