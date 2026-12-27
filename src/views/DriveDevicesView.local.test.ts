// @vitest-environment jsdom

import { ref } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DriveDevicesView from './DriveDevicesView.vue';
import { driveApi, type DriveDevice } from '../api/drive';
import { useI18n } from '../composables/useI18n';

const node = vi.hoisted(() => ({ current: null as any }));

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useRoute: () => ({ params: {}, path: '/drive/devices', query: {} }),
}));
vi.mock('../desktop/bridge', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../desktop/bridge')>();
  return { ...actual, isStorageControlEnabled: () => true, isDesktop: () => true };
});
vi.mock('../desktop/useLocalNode', () => ({ useLocalNode: () => node.current }));
vi.mock('../components/storage-control/StorageControl.vue', () => ({ default: { template: '<div data-sc-stub />' } }));
vi.mock('../composables/useDocumentTitle', () => ({ useDocumentTitle: vi.fn() }));
vi.mock('../api/drive', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/drive')>();
  return {
    ...actual,
    driveApi: {
      ...actual.driveApi,
      listDevices: vi.fn(), getFolderItems: vi.fn(), getSafety: vi.fn(), getFolder: vi.fn(),
      getUnderReplicated: vi.fn(), getLostFiles: vi.fn(), getSafetyFolders: vi.fn(),
    },
  };
});

const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const dev = (id: string, name: string, lastSeenAgoMs: number): DriveDevice => ({
  folderId: null, endpointId: null, relayUrl: null, keeper: false, createdAt: ago(1e9),
  id, name, kind: 'pc', lastSeenAt: ago(lastSeenAgoMs), syncStatus: null, syncStatusAt: null,
} as unknown as DriveDevice);

function makeNode(state: string, over: Record<string, unknown> = {}) {
  return { state: ref(state), ownership: ref('own'), nodeId: ref('me'), statusKnown: ref(true), ...over };
}

describe('DriveDevicesView: this computer takes its connection from the local service', () => {
  const { setLocale } = useI18n();
  const mounted: Array<{ unmount: () => void }> = [];
  beforeEach(() => {
    setLocale('ru');
    vi.mocked(driveApi.listDevices).mockResolvedValue([dev('me', 'Laptop', 3 * 3600_000), dev('other', 'Home', 3 * 3600_000)]);
    vi.mocked(driveApi.getFolderItems).mockResolvedValue({ items: [], nextCursor: null });
    vi.mocked(driveApi.getSafety).mockResolvedValue(null as never);
    vi.mocked(driveApi.getSafetyFolders).mockResolvedValue({ folders: [] });
  });
  afterEach(() => { for (const w of mounted.splice(0)) w.unmount(); });

  async function conn(state: string, over: Record<string, unknown> = {}) {
    node.current = makeNode(state, over);
    const w = mount(DriveDevicesView, { global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } } });
    mounted.push(w);
    await flushPromises();
    return {
      me: w.find('[data-device="me"] [data-connection]'),
      other: w.find('[data-device="other"] [data-connection]'),
    };
  }

  it('says «На связи» while the service syncs, even if the hub saw it hours ago', async () => {
    const c = await conn('synced');
    expect(c.me.text()).toBe('На связи');
    expect(c.me.attributes('data-online')).toBe('true');
    expect(c.other.text()).toContain('Был в сети');
  });

  it('says «На паузе» for a paused service and «Не на связи» for a stopped one', async () => {
    expect((await conn('paused')).me.text()).toBe('На паузе');
    expect((await conn('service_stopped')).me.text()).toBe('Не на связи');
  });

  it('does not trust «syncing» before the first status', async () => {
    const c = await conn('syncing', { statusKnown: ref(false) });
    expect(c.me.attributes('data-online')).toBe('false');
  });

  it('leaves a computer of another account to the hub time', async () => {
    const c = await conn('synced', { ownership: ref('other') });
    expect(c.me.text()).toContain('Был в сети');
  });

  describe('the safety banner', () => {
    const safe = { files: 2, bytes: 20, onHub: { files: 2, bytes: 20 }, notOnHub: { files: 0, bytes: 0, devices: [], nowhere: { files: 0, bytes: 0 } }, uploading: { files: 0, bytes: 0 } };
    async function banner(over: Record<string, unknown>) {
      vi.mocked(driveApi.getSafety).mockResolvedValue(safe as never);
      node.current = makeNode('synced', over);
      const w = mount(DriveDevicesView, { global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } } });
      mounted.push(w);
      await flushPromises();
      return w.get('[data-safety-level]');
    }
    const held = () => ref([{ name: 'Счета', path: 'Счета', owner: 'own' }]);

    it('does not say all files are safe while a folder is held on this computer', async () => {
      const b = await banner({ held: held() });
      expect(b.attributes('data-safety-level')).toBe('attention');
      expect(b.text()).toContain('«Счета»');
      expect(b.text()).not.toContain('Все файлы в сохранности');
    });

    it('takes the rules’ counts from the hub folders', async () => {
      vi.mocked(driveApi.getSafetyFolders).mockResolvedValue({ folders: [{ folderId: 'a', belowRequiredFiles: 2 }] } as never);
      expect((await banner({})).text()).toContain('2 файла под «не на Q Hub» хранятся в меньшем числе копий');
    });

    it('is as before without both', async () => {
      expect((await banner({})).text()).toContain('Все файлы в сохранности');
    });
  });

  describe('removing this computer while a folder is held', () => {
    async function dialog(id: string, nodeId = 'me') {
      vi.mocked(driveApi.getSafety).mockResolvedValue(null as never);
      vi.spyOn(driveApi, 'getLogoutImpact').mockResolvedValue({ toZero: { files: 0, bytes: 0, sample: [] }, belowRequired: { files: 0, bytes: 0, sample: [] } } as never);
      node.current = makeNode('synced', { nodeId: ref(nodeId), held: ref([{ name: 'Счета', path: 'Счета', owner: 'own' }]) });
      const w = mount(DriveDevicesView, { global: { stubs: { RouterLink: { template: '<a><slot /></a>' }, UiModal: { template: '<div><slot /></div>' }, StorageControl: true } } });
      mounted.push(w);
      await flushPromises();
      await w.get(`[data-device-menu-btn="${id}"]`).trigger('click');
      await w.get(`[data-device="${id}"] [data-device-remove]`).trigger('click');
      await flushPromises();
      return w;
    }

    it('warns and says «Всё равно удалить»', async () => {
      const w = await dialog('me');
      expect(w.get('[data-remove-held]').text()).toContain('«Счета»');
      expect(w.get('[data-remove-confirm]').text()).toBe('Всё равно удалить');
    });

    it('says nothing of it for another device', async () => {
      const w = await dialog('other');
      expect(w.find('[data-remove-held]').exists()).toBe(false);
      expect(w.get('[data-remove-confirm]').text()).toBe('Удалить');
    });
  });
});
