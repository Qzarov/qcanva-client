// @vitest-environment jsdom
import { ref } from 'vue';
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ logout: vi.fn(), getSafety: vi.fn(), getStorageMap: vi.fn(), getLogoutImpact: vi.fn() }));
const node = vi.hoisted(() => ({ current: null as any }));

vi.mock('./bridge', () => ({ isDesktop: () => true, isStorageControlEnabled: () => true, bridge: { logout: h.logout } }));
vi.mock('../api/drive', async (orig) => ({
  ...(await orig<typeof import('../api/drive')>()),
  driveApi: { getSafety: h.getSafety, getStorageMap: h.getStorageMap, getLogoutImpact: h.getLogoutImpact },
}));
vi.mock('./useLocalNode', () => ({ useLocalNode: () => node.current }));

import { ApiError } from '../api/client';
import { useI18n } from '../composables/useI18n';
import LogoutSyncDialog from './LogoutSyncDialog.vue';
import { __resetLogoutInterceptForTests, interceptLogout, registerLogoutHost, useLogoutRequest } from './logoutIntercept';

const UiModalStub = { template: '<div data-modal><slot /></div>' };
const empty = { files: 0, bytes: 0, sample: [] };
const s = (n: number) => ({ fileId: `id${n}`, name: `f${n}.jpg`, path: `/f${n}.jpg`, copiesAfter: 0, required: 2 });
const risk = { nodeId: 'n1', belowRequired: empty, toZero: { files: 3, bytes: 3072, sample: [s(1), s(2), s(3)] }, truncated: false };

/** The host in small: the dialog, wired to the request exactly as DesktopShellHost does it. */
const Host = {
  components: { LogoutSyncDialog },
  setup: () => ({ logout: useLogoutRequest() }),
  template: '<LogoutSyncDialog v-if="logout.pending.value" @cancel="logout.cancel()" @done="logout.finish()" />',
};

async function open(signOut = vi.fn()) {
  registerLogoutHost(() => 'synced');
  const w = mount(Host, { attachTo: document.body, global: { stubs: { UiModal: UiModalStub } } });
  expect(interceptLogout(signOut)).toBe(true);
  await flushPromises();
  return { w, signOut };
}

enableAutoUnmount(afterEach);

describe('signing out: files at risk', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useI18n().setLocale('ru');
    document.body.innerHTML = '';
    node.current = { nodeId: ref('n1') };
    h.getSafety.mockResolvedValue({ notOnHub: { devices: [] } });
    h.getStorageMap.mockResolvedValue({ folders: [] });
    h.getLogoutImpact.mockResolvedValue({ ...risk, toZero: empty });
    h.logout.mockResolvedValue({});
    __resetLogoutInterceptForTests();
  });

  it('nothing at risk: the usual question, unchanged', async () => {
    const { w } = await open();
    expect(h.getLogoutImpact).toHaveBeenCalledWith('n1');
    expect(w.find('[data-logout-impact]').exists()).toBe(false);
    expect(w.findAll('.dlg-a button')).toHaveLength(3);
    expect(w.get('[data-logout-stop]').attributes('disabled')).toBeUndefined();
  });

  it('lists three files; «Отмена» has the focus and calls nothing', async () => {
    h.getLogoutImpact.mockResolvedValue(risk);
    const { w, signOut } = await open();
    expect(w.findAll('[data-impact-file]')).toHaveLength(3);
    expect(w.find('[data-logout-stop]').exists()).toBe(false);
    expect(document.activeElement).toBe(w.get('[data-logout-cancel]').element);
    await w.get('[data-logout-cancel]').trigger('click');
    expect(h.logout).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
    expect(w.find('[data-logout-sync]').exists()).toBe(false);
  });

  it('«Выйти всё равно» runs the sign-out once, also on a double click', async () => {
    h.getLogoutImpact.mockResolvedValue(risk);
    let done!: (v: unknown) => void;
    h.logout.mockReturnValue(new Promise((r) => { done = r; }));
    const { w, signOut } = await open();
    const btn = w.get('[data-logout-anyway]');
    expect(btn.text()).toBe('Выйти всё равно');
    const el = btn.element as HTMLButtonElement;
    el.click();
    el.click();
    done({});
    await Promise.resolve();
    el.click();
    await flushPromises();
    el.click();
    expect(h.logout).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('keeping the computer connected stays possible and touches no service', async () => {
    h.getLogoutImpact.mockResolvedValue(risk);
    const { w, signOut } = await open();
    await w.get('[data-logout-keep]').trigger('click');
    expect(h.logout).not.toHaveBeenCalled();
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['404 feature_disabled', () => Promise.reject(new ApiError(404, 'x', { code: 'feature_disabled' }))],
    ['a network error', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['an old hub answering something else', () => Promise.resolve({ ok: true })],
    ['an empty body', () => Promise.resolve(undefined)],
  ])('%s: the usual question', async (_name, answer) => {
    h.getLogoutImpact.mockImplementation(answer);
    const { w } = await open();
    expect(w.find('[data-logout-impact]').exists()).toBe(false);
    expect(w.get('[data-logout-stop]').attributes('disabled')).toBeUndefined();
    expect(w.find('[data-logout-error]').exists()).toBe(false);
  });

  it('a hub that hangs is given up after 3 s', async () => {
    vi.useFakeTimers();
    try {
      h.getLogoutImpact.mockReturnValue(new Promise(() => undefined));
      const { w } = await open();
      expect(w.get('[data-logout-stop]').attributes('disabled')).toBeDefined();
      await vi.advanceTimersByTimeAsync(3000);
      await flushPromises();
      expect(w.get('[data-logout-stop]').attributes('disabled')).toBeUndefined();
      expect(w.find('[data-logout-impact]').exists()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a failed sign-out from the list is shown and can be retried', async () => {
    h.getLogoutImpact.mockResolvedValue(risk);
    h.logout.mockRejectedValueOnce(new Error('slow'));
    const { w, signOut } = await open();
    await w.get('[data-logout-anyway]').trigger('click');
    await flushPromises();
    expect(w.get('[data-logout-error]').text()).toContain('slow');
    expect(signOut).not.toHaveBeenCalled();
    await w.get('[data-logout-anyway]').trigger('click');
    await flushPromises();
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('a computer without a known id asks the hub nothing', async () => {
    node.current.nodeId.value = null;
    const { w } = await open();
    expect(h.getLogoutImpact).not.toHaveBeenCalled();
    expect(w.get('[data-logout-stop]').attributes('disabled')).toBeUndefined();
  });
});
