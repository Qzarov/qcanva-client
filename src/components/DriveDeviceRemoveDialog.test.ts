// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ revokeDevice: vi.fn(), getLogoutImpact: vi.fn() }));
vi.mock('../api/drive', async (orig) => ({ ...(await orig<typeof import('../api/drive')>()), driveApi: h }));

import { ApiError } from '../api/client';
import { useI18n } from '../composables/useI18n';
import DriveDeviceRemoveDialog from './DriveDeviceRemoveDialog.vue';

const empty = { files: 0, bytes: 0, sample: [] };
const risk = {
  nodeId: 'dev', belowRequired: empty, truncated: false,
  toZero: { files: 1, bytes: 10, sample: [{ fileId: 'i', name: 'a.jpg', path: '/a.jpg', copiesAfter: 0, required: 2 }] },
};
const UiModalStub = { template: '<div data-modal><slot /></div>' };
async function open(onlyHere: { files: number; bytes: number } | null = null, keptOff?: number) {
  const w = mount(DriveDeviceRemoveDialog, {
    props: { device: { id: 'dev', name: 'Phone' } as any, onlyHere, online: false, keptOff },
    attachTo: document.body,
    global: { stubs: { UiModal: UiModalStub } },
  });
  await flushPromises();
  return w;
}

describe('removing a device: files at risk', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useI18n().setLocale('ru');
    document.body.innerHTML = '';
    h.revokeDevice.mockResolvedValue({ revoked: true });
    h.getLogoutImpact.mockResolvedValue(risk);
  });

  it('lists the files and words it for a removed device; «Отмена» is focused', async () => {
    const w = await open();
    expect(h.getLogoutImpact).toHaveBeenCalledWith('dev');
    expect(w.findAll('[data-impact-file]')).toHaveLength(1);
    expect(w.get('[data-logout-impact]').text()).toContain('Если удалить это устройство');
    expect(document.activeElement).toBe(w.get('[data-remove-cancel]').element);
    expect(w.get('[data-remove-confirm]').text()).toBe('Всё равно удалить');
    await w.get('[data-remove-cancel]').trigger('click');
    expect(h.revokeDevice).not.toHaveBeenCalled();
  });

  it('removes exactly once', async () => {
    const w = await open();
    const el = w.get('[data-remove-confirm]').element as HTMLButtonElement;
    el.click();
    el.click();
    await flushPromises();
    el.click();
    expect(h.revokeDevice).toHaveBeenCalledTimes(1);
  });

  it('a hub without the check: the dialog is as before', async () => {
    h.getLogoutImpact.mockRejectedValue(new ApiError(404, 'x'));
    const w = await open();
    expect(w.find('[data-logout-impact]').exists()).toBe(false);
    expect(w.get('[data-remove-confirm]').text()).toBe('Удалить');
    expect(w.get('[data-remove-confirm]').attributes('disabled')).toBeUndefined();
  });

  it('a failed check is said plainly and removing stays possible as «всё равно»', async () => {
    h.getLogoutImpact.mockRejectedValue(new ApiError(503, 'x'));
    const w = await open();
    // This dialog's only-here warning has no «not checked» state: the sentence stays complete.
    expect(w.get('[data-impact-unknown] [role="alert"]').text()).toBe(useI18n().t('qcLogoutLosesUnknown'));
    expect(w.get('[data-impact-recheck]').attributes('aria-describedby')).toBeUndefined();
    expect(w.get('[data-remove-confirm]').text()).toBe('Всё равно удалить');
    expect(document.activeElement).toBe(w.get('[data-remove-cancel]').element);
    h.getLogoutImpact.mockResolvedValue({ ...risk, toZero: empty });
    await w.get('[data-impact-recheck]').trigger('click');
    await flushPromises();
    expect(w.find('[data-impact-unknown]').exists()).toBe(false);
    expect(w.get('[data-remove-confirm]').text()).toBe('Удалить');
    await w.get('[data-remove-confirm]').trigger('click');
    expect(h.revokeDevice).toHaveBeenCalledTimes(1);
  });
});

describe('removing a device with a Yandex Disk folder', () => {
  const api = h as typeof h & { listExternalMounts?: unknown; getStorageMap?: unknown };
  const map = (more: object = {}) => ({ folders: [{ folderId: 'ya', name: 'Фото', parentId: null, effectiveHubRule: { mode: 'device_only' }, files: 4, onHubFiles: 0, unsafeFiles: 0, devices: [{ nodeId: 'dev', onlyHereFiles: 4, ...more }] }] });
  beforeEach(() => {
    vi.clearAllMocks();
    useI18n().setLocale('ru');
    document.body.innerHTML = '';
    h.getLogoutImpact.mockResolvedValue({ ...risk, toZero: empty });
    api.listExternalMounts = vi.fn(async () => ({ mounts: [{ provider: 'yandex', folderId: 'ya' }] }));
    api.getStorageMap = vi.fn(async () => map());
  });
  afterEach(() => { delete api.listExternalMounts; delete api.getStorageMap; });

  it('names the folder as not checked and asks «всё равно»', async () => {
    const w = await open();
    expect(w.get('[data-remove-yandex]').text()).toBe('В папке «Фото» 4 файла: не удалось проверить, все ли дошли до Яндекс Диска.');
    expect(w.get('[data-remove-confirm]').text()).toBe('Всё равно удалить');
  });

  it('mentions a file that has not reached Yandex once', async () => {
    api.getStorageMap = vi.fn(async () => ({ folders: [{ ...map().folders[0], externalProvider: 'yandex', yandexUnconfirmedFiles: 4, devices: [{ nodeId: 'dev', onlyHereFiles: 4, yandexConfirmedFiles: 0, yandexUnconfirmedFiles: 4 }] }] }));
    const w = await open({ files: 5, bytes: 500 });
    expect(w.get('[data-remove-only-here]').text()).toBe('1 файл есть только на этом устройстве. После удаления они не попадут на сервер.');
    expect(w.get('[data-remove-yandex]').text()).toBe('В папке «Фото» ещё не дошли до Яндекс Диска: 4 файла. Копии на Q Hub у них нет.');
    const all = await open({ files: 4, bytes: 400 });
    expect(all.find('[data-remove-only-here]').exists()).toBe(false);
    expect(all.get('[data-remove-confirm]').text()).toBe('Всё равно удалить');
  });

  it('does not wait for any Yandex check when nothing is kept off Q Hub', async () => {
    api.getStorageMap = vi.fn(() => new Promise<never>(() => {}));
    const w = await open(null, 0);
    expect(w.get('[data-remove-confirm]').attributes('disabled')).toBeUndefined();
    expect(api.getStorageMap).not.toHaveBeenCalled();
    expect(api.listExternalMounts).not.toHaveBeenCalled();
    expect(w.get('[data-remove-checking]').text()).toBe('');
  });

  it('says that it is checking while the button waits, and announces what it finds', async () => {
    let answer: (v: unknown) => void = () => {};
    api.getStorageMap = vi.fn(() => new Promise((resolve) => { answer = resolve; }));
    const w = await open(null, 1);
    const status = w.get('[data-remove-checking]');
    expect(status.attributes('role')).toBe('status');
    expect(status.text()).toBe('Проверяем ваши файлы…');
    expect(w.get('[data-remove-confirm]').attributes('disabled')).toBeDefined();
    const live = w.get('[data-remove-warnings]');
    expect(live.attributes('aria-live')).toBe('polite');
    answer(map());
    await flushPromises();
    expect(status.text()).toBe('');
    expect(live.find('[data-remove-yandex]').exists()).toBe(true);
  });
});
