import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { CreditsClientService } from '@second-memory/nest-credits';
import type { RequestContext } from '@second-memory/shared-types';
import { OpenAiCompatibleService } from '../llm/openai-compatible.service';
import { MemoryClientService, SummaryWriteRejectedError } from '../memory/memory-client.service';
import { SessionStore, type SessionState, type SessionTransaction } from '../sessions/session-store';
import { AskService } from './ask.service';

describe('AskService', () => {
  let service: AskService;
  let memoryClient: jest.Mocked<MemoryClientService>;
  let sessionStore: jest.Mocked<SessionStore>;
  let state: SessionState;
  let credits: { charge: jest.Mock; refund: jest.Mock };
  const save = jest.fn().mockResolvedValue(undefined);
  const remove = jest.fn().mockResolvedValue(undefined);
  let llmService: jest.Mocked<OpenAiCompatibleService>;

  const context: RequestContext = {
    tenantId: 'tenant-1',
    userId: 'user-1',
  };

  const session = {
    sessionId: 'session-1',
    tenantId: 'tenant-1',
    userId: 'user-1',
    turns: [],
    expiresAt: Date.now() + 3600000,
  };

  beforeEach(async () => {
    memoryClient = {
      searchMemories: jest.fn(),
      getMemoriesByIds: jest.fn(),
      createInternalMemory: jest.fn(),
      summaryBySession: jest.fn().mockResolvedValue(null),
    } as unknown as jest.Mocked<MemoryClientService>;

    state = { ...session, turns: [] };
    credits = { charge: jest.fn().mockResolvedValue('ask-charge'), refund: jest.fn().mockResolvedValue(undefined) };
    save.mockClear();
    remove.mockClear();
    sessionStore = {
      withSession: jest.fn(
        (
          _context: RequestContext,
          _id: string | undefined,
          operation: (session: SessionTransaction) => Promise<unknown>,
        ) => operation({ state, save, remove }),
      ) as jest.Mocked<SessionStore>['withSession'],
      deleteSession: jest.fn(),
    };

    llmService = {
      chat: jest.fn(),
    } as unknown as jest.Mocked<OpenAiCompatibleService>;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AskService,
        { provide: CreditsClientService, useValue: credits },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string, defaultValue?: unknown) => {
              if (key === 'confidenceThreshold') {
                return 0.35;
              }

              return defaultValue;
            }),
          },
        },
        {
          provide: MemoryClientService,
          useValue: memoryClient,
        },
        {
          provide: SessionStore,
          useValue: sessionStore,
        },
        {
          provide: OpenAiCompatibleService,
          useValue: llmService,
        },
      ],
    }).compile();

    service = module.get(AskService);
  });

  it('returns a grounded answer with citations and confidence', async () => {
    memoryClient.searchMemories.mockResolvedValue({
      results: [
        {
          id: 'memory-1',
          entryType: 'note',
          content: 'I visited Kyoto in spring.',
          occurredAt: '2026-01-15T00:00:00.000Z',
          score: 0.8,
        },
      ],
    });
    llmService.chat.mockResolvedValue({
      content: 'You visited Kyoto in spring. [id=memory-1]',
    });

    const response = await service.sendMessage(context, {
      message: 'Where did I travel?',
    });

    expect(response.sessionId).toBe('session-1');
    expect(response.answer).toContain('Kyoto');
    expect(response.citations).toHaveLength(1);
    expect(response.citations[0]?.memoryId).toBe('memory-1');
    expect(response.confidence).toBe(0.8);
    expect(response.lowConfidenceFlag).toBe(false);
    expect(save).toHaveBeenCalledTimes(1);
    expect(credits.charge).toHaveBeenCalledWith(context, 'ask_message');
    expect(credits.charge.mock.invocationCallOrder[0]).toBeLessThan(
      sessionStore.withSession.mock.invocationCallOrder[0],
    );
    expect(credits.refund).not.toHaveBeenCalled();
    expect(state.turns).toEqual([
      { role: 'user', content: 'Where did I travel?' },
      {
        role: 'assistant',
        content: 'You visited Kyoto in spring. [id=memory-1]',
        citedMemoryIds: ['memory-1'],
      },
    ]);
  });

  it('flags low confidence when retrieval scores are weak', async () => {
    memoryClient.searchMemories.mockResolvedValue({
      results: [
        {
          id: 'memory-2',
          entryType: 'self_talk',
          content: 'Maybe I should learn piano.',
          occurredAt: '2026-02-01T00:00:00.000Z',
          score: 0.1,
        },
      ],
    });
    llmService.chat.mockResolvedValue({
      content: 'I am not sure based on your memories.',
    });

    const response = await service.sendMessage(context, {
      message: 'What instrument did I buy?',
    });

    expect(response.confidence).toBe(0.1);
    expect(response.lowConfidenceFlag).toBe(true);
  });

  it('reuses an existing session when sessionId is provided', async () => {
    state = {
      ...session,
      turns: [{ role: 'user', content: 'Earlier question' }],
    };
    memoryClient.searchMemories.mockResolvedValue({ results: [] });
    llmService.chat.mockResolvedValue({ content: 'No matching memories.' });

    await service.sendMessage(context, {
      sessionId: 'session-1',
      message: 'Follow up question',
    });

    expect(sessionStore.withSession).toHaveBeenCalledWith(context, 'session-1', expect.any(Function));
    expect(llmService.chat).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ role: 'user', content: 'Earlier question' }),
        expect.objectContaining({
          role: 'user',
          content: 'Follow up question',
        }),
      ]),
    );
  });

  it('uses user-injected memories on the first turn without running search', async () => {
    const longContent = `I reflected at length about ${'my morning routine and what it means for my week. '.repeat(8)}`;
    expect(longContent.length).toBeGreaterThan(200);
    memoryClient.getMemoriesByIds.mockResolvedValue({
      memories: [
        {
          id: 'memory-1',
          entryType: 'self_talk',
          content: longContent,
          occurredAt: '2026-03-02T00:00:00.000Z',
        },
        {
          id: 'memory-2',
          entryType: 'note',
          content: 'I want to run a marathon next year.',
          occurredAt: '2026-03-01T00:00:00.000Z',
        },
      ],
    });
    llmService.chat.mockResolvedValue({ content: 'Grounded answer.' });

    const response = await service.sendMessage(context, {
      message: 'What did I notice?',
      memoryIds: ['memory-1', 'memory-1', 'memory-2'],
    });

    expect(memoryClient.getMemoriesByIds).toHaveBeenCalledWith(context, ['memory-1', 'memory-2']);
    expect(memoryClient.searchMemories).not.toHaveBeenCalled();
    expect(response.confidence).toBe(1);
    expect(response.lowConfidenceFlag).toBe(false);
    expect(response.citations.map((citation) => citation.memoryId)).toEqual(['memory-1', 'memory-2']);
    expect(response.citations[0]?.excerpt.length).toBeLessThanOrEqual(203);
    expect(state.turns).toEqual([
      { role: 'user', content: 'What did I notice?' },
      { role: 'assistant', content: 'Grounded answer.', citedMemoryIds: ['memory-1', 'memory-2'] },
    ]);
    expect(JSON.stringify(state)).not.toContain('memoryIds');

    const systemPrompt = llmService.chat.mock.calls[0]?.[0]?.[0]?.content ?? '';
    expect(systemPrompt).toContain('User-selected reference memories:');
    expect(systemPrompt).toContain('(self_talk, 2026-03-02)');
    expect(systemPrompt).toContain(longContent.trim());
  });

  it('falls back to searchMemories when injected memory IDs do not resolve', async () => {
    memoryClient.getMemoriesByIds.mockResolvedValue({ memories: [] });
    memoryClient.searchMemories.mockResolvedValue({
      results: [
        {
          id: 'memory-3',
          entryType: 'note',
          content: 'I visited Kyoto in spring.',
          occurredAt: '2026-01-15T00:00:00.000Z',
          score: 0.2,
        },
      ],
    });
    llmService.chat.mockResolvedValue({ content: 'Fallback answer.' });

    const response = await service.sendMessage(context, {
      message: 'Where did I travel?',
      memoryIds: ['missing-1', 'missing-2'],
    });

    expect(memoryClient.getMemoriesByIds).toHaveBeenCalledWith(context, ['missing-1', 'missing-2']);
    expect(memoryClient.searchMemories).toHaveBeenCalledWith(context, {
      query: 'Where did I travel?',
      topK: 5,
      filters: undefined,
    });
    expect(response.confidence).toBe(0.2);
    expect(response.lowConfidenceFlag).toBe(true);
    expect(response.citations.map((citation) => citation.memoryId)).toEqual(['memory-3']);
  });

  it('uses normal search on follow-up turns without memoryIds', async () => {
    state = {
      ...session,
      turns: [{ role: 'user', content: 'Earlier question' }],
    };
    memoryClient.searchMemories.mockResolvedValue({ results: [] });
    llmService.chat.mockResolvedValue({ content: 'Follow-up answer.' });

    await service.sendMessage(context, {
      sessionId: 'session-1',
      message: 'Follow up question',
    });

    expect(memoryClient.getMemoriesByIds).not.toHaveBeenCalled();
    expect(memoryClient.searchMemories).toHaveBeenCalledWith(context, {
      query: 'Earlier question\nFollow up question',
      topK: 5,
      filters: undefined,
    });
  });

  it('keeps earlier turns in the prompt and earlier questions in the search for third and later questions', async () => {
    state = {
      ...session,
      turns: [
        { role: 'user', content: 'First question' },
        { role: 'assistant', content: 'First answer' },
        { role: 'user', content: 'Second question' },
        { role: 'assistant', content: 'Second answer' },
      ],
    };
    memoryClient.searchMemories.mockResolvedValue({ results: [] });
    llmService.chat.mockResolvedValue({ content: 'Third answer' });

    await service.sendMessage(context, { sessionId: 'session-1', message: 'Third question' });

    const messages = llmService.chat.mock.calls[0]?.[0] ?? [];
    expect(messages.filter((message) => message.role !== 'system').map((message) => message.content)).toEqual([
      'First question',
      'First answer',
      'Second question',
      'Second answer',
      'Third question',
    ]);
    expect(memoryClient.searchMemories).toHaveBeenCalledWith(context, {
      query: 'First question\nSecond question\nThird question',
      topK: 5,
      filters: undefined,
    });
  });

  it('includes injected memory citations in ask/end source references', async () => {
    memoryClient.getMemoriesByIds.mockResolvedValue({
      memories: [
        {
          id: 'memory-1',
          entryType: 'self_talk',
          content: 'A reflection.',
          occurredAt: '2026-03-02T00:00:00.000Z',
        },
      ],
    });
    llmService.chat
      .mockResolvedValueOnce({ content: 'Answer referencing memory-1.' })
      .mockResolvedValueOnce({ content: 'Conversation summary.' });
    memoryClient.createInternalMemory.mockResolvedValue({
      id: 'summary-1',
      createdAt: '2026-03-03T00:00:00.000Z',
    });

    await service.sendMessage(context, { message: 'Tell me more.', memoryIds: ['memory-1'] });
    const ended = await service.endSession(context, { sessionId: 'session-1' });

    expect(ended.references).toEqual(['memory-1']);
    expect(memoryClient.createInternalMemory).toHaveBeenCalledWith(
      context,
      expect.objectContaining({ sourceReferences: ['memory-1'] }),
    );
  });

  it('summarizes and saves a conversation on endSession', async () => {
    state = {
      ...session,
      turns: [
        { role: 'user', content: 'Can I cancel my gym membership?' },
        {
          role: 'assistant',
          content: 'Your membership started on 2026-01-01.',
          citedMemoryIds: ['memory-1'],
        },
      ],
    };
    llmService.chat.mockResolvedValue({
      content: 'I asked about canceling my gym membership.',
    });
    memoryClient.createInternalMemory.mockResolvedValue({
      id: 'summary-1',
      createdAt: '2026-03-01T00:00:00.000Z',
    });

    const response = await service.endSession(context, {
      sessionId: 'session-1',
    });

    expect(response.summaryId).toBe('summary-1');
    expect(response.summaryText).toBe('I asked about canceling my gym membership.');
    expect(response.references).toEqual(['memory-1']);
    expect(memoryClient.createInternalMemory).toHaveBeenCalledWith(context, {
      entryType: 'conversation_summary',
      content: 'I asked about canceling my gym membership.',
      sourceReferences: ['memory-1'],
      idempotencyKey: 'session-1',
    });
    expect(remove).toHaveBeenCalledTimes(1);
    expect(credits.charge).toHaveBeenCalledTimes(1);
    expect(credits.charge).toHaveBeenCalledWith(context, 'ask_summary', undefined);
    expect(credits.refund).not.toHaveBeenCalled();
  });

  it('rejects endSession for an empty conversation', async () => {
    await expect(service.endSession(context, { sessionId: 'session-1' })).rejects.toThrow(BadRequestException);
  });

  it('reuses the generated summary after a lost save response', async () => {
    state.turns.push({ role: 'user', content: 'Earlier question' });
    llmService.chat.mockResolvedValue({ content: 'Stable summary' });
    memoryClient.createInternalMemory.mockRejectedValueOnce(new Error('Connection closed')).mockResolvedValueOnce({
      id: 'summary-1',
      createdAt: '2026-03-01T00:00:00.000Z',
    });
    const request = { sessionId: state.sessionId };
    await expect(service.endSession(context, request)).rejects.toThrow('Connection closed');
    expect(remove).not.toHaveBeenCalled();
    await expect(service.endSession(context, request)).resolves.toMatchObject({
      summaryId: 'summary-1',
    });
    expect(llmService.chat).toHaveBeenCalledTimes(1);
    expect(credits.charge).toHaveBeenLastCalledWith(context, 'ask_summary', 'ask-charge');
    expect(credits.refund).not.toHaveBeenCalled();
    expect(memoryClient.createInternalMemory.mock.calls[0]).toEqual(memoryClient.createInternalMemory.mock.calls[1]);
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('returns the saved summary after the session has closed without charging again', async () => {
    const saved = { summaryId: 'summary-1', summaryText: 'Saved summary', references: [] };
    sessionStore.withSession.mockRejectedValueOnce(new NotFoundException());
    memoryClient.summaryBySession.mockResolvedValueOnce(saved);
    await expect(service.endSession(context, { sessionId: 'session-1' })).resolves.toEqual(saved);
    expect(memoryClient.summaryBySession).toHaveBeenCalledWith(context, 'session-1');
    expect(credits.charge).not.toHaveBeenCalled();
  });

  it('refunds a failed chat call before saving a reply', async () => {
    memoryClient.searchMemories.mockResolvedValue({ results: [] });
    llmService.chat.mockRejectedValueOnce(new Error('Provider unavailable'));
    await expect(service.sendMessage(context, { message: 'Message' })).rejects.toThrow('Provider unavailable');
    expect(save).not.toHaveBeenCalled();
    expect(credits.refund).toHaveBeenCalledWith(context, 'ask-charge');
  });

  it('refunds a summary when Memory confirms it rejected the write', async () => {
    state.turns.push({ role: 'user', content: 'Earlier question' });
    llmService.chat.mockResolvedValue({ content: 'Summary' });
    memoryClient.createInternalMemory.mockRejectedValueOnce(new SummaryWriteRejectedError());
    await expect(service.endSession(context, { sessionId: 'session-1' })).rejects.toThrow('Memory service unavailable');
    expect(credits.refund).toHaveBeenCalledWith(context, 'ask-charge');
    expect(remove).not.toHaveBeenCalled();
  });

  it('discards a session on closeSession', async () => {
    await service.closeSession(context, { sessionId: 'session-1' });

    expect(sessionStore.deleteSession).toHaveBeenCalledWith(context, 'session-1');
  });
});
