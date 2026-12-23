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
});
