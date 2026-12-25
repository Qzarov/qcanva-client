import { describe, expect, it } from 'vitest';
import { joinFacts, shortDate } from './tile-meta';

describe('tile meta', () => {
  it('leaves out what is not known', () => {
    expect(joinFacts('12', '', null, false, '5 авг.')).toBe('12 · 5 авг.');
    expect(joinFacts(undefined)).toBe('');
  });
  it('names the year only when it is not the current one', () => {
    const now = new Date('2026-12-23T00:00:00');
    expect(shortDate('2026-08-05T10:00:00', 'ru', now)).toBe('5 авг.');
    expect(shortDate('2024-08-05T10:00:00', 'ru', now)).toContain('2024');
    expect(shortDate('nonsense', 'ru', now)).toBe('');
    expect(shortDate(null, 'ru', now)).toBe('');
  });
});
