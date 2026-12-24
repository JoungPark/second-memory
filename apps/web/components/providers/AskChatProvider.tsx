'use client';

import { useAskChat } from '@second-memory/ui';
import { createContext, useContext, useState, type ReactNode } from 'react';

type AskChatContextValue = ReturnType<typeof useAskChat> & {
  text: string;
  setText: (text: string) => void;
};

const AskChatContext = createContext<AskChatContextValue | null>(null);

export function AskChatProvider({ children }: { children: ReactNode }) {
  const chat = useAskChat();
  const [text, setText] = useState('');

  return <AskChatContext.Provider value={{ ...chat, text, setText }}>{children}</AskChatContext.Provider>;
}

export function useAskChatState(): AskChatContextValue {
  const context = useContext(AskChatContext);
  if (!context) {
    throw new Error('useAskChatState must be used within an AskChatProvider');
  }

  return context;
}
