import { describe, expect, it } from 'vitest';
import { parseInlineBold } from './parseInlineBold';

describe('parseInlineBold', () => {
  it('returns a single plain segment when there is no bold markup', () => {
    expect(parseInlineBold('Just plain text.')).toEqual([{ text: 'Just plain text.', bold: false }]);
  });

  it('splits bold spans from surrounding text', () => {
    expect(parseInlineBold('Keep **this** and **that** in mind.')).toEqual([
      { text: 'Keep ', bold: false },
      { text: 'this', bold: true },
      { text: ' and ', bold: false },
      { text: 'that', bold: true },
      { text: ' in mind.', bold: false },
    ]);
  });

  it('handles bold at the start and end of the text', () => {
    expect(parseInlineBold('**Start** middle **end**')).toEqual([
      { text: 'Start', bold: true },
      { text: ' middle ', bold: false },
      { text: 'end', bold: true },
    ]);
  });

  it('leaves unmatched markers as literal text', () => {
    expect(parseInlineBold('2 ** 3 is 8')).toEqual([{ text: '2 ** 3 is 8', bold: false }]);
    expect(parseInlineBold('**unclosed')).toEqual([{ text: '**unclosed', bold: false }]);
    expect(parseInlineBold('a ** b ** c')).toEqual([
      { text: 'a ', bold: false },
      { text: ' b ', bold: true },
      { text: ' c', bold: false },
    ]);
  });

  it('returns an empty list for empty text', () => {
    expect(parseInlineBold('')).toEqual([]);
  });
});
