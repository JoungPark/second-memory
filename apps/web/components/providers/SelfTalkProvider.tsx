'use client';

import { useNoteCapture, type CapturedNote } from '@second-memory/ui';
import { createContext, useContext, useState, type ReactNode } from 'react';

export type RelatedMemoriesCard = {
  savedNote: CapturedNote;
};

type SelfTalkContextValue = {
  text: string;
  setText: (text: string) => void;
  submitting: boolean;
  error: string | null;
  relatedCard: RelatedMemoriesCard | null;
  save: () => Promise<void>;
  dismissRelated: () => void;
};

const SelfTalkContext = createContext<SelfTalkContextValue | null>(null);

export function SelfTalkProvider({ children }: { children: ReactNode }) {
  const { text, setText, submitting, error, sendNote } = useNoteCapture();
  const [relatedCard, setRelatedCard] = useState<RelatedMemoriesCard | null>(null);

  async function save(): Promise<void> {
    const saved = await sendNote();
    if (!saved) {
      return;
    }

    setRelatedCard(saved.relatedMemories.length > 0 ? { savedNote: saved } : null);
  }

  function dismissRelated(): void {
    setRelatedCard(null);
  }

  const value: SelfTalkContextValue = {
    text,
    setText,
    submitting,
    error,
    relatedCard,
    save,
    dismissRelated,
  };

  return <SelfTalkContext.Provider value={value}>{children}</SelfTalkContext.Provider>;
}

export function useSelfTalkState(): SelfTalkContextValue {
  const context = useContext(SelfTalkContext);
  if (!context) {
    throw new Error('useSelfTalkState must be used within a SelfTalkProvider');
  }

  return context;
}
