import { describe, expect, it } from 'vitest';
import { spaceOwnerInitials, spaceOwnerLabel } from './useSpaceOwners';

const t = ((key: string) => (key === 'spaceOwnerIs' ? 'Владелец: {name}' : key)) as Parameters<typeof spaceOwnerLabel>[2];

describe('space owner mark', () => {
  it('names the owner and takes initials', () => {
    expect(spaceOwnerLabel(true, null, t)).toBe('spaceOwnerYou');
    expect(spaceOwnerLabel(false, 'Аня', t)).toBe('Владелец: Аня');
    expect(spaceOwnerLabel(false, null, t)).toBe('Владелец: spaceOwnerUnknown');
    expect(spaceOwnerInitials('Аня Петрова', 2)).toBe('АП');
  });
});
