'use client';

import type { EntryType, SearchMemoryResult } from '@second-memory/shared-types';
import { useState } from 'react';
import { useMemoryApi } from './MemoryApiProvider';
import { useCreditAction } from './useCreditAction';
import { useRecentMemories } from './useRecentMemories';

export interface CapturedNote {
  id: string;
  createdAt: string;
  content: string;
  entryType: Extract<EntryType, 'self_talk'>;
  relatedMemories: SearchMemoryResult[];
}

export function useNoteCapture() {
  const memoryApi = useMemoryApi();
  const recent = useRecentMemories();
  const { clearCreditError, creditError, finishCreditAction } = useCreditAction();
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function sendNote(): Promise<CapturedNote | null> {
    const trimmed = text.trim();
    if (!trimmed || submitting) return null;

    setSubmitting(true);
    setError(null);
    clearCreditError();

    try {
      const response = await memoryApi.createMemory({
        entryType: 'self_talk',
        content: trimmed,
        includeContext: true,
      });
      finishCreditAction();
      setText('');
      await recent.refresh();
      return {
        id: response.id,
        createdAt: response.createdAt,
        content: trimmed,
        entryType: 'self_talk',
        relatedMemories: response.relatedMemories ?? [],
      };
    } catch (sendError) {
      if (!finishCreditAction(sendError)) {
        setError(sendError instanceof Error ? sendError.message : 'Failed to save memory');
      }
      return null;
    } finally {
      setSubmitting(false);
    }
  }

  return { recent, text, setText, submitting, error: creditError ?? error, sendNote };
}
