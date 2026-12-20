// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { prepareDeleteFeedback } from './deleteFeedback';
import { preparePaperSound, playPaperSound } from './paperSound';
import { captureCrumple } from './paperCrumple';
import { useDashboardBulkDelete } from './useDashboardBulkDelete';

vi.mock('./paperSound', () => ({ preparePaperSound: vi.fn(), playPaperSound: vi.fn() }));
vi.mock('./paperCrumple', () => ({ captureCrumple: vi.fn(), STACK_MS: 280 }));
vi.mock('./useActivityJournal', () => ({ useActivityJournal: () => ({
  startTask: () => 'task', updateTask: vi.fn(), failTask: vi.fn(), completeTask: vi.fn(),
}) }));
vi.mock('./useI18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
const flag = 'VITE_QSPACE_DELETE_FEEDBACK_ENABLED';
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  document.body.replaceChildren();
});

it.each([undefined, '0'])('keeps feedback opt-in (%s)', value => {
  vi.stubEnv(flag, value);
  prepareDeleteFeedback()();
  expect(preparePaperSound).not.toHaveBeenCalled();
  expect(playPaperSound).not.toHaveBeenCalled();
  expect(captureCrumple).not.toHaveBeenCalled();
});

it.each([
  ['folder:1', 'selectKey', 'folder:1'],
  ['text-document:2', 'selectKey', 'text-document:2'],
  ['drive-file:3', 'folderFile', '3'],
  ['drive-file:4', 'fileId', '4'],
  ['yandex:/dir', 'selectKey', 'yandex-folder:/dir'],
])('captures %s before the request but waits for success to animate', (key, attribute, value) => {
  const animate = vi.fn();
  vi.mocked(captureCrumple).mockReturnValueOnce(animate);
  vi.stubEnv(flag, '1');
  vi.stubGlobal('CSS', { escape: (s: string) => s });
  const card = document.createElement('div');
  card.dataset[attribute] = value;
  const rect = new DOMRect(25, 55, 130, 75);
  card.getBoundingClientRect = () => rect;
  document.body.append(card);
  const play = prepareDeleteFeedback(key);
  expect(preparePaperSound).toHaveBeenCalledOnce();
  expect(playPaperSound).not.toHaveBeenCalled();
  expect(captureCrumple).toHaveBeenCalledWith(card);
  expect(animate).not.toHaveBeenCalled();
  card.remove();
  play();
  expect(animate).toHaveBeenCalledOnce();
  expect(playPaperSound).toHaveBeenCalledOnce();
});

it.each(['cancel', 'failure', 'success'])('plays once for the successfully deleted prefix (%s)', async outcome => {
  vi.stubEnv(flag, '1');
  const { bulkDelete } = useDashboardBulkDelete({
    getItems: () => [1, 2], getDriveFiles: () => [], getYandexFiles: () => [], getSkippedCount: () => 0,
    confirm: async () => outcome !== 'cancel',
    runAction: task => task(),
    deleteItem: async id => { if (outcome === 'failure' && id === 2) throw new Error('failed'); },
    trashDriveFile: vi.fn(), removeYandexFile: vi.fn(), afterSuccess: vi.fn(),
  });
  if (outcome === 'failure') await expect(bulkDelete()).rejects.toThrow('failed');
  else await bulkDelete();
  expect(playPaperSound).toHaveBeenCalledTimes(outcome === 'cancel' ? 0 : 1);
  expect(captureCrumple).not.toHaveBeenCalled();
});

it('only plays sound when the card is offscreen', () => {
  vi.stubEnv(flag, '1');
  vi.stubGlobal('CSS', { escape: (s: string) => s });
  const card = document.createElement('div');
  card.dataset.selectKey = 'folder:1';
  card.getBoundingClientRect = () => new DOMRect(25, -125, 130, 75);
  document.body.append(card);
  prepareDeleteFeedback('folder:1')();
  expect(captureCrumple).not.toHaveBeenCalled();
  expect(playPaperSound).toHaveBeenCalledOnce();
});

it('stacks only the successful cards and delays sound until the stack is ready', () => {
  vi.useFakeTimers();
  try {
    vi.stubEnv(flag, '1');
    vi.stubGlobal('CSS', { escape: (s: string) => s });
    const cards = ['folder:a', 'drive-file:b', 'canvas:c'].map((key) => {
      const card = document.createElement('div');
      card.dataset.selectKey = key;
      card.getBoundingClientRect = () => new DOMRect(10, 10, 100, 80);
      document.body.append(card);
      return card;
    });
    const animate = vi.fn();
    vi.mocked(captureCrumple).mockReturnValueOnce(animate);
    const play = prepareDeleteFeedback(['folder:a', 'drive-file:b', 'canvas:c']);
    expect(captureCrumple).toHaveBeenCalledWith(cards);
    play(['folder:a', 'canvas:c']);
    expect(animate).toHaveBeenCalledWith([cards[0], cards[2]]);
    vi.advanceTimersByTime(279);
    expect(playPaperSound).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(playPaperSound).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});
