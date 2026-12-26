// @vitest-environment jsdom

import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  resumeConfirmed: vi.fn(),
  restoreMissing: vi.fn(),
  openFolder: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock('../../desktop/bridge', () => ({
  bridge: {
    resumeConfirmed: mocks.resumeConfirmed,
    restoreMissing: mocks.restoreMissing,
    openFolder: mocks.openFolder,
  },
}));
vi.mock('../../desktop/useLocalNode', () => ({
  useLocalNode: () => ({ refresh: mocks.refresh }),
}));

import { useI18n } from '../../composables/useI18n';
import { DesktopError, type DesktopPauseInfo, type LocalNodeOwnership } from '../../desktop/types';
import GuardStopNotice from './GuardStopNotice.vue';

function mountNotice(pause: DesktopPauseInfo, ownership: LocalNodeOwnership = 'own') {
  return mount(GuardStopNotice, {
    props: { pause, ownership, root: '/home/u/Q Space' },
    global: { stubs: { RouterLink: { props: ['to'], template: '<a :href="to" v-bind="$attrs"><slot /></a>' } } },
  });
}
const has = (w: ReturnType<typeof mountNotice>, act: string) => w.find(`[data-act="${act}"]`).exists();
const acts = (w: ReturnType<typeof mountNotice>) =>
  w.findAll('[data-act]').map((e) => e.attributes('data-act')).sort();

async function holdThrough(w: ReturnType<typeof mountNotice>, act: string) {
  vi.useFakeTimers();
  await w.find(`[data-act="${act}"]`).trigger('pointerdown');
  vi.advanceTimersByTime(1700);
  vi.useRealTimers();
  await flushPromises();
}

describe('GuardStopNotice', () => {
  const { setLocale } = useI18n();
  beforeEach(() => {
    vi.clearAllMocks();
    setLocale('ru');
    mocks.resumeConfirmed.mockResolvedValue({ ok: true });
    mocks.restoreMissing.mockResolvedValue({ ok: true });
    mocks.openFolder.mockResolvedValue(undefined);
    mocks.refresh.mockResolvedValue(undefined);
  });

  it('local_files_missing: restore, check folder, hold-to-delete', () => {
    const w = mountNotice({ id: 'p1', code: 'local_files_missing', restorable: true, files: 1240, of: 5000 });
    expect(acts(w)).toEqual(['hold-delete', 'open-folder', 'restore']);
    expect(w.text()).toContain('1240 из 5000');
    expect(w.text()).toContain('Удерживайте, чтобы удалить везде');
  });

  it('root_empty restorable behaves like local_files_missing', () => {
    const w = mountNotice({ id: 'p1', code: 'root_empty', restorable: true });
    expect(acts(w)).toEqual(['hold-delete', 'open-folder', 'recheck', 'restore']);
  });

  it('root_empty not restorable: connect the disk, check again, no delete, no restore', () => {
    const w = mountNotice({ id: 'p1', code: 'root_empty', restorable: false });
    expect(has(w, 'hold-delete')).toBe(false);
    expect(has(w, 'restore')).toBe(false);
    expect(has(w, 'recheck')).toBe(true);
    expect(w.text()).toContain('Подключите диск с папкой');
  });

  it('root_empty not restorable: «connect the disk» opens the folder, «check again» only checks', async () => {
    const w = mountNotice({ id: 'p1', code: 'root_empty', restorable: false });
    expect(acts(w)).toEqual(['open-folder', 'recheck']);
    expect(w.get('[data-act="open-folder"]').text()).toBe('Подключите диск с папкой');
    expect(w.get('[data-act="recheck"]').text()).toBe('Проверить снова');
    await w.get('[data-act="recheck"]').trigger('click');
    await flushPromises();
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    expect(mocks.openFolder).not.toHaveBeenCalled();
  });

  it('«Проверить снова» that changes nothing says so', async () => {
    const w = mountNotice({ id: 'p1', code: 'root_empty', restorable: false });
    expect(w.find('[data-stop-message]').exists()).toBe(false);
    await w.get('[data-act="recheck"]').trigger('click');
    await flushPromises();
    expect(w.get('[data-stop-message]').text()).toBe('Пока без изменений: синхронизация всё ещё остановлена');
  });

  it('«Проверить снова» says nothing of the kind when the stop has changed', async () => {
    const w = mountNotice({ id: 'p1', code: 'root_empty', restorable: false });
    mocks.refresh.mockImplementationOnce(async () => { await w.setProps({ pause: { id: 'p2', code: 'root_changed', restorable: false } }); });
    await w.get('[data-act="recheck"]').trigger('click');
    await flushPromises();
    expect(w.find('[data-stop-message]').exists()).toBe(false);
  });

  it('folder_missing and local_files_changed use their own texts', () => {
    const f = mountNotice({ id: 'p1', code: 'folder_missing', restorable: true, files: 30, of: 30 });
    expect(f.text()).toContain('Пропала целая папка');
    expect(has(f, 'restore')).toBe(true);
    expect(has(f, 'hold-delete')).toBe(true);
    const c = mountNotice({ id: 'p1', code: 'local_files_changed', restorable: false, files: 600, of: 900 });
    expect(c.text()).toContain('перезаписано');
    expect(has(c, 'restore')).toBe(false);
    expect(has(c, 'hold-delete')).toBe(true);
    expect(c.text()).toContain('Удерживайте, чтобы принять изменения');
  });

  it('hub_deletes_many: check on site and hold to remove locally, no restore', () => {
    const w = mountNotice({ id: 'p1', code: 'hub_deletes_many', restorable: false, files: 700, of: 900 });
    expect(acts(w)).toEqual(['check-site', 'hold-remove-local']);
  });

  it('root_changed and other: no hold, check folder and check again', () => {
    for (const code of ['root_changed', 'other'] as const) {
      const w = mountNotice({ id: 'p1', code, restorable: false });
      expect(acts(w)).toEqual(['open-folder', 'recheck']);
    }
  });

  it('root_older: only "reconcile with server" with the conflict-copy explanation', async () => {
    const w = mountNotice({ id: 'p9', code: 'root_older', restorable: true });
    expect(acts(w)).toEqual(['reconcile']);
    expect(w.text()).toContain('Папка на компьютере старше, чем на сервере');
    expect(w.text()).toContain('конфликтные копии');
    await w.find('[data-act="reconcile"]').trigger('click');
    await flushPromises();
    expect(mocks.restoreMissing).toHaveBeenCalledWith('p9');
    expect(mocks.refresh).toHaveBeenCalled();
  });

  it('every action passes pause.id', async () => {
    const w = mountNotice({ id: 'abc', code: 'local_files_missing', restorable: true, files: 1, of: 2 });
    await w.find('[data-act="restore"]').trigger('click');
    await flushPromises();
    expect(mocks.restoreMissing).toHaveBeenCalledWith('abc');
    await holdThrough(w, 'hold-delete');
    expect(mocks.resumeConfirmed).toHaveBeenCalledWith('abc');
    await w.find('[data-act="open-folder"]').trigger('click');
    expect(mocks.openFolder).toHaveBeenCalledWith('/home/u/Q Space');
  });

  it('a plain click on a hold button does nothing', async () => {
    const w = mountNotice({ id: 'abc', code: 'hub_deletes_many', restorable: false, files: 1, of: 2 });
    await w.find('[data-act="hold-remove-local"]').trigger('click');
    expect(mocks.resumeConfirmed).not.toHaveBeenCalled();
  });

  it('stale_pause refreshes and says the state changed', async () => {
    mocks.restoreMissing.mockRejectedValueOnce(new DesktopError('stale_pause', 'stale'));
    const w = mountNotice({ id: 'p1', code: 'local_files_missing', restorable: true });
    await w.find('[data-act="restore"]').trigger('click');
    await flushPromises();
    expect(w.find('[data-stop-message]').text()).toBe('Состояние изменилось, проверьте ещё раз');
    expect(mocks.refresh).toHaveBeenCalled();
  });

  it('not_restorable has its own plain text', async () => {
    mocks.restoreMissing.mockRejectedValueOnce(new DesktopError('not_restorable', 'marker mismatch'));
    const w = mountNotice({ id: 'p1', code: 'local_files_missing', restorable: true });
    await w.find('[data-act="restore"]').trigger('click');
    await flushPromises();
    expect(w.find('[data-stop-message]').text()).toContain('нельзя восстановить');
    expect(w.find('[data-stop-message]').text()).not.toContain('marker mismatch');
  });

  it('other failures show the reason', async () => {
    mocks.resumeConfirmed.mockRejectedValueOnce(new DesktopError('io_error', 'disk is gone'));
    const w = mountNotice({ id: 'p1', code: 'hub_deletes_many', restorable: false });
    await holdThrough(w, 'hold-remove-local');
    expect(w.find('[data-stop-message]').text()).toContain('disk is gone');
  });

  it('offers no destructive or restoring action unless ownership is own', () => {
    for (const ownership of ['other', 'unknown'] as const) {
      const w = mountNotice({ id: 'p1', code: 'local_files_missing', restorable: true }, ownership);
      expect(has(w, 'restore')).toBe(false);
      expect(has(w, 'hold-delete')).toBe(false);
      expect(w.find('[data-stop-not-own]').exists()).toBe(true);
      const h = mountNotice({ id: 'p1', code: 'hub_deletes_many', restorable: false }, ownership);
      expect(has(h, 'hold-remove-local')).toBe(false);
    }
  });

  it('offers nothing that needs a stop id when the id is missing', () => {
    const w = mountNotice({ id: null, code: 'local_files_missing', restorable: true });
    expect(has(w, 'restore')).toBe(false);
    expect(has(w, 'hold-delete')).toBe(false);
  });

  it('refuses a hold that began on one stop and ended on another', async () => {
    const w = mountNotice({ id: 'A', code: 'local_files_missing', restorable: true, files: 1, of: 2 });
    vi.useFakeTimers();
    await w.find('[data-act="hold-delete"]').trigger('pointerdown');
    vi.advanceTimersByTime(800);
    await w.setProps({ pause: { id: 'B', code: 'local_files_missing', restorable: true, files: 9, of: 9 } });
    vi.advanceTimersByTime(900);
    vi.useRealTimers();
    await flushPromises();
    expect(mocks.resumeConfirmed).not.toHaveBeenCalled();
    expect(w.find('[data-stop-message]').text()).toBe('Состояние изменилось, проверьте ещё раз');
  });

  it('root_older: reconcile only when restorable, otherwise only "check again"', () => {
    const w = mountNotice({ id: 'p', code: 'root_older', restorable: false });
    expect(acts(w)).toEqual(['recheck']);
    expect(mountNotice({ id: 'p', code: 'root_older', restorable: true }).text())
      .toContain('удалили на сервере уже после этой копии, могут вернуться');
  });
});
