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
    expect(w.get('[data-move-blocked]').text()).toBe('Ждёт: источник давно ничего не освобождает (файлов осталось: 4). Если это устройство, проверьте, что оно в сети и синхронизация на нём не на паузе');
    expect(w.find('[data-move-stuck]').exists()).toBe(false);
    expect(w.text()).not.toContain('source_not_freeing');
  });

  it('the same without a count', () => {
    const text = card({ state: 'releasing', blockedBy: 'source_not_freeing' }).get('[data-move-blocked]').text();
    expect(text).toContain('давно ничего не освобождает');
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
    expect(w.get('[data-move-stop-text]').text()).toBe('Остановить перенос? Всё, что уже скопировано на «Home PC», останется. У «Laptop» снова будут прежние правила хранения. Освободившиеся там файлы скачаются снова, только если копия осталась на другом устройстве или на Q Hub, и когда нужные устройства будут на связи');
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
    expect(w.get('[data-move-stop-text]').text()).toContain('получит освободившиеся файлы только с устройств, где осталась копия, когда они будут на связи');
  });

  it('a stopped move whose source had begun to free says the files come back', () => {
    const text = card({ state: 'cancelled', releaseStarted: true }).text();
    expect(text).toContain('могла освободиться');
    expect(text).toContain('только если копия осталась на другом устройстве или на Q Hub, и когда нужные устройства будут на связи');
    // The same words for a move stopped before any rule changed: nothing is said to have been switched back.
    expect(text).not.toContain('возвращаются');
  });

  it.each(['releasing', 'done', 'failed', 'cancelled'] as const)('%s: files with no copy left are a warning, never «they stay there»', (state) => {
    const w = card({ state, lostFiles: 2, stuckFiles: 3, releaseStarted: true });
    const warn = w.get('[data-move-lost]');
    expect(warn.text()).toBe('Внимание: копий нет ни на одном подключённом устройстве и на Q Hub: 2 файла. Если на каком-то устройстве вы выходили из аккаунта или удаляли устройство, файлы могли остаться на его диске — не стирайте его');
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

describe('MoveProgress: promises only what can happen', () => {
  beforeEach(() => useI18n().setLocale('ru'));
  const gone = 'Файлы без единой копии вернуть сейчас неоткуда';

  it('the question and the stopped card say that lost files cannot come back', async () => {
    const w = card({ state: 'releasing', lostFiles: 1 });
    await w.get('[data-move-stop]').trigger('click');
    expect(w.get('[data-move-stop-text]').text()).toContain(gone);
    expect(card({ state: 'cancelled', releaseStarted: true, lostFiles: 1 }).text()).toContain(gone);
    expect(card({ state: 'cancelled', releaseStarted: true }).text()).not.toContain(gone);
    expect(card({ state: 'cancelled', releaseStarted: true, from: { kind: 'hub' } }, 'Q Hub').text()).toContain('вернётся только с устройств, где осталась копия');
  });

  it('stuck files are not said to stay for good', () => {
    const text = card({ state: 'releasing', stuckFiles: 2 }).get('[data-move-stuck]').text();
    expect(text).toBe('Пока не освобождено на источнике файлов: 2');
  });

  it('verified does not promise that downloaded files are freed', () => {
    expect(card({ state: 'verified' }).text()).toContain('освободится то, что там хранилось целиком; скачанное по запросу останется');
    expect(card({ state: 'verified', from: { kind: 'hub' } }, 'Q Hub').text()).toContain('кроме тех, что нужны вне этой папки');
  });
});

describe('MoveProgress: releasing', () => {
  it.each([
    ['ru', 'Завершается перенос: на «Laptop» освобождается то, что там хранилось целиком'],
    ['en', 'Finishing the move: what “Laptop” kept in full is being freed'],
  ] as const)('%s: names only what was kept in full', (locale, text) => {
    useI18n().setLocale(locale);
    expect(card({ state: 'releasing' }).text()).toContain(text);
  });
});
