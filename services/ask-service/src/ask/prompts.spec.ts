import { buildSystemPrompt, formatGroundingBlock, formatInjectedContextBlock, truncateExcerpt } from './prompts';

describe('prompts', () => {
  it('labels injected context separately from retrieved memories', () => {
    const systemPrompt = buildSystemPrompt({
      memories: [
        {
          id: 'memory-1',
          entryType: 'self_talk',
          content: 'I want to sleep earlier.',
          occurredAt: '2026-03-02T00:00:00.000Z',
          score: 1,
        },
      ],
      lowConfidence: false,
      injectedContext: true,
    });

    expect(systemPrompt).toContain('User-selected reference memories:');
    expect(systemPrompt).not.toContain('Retrieved memories:');
    expect(systemPrompt).toContain('- [id=memory-1] (self_talk, 2026-03-02): "I want to sleep earlier."');
  });

  it('caps injected memory text at the shared prompt limit of 2000 characters', () => {
    const longContent = 'a'.repeat(2500);
    const block = formatInjectedContextBlock([
      {
        id: 'memory-1',
        entryType: 'self_talk',
        content: longContent,
        occurredAt: '2026-03-02T00:00:00.000Z',
        score: 1,
      },
    ]);

    expect(block).toContain('a'.repeat(1997));
    expect(block).not.toContain('a'.repeat(2000));
    expect(block).toContain('...');
  });

  it('caps grounding memory text at the shared prompt limit of 2000 characters', () => {
    const longContent = 'c'.repeat(2500);
    const block = formatGroundingBlock([
      {
        id: 'memory-2',
        entryType: 'note',
        content: longContent,
        occurredAt: '2026-03-02T00:00:00.000Z',
        score: 0.9,
      },
    ]);

    expect(block).toContain('c'.repeat(1997));
    expect(block).not.toContain('c'.repeat(2000));
    expect(block).toContain('...');
  });

  it('tells the model to use earlier conversation turns when retrieval is weak', () => {
    const systemPrompt = buildSystemPrompt({ memories: [], lowConfidence: true });

    expect(systemPrompt).toContain('Earlier messages and answers in this conversation are valid context');
    expect(systemPrompt).toContain('still use the earlier messages and answers in this conversation');
    expect(systemPrompt).toContain('neither the memories nor the conversation contain enough evidence');
  });

  it('keeps the default citation excerpt truncation at 200 characters', () => {
    expect(truncateExcerpt('b'.repeat(300))).toHaveLength(200);
  });
});
