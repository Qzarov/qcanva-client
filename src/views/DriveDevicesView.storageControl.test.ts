// @vitest-environment jsdom

import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DriveDevicesView from './DriveDevicesView.vue';
import { driveApi, type DriveDevice, type DriveSafety } from '../api/drive';
import { useI18n } from '../composables/useI18n';

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useRoute: () => ({ params: {}, path: '/drive/devices', query: {} }),
}));

vi.mock('../api/drive', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/drive')>();
  return {
    ...actual,
    driveApi: {
      ...actual.driveApi,
      listDevices: vi.fn(),
      getFolderItems: vi.fn(),
      getSafety: vi.fn(),
      getFolder: vi.fn(),
      getLostFiles: vi.fn(),
      trashLostFiles: vi.fn(),
      getSafetyFolders: vi.fn(),
    },
  };
});
vi.mock('../composables/useDocumentTitle', () => ({ useDocumentTitle: vi.fn() }));

const StorageControlStub = { template: '<div data-storage-control-stub />' };

describe('DriveDevicesView.vue behind VITE_QSPACE_STORAGE_CONTROL_ENABLED', () => {
  const { setLocale } = useI18n();
  const iso = (ms: number) => new Date(Date.now() - ms).toISOString();
  const base = { folderId: null, endpointId: null, relayUrl: null, keeper: false, createdAt: iso(86_400_000) };
  const devices = (): DriveDevice[] => [{
    ...base, id: 'dev-1', name: 'Home Server', kind: 'home', lastSeenAt: iso(5_000),
    syncStatus: { state: 'synced', pendingFiles: 0, pendingBytes: 0, lastSyncAt: iso(60_000), lastError: null, version: '0.1.0' },
    syncStatusAt: iso(5_000), defaultMode: 'full', folders: [{ folderId: null, name: null, mode: 'full' }],
  }];
  const safety = (nowhere = 0): DriveSafety => ({
    files: 10, bytes: 1024, onHub: { files: 10, bytes: 1024 },
    notOnHub: { files: nowhere, bytes: nowhere * 10, devices: [], nowhere: { files: nowhere, bytes: nowhere * 10 } },
    uploading: { files: 0, bytes: 0 },
  });
  const mounted: Array<{ unmount: () => void }> = [];

  function mountView() {
    const w = mount(DriveDevicesView, {
      global: { stubs: { StorageControl: StorageControlStub, RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } },
    });
    mounted.push(w);
    return w;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    setLocale('en');
    vi.mocked(driveApi.listDevices).mockResolvedValue(devices());
    vi.mocked(driveApi.getFolderItems).mockResolvedValue({ items: [], nextCursor: null });
    vi.mocked(driveApi.getSafety).mockResolvedValue(safety());
    vi.mocked(driveApi.getSafetyFolders).mockResolvedValue({ folders: [] });
  });
  afterEach(() => {
    for (const w of mounted.splice(0)) w.unmount();
    vi.unstubAllEnvs();
  });

  it('flag off: the old screen, no Q Control block', async () => {
    vi.stubEnv('VITE_QSPACE_STORAGE_CONTROL_ENABLED', '');
    const w = mountView();
    await flushPromises();
    expect(w.find('[data-storage-control-stub]').exists()).toBe(false);
    expect(w.find('[data-hub-card]').exists()).toBe(true);
    expect(w.find('[data-device="dev-1"] [data-sync-label]').exists()).toBe(true);
    expect(w.find('[data-device="dev-1"] [data-folders]').exists()).toBe(true);
  });

  it('flag on: the table replaces the folder cards, the rest stays', async () => {
    vi.stubEnv('VITE_QSPACE_STORAGE_CONTROL_ENABLED', '1');
    const w = mountView();
    await flushPromises();
    expect(w.find('[data-storage-control-stub]').exists()).toBe(true);
    expect(w.find('[data-hub-card]').exists()).toBe(false);
    expect(w.find('[data-device="dev-1"] [data-folders]').exists()).toBe(false);
    // Safety notices and device removal stay.
    expect(w.find('[data-safety]').exists()).toBe(true);
    await w.get('[data-device-menu-btn="dev-1"]').trigger('click');
    expect(w.find('[data-device-remove]').exists()).toBe(true);
  });

  it('flag on: lost files notice and its actions stay', async () => {
    vi.stubEnv('VITE_QSPACE_STORAGE_CONTROL_ENABLED', '1');
    vi.mocked(driveApi.getSafety).mockResolvedValue(safety(3));
    const w = mountView();
    await flushPromises();
    expect(w.find('[data-safety-notice="nowhere"] [data-lost-show-list]').exists()).toBe(true);
    expect(w.find('[data-safety-notice="nowhere"] [data-lost-trash]').exists()).toBe(true);
  });
});
