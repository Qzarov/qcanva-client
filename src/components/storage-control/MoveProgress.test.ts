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

describe('MoveProgress: what a stop of a move to Q Hub does to the folder', () => {
  beforeEach(() => useI18n().setLocale('ru'));
  type Stop = NonNullable<DriveMove['hubRuleOnStop']>;
  const toHub = (over: Partial<DriveMove>) => mount(MoveProgress, {
    props: { move: move({ to: { kind: 'hub' }, ...over }), folder: 'Docs', from: 'Laptop', to: 'Q Hub' },
  });
  const COPIED = 'Всё, что уже скопировано на «Q Hub», останется';
  const TAIL = 'У «Laptop» снова будут прежние правила хранения. Освободившиеся там файлы скачаются снова, только если копия осталась на другом устройстве или на Q Hub, и когда нужные устройства будут на связи';
  const CASES: Array<[string, Stop, string]> = [
    ['returns', { mode: 'device_only', reason: null }, 'Папка снова станет «не на Q Hub»: отправка на Q Hub прекратится, а уже отправленное Q Hub удалит, когда копии будут на нужном числе устройств'],
    ['freeing has begun', { mode: 'keep', reason: 'release_started' }, `Папка останется на Q Hub: место на «Laptop» уже могло начать освобождаться. ${COPIED}`],
    ['shared now', { mode: 'keep', reason: 'folder_shared' }, `Папка останется на Q Hub: к ней открыт доступ другим людям. ${COPIED}`],
    ['kept before', { mode: 'keep', reason: null }, `Папка останется на Q Hub: она и без этого переноса должна там храниться. ${COPIED}`],
  ];

  it.each(CASES)('the question says it: %s', async (_name, hubRuleOnStop, sentence) => {
    const w = toHub({ state: 'releasing', hubRuleOnStop });
    await w.get('[data-move-stop]').trigger('click');
    expect(w.get('[data-move-stop-text]').text()).toBe(`Остановить перенос? ${sentence}. ${TAIL}`);
  });

  it.each(CASES)('before releasing, where nothing is asked, the card says it: %s', (_name, hubRuleOnStop, sentence) => {
    const hint = toHub({ state: 'copying', hubRuleOnStop }).get('[data-move-stop-hint]').text();
    const main = sentence.split(`. ${COPIED}`)[0]!;
    expect(hint).toBe(`Если отменить перенос, ${main.charAt(0).toLowerCase()}${main.slice(1)}`);
  });

  it.each<[string, Stop, string]>([
    ['returns', { mode: 'device_only', reason: null }, 'Перенос отменён. Папка снова «не на Q Hub»: отправка на Q Hub прекращена, а уже отправленное Q Hub удалит, когда копии будут на нужном числе устройств'],
    ['freeing has begun', { mode: 'keep', reason: 'release_started' }, 'Перенос отменён. Скопированное на «Q Hub» остаётся. Папка остаётся на Q Hub: место на «Laptop» уже могло начать освобождаться'],
    ['shared now', { mode: 'keep', reason: 'folder_shared' }, 'Перенос отменён. Скопированное на «Q Hub» остаётся. Папка остаётся на Q Hub: к ней открыт доступ другим людям'],
    ['kept before', { mode: 'keep', reason: null }, 'Перенос отменён. Скопированное на «Q Hub» остаётся. Папка остаётся на Q Hub: она и без этого переноса должна там храниться'],
  ])('the stopped card says what the stop did: %s', (_name, hubRuleOnStop, text) => {
    const w = toHub({ state: 'cancelled', releaseStarted: false, hubRuleOnStop });
    expect(w.get('.mv-t').text()).toBe(`${text}. Источник не тронут`);
    expect(w.find('[data-move-stop-hint]').exists()).toBe(false);
  });

  it('a hub that does not say keeps the old words', async () => {
    const w = toHub({ state: 'releasing' });
    await w.get('[data-move-stop]').trigger('click');
    expect(w.get('[data-move-stop-text]').text()).toBe(`Остановить перенос? ${COPIED}. ${TAIL}`);
    expect(toHub({ state: 'copying' }).find('[data-move-stop-hint]').exists()).toBe(false);
  });

  it('a failed move says the folder stays on Q Hub', () => {
    const stays = 'Папка остаётся на Q Hub';
    const failed = (code: string, over: Partial<DriveMove> = {}) => toHub({ state: 'failed', error: { code }, releaseStarted: false, ...over }).get('.mv-t').text();
    expect(failed('target_lost')).toContain(stays);
    expect(failed('something_new')).toContain(stays);
    // The person changed the rule, or the folder is gone: nothing can be promised about it.
    expect(failed('rules_changed')).not.toContain(stays);
    expect(failed('folder_gone')).not.toContain(stays);
    expect(failed('target_lost', { to: { kind: 'device', nodeId: 'home' } })).not.toContain(stays);
  });
});
