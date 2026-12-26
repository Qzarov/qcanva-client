import { flushPromises } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedMountsApi } from '../api/sharedMounts';
import { resetSpaceOwners, spaceOwnerInitials, useSpaceOwners } from './useSpaceOwners';

vi.mock('../api/client', async (load) => ({ ...(await load<object>()), isAuthenticated: () => true }));

describe('useSpaceOwners', () => {
  beforeEach(() => { resetSpaceOwners(); vi.restoreAllMocks(); });

  it('asks once for every foreign owner, never per Space, and not at all for own ones', async () => {
    const incoming = vi.spyOn(sharedMountsApi, 'incoming')
      .mockResolvedValue({ items: [{ owner: { id: 'u2', name: 'Аня Петрова' } }] } as never);
    const owners = useSpaceOwners();
    owners.ensure([{ role: 'owner', ownerId: 'me' }]);
    expect(incoming).not.toHaveBeenCalled();
    owners.ensure([{ role: 'viewer', ownerId: 'u2' }, { role: 'editor', ownerId: 'u3' }]);
    owners.ensure([{ role: 'viewer', ownerId: 'u2' }]);
    await flushPromises();
    expect(incoming).toHaveBeenCalledTimes(1);
    expect(owners.ownerNameOf({ ownerId: 'u2' })).toBe('Аня Петрова');
    expect(owners.ownerNameOf({ ownerId: 'u3' })).toBeNull();
    expect(spaceOwnerInitials('Аня Петрова', 2)).toBe('АП');
  });
});
