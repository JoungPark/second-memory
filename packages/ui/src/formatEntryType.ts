import type { EntryType } from '@second-memory/shared-types';

const ENTRY_TYPE_LABELS: Record<EntryType, string> = {
  note: 'Note',
  self_talk: 'Self-talk',
  conversation_summary: 'Summary',
  email: 'Email',
  calendar_event: 'Calendar event',
};

export function formatEntryType(entryType: EntryType): string {
  return ENTRY_TYPE_LABELS[entryType] ?? entryType;
}
