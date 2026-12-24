import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateInternalMemoryDto, CreateMemoryDto, ListMemoriesQueryDto, SearchMemoriesDto } from './memory.dto';

async function errorsFor<T extends object>(type: new () => T, payload: object) {
  return validate(plainToInstance(type, payload));
}

describe('memory DTO entry types', () => {
  it('accepts email only for internal create', async () => {
    await expect(errorsFor(CreateInternalMemoryDto, { entryType: 'email', content: 'Email memory' })).resolves.toEqual(
      [],
    );
    await expect(
      errorsFor(CreateInternalMemoryDto, { entryType: 'conversation_summary', content: 'Summary' }),
    ).resolves.toEqual([]);
    await expect(
      errorsFor(CreateInternalMemoryDto, { entryType: 'note', content: 'Not internal' }),
    ).resolves.toHaveLength(1);
    await expect(errorsFor(CreateMemoryDto, { entryType: 'email', content: 'Not public' })).resolves.toHaveLength(1);
  });

  it('accepts email in list and internal search filters', async () => {
    await expect(errorsFor(ListMemoriesQueryDto, { entryType: 'email' })).resolves.toEqual([]);
    await expect(
      errorsFor(SearchMemoriesDto, { query: 'find this', filters: { entryType: 'email' } }),
    ).resolves.toEqual([]);
    await expect(errorsFor(ListMemoriesQueryDto, { entryType: 'slack' })).resolves.toHaveLength(1);
    await expect(
      errorsFor(SearchMemoriesDto, { query: 'find this', filters: { entryType: 'slack' } }),
    ).resolves.toHaveLength(1);
  });
});
