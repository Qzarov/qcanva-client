// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';

const env = vi.hoisted(() => ({ desktop: true, load: vi.fn() }));
vi.mock('../../desktop/bridge', () => ({ isDesktop: () => env.desktop, isStorageControlEnabled: () => false, bridge: {} }));
vi.mock('../../api/yandexDisk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/yandexDisk')>();
  return { ...actual, yandexDisk: { ...actual.yandexDisk, list: vi.fn(), connectUrl: vi.fn() } };
});
vi.mock('../../composables/useYandexDisk', () => ({
  useYandexDisk: () => ({
    status: ref({ enabled: true, connected: false, reconnectRequired: false, displayName: null, login: null }),
    load: env.load,
    noteError: vi.fn(),
  }),
}));

import DashboardYandexDisk from './DashboardYandexDisk.vue';
import { yandexDisk } from '../../api/yandexDisk';
import { useI18n } from '../../composables/useI18n';
import { OAUTH_WINDOW_TIMEOUT_MS } from '../../desktop/oauthWindow';

enableAutoUnmount(afterEach);

describe('DashboardYandexDisk connect button in the desktop app', () => {
  let open: ReturnType<typeof vi.spyOn>;
  let assign: ReturnType<typeof vi.fn>;
  const origLocation = window.location;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    useI18n().setLocale('en');
    env.desktop = true;
    env.load.mockResolvedValue(null);
    vi.mocked(yandexDisk.connectUrl).mockResolvedValue({ url: 'https://oauth.yandex.ru/authorize?x=1' } as never);
    open = vi.spyOn(window, 'open').mockReturnValue({ closed: false } as Window);
    assign = vi.fn();
    Object.defineProperty(window, 'location', { configurable: true, value: { ...origLocation, assign } });
  });
  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(window, 'location', { configurable: true, value: origLocation });
    open.mockRestore();
  });

  async function mountView() {
    const w = mount(DashboardYandexDisk, { attachTo: document.body, props: { path: '/', viewMode: 'grid', selectedKeys: [] } });
    await flushPromises();
    return w;
  }
  const button = (w: Awaited<ReturnType<typeof mountView>>) => w.get('[data-yandex-connect-button]');
  const press = async (w: Awaited<ReturnType<typeof mountView>>) => {
    await button(w).trigger('click');
    await flushPromises();
  };

  it('opens the sign-in page in a separate window and does not navigate the app away', async () => {
    const w = await mountView();
    await press(w);
    expect(open).toHaveBeenCalledWith('https://oauth.yandex.ru/authorize?x=1', '_blank');
    expect(assign).not.toHaveBeenCalled();
    expect(button(w).attributes('disabled')).toBeDefined();
  });

  it('frees the button when the window is closed, and reads the status again', async () => {
    const win = { closed: false };
    open.mockReturnValue(win as Window);
    const w = await mountView();
    env.load.mockClear();
    await press(w);
    win.closed = true;
    await vi.advanceTimersByTimeAsync(1000);
    await flushPromises();
    expect(button(w).attributes('disabled')).toBeUndefined();
    expect(env.load).toHaveBeenCalledWith(true);
  });

  it('frees the button after two minutes when the window stays open', async () => {
    const w = await mountView();
    await press(w);
    await vi.advanceTimersByTimeAsync(OAUTH_WINDOW_TIMEOUT_MS - 1000);
    expect(button(w).attributes('disabled')).toBeDefined();
    await vi.advanceTimersByTimeAsync(1000);
    await flushPromises();
    expect(button(w).attributes('disabled')).toBeUndefined();
  });

  it('frees the button after two minutes even when the shell gives no window back', async () => {
    open.mockReturnValue(null);
    const w = await mountView();
    await press(w);
    expect(button(w).attributes('disabled')).toBeDefined();
    await vi.advanceTimersByTimeAsync(OAUTH_WINDOW_TIMEOUT_MS);
    await flushPromises();
    expect(button(w).attributes('disabled')).toBeUndefined();
  });

  it('when the focus comes back after a sign-in was started, frees the button and reads the status again', async () => {
    open.mockReturnValue(null);
    const w = await mountView();
    await press(w);
    expect(button(w).attributes('disabled')).toBeDefined();
    env.load.mockClear();
    window.dispatchEvent(new Event('focus'));
    await flushPromises();
    expect(button(w).attributes('disabled')).toBeUndefined();
    expect(env.load).toHaveBeenCalledWith(true);
    // the watcher is gone: nothing fires later
    env.load.mockClear();
    await vi.advanceTimersByTimeAsync(OAUTH_WINDOW_TIMEOUT_MS);
    expect(env.load).not.toHaveBeenCalled();
  });

  it('focus without a started sign-in does nothing', async () => {
    const w = await mountView();
    env.load.mockClear();
    window.dispatchEvent(new Event('focus'));
    expect(env.load).not.toHaveBeenCalled();
    w.unmount();
  });

  it('after unmounting, focus does nothing', async () => {
    const w = await mountView();
    await press(w);
    w.unmount();
    env.load.mockClear();
    window.dispatchEvent(new Event('focus'));
    expect(env.load).not.toHaveBeenCalled();
  });

  it('outside the app it still navigates the page as before and ignores focus', async () => {
    env.desktop = false;
    const w = await mountView();
    env.load.mockClear();
    await press(w);
    expect(assign).toHaveBeenCalledWith('https://oauth.yandex.ru/authorize?x=1');
    expect(open).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('focus'));
    expect(env.load).not.toHaveBeenCalled();
  });

  it('frees the button and reports when the connect link cannot be got', async () => {
    vi.mocked(yandexDisk.connectUrl).mockRejectedValue(new Error('down'));
    const w = await mountView();
    await press(w);
    expect(button(w).attributes('disabled')).toBeUndefined();
    expect(w.emitted('feedback')?.[0]?.[0]).toBe('error');
  });
});
