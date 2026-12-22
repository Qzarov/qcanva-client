// @vitest-environment jsdom
import { computed, getCurrentScope, onScopeDispose, ref } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ live: 0, own: 'own' as string, setMode: vi.fn() }));
vi.mock('./useLocalNode', () => ({
  useLocalNode: () => ({ ownership: { value: h.own }, nodeId: { value: 'n1' }, info: { value: null } }),
}));
vi.mock('../storage-control/useStorageControl', async (orig) => {
  const actual = await orig<typeof import('../storage-control/useStorageControl')>();
  return {
    ...actual,
    useStorageControl: () => {
      h.live += 1;
      if (getCurrentScope()) onScopeDispose(() => { h.live -= 1; });
      return {
        rows: computed(() => []), places: computed(() => []), quota: ref(null), loading: ref(false), error: ref(null),
        setMode: h.setMode, refresh: vi.fn(),
      };
    },
  };
});

import { __resetStorageFlowForTests, holdStorage, useStorageFlow } from './storageFlow';

afterEach(() => { __resetStorageFlowForTests(); h.live = 0; h.own = 'own'; });

describe('storageFlow', () => {
  it('storageFlow_releases_hold_when_service_not_owned', async () => {
    h.own = 'other';
    holdStorage(); // the menu item takes the hold before the menu closes
    expect(h.live).toBe(1);
    await useStorageFlow().request('folder:f1', 'on');
    expect(h.live).toBe(0);
  });

  it('releases the hold when a confirmed change meets a service that changed hands', async () => {
    h.own = 'other';
    const flow = useStorageFlow();
    holdStorage();
    await flow.request('folder:f1', 'off');
    expect(h.live).toBe(0);
  });
});
