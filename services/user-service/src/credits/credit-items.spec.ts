import { creditField } from './credit-items';

describe('creditField', () => {
  it('maps integration_memory charges to the Ask balance', () => {
    expect(creditField('integration_memory')).toBe('askRemaining');
    expect(creditField('ask_message')).toBe('askRemaining');
    expect(creditField('ask_summary')).toBe('askRemaining');
    expect(creditField('capture')).toBe('noteRemaining');
  });
});
