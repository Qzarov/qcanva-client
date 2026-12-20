// @vitest-environment jsdom
import { effectScope, ref } from 'vue';
import { afterEach, expect, it, vi } from 'vitest';
import { useFileFrequency } from './useFileFrequency';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  localStorage.clear();
});

it('stores typed opens per account, independent of rendering and folder history', () => {
  vi.stubEnv('VITE_QSPACE_FILE_FREQUENCY_ENABLED', '1');
  const user = ref<string | undefined>('a');
  const scope = effectScope();
  const { recordFileOpen, fileAccent } = scope.run(() => useFileFrequency(() => user.value))!;
  recordFileOpen('canvas', 'id');
  expect(fileAccent('text-document', 'id')).toEqual({});
  const first = fileAccent('canvas', 'id').style!['--tile-fill'];
  expect(fileAccent('canvas', 'id')['data-file-opens']).toBe(1);
  recordFileOpen('canvas', 'id');
  expect(parseInt(fileAccent('canvas', 'id').style!['--tile-fill'])).toBeGreaterThan(parseInt(first));
  user.value = undefined;
  recordFileOpen('canvas', 'id');
  expect(fileAccent('canvas', 'id')).toEqual({});
  user.value = 'b';
  expect(fileAccent('canvas', 'id')).toEqual({});
  user.value = 'a';
  expect(fileAccent('canvas', 'id')['data-file-opens']).toBe(2);
  expect(localStorage.length).toBe(1);
  scope.stop();
});

it('retains 500 most recently opened files and unifies file aliases', () => {
  vi.stubEnv('VITE_QSPACE_FILE_FREQUENCY_ENABLED', '1');
  const scope = effectScope();
  const { recordFileOpen, fileAccent } = scope.run(() => useFileFrequency(() => 'a'))!;
  for (let i = 0; i < 500; i++) recordFileOpen('drive-file', String(i));
  recordFileOpen('file', '0');
  recordFileOpen('canvas', 'new');
  expect(fileAccent('drive-file', '0')['data-file-opens']).toBe(2);
  expect(fileAccent('file', '1')).toEqual({});
  expect(JSON.parse(localStorage.getItem('qspace:file-opens:v2:a')!)).toHaveLength(500);
  scope.stop();
});

it.each([undefined, '0'])('does not access storage when disabled (%s)', flag => {
  vi.stubEnv('VITE_QSPACE_FILE_FREQUENCY_ENABLED', flag);
  const get = vi.spyOn(Storage.prototype, 'getItem');
  const set = vi.spyOn(Storage.prototype, 'setItem');
  const { recordFileOpen, fileAccent } = useFileFrequency(() => 'a');
  recordFileOpen('canvas', 'id');
  expect(fileAccent('canvas', 'id')).toEqual({});
  expect(get).not.toHaveBeenCalled();
  expect(set).not.toHaveBeenCalled();
});

it('expires each opening at exactly 14 days, cancels timers and ignores v1 counts', () => {
  vi.useFakeTimers();
  const fortnight = 14 * 86_400_000;
  vi.stubEnv('VITE_QSPACE_FILE_FREQUENCY_ENABLED', '1');
  localStorage.setItem('qspace:file-opens:v1:a', JSON.stringify([['canvas:id', 42]]));
  const scope = effectScope();
  const { recordFileOpen, fileAccent } = scope.run(() => useFileFrequency(() => 'a'))!;
  const count = () => fileAccent('canvas', 'id')['data-file-opens'];
  expect(count()).toBeUndefined();
  recordFileOpen('canvas', 'id');
  vi.advanceTimersByTime(1000);
  recordFileOpen('canvas', 'id');
  vi.advanceTimersByTime(fortnight - 1001);
  expect(count()).toBe(2);
  vi.advanceTimersByTime(1);
  expect(count()).toBe(1);
  vi.advanceTimersByTime(1000);
  expect(count()).toBeUndefined();
  expect(localStorage.getItem('qspace:file-opens:v2:a')).toBeNull();
  recordFileOpen('canvas', 'id');
  // Drain jsdom storage notifications before checking the expiry timer.
  vi.advanceTimersByTime(10);
  expect(vi.getTimerCount()).toBe(1);
  scope.stop();
  expect(vi.getTimerCount()).toBe(0);
});

it('fills the tile before increasing intensity and reverses both as opens expire', () => {
  vi.useFakeTimers();
  vi.stubEnv('VITE_QSPACE_FILE_FREQUENCY_ENABLED', '1');
  const scope = effectScope();
  const { recordFileOpen, fileAccent } = scope.run(() => useFileFrequency(() => 'a'))!;
  const check = (fill: number, heat: number) => {
    expect(fileAccent('canvas', 'id').style).toEqual({ '--tile-fill': fill + '%', '--file-heat': heat + '%' });
  };
  const steps: [number, number, number][] = [
    [1, 0, 0], [2, 20, 20], [3, 20, 20], [4, 40, 20], [5, 40, 20],
    [6, 60, 20], [7, 60, 20], [8, 80, 20], [9, 80, 20], [10, 100, 20],
    [11, 100, 20], [12, 100, 20], [13, 100, 25], [16, 100, 30],
    [45, 100, 75], [46, 100, 80], [49, 100, 80],
  ];
  let opened = 0;
  for (const [count, fill, heat] of steps) {
    while (opened < count) {
      recordFileOpen('canvas', 'id');
      opened++;
      vi.advanceTimersByTime(100);
    }
    check(fill, heat);
  }
  vi.advanceTimersByTime(14 * 86_400_000 - 1300);
  check(100, 20);
  vi.advanceTimersByTime(300);
  check(80, 20);
  vi.advanceTimersByTime(800);
  check(0, 0);
  scope.stop();
});
