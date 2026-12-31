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

export interface CreateMcpMemoryRequest {
  content: string;
  idempotencyKey?: string;
}

export type CreateMcpMemoryResponse = CreateMemoryResponse;

export interface SearchMcpMemoriesRequest {
  query: string;
  topK?: number;
}

export type SearchMcpMemoriesResponse = SearchMemoriesResponse;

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

export const MEMORY_WRITE_REJECTED = 'MEMORY_WRITE_REJECTED';

export const EMBEDDING_QUEUE_NAME = 'embedding-jobs' as const;
export const EMBEDDING_JOB_NAME = 'embed-entry' as const;

export interface EmbeddingJobPayload {
  entryId: string;
  tenantId: string;
  userId: string;
  content: string;
}
