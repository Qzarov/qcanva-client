// @vitest-environment jsdom
import { effectScope, nextTick, ref } from 'vue';
import { afterEach, expect, it, vi } from 'vitest';
import { useFolderFrequency } from './useFolderFrequency';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  localStorage.clear();
});

it('keeps visit counts per account and restores them after remount', async () => {
  vi.stubEnv('VITE_QSPACE_FOLDER_FREQUENCY_ENABLED', '1');
  const user = ref('a');
  const folder = ref<string | null>('f');
  const scope = effectScope();
  const accent = scope.run(() => useFolderFrequency(() => user.value, () => folder.value))!;
  const first = accent('f').style!['--folder-heat'];
  folder.value = null;
  await nextTick();
  folder.value = 'f';
  await nextTick();
  expect(parseInt(accent('f').style!['--folder-heat'])).toBeGreaterThan(parseInt(first));
  folder.value = null;
  user.value = 'b';
  await nextTick();
  expect(accent('f')).toEqual({});
  scope.stop();
  const remounted = effectScope();
  const restored = remounted.run(() => useFolderFrequency(() => 'a', () => null))!;
  expect(restored('f')['data-folder-opens']).toBe(2);
  remounted.stop();
});

it.each([undefined, '0', '1'])('handles blocked storage with flag %s', flag => {
  vi.stubEnv('VITE_QSPACE_FOLDER_FREQUENCY_ENABLED', flag);
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw Error('blocked'); });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('blocked'); });
  const scope = effectScope();
  const accent = scope.run(() => useFolderFrequency(() => 'a', () => 'f'))!;
  expect(accent('f')['data-folder-opens']).toBe(flag === '1' ? 1 : undefined);
  scope.stop();
});

it('filters old, invalid and future visits and refreshes when a suspended page returns', () => {
  vi.useFakeTimers();
  vi.stubEnv('VITE_QSPACE_FOLDER_FREQUENCY_ENABLED', '1');
  const now = Date.now();
  const boundary = now - 14 * 86_400_000;
  localStorage.setItem('qspace:folder-opens:v1:a', JSON.stringify([['legacy', 40]]));
  localStorage.setItem('qspace:folder-opens:v2:a', JSON.stringify([
    ['f', [boundary - 1, boundary, boundary + 1, now, now + 1, null, 'invalid']],
  ]));
  const scope = effectScope();
  const accent = scope.run(() => useFolderFrequency(() => 'a', () => null))!;
  expect(accent('legacy')).toEqual({});
  expect(accent('f')['data-folder-opens']).toBe(2);
  vi.advanceTimersByTime(1);
  expect(accent('f')['data-folder-opens']).toBe(1);
  vi.setSystemTime(now + 14 * 86_400_000);
  window.dispatchEvent(new Event('pageshow'));
  expect(accent('f')).toEqual({});
  // Drain jsdom storage notifications before checking the expiry timer.
  vi.advanceTimersByTime(10);
  expect(vi.getTimerCount()).toBe(0);
  scope.stop();
});
