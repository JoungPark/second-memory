import { ServiceUnavailableException } from '@nestjs/common';
import type { RequestContext } from '@second-memory/shared-types';
import {
  InsufficientIntegrationCreditsError,
  type IntegrationCreditsClient,
} from '../credits/integration-credits.client';
import { InternalMemoryClient, MemoryWriteRejectedError } from '../memory/internal-memory.client';
import { MemoryCaptureService, type MemoryCaptureSource, type MemoryCaptureState } from './memory-capture.service';

const context: RequestContext = {
  tenantId: '00000000-0000-4000-8000-000000000001',
  userId: '00000000-0000-4000-8000-000000000002',
};
const source: MemoryCaptureSource = {
  context,
  provider: 'gmail',
  externalId: 'message-1',
  sourceUrl: 'https://mail.google.com/mail/u/0/#all/message-1',
  occurredAt: '2026-12-20T10:00:00.000000Z',
  idempotencyKey: 'gmail:1234567890:message-1',
  entryType: 'email',
};

function fixture() {
  const credits = {
    charge: jest.fn().mockResolvedValue('charged'),
    refund: jest.fn().mockResolvedValue(undefined),
  };
  const memory = {
    createMemory: jest.fn().mockResolvedValue({ id: 'memory-1', createdAt: '2026-12-24T00:00:00.000Z' }),
  };
  const capture = new MemoryCaptureService(
    credits as unknown as IntegrationCreditsClient,
    memory as unknown as InternalMemoryClient,
  );
  return { capture, credits, memory };
}

function state(overrides: Partial<MemoryCaptureState> = {}): MemoryCaptureState {
  return {
    status: 'pending',
    chargeId: '00000000-0000-4000-8000-000000000003',
    ...overrides,
  };
}

describe('MemoryCaptureService', () => {
  it('persists the stable charge ID, charges, summarizes, saves content, and captures a memory in order', async () => {
    const { capture, credits, memory } = fixture();
    const events: string[] = [];
    const states: MemoryCaptureState[] = [];
    credits.charge.mockImplementation(async (_context, chargeId) => {
      events.push(`charge:${chargeId}`);
      return 'charged';
    });
    const summarize = jest.fn(async () => {
      events.push('summarize');
      return '  Generated memory  ';
    });
    memory.createMemory.mockImplementation(async () => {
      events.push('memory');
      return { id: 'memory-1', createdAt: '2026-12-24T00:00:00.000Z' };
    });
    const persist = jest.fn(async (next: MemoryCaptureState) => {
      states.push(next);
      events.push(`persist:${next.status}`);
    });

    await expect(capture.capture(source, state(), persist, summarize)).resolves.toEqual({ memoryId: 'memory-1' });
    expect(events).toEqual([
      'persist:pending',
      `charge:${state().chargeId}`,
      'summarize',
      'persist:summarized',
      'memory',
      'persist:done',
    ]);
    expect(credits.charge).toHaveBeenCalledWith(context, state().chargeId);
    expect(memory.createMemory).toHaveBeenCalledWith(context, {
      entryType: 'email',
      content: 'Generated memory',
      occurredAt: source.occurredAt,
      sourceReferences: [source.sourceUrl],
      idempotencyKey: source.idempotencyKey,
    });
    expect(states[states.length - 1]).toMatchObject({
      status: 'done',
      chargeId: state().chargeId,
      memoryId: 'memory-1',
      generatedContent: 'Generated memory',
    });
    expect(credits.refund).not.toHaveBeenCalled();
  });

  it('rotates the charge ID after a refunded charge, before retrying the charge', async () => {
    const { capture, credits } = fixture();
    credits.charge.mockResolvedValueOnce('already_refunded').mockResolvedValueOnce('charged');
    const persisted: MemoryCaptureState[] = [];
    const persist = jest.fn(async (next: MemoryCaptureState) => {
      persisted.push(next);
    });
    const summarize = jest.fn().mockResolvedValue('Memory');

    await capture.capture(source, state(), persist, summarize);
    expect(credits.charge).toHaveBeenCalledTimes(2);
    const newChargeId = credits.charge.mock.calls[1][1] as string;
    expect(newChargeId).not.toBe(state().chargeId);
    expect(newChargeId).toMatch(/^[0-9a-f-]{36}$/);
    expect(persisted[1]).toMatchObject({ status: 'pending', chargeId: newChargeId });
    expect(summarize).toHaveBeenCalledTimes(1);
  });

  it('stops before summarizing when Ask credits are insufficient', async () => {
    const { capture, credits } = fixture();
    credits.charge.mockRejectedValueOnce(new InsufficientIntegrationCreditsError(0, '2026-12-25T00:00:00.000Z'));
    const persist = jest.fn().mockResolvedValue(undefined);
    const summarize = jest.fn();

    await expect(capture.capture(source, state(), persist, summarize)).rejects.toBeInstanceOf(
      InsufficientIntegrationCreditsError,
    );
    expect(persist).toHaveBeenCalledWith({ status: 'pending', chargeId: state().chargeId });
    expect(summarize).not.toHaveBeenCalled();
    expect(credits.refund).not.toHaveBeenCalled();
  });

  it('refunds and marks failed when summarization fails or returns empty text', async () => {
    const { capture, credits, memory } = fixture();
    const persist = jest.fn().mockResolvedValue(undefined);

    await expect(
      capture.capture(
        source,
        state(),
        persist,
        jest.fn().mockRejectedValue(new ServiceUnavailableException('LLM request failed')),
      ),
    ).rejects.toThrow('LLM request failed');
    expect(credits.refund).toHaveBeenLastCalledWith(context, state().chargeId);
    expect(persist).toHaveBeenLastCalledWith({
      status: 'failed',
      chargeId: state().chargeId,
      lastError: 'llm_failed',
    });
    expect(memory.createMemory).not.toHaveBeenCalled();

    const blankCapture = fixture();
    const blankPersist = jest.fn().mockResolvedValue(undefined);
    await expect(
      blankCapture.capture.capture(source, state(), blankPersist, jest.fn().mockResolvedValue('   ')),
    ).rejects.toThrow('LLM returned an empty response');
    expect(blankCapture.credits.refund).toHaveBeenCalledWith(context, state().chargeId);
    expect(blankCapture.memory.createMemory).not.toHaveBeenCalled();
  });

  it('skips charging and summarizing when resuming a summarized record', async () => {
    const { capture, credits, memory } = fixture();
    const persist = jest.fn().mockResolvedValue(undefined);
    const summarize = jest.fn();
    const summarized = state({ status: 'summarized', generatedContent: 'Saved memory text' });

    await expect(capture.capture(source, summarized, persist, summarize)).resolves.toEqual({ memoryId: 'memory-1' });
    expect(credits.charge).not.toHaveBeenCalled();
    expect(summarize).not.toHaveBeenCalled();
    expect(memory.createMemory).toHaveBeenCalledWith(
      context,
      expect.objectContaining({ content: 'Saved memory text', idempotencyKey: source.idempotencyKey }),
    );
    expect(persist).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'done', memoryId: 'memory-1', generatedContent: 'Saved memory text' }),
    );
  });

  it('keeps summarized state for ambiguous memory failures so the next sync retries idempotently', async () => {
    const { capture, credits, memory } = fixture();
    memory.createMemory.mockRejectedValueOnce(new ServiceUnavailableException('Memory service unavailable'));
    const persist = jest.fn().mockResolvedValue(undefined);

    await expect(
      capture.capture(source, state({ status: 'summarized', generatedContent: 'Saved memory' }), persist, jest.fn()),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(credits.refund).not.toHaveBeenCalled();
    expect(persist).not.toHaveBeenLastCalledWith(expect.objectContaining({ status: 'failed' }));

    memory.createMemory.mockResolvedValueOnce({ id: 'memory-1', createdAt: '2026-12-24T00:00:00.000Z' });
    await expect(
      capture.capture(source, state({ status: 'summarized', generatedContent: 'Saved memory' }), persist, jest.fn()),
    ).resolves.toEqual({ memoryId: 'memory-1' });
    expect(credits.charge).not.toHaveBeenCalled();
    expect(memory.createMemory).toHaveBeenCalledTimes(2);
    expect(memory.createMemory.mock.calls[0][1]).toEqual(memory.createMemory.mock.calls[1][1]);
  });

  it('refunds and clears content when Memory confirms a rejection', async () => {
    const { capture, credits, memory } = fixture();
    memory.createMemory.mockRejectedValueOnce(new MemoryWriteRejectedError());
    const persist = jest.fn().mockResolvedValue(undefined);

    await expect(
      capture.capture(source, state({ status: 'summarized', generatedContent: 'Saved memory' }), persist, jest.fn()),
    ).rejects.toThrow('Memory service unavailable');
    expect(credits.refund).toHaveBeenCalledWith(context, state().chargeId);
    expect(persist).toHaveBeenLastCalledWith({
      status: 'failed',
      chargeId: state().chargeId,
      lastError: 'memory_rejected',
    });
  });

  it('returns the saved memory for an already done state without calling dependencies', async () => {
    const { capture, credits, memory } = fixture();
    const persist = jest.fn();
    await expect(
      capture.capture(source, state({ status: 'done', memoryId: 'existing-memory' }), persist, jest.fn()),
    ).resolves.toEqual({ memoryId: 'existing-memory' });
    expect(credits.charge).not.toHaveBeenCalled();
    expect(memory.createMemory).not.toHaveBeenCalled();
    expect(persist).not.toHaveBeenCalled();
  });
});
