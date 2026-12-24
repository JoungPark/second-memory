import { describe, expect, it } from 'vitest';
import { formatEntryType } from './formatEntryType';

describe('formatEntryType', () => {
  it('returns readable labels including Email', () => {
    expect(formatEntryType('note')).toBe('Note');
    expect(formatEntryType('self_talk')).toBe('Self-talk');
    expect(formatEntryType('conversation_summary')).toBe('Summary');
    expect(formatEntryType('email')).toBe('Email');
  });
});
