'use client';

import { useState } from 'react';
import { useMemoryApi } from './MemoryApiProvider';
import { useCreditAction } from './useCreditAction';
import { useRecentMemories } from './useRecentMemories';

export function useNoteCapture() {
  const memoryApi = useMemoryApi();
  const recent = useRecentMemories();
  const { clearCreditError, creditError, finishCreditAction } = useCreditAction();
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function sendNote() {
    const trimmed = text.trim();
    if (!trimmed || submitting) return;

    setSubmitting(true);
    setError(null);
    clearCreditError();

    try {
      await memoryApi.createMemory({ entryType: 'self_talk', content: trimmed });
      finishCreditAction();
      setText('');
      await recent.refresh();
    } catch (sendError) {
      if (!finishCreditAction(sendError)) {
        setError(sendError instanceof Error ? sendError.message : 'Failed to save memory');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return { recent, text, setText, submitting, error: creditError ?? error, sendNote };
}
