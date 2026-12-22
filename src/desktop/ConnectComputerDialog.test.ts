// @vitest-environment jsdom
import { ref } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  setup: vi.fn(), disk: vi.fn(), pickFolder: vi.fn(), request: vi.fn(),
  getSafetyFolders: vi.fn(), getDevicePolicy: vi.fn(), setDevicePolicy: vi.fn(), refresh: vi.fn(),
}));
vi.mock('./bridge', () => ({
  isDesktop: () => true,
  bridge: { setup: h.setup, disk: h.disk, pickFolder: h.pickFolder, request: h.request },
}));
const nodeInfo = vi.hoisted(() => ({ current: null as any }));
vi.mock('./useLocalNode', () => ({
  useLocalNode: () => ({ info: nodeInfo.current, refresh: h.refresh }),
}));
vi.mock('../api/client', () => ({ API_BASE: 'https://hub.example/api', getAccessToken: () => 'secret-token' }));
vi.mock('../api/drive', () => ({
  driveApi: { getSafetyFolders: h.getSafetyFolders, getDevicePolicy: h.getDevicePolicy, setDevicePolicy: h.setDevicePolicy },
}));

import { useI18n } from '../composables/useI18n';
import { useToast } from '../composables/useToast';
import ConnectComputerDialog from './ConnectComputerDialog.vue';
import { DesktopError } from './types';

const GB = 1024 ** 3;
const UiModalStub = { template: '<div data-modal><slot /></div>' };

async function mountDialog() {
  const w = mount(ConnectComputerDialog, { attachTo: document.body, global: { stubs: { UiModal: UiModalStub } } });
  await flushPromises();
  return w;
}
const choose = async (w: Awaited<ReturnType<typeof mountDialog>>, id: string) => {
  await w.get(`[data-connect-choice="${id}"] input`).setValue(true);
  await flushPromises();
};
const go = async (w: Awaited<ReturnType<typeof mountDialog>>) => {
  await w.get('[data-connect-go]').trigger('click');
  await flushPromises();
};

describe('ConnectComputerDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useI18n().setLocale('ru');
    useToast().toasts.value = [];
    document.body.innerHTML = '';
    nodeInfo.current = ref({ name: 'Laptop', default_root: '/home/u/Q Space', root: null });
    h.disk.mockResolvedValue({ total: 500 * GB, free: 100 * GB });
    h.setup.mockResolvedValue({ node_id: 'n1', name: 'Laptop', root: '/home/u/Q Space', socket: 's', started: 'x', autostart: true });
    h.request.mockResolvedValue({});
    h.refresh.mockResolvedValue(undefined);
    h.getSafetyFolders.mockResolvedValue({
      folders: [
        { folderId: null, name: null, bytes: 1 * GB, files: 3 },
        { folderId: 'f1', name: 'Фото', bytes: 20 * GB, files: 10 },
        { folderId: 'f2', name: 'Работа', bytes: 5 * GB, files: 4 },
      ],
    });
    h.getDevicePolicy.mockResolvedValue({ defaultMode: 'on_demand', rootFiles: null, rules: [] });
    h.setDevicePolicy.mockResolvedValue({});
  });

  it('checks the space at the default folder and shows it', async () => {
    const w = await mountDialog();
    expect(h.disk).toHaveBeenCalledWith('/home/u/Q Space');
    expect(w.get('[data-connect-free]').text()).toBe('Свободно 100 GB');
  });

  it('«Пока ничего» connects in on_demand mode and sends the name, folder and a token only to setup', async () => {
    const w = await mountDialog();
    await w.get('[data-connect-name]').setValue('Мой ноут');
    await choose(w, 'none');
    await go(w);
    expect(h.setup).toHaveBeenCalledTimes(1);
    expect(h.setup).toHaveBeenCalledWith({
      hubUrl: 'https://hub.example',
      userToken: 'secret-token',
      root: '/home/u/Q Space',
      name: 'Мой ноут',
      mode: 'on_demand',
      allowExisting: false,
      autostart: true,
    });
    expect(h.getDevicePolicy).not.toHaveBeenCalled();
    expect(h.refresh).toHaveBeenCalled();
    expect(w.emitted('close')).toHaveLength(1);
  });

  it('«Всё» connects with mode full', async () => {
    const w = await mountDialog();
    await choose(w, 'all');
    await go(w);
    expect(h.setup.mock.calls[0]![0]).toMatchObject({ mode: 'full' });
  });

  it('«Выбрать папки» connects on_demand, then stores the chosen folders in one policy write and syncs', async () => {
    const w = await mountDialog();
    await choose(w, 'pick');
    expect(w.get('[data-connect-go]').attributes('disabled')).toBeDefined();
    await w.get('[data-connect-folder="f1"]').setValue(true);
    await w.get('[data-connect-folder="f2"]').setValue(true);
    await go(w);
    expect(h.setup.mock.calls[0]![0]).toMatchObject({ mode: 'on_demand' });
    expect(h.getDevicePolicy).toHaveBeenCalledWith('n1');
    expect(h.setDevicePolicy).toHaveBeenCalledTimes(1);
    expect(h.setDevicePolicy).toHaveBeenCalledWith('n1', {
      rules: [{ folderId: 'f1', mode: 'full' }, { folderId: 'f2', mode: 'full' }],
      rootFiles: null,
    });
    expect(h.request).toHaveBeenCalledWith('sync_now');
    // setup first, the policy after it
    expect(h.setup.mock.invocationCallOrder[0]!).toBeLessThan(h.setDevicePolicy.mock.invocationCallOrder[0]!);
  });

  it('keeps the connection and says so when the folders could not be stored', async () => {
    h.setDevicePolicy.mockRejectedValue(new Error('hub 500'));
    const w = await mountDialog();
    await choose(w, 'pick');
    await w.get('[data-connect-folder="f1"]').setValue(true);
    await go(w);
    expect(w.emitted('close')).toHaveLength(1);
    expect(useToast().toasts.value.some((x) => x.type === 'error' && x.message.includes('hub 500'))).toBe(true);
  });

  it('refuses «Всё» that does not fit and never calls setup', async () => {
    h.disk.mockResolvedValue({ total: 500 * GB, free: 10 * GB });
    const w = await mountDialog();
    await choose(w, 'all');
    expect(w.get('[data-connect-no-space]').text()).toContain('Не хватает места');
    expect(w.get('[data-connect-go]').attributes('disabled')).toBeDefined();
    await go(w);
    expect(h.setup).not.toHaveBeenCalled();
  });

  it('checks the space of a newly chosen folder, and again right before setup', async () => {
    h.pickFolder.mockResolvedValue('/mnt/big');
    const w = await mountDialog();
    await w.get('[data-connect-change]').trigger('click');
    await flushPromises();
    expect(h.disk).toHaveBeenLastCalledWith('/mnt/big');
    h.disk.mockClear();
    await choose(w, 'none');
    await go(w);
    expect(h.disk).toHaveBeenCalledWith('/mnt/big');
    expect(h.setup.mock.calls[0]![0]).toMatchObject({ root: '/mnt/big' });
  });

  it('blocks when the space cannot be read', async () => {
    h.disk.mockRejectedValue(new Error('no such dir'));
    const w = await mountDialog();
    expect(w.get('[data-connect-disk-error]').text()).toContain('no such dir');
    expect(w.get('[data-connect-go]').attributes('disabled')).toBeDefined();
  });

  it.each([
    // the service says root_not_empty (docs/api.md, setup); dir_not_empty stays as an alias
    [new DesktopError('root_not_empty', 'dir already contains 7 file(s)', 7), 'уже есть файлы (7)'],
    [new DesktopError('root_not_empty', 'dir already contains files'), 'уже есть файлы. Выберите'],
    [new DesktopError('bad_root', 'x'), 'Эту папку нельзя использовать'],
    [new DesktopError('hub_unavailable', 'x'), 'Нет связи с сервером'],
    [new DesktopError('old_service_running', 'x'), 'прежняя служба'],
    [new DesktopError('already_configured', 'x'), 'уже подключён'],
    [new DesktopError('dir_not_empty', 'x', 17), 'уже есть файлы (17)'],
    [new DesktopError('dir_not_empty', 'x'), 'уже есть файлы'],
    [new DesktopError('busy', 'x'), 'Подключение уже идёт'],
    [new DesktopError('agent_missing', 'x'), 'Не найдена служба'],
    [new DesktopError('agent_too_old', 'x'), 'устарела'],
    [new DesktopError('weird', 'boom'), 'Не удалось подключить: boom'],
  ])('shows a plain text for a setup error %#', async (err, text) => {
    h.setup.mockRejectedValue(err);
    const w = await mountDialog();
    await choose(w, 'none');
    await go(w);
    expect(w.get('[data-connect-error]').text()).toContain(text);
    expect(w.emitted('close')).toBeUndefined();
    // the form is usable again for another try
    expect(w.get('[data-connect-go]').attributes('disabled')).toBeUndefined();
  });

  it('start_failed: closes with a message and does not offer a second setup', async () => {
    h.setup.mockRejectedValue(new DesktopError('start_failed', 'x'));
    const w = await mountDialog();
    await choose(w, 'none');
    await go(w);
    expect(w.emitted('close')).toHaveLength(1);
    expect(h.refresh).toHaveBeenCalled();
    expect(useToast().toasts.value.some((x) => x.type === 'error' && x.message.includes('служба не запустилась'))).toBe(true);
    expect(h.setup).toHaveBeenCalledTimes(1);
  });

  it('opens before the service has answered: fills name and folder when info arrives, and only then checks the space', async () => {
    nodeInfo.current = ref(null);
    const w = await mountDialog();
    expect(h.disk).not.toHaveBeenCalled();
    expect((w.get('[data-connect-path]').element as HTMLInputElement).value).toBe('');
    expect(w.get('[data-connect-go]').attributes('disabled')).toBeDefined();
    nodeInfo.current.value = { name: 'Work PC', default_root: '/data/Q Space', root: null };
    await flushPromises();
    expect((w.get('[data-connect-name]').element as HTMLInputElement).value).toBe('Work PC');
    expect((w.get('[data-connect-path]').element as HTMLInputElement).value).toBe('/data/Q Space');
    expect(h.disk).toHaveBeenCalledTimes(1);
    expect(h.disk).toHaveBeenCalledWith('/data/Q Space');
    expect(w.get('[data-connect-free]').text()).toContain('Свободно');
  });

  it('does not overwrite what the person typed when info arrives', async () => {
    nodeInfo.current = ref(null);
    const w = await mountDialog();
    await w.get('[data-connect-name]').setValue('Mine');
    nodeInfo.current.value = { name: 'Work PC', default_root: '/data/Q Space', root: null };
    await flushPromises();
    expect((w.get('[data-connect-name]').element as HTMLInputElement).value).toBe('Mine');
  });

  it('does not run setup twice on a double press and shows the busy state', async () => {
    let finish!: (v: unknown) => void;
    h.setup.mockReturnValue(new Promise((r) => { finish = r; }));
    const w = await mountDialog();
    await choose(w, 'none');
    await w.get('[data-connect-go]').trigger('click');
    await w.get('[data-connect-go]').trigger('click');
    await flushPromises();
    expect(h.setup).toHaveBeenCalledTimes(1);
    expect(w.get('[data-connect-go]').attributes('disabled')).toBeDefined();
    expect(w.get('[data-connect-go]').attributes('aria-busy')).toBe('true');
    expect(w.get('[data-connect-go]').text()).toBe('Подключаю…');
    finish({ node_id: 'n1' });
    await flushPromises();
    expect(w.emitted('close')).toHaveLength(1);
  });

  it('«Не сейчас» closes without calling setup', async () => {
    const w = await mountDialog();
    await w.get('[data-connect-later]').trigger('click');
    expect(w.emitted('close')).toHaveLength(1);
    expect(h.setup).not.toHaveBeenCalled();
  });
});
