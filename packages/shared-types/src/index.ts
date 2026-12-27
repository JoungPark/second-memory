export * from './connections';
export * from './credits';
export * from './integrations';

export type MemoryId = string;

export const ENTRY_TYPES = ['note', 'self_talk', 'conversation_summary', 'email', 'calendar_event'] as const;
export type EntryType = (typeof ENTRY_TYPES)[number];

export interface MemoryRecord {
  id: MemoryId;
  userId: string;
  content: string;
  createdAt: string;
}

export interface MemoryContextItem {
  id: string;
  entryType: EntryType;
  content: string;
  occurredAt: string;
}

export interface FetchMemoriesByIdsRequest {
  memoryIds: string[];
}

export interface FetchMemoriesByIdsResponse {
  memories: MemoryContextItem[];
}

export interface CreateMemoryRequest {
  entryType: 'note' | 'self_talk';
  content: string;
  occurredAt?: string;
  tags?: string[];
  idempotencyKey?: string;
  includeContext?: boolean;
}

export interface CreateInternalMemoryRequest {
  entryType: 'conversation_summary' | 'email' | 'calendar_event';
  content: string;
  occurredAt?: string;
  sourceReferences?: string[];
  idempotencyKey?: string;
}

export interface CreateMemoryResponse {
  id: string;
  createdAt: string;
  relatedMemories?: SearchMemoryResult[];
}

export interface UpdateInternalMemoryRequest {
  content: string;
  occurredAt?: string;
  sourceReferences?: string[];
}

export interface UpdateInternalMemoryResponse {
  id: string;
}

export interface ListMemoriesQuery {
  from?: string;
  to?: string;
  entryType?: EntryType;
  keyword?: string;
  cursor?: string;
  pageSize?: number;
}

export interface MemoryListItem {
  id: string;
  entryType: EntryType;
  content: string;
  occurredAt: string;
  createdAt: string;
  tags?: string[];
}

export interface ListMemoriesResponse {
  items: MemoryListItem[];
  nextCursor?: string;
}

export interface SearchMemoriesRequest {
  query: string;
  topK?: number;
  filters?: {
    from?: string;
    to?: string;
    entryType?: EntryType;
  };
}

export interface SearchMemoryResult {
  id: string;
  entryType: EntryType;
  content: string;
  occurredAt: string;
  score: number;
}

export interface SearchMemoriesResponse {
  results: SearchMemoryResult[];
}

export interface ResolveIdentityRequest {
  idToken: string;
}

export interface ResolveIdentityResponse {
  tenantId: string;
  userId: string;
}

export interface RequestContext {
  tenantId: string;
  userId: string;
}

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

export const MEMORY_WRITE_REJECTED = 'MEMORY_WRITE_REJECTED';

export interface AskCloseRequest {
  sessionId: string;
}

export const EMBEDDING_QUEUE_NAME = 'embedding-jobs' as const;
export const EMBEDDING_JOB_NAME = 'embed-entry' as const;

export interface EmbeddingJobPayload {
  entryId: string;
  tenantId: string;
  userId: string;
  content: string;
}
