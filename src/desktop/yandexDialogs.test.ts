// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';

const h = vi.hoisted(() => ({ getSafety: vi.fn(), getStorageMap: vi.fn(), getLogoutImpact: vi.fn(), listExternalMounts: vi.fn() }));
vi.mock('../api/drive', async (orig) => ({ ...(await orig<typeof import('../api/drive')>()), driveApi: h }));
vi.mock('./useLocalNode', () => ({ useLocalNode: () => ({ nodeId: ref('pc'), held: ref([]) }) }));

import { useI18n } from '../composables/useI18n';
import DisconnectBody from '../components/storage-control/DisconnectBody.vue';
import LogoutSyncDialog from './LogoutSyncDialog.vue';

const SENTENCE = 'В папке «Фото» 4 файла: не удалось проверить, все ли дошли до Яндекс Диска.';
const RULE = { mode: 'device_only', allowSingleCopy: false };
const global = { stubs: { UiModal: { template: '<div><slot /></div>' }, RouterLink: true } };

describe('signing out and disconnecting with a Yandex Disk folder', () => {
  beforeEach(() => {
    useI18n().setLocale('ru');
    const empty = { files: 0, bytes: 0, sample: [] };
    h.getLogoutImpact.mockResolvedValue({ toZero: empty, belowRequired: empty, truncated: false });
    h.getSafety.mockResolvedValue({ deviceOnlyFiles: 4, notOnHub: { devices: [] } });
    h.listExternalMounts.mockResolvedValue({ mounts: [{ provider: 'yandex', folderId: 'ya' }] });
    h.getStorageMap.mockResolvedValue({ folders: [{ folderId: 'ya', name: 'Фото', parentId: null, effectiveHubRule: RULE, files: 4, onHubFiles: 0, unsafeFiles: 0, devices: [{ nodeId: 'pc', onlyHereFiles: 4 }] }] });
  });

  it('sign-out names the folder and the button says «всё равно»', async () => {
    const w = mount(LogoutSyncDialog, { global });
    await flushPromises();
    expect(w.get('[data-logout-yandex]').text()).toBe(SENTENCE);
    expect(w.get('[data-logout-stop]').text()).toBe(useI18n().t('dskDisconnectAnyway'));
  });

  it('disconnect does the same, also next to the hub\'s list', async () => {
    h.getLogoutImpact.mockResolvedValue({
      belowRequired: { files: 0, bytes: 0, sample: [] }, truncated: false,
      toZero: { files: 1, bytes: 10, sample: [{ fileId: 'i', name: 'a.jpg', path: '/a.jpg', copiesAfter: 0, required: 2 }] },
    });
    const w = mount(DisconnectBody, { props: { root: '/x', nodeId: 'pc' }, global });
    await flushPromises();
    expect(w.find('[data-logout-impact]').exists()).toBe(true);
    expect(w.get('[data-pc-disconnect-yandex]').text()).toBe(SENTENCE);
    expect(w.get('[data-pc-disconnect-go]').text()).toBe(useI18n().t('dskDisconnectAnyway'));
  });

  it('says nothing new about a connected folder without the rule', async () => {
    h.getStorageMap.mockResolvedValue({ folders: [{ folderId: 'ya', name: 'Фото', parentId: null, files: 4, onHubFiles: 0, devices: [{ nodeId: 'pc', onlyHereFiles: 4 }] }] });
    h.listExternalMounts.mockClear();
    const w = mount(DisconnectBody, { props: { root: '/x', nodeId: 'pc' }, global });
    await flushPromises();
    expect(w.find('[data-pc-disconnect-yandex]').exists()).toBe(false);
    expect(h.listExternalMounts).not.toHaveBeenCalled();
  });

  it.each([
    ['disconnect', DisconnectBody, '[data-pc-disconnect-go]', '[data-pc-disconnect-checking]'],
    ['sign-out', LogoutSyncDialog, '[data-logout-anyway]', '[data-logout-checking]'],
  ] as const)('%s waits for the check also next to the hub\'s list, and says so', async (_name, dialog, button, status) => {
    h.getLogoutImpact.mockResolvedValue({
      belowRequired: { files: 0, bytes: 0, sample: [] }, truncated: false,
      toZero: { files: 1, bytes: 10, sample: [{ fileId: 'i', name: 'a.jpg', path: '/a.jpg', copiesAfter: 0, required: 2 }] },
    });
    let answer: (v: unknown) => void = () => {};
    h.getStorageMap.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const w = mount(dialog, { props: { root: '/x', nodeId: 'pc' }, global });
    await flushPromises();
    expect(w.get(button).attributes('disabled')).toBeDefined();
    expect(w.get(status).attributes('role')).toBe('status');
    expect(w.get(status).text()).toBe(useI18n().t('qcDialogChecking'));
    answer({ folders: [] });
    await flushPromises();
    expect(w.get(button).attributes('disabled')).toBeUndefined();
    expect(w.get(status).text()).toBe('');
  });
});
