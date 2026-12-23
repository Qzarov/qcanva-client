// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DriveMove } from '../../api/drive';
import { useI18n } from '../../composables/useI18n';
import MoveProgress from './MoveProgress.vue';

const GB = 1024 ** 3;
const move = (over: Partial<DriveMove> = {}): DriveMove => ({
  id: 'm1', folderId: 'docs', state: 'done', from: { kind: 'device', nodeId: 'pc' }, to: { kind: 'device', nodeId: 'home' },
  progress: { files: 10, bytes: 2 * GB, verifiedFiles: 10, verifiedBytes: 2 * GB }, ...over,
});
const card = (over: Partial<DriveMove> = {}, from = 'Laptop') =>
  mount(MoveProgress, { props: { move: move(over), folder: 'Docs', from, to: 'Home PC' } });

describe('MoveProgress', () => {
  beforeEach(() => useI18n().setLocale('ru'));

  it.each(['done', 'releasing'] as const)('a %s move with leftovers says they stay on the source and were not freed', (state) => {
    const text = card({ state, leftOnSourceFiles: 3, leftOnSourceBytes: GB }).get('[data-move-leftovers]').text();
    expect(text).toBe('Скачанные файлы остаются на «Laptop»: 3 файла (1 GB). Место под ними не освобождено');
  });

  it('calls what stays on Q Hub files, not downloaded ones', () => {
    const text = card({ from: { kind: 'hub' }, leftOnSourceFiles: 1, leftOnSourceBytes: GB }, 'Q Hub').get('[data-move-leftovers]').text();
    expect(text).toBe('Файлы остаются на «Q Hub»: 1 файл (1 GB). Место под ними не освобождено');
  });

  it('says it in English too', () => {
    useI18n().setLocale('en');
    expect(card({ leftOnSourceFiles: 2, leftOnSourceBytes: GB }).get('[data-move-leftovers]').text())
      .toBe('Downloaded files stay on “Laptop”: 2 files (1 GB). Their space was not freed');
  });

  it('has no such line without leftovers', () => {
    expect(card().find('[data-move-leftovers]').exists()).toBe(false);
    expect(card({ leftOnSourceFiles: 0, leftOnSourceBytes: 0 }).find('[data-move-leftovers]').exists()).toBe(false);
  });

  it('a source that frees nothing is said in one plain sentence with the count', () => {
    const w = card({ state: 'releasing', blockedBy: 'source_not_freeing', stuckFiles: 4 });
    expect(w.get('[data-move-blocked]').text()).toBe('Ждёт: источник уже 30 минут ничего не освобождает (файлов осталось: 4). Если это устройство, проверьте, что оно в сети и синхронизация на нём не на паузе');
    expect(w.find('[data-move-stuck]').exists()).toBe(false);
    expect(w.text()).not.toContain('source_not_freeing');
  });

  it('the same without a count', () => {
    const text = card({ state: 'releasing', blockedBy: 'source_not_freeing' }).get('[data-move-blocked]').text();
    expect(text).toContain('30 минут');
    expect(text).not.toContain('осталось');
  });

  it.each(['copying', 'verified'] as const)('stops a %s move at once', async (state) => {
    const w = card({ state });
    expect(w.get('[data-move-stop]').text()).toBe('Отменить перенос');
    await w.get('[data-move-stop]').trigger('click');
    expect(w.emitted('cancel')).toHaveLength(1);
  });

  it('asks before stopping a releasing move and says what it will do', async () => {
    const w = mount(MoveProgress, { attachTo: document.body, props: { move: move({ state: 'releasing' }), folder: 'Docs', from: 'Laptop', to: 'Home PC' } });
    await w.get('[data-move-stop]').trigger('click');
    expect(w.emitted('cancel')).toBeUndefined();
    expect(w.get('[data-move-stop-text]').text()).toBe('Остановить перенос? Всё, что уже скопировано на «Home PC», останется. У «Laptop» снова будут прежние правила хранения, и файлы, которые там уже освободились, скачаются снова');
    expect(document.activeElement).toBe(w.get('[data-move-stop-no]').element);
    await w.get('[data-move-stop-no]').trigger('click');
    expect(w.find('[data-move-stop-text]').exists()).toBe(false);
    expect(document.activeElement).toBe(w.get('[data-move-stop]').element);
    await w.get('[data-move-stop]').trigger('click');
    await w.get('[data-move-stop-yes]').trigger('click');
    expect(w.emitted('cancel')).toHaveLength(1);
    expect(w.element.contains(document.activeElement)).toBe(true);
    w.unmount();
  });

  it('Escape closes the question and stops nothing', async () => {
    const w = card({ state: 'releasing' });
    await w.get('[data-move-stop]').trigger('click');
    await w.get('[data-move-stop-no]').trigger('keydown', { key: 'Escape' });
    expect(w.find('[data-move-stop-text]').exists()).toBe(false);
    expect(w.emitted('cancel')).toBeUndefined();
  });

  it('speaks of getting the files back to Q Hub when the source is the hub', async () => {
    const w = card({ state: 'releasing', from: { kind: 'hub' } }, 'Q Hub');
    await w.get('[data-move-stop]').trigger('click');
    expect(w.get('[data-move-stop-text]').text()).toContain('Q Hub снова будет хранить эту папку, а освободившиеся файлы получит обратно с устройств');
  });

  it('a stopped move whose source had begun to free says the files come back', () => {
    const text = card({ state: 'cancelled', releaseStarted: true }).text();
    expect(text).toContain('могла освободиться');
    expect(text).toContain('скачается снова');
  });

  it.each(['releasing', 'done', 'failed', 'cancelled'] as const)('%s: files with no copy left are a warning, never «they stay there»', (state) => {
    const w = card({ state, lostFiles: 2, stuckFiles: 3, releaseStarted: true });
    const warn = w.get('[data-move-lost]');
    expect(warn.text()).toBe('Внимание: копий не осталось ни на одном устройстве и на Q Hub: 2 файла');
    expect(warn.attributes('role')).toBe('alert');
    expect(w.text()).not.toContain('остаются там');
  });

  it('has no such warning when nothing is lost', () => {
    expect(card({ lostFiles: 0 }).find('[data-move-lost]').exists()).toBe(false);
  });

  it('says the source is offline', () => {
    expect(card({ state: 'releasing', blockedBy: 'source_offline' }).get('[data-move-blocked]').text()).toBe('Ждёт: источник не в сети');
  });
});
