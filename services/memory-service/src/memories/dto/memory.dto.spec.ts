import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  CreateInternalMemoryDto,
  CreateMemoryDto,
  ListMemoriesQueryDto,
  SearchMemoriesDto,
  UpdateInternalMemoryDto,
} from './memory.dto';

async function errorsFor<T extends object>(type: new () => T, payload: object) {
  return validate(plainToInstance(type, payload), { whitelist: true, forbidNonWhitelisted: true });
}

describe('memory DTO entry types', () => {
  it('accepts internal entry types only for internal create', async () => {
    await expect(errorsFor(CreateInternalMemoryDto, { entryType: 'email', content: 'Email memory' })).resolves.toEqual(
      [],
    );
    await expect(
      errorsFor(CreateInternalMemoryDto, { entryType: 'conversation_summary', content: 'Summary' }),
    ).resolves.toEqual([]);
    await expect(
      errorsFor(CreateInternalMemoryDto, { entryType: 'calendar_event', content: 'Calendar event memory' }),
    ).resolves.toEqual([]);
    await expect(
      errorsFor(CreateInternalMemoryDto, { entryType: 'note', content: 'Not internal' }),
    ).resolves.toHaveLength(1);
    await expect(errorsFor(CreateMemoryDto, { entryType: 'email', content: 'Not external' })).resolves.toHaveLength(1);
    await expect(
      errorsFor(CreateMemoryDto, { entryType: 'calendar_event', content: 'Not external' }),
    ).resolves.toHaveLength(1);
  });

  it('accepts email and calendar_event in list and internal search filters', async () => {
    for (const entryType of ['email', 'calendar_event']) {
      await expect(errorsFor(ListMemoriesQueryDto, { entryType })).resolves.toEqual([]);
      await expect(errorsFor(SearchMemoriesDto, { query: 'find this', filters: { entryType } })).resolves.toEqual([]);
    }
    await expect(errorsFor(ListMemoriesQueryDto, { entryType: 'slack' })).resolves.toHaveLength(1);
    await expect(
      errorsFor(SearchMemoriesDto, { query: 'find this', filters: { entryType: 'slack' } }),
    ).resolves.toHaveLength(1);
  });
});

describe('UpdateInternalMemoryDto', () => {
  it('accepts content with optional occurredAt and sourceReferences', async () => {
    await expect(errorsFor(UpdateInternalMemoryDto, { content: 'Updated memory' })).resolves.toEqual([]);
    await expect(
      errorsFor(UpdateInternalMemoryDto, {
        content: 'Updated memory',
        occurredAt: '2026-12-29T09:00:00.000Z',
        sourceReferences: ['https://calendar.google.com/event'],
      }),
    ).resolves.toEqual([]);
  });

  it('rejects empty content, invalid dates, and attempts to change immutable fields', async () => {
    await expect(errorsFor(UpdateInternalMemoryDto, { content: '' })).resolves.toHaveLength(1);
    await expect(
      errorsFor(UpdateInternalMemoryDto, { content: 'Updated memory', occurredAt: 'not-a-date' }),
    ).resolves.toHaveLength(1);
    await expect(
      errorsFor(UpdateInternalMemoryDto, { content: 'Updated memory', entryType: 'note' }),
    ).resolves.toHaveLength(1);
    await expect(
      errorsFor(UpdateInternalMemoryDto, { content: 'Updated memory', idempotencyKey: 'new-key' }),
    ).resolves.toHaveLength(1);
  });
});
