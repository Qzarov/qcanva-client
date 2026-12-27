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
    // The old explanation stays, the list goes below it.
    const text = w.get('[data-logout-sync] .dlg-t');
    expect(text.text()).toBe(useI18n().t('dskLogoutText'));
    expect(text.element.compareDocumentPosition(w.get('[data-logout-impact]').element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await w.get('[data-logout-cancel]').trigger('click');
    expect(h.logout).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
    expect(w.find('[data-logout-sync]').exists()).toBe(false);
  });

  it('the only-here warning steps aside for the exact list and stays while the list is unknown', async () => {
    h.getStorageMap.mockResolvedValue({ folders: [{ devices: [{ nodeId: 'n1', onlyHereFiles: 2 }] }] });
    h.getLogoutImpact.mockResolvedValue(risk);
    const { w } = await open();
    expect(w.find('[data-logout-only-here]').exists()).toBe(false);
    w.unmount();
    __resetLogoutInterceptForTests();
    h.getLogoutImpact.mockRejectedValue(new Error('offline'));
    const unknown = (await open()).w;
    expect(unknown.get('[data-logout-sync] .dlg-t').text()).toBe(useI18n().t('dskLogoutText'));
    expect(unknown.find('[data-logout-only-here]').exists()).toBe(true);
    expect(unknown.get('[data-impact-unknown] [role="alert"]').text()).toBe(useI18n().t('qcLogoutLosesUnknown'));
    expect(unknown.get('[data-impact-recheck]').attributes('aria-describedby')).toBeUndefined();
  });

  it('both checks failed: one «Не удалось проверить», the button stays and is described by it', async () => {
    h.getStorageMap.mockRejectedValue(new Error('offline'));
    h.getSafety.mockRejectedValue(new Error('offline'));
    h.getLogoutImpact.mockRejectedValue(new Error('offline'));
    const { w } = await open();
    const warn = w.get('[data-logout-only-here]');
    expect(warn.text()).toBe(useI18n().t('dskDisconnectUnknown'));
    expect(warn.attributes('role')).toBe('alert');
    expect(w.get('[data-impact-unknown]').text()).toBe('Проверить снова');
    expect(w.get('[data-impact-unknown]').find('[role="alert"]').exists()).toBe(false);
    expect(w.get('[data-impact-recheck]').attributes('aria-describedby')).toBe(warn.attributes('id'));
    expect(warn.attributes('id')).toBeTruthy();
  });

  it('«Проверить снова» asks the only-here check again too', async () => {
    h.getStorageMap.mockRejectedValue(new Error('offline'));
    h.getSafety.mockRejectedValue(new Error('offline'));
    h.getLogoutImpact.mockRejectedValue(new Error('offline'));
    const { w } = await open();
    h.getStorageMap.mockResolvedValue({ folders: [] });
    h.getLogoutImpact.mockResolvedValue({ ...risk, toZero: empty });
    await w.get('[data-impact-recheck]').trigger('click');
    await flushPromises();
    expect(w.find('[data-logout-only-here]').exists()).toBe(false);
    expect(w.find('[data-impact-unknown]').exists()).toBe(false);
  });

  it('the dialog is described by its explanation and by the risk, for a screen reader', async () => {
    h.getLogoutImpact.mockResolvedValue(risk);
    const { w } = await open();
    const ids = w.get('[aria-describedby^="logout-text"]').attributes('aria-describedby')!.split(' ');
    const said = ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
    expect(said).toContain(useI18n().t('dskLogoutText'));
    expect(said).toContain(useI18n().t('qcLogoutLoses'));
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
    ['409 prerequisite_flag_off', () => Promise.reject(new ApiError(409, 'x', { code: 'prerequisite_flag_off' }))],
    ['an old hub without the route', () => Promise.reject(new ApiError(404, 'Cannot GET'))],
  ])('%s: the usual question, silently', async (_name, answer) => {
    h.getLogoutImpact.mockImplementation(answer);
    const { w } = await open();
    expect(w.find('[data-logout-impact]').exists()).toBe(false);
    expect(w.find('[data-impact-unknown]').exists()).toBe(false);
    expect(w.get('[data-logout-stop]').attributes('disabled')).toBeUndefined();
    expect(w.find('[data-logout-error]').exists()).toBe(false);
  });

  it.each([
    ['a network error', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['500', () => Promise.reject(new ApiError(500, 'boom_code', { code: 'boom_code' }))],
    ['an answer of another shape', () => Promise.resolve({ ok: true })],
    ['an empty body', () => Promise.resolve(undefined)],
    ['a group without its sample', () => Promise.resolve({ toZero: { files: 1 }, belowRequired: empty })],
  ])('%s: says it could not be checked, «Отмена» focused, «всё равно» still signs out', async (_name, answer) => {
    h.getLogoutImpact.mockImplementation(answer);
    const { w, signOut } = await open();
    await flushPromises();
    const text = w.get('[data-impact-unknown]').text();
    expect(text).toContain('Не удалось проверить, какие файлы останутся без копий');
    expect(text).not.toContain('boom_code');
    expect(document.activeElement).toBe(w.get('[data-logout-cancel]').element);
    expect(w.get('[data-logout-anyway]').text()).toBe('Выйти всё равно');
    await w.get('[data-logout-anyway]').trigger('click');
    await flushPromises();
    expect(h.logout).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('a hub that hangs is given up after 8 s as unknown; «Отмена» works meanwhile', async () => {
    vi.useFakeTimers();
    try {
      h.getLogoutImpact.mockReturnValue(new Promise(() => undefined));
      const { w } = await open();
      expect(w.get('[data-logout-stop]').attributes('disabled')).toBeDefined();
      expect(w.get('[data-logout-cancel]').attributes('disabled')).toBeUndefined();
      await vi.advanceTimersByTimeAsync(7900);
      expect(w.find('[data-impact-unknown]').exists()).toBe(false);
      await vi.advanceTimersByTimeAsync(100);
      await flushPromises();
      expect(w.find('[data-impact-unknown]').exists()).toBe(true);
      expect(w.get('[data-logout-anyway]').attributes('disabled')).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('«Проверить снова» asks again and shows what it finds; signing out stays possible meanwhile', async () => {
    let answer!: (v: unknown) => void;
    h.getLogoutImpact.mockRejectedValueOnce(new TypeError('x')).mockReturnValueOnce(new Promise((r) => { answer = r; }));
    const { w } = await open();
    await w.get('[data-impact-recheck]').trigger('click');
    expect(h.getLogoutImpact).toHaveBeenCalledTimes(2);
    expect(w.get('[data-logout-anyway]').attributes('disabled')).toBeUndefined();
    expect(document.activeElement).toBe(w.get('[data-logout-cancel]').element);
    answer(risk);
    await flushPromises();
    expect(w.find('[data-impact-unknown]').exists()).toBe(false);
    expect(w.find('[data-logout-impact]').exists()).toBe(true);
  });

  it('«Проверить снова» that finds nothing at risk keeps the focus on «Отмена», inside the dialog', async () => {
    h.getLogoutImpact.mockRejectedValueOnce(new TypeError('x')).mockResolvedValueOnce({ ...risk, toZero: empty });
    const { w } = await open();
    await w.get('[data-impact-recheck]').trigger('click');
    await flushPromises();
    expect(w.find('[data-impact-unknown]').exists()).toBe(false);
    expect(w.find('[data-logout-stop]').exists()).toBe(true);
    expect(document.activeElement).toBe(w.get('[data-logout-cancel]').element);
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
