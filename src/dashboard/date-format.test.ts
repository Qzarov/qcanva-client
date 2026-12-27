import { describe, expect, it, vi } from 'vitest';
import { formatFileDateTime } from './file-info';
import { shortDate } from './tile-meta';

describe('dates on a wall of tiles', () => {
  it('reuse one formatter and read the same as before', () => {
    const value = '2025-10-20T09:05:00Z';
    const options = { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' } as const;
    expect(formatFileDateTime(value, 'ru')).toBe(new Date(value).toLocaleDateString('ru-RU', options));
    expect(formatFileDateTime(value, 'en')).toBe(new Date(value).toLocaleDateString('en-US', options));
    const now = new Date('2026-12-27T00:00:00Z');
    expect(shortDate(value, 'ru', now)).toMatch(/2025/);
    expect(shortDate('2026-10-20T09:05:00Z', 'ru', now)).not.toMatch(/2026/);

    const made = vi.spyOn(Intl, 'DateTimeFormat');
    for (let i = 0; i < 50; i += 1) {
      formatFileDateTime(value, 'ru');
      shortDate(value, 'ru', now);
    }
    expect(made).not.toHaveBeenCalled();
    made.mockRestore();
  });
});
