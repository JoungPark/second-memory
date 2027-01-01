import type { SearchMemoryResult } from '@second-memory/shared-types';
import type { SessionTurn } from '../sessions/session-repository';

const EXCERPT_MAX_LENGTH = 200;
const PROMPT_MEMORY_MAX_LENGTH = 2000;

export function buildSystemPrompt(options: {
  memories: SearchMemoryResult[];
  lowConfidence: boolean;
  injectedContext?: boolean;
}): string {
  const groundingBlock = options.injectedContext
    ? formatInjectedContextBlock(options.memories)
    : formatGroundingBlock(options.memories);
  const lowConfidenceGuidance = options.lowConfidence
    ? 'Retrieval confidence is low. Avoid presenting new details as facts, but still use the earlier messages and answers in this conversation.'
    : 'Answer directly when the retrieved memories or the conversation provide enough evidence.';
  const contextGuidance = options.injectedContext
    ? 'The reference context below was explicitly selected by the user for this question. Treat it as primary evidence and keep it separate from the user question that follows in the conversation.'
    : 'Answer using retrieved memories, the earlier messages and answers in this conversation, and information provided by the user.';

  return [
    'You are a personal memory assistant for Second Memory.',
    contextGuidance,
    'Earlier messages and answers in this conversation are valid context for follow-up questions.',
    'If neither the memories nor the conversation contain enough evidence, ask a clarifying question.',
    'Never fabricate dates, events, or details that are not supported by the memories or the conversation.',
    lowConfidenceGuidance,
    '',
    groundingBlock,
  ].join('\n');
}

export function formatInjectedContextBlock(memories: SearchMemoryResult[]): string {
  if (memories.length === 0) {
    return 'User-selected reference memories:\n- None.';
  }

  const lines = memories.map((memory) => {
    const date = memory.occurredAt.slice(0, 10);
    return `- [id=${memory.id}] (${memory.entryType}, ${date}): "${truncateExcerpt(memory.content, PROMPT_MEMORY_MAX_LENGTH)}"`;
  });

  return ['User-selected reference memories:', ...lines].join('\n');
}

export function formatGroundingBlock(memories: SearchMemoryResult[]): string {
  if (memories.length === 0) {
    return 'Retrieved memories:\n- None matched the query.';
  }

  const lines = memories.map((memory) => {
    const date = memory.occurredAt.slice(0, 10);
    return `- [id=${memory.id}] (${memory.entryType}, ${date}): "${truncateExcerpt(memory.content, PROMPT_MEMORY_MAX_LENGTH)}"`;
  });

  return ['Retrieved memories:', ...lines].join('\n');
}

export function truncateExcerpt(content: string, maxLength = EXCERPT_MAX_LENGTH): string {
  const normalized = content.replace(/\s+/g, ' ').trim();

  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, maxLength - 3)}...`;
}

export function buildSummaryPrompt(turns: SessionTurn[]): string {
  const transcript = turns.map((turn) => `${turn.role === 'user' ? 'User' : 'Assistant'}: ${turn.content}`).join('\n');

  return [
    'You are summarizing a personal memory assistant conversation for Second Memory.',
    "Write a concise first-person summary from the user's perspective.",
    'Capture the main topic, key facts discussed, and any decisions or outcomes.',
    'Do not invent details that were not part of the conversation.',
    'Return only the summary text with no preamble or labels.',
    '',
    'Conversation:',
    transcript,
  ].join('\n');
}
