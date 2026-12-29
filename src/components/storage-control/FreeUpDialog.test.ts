// @vitest-environment jsdom
import { DOMWrapper, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import { driveApi, type DriveFreeUpPreview } from '../../api/drive';
import { useI18n } from '../../composables/useI18n';
import FreeUpDialog from './FreeUpDialog.vue';

const GB = 1024 ** 3;
const preview = (over: Partial<DriveFreeUpPreview> = {}): DriveFreeUpPreview => ({
  files: 12, bytes: 3 * GB, freeableFiles: 12, freeableBytes: 3 * GB, lastCopyFiles: 0, lastCopyBytes: 0,
  belowRequiredAfterFiles: 0, requiredCopies: 1,
  receivers: [{ nodeId: 'home', name: 'Home PC', kind: 'home', online: false, freeBytes: null }],
  ...over,
});

let wrappers: Array<ReturnType<typeof mount>> = [];
const body = () => new DOMWrapper(document.body);
const get = (sel: string) => body().get(sel);
const has = (sel: string) => body().find(sel).exists();
const goBtn = () => get('[data-free-go]').element as HTMLButtonElement;

async function mountDlg(props: Record<string, unknown> = {}) {
  const w = mount(FreeUpDialog, {
    attachTo: document.body,
    props: {
      nodeId: 'pc', folderId: 'docs', folder: 'Documents', placeName: 'Laptop', isThisComputer: true,
      fullyOnHub: true, online: true, nestedDiffers: false, stamp: 's1', canMove: true, busy: false, error: null, ...props,
    },
  });
  wrappers.push(w);
  await flushPromises();
  return w;
}

beforeEach(() => { useI18n().setLocale('ru'); });
afterEach(() => {
  wrappers.forEach((w) => w.unmount());
  wrappers = [];
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('FreeUpDialog', () => {
  it('explains the files that stay although Yandex Disk has them, so that the numbers add up', async () => {
    vi.spyOn(driveApi, 'getFreeUpPreview').mockResolvedValue(preview({ freeableFiles: 10, cloudFiles: 2, cloudBytes: GB }));
    await mountDlg();
    expect(get('[data-free-cloud]').text()).toBe('Останутся на этом устройстве, хотя на Яндекс Диске они есть: 2 файла (1 GB). Другим устройствам не хватает их копий.');
    document.body.innerHTML = '';
    vi.spyOn(driveApi, 'getFreeUpPreview').mockResolvedValue(preview());
    await mountDlg();
    expect(has('[data-free-cloud]')).toBe(false);
  });

  it('asks the hub for this device and folder and shows the estimate with subfolders', async () => {
    const ask = vi.spyOn(driveApi, 'getFreeUpPreview').mockResolvedValue(preview({ freeableFiles: 10, freeableBytes: 2 * GB }));
    const w = await mountDlg();
    expect(ask).toHaveBeenCalledWith('pc', 'docs');
    const text = get('[data-free-estimate]').text();
    expect(text).toContain('2 GB');
    expect(text).toContain('10 из 12');
    expect(text).toContain('вложенные папки');
    expect(get('[data-free-dialog]').text()).toContain('не разрешит убрать, останутся на устройстве');
    expect(goBtn().disabled).toBe(false);
    expect(has('[data-free-move]')).toBe(false);
    await get('[data-free-go]').trigger('click');
    expect(w.emitted('free')).toHaveLength(1);
  });

  it('says what happens to the files: at once when on Q Hub, the trash otherwise', async () => {
    vi.spyOn(driveApi, 'getFreeUpPreview').mockResolvedValue(preview());
    await mountDlg();
    expect(get('[data-free-files]').text()).toContain('удалятся с устройства сразу');
    expect(get('[data-free-files]').text()).not.toContain('корзин');
    document.body.innerHTML = '';
    await mountDlg({ fullyOnHub: false });
    expect(get('[data-free-files]').text()).toContain('в корзине Q Space 30 дней');
    document.body.innerHTML = '';
    await mountDlg({ isThisComputer: false });
    expect(get('[data-free-files]').text()).toContain('после очистки корзины Q Space');
  });

  it('a last copy: «Освободить» is off and «Перенести…» is there', async () => {
    vi.spyOn(driveApi, 'getFreeUpPreview').mockResolvedValue(preview({ lastCopyFiles: 2, lastCopyBytes: GB, freeableFiles: 10 }));
    const w = await mountDlg();
    expect(goBtn().disabled).toBe(true);
    expect(get('[data-free-last]').text()).toContain('2');
    await get('[data-free-move]').trigger('click');
    expect(w.emitted('move')).toHaveLength(1);
    expect(w.emitted('free')).toBeUndefined();
  });

  it('below the required copies is explained, with the single-copy hint only when two are needed', async () => {
    const ask = vi.spyOn(driveApi, 'getFreeUpPreview').mockResolvedValue(preview({ belowRequiredAfterFiles: 3, requiredCopies: 2 }));
    await mountDlg();
    expect(get('[data-free-below]').text()).toContain('меньше копий, чем нужно папке');
    expect(get('[data-free-single-hint]').text()).toContain('Достаточно одной копии');
    expect(goBtn().disabled).toBe(true);
    document.body.innerHTML = '';
    ask.mockResolvedValue(preview({ belowRequiredAfterFiles: 3, requiredCopies: 1 }));
    await mountDlg();
    expect(has('[data-free-single-hint]')).toBe(false);
  });

  it('the hub knows no free space, so none is written, and no receiver is preselected, even the only one', async () => {
    vi.spyOn(driveApi, 'getFreeUpPreview').mockResolvedValue(preview({ lastCopyFiles: 1 }));
    await mountDlg();
    expect(get('[data-free-receiver="home"]').text()).toBe('Home PC · Не на связи');
    expect(body().findAll('input:checked')).toHaveLength(0);
  });

  it.each([
    [429, 'free_up_preview_busy', 'Q Hub сейчас считает другую оценку. Повторите чуть позже'],
    [503, 'free_up_preview_timeout', 'Q Hub не успел посчитать. Повторите позже'],
  ])('%i %s is said in words, with a retry button and no retry by itself', async (status, code, text) => {
    vi.useFakeTimers();
    const ask = vi.spyOn(driveApi, 'getFreeUpPreview').mockRejectedValue(new ApiError(status, code, { code }));
    await mountDlg();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(get('[data-free-failed]').text()).toBe(text);
    expect(has('[data-free-retry]')).toBe(true);
    ask.mockResolvedValue(preview());
    await get('[data-free-retry]').trigger('click');
    await flushPromises();
    expect(ask).toHaveBeenCalledTimes(2);
    expect(has('[data-free-failed]')).toBe(false);
  });

  it('a failed preview frees nothing and offers to try again', async () => {
    const ask = vi.spyOn(driveApi, 'getFreeUpPreview').mockRejectedValueOnce(new ApiError(500, 'boom_code', { code: 'boom_code' })).mockResolvedValue(preview());
    await mountDlg();
    expect(has('[data-free-go]')).toBe(false);
    expect(has('[data-free-move]')).toBe(false);
    expect(get('[data-free-dialog]').text()).not.toContain('boom_code');
    await get('[data-free-retry]').trigger('click');
    await flushPromises();
    expect(ask).toHaveBeenCalledTimes(2);
    expect(goBtn().disabled).toBe(false);
  });

  it('a preview that does not answer fails after 15 s', async () => {
    vi.useFakeTimers();
    vi.spyOn(driveApi, 'getFreeUpPreview').mockReturnValue(new Promise(() => {}));
    await mountDlg();
    expect(has('[data-free-go]')).toBe(false);
    await vi.advanceTimersByTimeAsync(20_000);
    await flushPromises();
    expect(has('[data-free-retry]')).toBe(true);
  });

  it('an old preview is requested again before the action', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000);
    const ask = vi.spyOn(driveApi, 'getFreeUpPreview').mockResolvedValue(preview());
    const w = await mountDlg();
    now.mockReturnValue(62_000);
    await get('[data-free-go]').trigger('click');
    await flushPromises();
    expect(ask).toHaveBeenCalledTimes(2);
    expect(w.emitted('free')).toBeUndefined();
    expect(has('[data-free-stale]')).toBe(true);
    await get('[data-free-go]').trigger('click');
    expect(w.emitted('free')).toHaveLength(1);
  });

  it('a preview followed by a map change is requested again before the action', async () => {
    const ask = vi.spyOn(driveApi, 'getFreeUpPreview').mockResolvedValue(preview());
    const w = await mountDlg();
    await w.setProps({ stamp: 's2' });
    await get('[data-free-go]').trigger('click');
    await flushPromises();
    expect(ask).toHaveBeenCalledTimes(2);
    expect(w.emitted('free')).toBeUndefined();
  });

  it('while the change is in flight it cannot be closed or sent twice', async () => {
    vi.spyOn(driveApi, 'getFreeUpPreview').mockResolvedValue(preview());
    const w = await mountDlg();
    await w.setProps({ busy: true });
    await get('[data-free-go]').trigger('click');
    await get('[data-free-cancel]').trigger('click');
    await get('.ui-modal').trigger('keydown', { key: 'Escape' });
    expect(w.emitted('free')).toBeUndefined();
    expect(w.emitted('cancel')).toBeUndefined();
  });

  it('an offline device is said to free nothing until it is back', async () => {
    vi.spyOn(driveApi, 'getFreeUpPreview').mockResolvedValue(preview());
    await mountDlg();
    expect(has('[data-free-offline]')).toBe(false);
    document.body.innerHTML = '';
    await mountDlg({ online: false });
    expect(get('[data-free-offline]').text()).toContain('когда оно снова будет на связи');
  });

  it('without a possible move no receivers are offered as if it were there', async () => {
    vi.spyOn(driveApi, 'getFreeUpPreview').mockResolvedValue(preview({ lastCopyFiles: 1 }));
    await mountDlg({ canMove: false });
    expect(has('[data-free-receiver]')).toBe(false);
    expect(has('[data-free-move]')).toBe(false);
    expect(get('[data-free-dialog]').text()).not.toContain('Куда можно перенести');
    expect(get('[data-free-no-move]').text()).toContain('Перенести отсюда сейчас нельзя');
  });

  it('focus goes to «Отмена» before the pressed button is removed by a new estimate', async () => {
    const ask = vi.spyOn(driveApi, 'getFreeUpPreview').mockRejectedValueOnce(new Error('x')).mockReturnValue(new Promise(() => {}));
    await mountDlg();
    const retry = get('[data-free-retry]').element as HTMLButtonElement;
    retry.focus();
    await get('[data-free-retry]').trigger('click');
    expect(ask).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(get('[data-free-cancel]').element);
  });

  it('subfolders with their own setting are counted as not freed', async () => {
    const ask = vi.spyOn(driveApi, 'getFreeUpPreview').mockResolvedValue(preview({ excludedSubfolders: 2 }));
    await mountDlg();
    expect(get('[data-free-estimate]').text()).not.toContain('включая вложенные папки');
    expect(get('[data-free-excluded]').text()).toBe('Вложенных папок со своей настройкой: 2. Они не освобождаются');
    document.body.innerHTML = '';
    ask.mockResolvedValue(preview({ excludedSubfolders: 0 }));
    await mountDlg();
    expect(has('[data-free-excluded]')).toBe(false);
    expect(get('[data-free-estimate]').text()).toContain('включая вложенные папки');
    useI18n().setLocale('en');
    ask.mockResolvedValue(preview({ excludedSubfolders: 1 }));
    document.body.innerHTML = '';
    await mountDlg();
    expect(get('[data-free-excluded]').text()).toContain('their own setting: 1');
  });

  it('speaks English too', async () => {
    useI18n().setLocale('en');
    vi.spyOn(driveApi, 'getFreeUpPreview').mockResolvedValue(preview({ lastCopyFiles: 1 }));
    await mountDlg();
    expect(get('[data-free-dialog]').text()).not.toMatch(/[а-яё]|qcFree/i);
  });
});
