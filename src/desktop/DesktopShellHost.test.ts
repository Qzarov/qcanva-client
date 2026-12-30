// @vitest-environment jsdom
import { reactive, ref } from 'vue';
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach } from 'vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ logout: vi.fn(), push: vi.fn(), desktop: true, getSafety: vi.fn(), getStorageMap: vi.fn(), getLogoutImpact: vi.fn() }));
const node = vi.hoisted(() => ({ current: null as any }));
const route = vi.hoisted(() => ({ current: null as any }));

vi.mock('./bridge', () => ({
  isDesktop: () => h.desktop,
  isStorageControlEnabled: () => true,
  bridge: { logout: h.logout },
}));
vi.mock('../api/drive', async (orig) => ({ ...(await orig<typeof import('../api/drive')>()), driveApi: { getSafety: h.getSafety, getStorageMap: h.getStorageMap, getLogoutImpact: h.getLogoutImpact } }));
vi.mock('./useLocalNode', () => ({ useLocalNode: () => node.current }));
vi.mock('vue-router', () => ({ useRoute: () => route.current, useRouter: () => ({ push: h.push }) }));

import { useI18n } from '../composables/useI18n';
import { clearToken, setToken } from '../api/client';
import DesktopShellHost from './DesktopShellHost.vue';
import * as storageFlowModule from './storageFlow';
const confirmRef = storageFlowModule.useStorageFlow().confirm;
import { __resetLogoutInterceptForTests, interceptLogout } from './logoutIntercept';
import { DesktopError } from './types';

const UiModalStub = { template: '<div data-modal><slot /></div>' };
const ConnectStub = { emits: ['close'], template: '<div data-connect-stub><button data-stub-close @click="$emit(\'close\')">x</button></div>' };

function signIn(id = 'u1', mode = 'user') {
  localStorage.setItem('token', 't');
  localStorage.setItem('accessMode', mode);
  localStorage.setItem('currentUser', JSON.stringify({ id, email: 'a@b.c', accessMode: mode }));
}
function mountHost() {
  return mount(DesktopShellHost, {
    attachTo: document.body,
    global: { stubs: { UiModal: UiModalStub, ConnectComputerDialog: ConnectStub } },
  });
}

enableAutoUnmount(afterEach);

describe('DesktopShellHost', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.getLogoutImpact.mockResolvedValue({ toZero: { files: 0, bytes: 0, sample: [] }, belowRequired: { files: 0, bytes: 0, sample: [] } });
    useI18n().setLocale('ru');
    localStorage.clear();
    document.body.innerHTML = '';
    h.desktop = true;
    signIn();
    h.getSafety.mockResolvedValue({ notOnHub: { devices: [] } });
    h.getStorageMap.mockRejectedValue(new Error('no map'));
    node.current = { state: ref('not_connected'), infoLoaded: ref(true), ownership: ref('own'), nodeId: ref('n1') };
    route.current = reactive({ name: 'home', path: '/home' });
    __resetLogoutInterceptForTests();
  });

  it('draws nothing in a browser', () => {
    h.desktop = false;
    const w = mountHost();
    expect(w.text()).toBe('');
    expect(w.element.nodeType === 8 || w.element.children.length === 0).toBe(true);
    expect(w.find('[data-connect-stub]').exists()).toBe(false);
    expect(w.find('[data-desktop-guard-strip]').exists()).toBe(false);
  });

  it('offers to connect once per account: shown on the first start, not on the next', async () => {
    const first = mountHost();
    await flushPromises();
    expect(first.find('[data-connect-stub]').exists()).toBe(true);
    first.unmount();

    const second = mountHost();
    await flushPromises();
    expect(second.find('[data-connect-stub]').exists()).toBe(false);
    second.unmount();

    // another account gets it
    signIn('u2');
    const third = mountHost();
    await flushPromises();
    expect(third.find('[data-connect-stub]').exists()).toBe(true);
  });

  it('closing the offer closes it for good', async () => {
    const w = mountHost();
    await flushPromises();
    await w.get('[data-stub-close]').trigger('click');
    expect(w.find('[data-connect-stub]').exists()).toBe(false);
  });

  it('does not offer on a sign-in page, and offers when the person gets to an ordinary one', async () => {
    route.current.name = 'login';
    route.current.path = '/login';
    const w = mountHost();
    await flushPromises();
    expect(w.find('[data-connect-stub]').exists()).toBe(false);
    route.current.name = 'home';
    route.current.path = '/home';
    await flushPromises();
    expect(w.find('[data-connect-stub]').exists()).toBe(true);
  });

  it('does not offer when the computer is already connected', async () => {
    node.current.state.value = 'synced';
    const w = mountHost();
    await flushPromises();
    expect(w.find('[data-connect-stub]').exists()).toBe(false);
  });

  it('shows a thin strip with «Открыть Q Control» when the guard stopped the service', async () => {
    localStorage.setItem('qspace.desktop.connectOfferShown.u1', '1');
    node.current.state.value = 'guard_stop';
    const w = mountHost();
    const strip = w.get('[data-desktop-guard-strip]');
    expect(strip.text()).toContain('Синхронизация остановлена для защиты файлов');
    await strip.get('[data-desktop-open-qc]').trigger('click');
    expect(h.push).toHaveBeenCalledWith({ path: '/settings', query: { section: 'devices' } });
  });

  it('lifts the round + button above the strip: a root flag while the strip is shown, gone with it', async () => {
    localStorage.setItem('qspace.desktop.connectOfferShown.u1', '1');
    node.current.state.value = 'guard_stop';
    const w = mountHost();
    await flushPromises();
    expect(document.documentElement.hasAttribute('data-desktop-strip')).toBe(true);
    node.current.state.value = 'synced';
    await flushPromises();
    expect(document.documentElement.hasAttribute('data-desktop-strip')).toBe(false);
    expect(document.documentElement.style.getPropertyValue('--dsk-strip-h')).toBe('');
    node.current.state.value = 'guard_stop';
    await flushPromises();
    expect(document.documentElement.hasAttribute('data-desktop-strip')).toBe(true);
    w.unmount();
    expect(document.documentElement.hasAttribute('data-desktop-strip')).toBe(false);
  });

  it('CSS: with the flag, the round + button sits above the strip (variable height, safe fallback)', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync(`${process.cwd()}/src/desktop/DesktopShellHost.vue`, 'utf8');
    const m = /html\[data-desktop-strip\][^{]*\.dashboard-fab[^{]*\{([^}]*)\}/.exec(src);
    expect(m, 'rule for the fab under html[data-desktop-strip]').not.toBeNull();
    expect(m![1]).toMatch(/bottom:\s*calc\([^;]*var\(--dsk-strip-h,\s*\d+px\)/);
    // the global rule lives in an unscoped block
    expect(/<style>\s*[^<]*html\[data-desktop-strip\]/.test(src)).toBe(true);
  });

  it('narrow strips stay short: bold title, long text only from 720 px, title clamped to two lines, buttons on their own row', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync(`${process.cwd()}/src/desktop/DesktopShellHost.vue`, 'utf8');
    expect(src).toMatch(/\.strip-more\s*\{\s*display:\s*none/);
    expect(src).toMatch(/@media \(min-width: 720px\)\s*\{\s*\.strip-more\s*\{\s*display:\s*inline/);
    const narrow = /@media \(max-width: 719px\)\s*\{([^@]*)\}\s*@media/.exec(src)![1]!;
    expect(narrow).toMatch(/\.strip-t\s*\{[^}]*flex:\s*1 1 calc\(100% - \d+px\)/);
    expect(narrow).toMatch(/-webkit-line-clamp:\s*2/);
    // the long explanation is a separate span, the title stays bold
    node.current.ownership.value = 'other';
    const w = mountHost();
    await flushPromises();
    const strip = w.get('[data-desktop-other-account]');
    expect(strip.get('.strip-h').text()).toBe('Компьютер подключён к другому аккаунту');
    expect(strip.get('[data-strip-more]').text()).toContain('Что делать дальше, решите в Q Control');
    expect(strip.get('.strip-h').text()).not.toContain('Служба');
  });

  it('shows no strip for other states, and none on a sign-in page', async () => {
    node.current.state.value = 'synced';
    expect(mountHost().find('[data-desktop-guard-strip]').exists()).toBe(false);
    node.current.state.value = 'guard_stop';
    route.current.name = 'login';
    expect(mountHost().find('[data-desktop-guard-strip]').exists()).toBe(false);
  });

  it('asks about a service connected to another account, with a link to Q Control and nothing destructive', async () => {
    node.current.state.value = 'wrong_account';
    node.current.ownership.value = 'other';
    const w = mountHost();
    const q = w.get('[data-desktop-other-account]');
    expect(q.text()).toContain('подключён к другому аккаунту');
    expect(q.findAll('button').map((b) => b.text())).toEqual(['Открыть Q Control', 'Не сейчас']);
    await q.get('[data-desktop-open-qc]').trigger('click');
    expect(h.push).toHaveBeenCalledWith({ path: '/settings', query: { section: 'devices' } });
    expect(h.logout).not.toHaveBeenCalled();
    await q.get('[data-desktop-other-dismiss]').trigger('click');
    expect(w.find('[data-desktop-other-account]').exists()).toBe(false);
  });

  it('does not ask when the service is the person\'s own', () => {
    expect(mountHost().find('[data-desktop-other-account]').exists()).toBe(false);
  });

  describe('before the service has answered', () => {
    it('does not offer, and does not use up the flag, when info arrives later with a connected computer', async () => {
      vi.useFakeTimers();
      try {
        node.current.infoLoaded.value = false;
        const w = mountHost();
        await flushPromises();
        expect(w.find('[data-connect-stub]').exists()).toBe(false);
        await vi.advanceTimersByTimeAsync(200);
        // the service answers: configured and running
        node.current.state.value = 'synced';
        node.current.infoLoaded.value = true;
        await flushPromises();
        expect(w.find('[data-connect-stub]').exists()).toBe(false);
        expect(localStorage.getItem('qspace.desktop.connectOfferShown.u1')).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it('offers once the service says it is really not connected', async () => {
      node.current.infoLoaded.value = false;
      const w = mountHost();
      await flushPromises();
      expect(w.find('[data-connect-stub]').exists()).toBe(false);
      node.current.infoLoaded.value = true;
      await flushPromises();
      expect(w.find('[data-connect-stub]').exists()).toBe(true);
    });

    it('shows no strip or question before info', async () => {
      node.current.infoLoaded.value = false;
      node.current.state.value = 'guard_stop';
      expect(mountHost().find('[data-desktop-guard-strip]').exists()).toBe(false);
    });
  });

  describe('signing out of the account', () => {
    it('closes the offer', async () => {
      const w = mountHost();
      await flushPromises();
      expect(w.find('[data-connect-stub]').exists()).toBe(true);
      clearToken();
      await flushPromises();
      expect(w.find('[data-connect-stub]').exists()).toBe(false);
    });

    it('closes the release question', async () => {
      localStorage.setItem('qspace.desktop.connectOfferShown.u1', '1');
      const w = mountHost();
      confirmRef.value = { rowId: 'folder:f1', placeId: 'n1', mode: 'on_demand', kind: 'warn', offline: ['A'], subtitle: 's' };
      await flushPromises();
      expect(w.find('[data-sc-confirm]').exists()).toBe(true);
      clearToken();
      await flushPromises();
      expect(w.find('[data-sc-confirm]').exists()).toBe(false);
    });

    it('a second account in the same window gets its own offer even after the first closed it', async () => {
      const w = mountHost();
      await flushPromises();
      await w.get('[data-stub-close]').trigger('click');
      expect(w.find('[data-connect-stub]').exists()).toBe(false);
      setToken('t2', 'user', 'user', { id: 'u2', email: 'b@b.c', name: 'B' });
      await flushPromises();
      expect(w.find('[data-connect-stub]').exists()).toBe(true);
    });

    it('does not offer while the sign-out question is open', async () => {
      node.current.state.value = 'synced';
      localStorage.setItem('qspace.desktop.connectOfferShown.u1', '1');
      const w = mountHost();
      interceptLogout(vi.fn());
      node.current.state.value = 'not_connected';
      localStorage.removeItem('qspace.desktop.connectOfferShown.u1');
      await flushPromises();
      expect(w.find('[data-logout-sync]').exists()).toBe(true);
      expect(w.find('[data-connect-stub]').exists()).toBe(false);
    });
  });

  describe('signing out', () => {
    beforeEach(() => { node.current.state.value = 'synced'; });

    it('outside the shell nothing is intercepted', () => {
      h.desktop = false;
      const proceed = vi.fn();
      mountHost();
      expect(interceptLogout(proceed)).toBe(false);
      expect(proceed).not.toHaveBeenCalled();
    });

    it('without a host nothing is intercepted', () => {
      expect(interceptLogout(vi.fn())).toBe(false);
    });

    it('does not ask when there is no service of this account', () => {
      node.current.state.value = 'not_connected';
      mountHost();
      expect(interceptLogout(vi.fn())).toBe(false);
    });

    it.each(['other', 'unknown'])('ownership %s: a normal sign-out with no question and no service call', (own) => {
      node.current.ownership.value = own;
      node.current.state.value = own === 'other' ? 'wrong_account' : 'synced';
      mountHost();
      expect(interceptLogout(vi.fn())).toBe(false);
      expect(h.logout).not.toHaveBeenCalled();
    });

    it('before the service has answered: a normal sign-out', () => {
      node.current.infoLoaded.value = false;
      mountHost();
      expect(interceptLogout(vi.fn())).toBe(false);
    });

    it('service_stopped: asks, and the text does not say the service works', async () => {
      node.current.state.value = 'service_stopped';
      const w = mountHost();
      expect(interceptLogout(vi.fn())).toBe(true);
      await flushPromises();
      const text = w.get('[data-logout-sync]').text();
      expect(text).not.toContain('работает');
      expect(text).toContain('сейчас остановлена');
    });

    it('the texts say the computer is disconnected, the files stay and Q Control reconnects it', async () => {
      const w = mountHost();
      interceptLogout(vi.fn());
      await flushPromises();
      const dlg = w.get('[data-logout-sync]');
      expect(dlg.text()).toContain('останется в списке устройств как «Отключён»');
      expect(dlg.text()).toContain('Файлы в его папке останутся на диске');
      expect(dlg.text()).toContain('понадобится пустая папка');
      expect(dlg.text()).not.toContain('в Q Control');
      expect(dlg.get('[data-logout-stop]').text()).toBe('Отключить компьютер и выйти');
      expect(dlg.get('[data-logout-keep]').text()).toBe('Выйти, оставив компьютер подключённым');
    });

    it('files only on this computer: warns with count and size and says «Отключить всё равно»; none: no warning', async () => {
      h.getSafety.mockResolvedValue({ notOnHub: { devices: [{ nodeId: 'n1', files: 3, bytes: 2048 }, { nodeId: 'other', files: 9, bytes: 1 }] } });
      const w = mountHost();
      interceptLogout(vi.fn());
      await flushPromises();
      const dlg = w.get('[data-logout-sync]');
      expect(dlg.get('[data-logout-only-here]').text()).toContain('3 файла (2 KB) есть только на этом компьютере');
      expect(dlg.get('[data-logout-only-here]').text()).toContain('дождаться');
      expect(dlg.get('[data-logout-stop]').text()).toBe('Отключить всё равно');
    });

    it('storage map first: onlyHereFiles of this node are counted (no size), the safety summary is not asked', async () => {
      h.getStorageMap.mockResolvedValue({ folders: [
        { folderId: 'a', devices: [{ nodeId: 'n1', files: 5, bytes: 1, onlyHereFiles: 2 }, { nodeId: 'x', files: 5, bytes: 1, onlyHereFiles: 9 }] },
        { folderId: null, devices: [{ nodeId: 'n1', files: 1, bytes: 1, onlyHereFiles: 1 }] },
      ], albums: [] });
      h.getSafety.mockResolvedValue({ notOnHub: { devices: [{ nodeId: 'n1', files: 40, bytes: 1 }] } });
      const w = mountHost();
      interceptLogout(vi.fn());
      await flushPromises();
      expect(w.get('[data-logout-only-here]').text()).toContain('3 файла есть только на этом компьютере');
      expect(h.getSafety).not.toHaveBeenCalled();
      expect(w.get('[data-logout-stop]').text()).toBe('Отключить всё равно');
    });

    it('a held folder: says its files may be only here, also next to the list of files that lose copies', async () => {
      node.current.held = ref([{ name: 'Счета', path: 'Счета', owner: 'own' }]);
      h.getStorageMap.mockResolvedValue({ folders: [] });
      h.getLogoutImpact.mockResolvedValue({ toZero: { files: 1, bytes: 1, sample: [] }, belowRequired: { files: 0, bytes: 0, sample: [] } });
      const w = mountHost();
      interceptLogout(vi.fn());
      await flushPromises();
      expect(w.get('[data-logout-held]').text()).toContain('«Счета»');
    });

    it('a held folder and nothing else: the button says «Отключить всё равно»', async () => {
      node.current.held = ref([{ name: 'Счета', path: 'Счета', owner: 'own' }]);
      h.getStorageMap.mockResolvedValue({ folders: [] });
      const w = mountHost();
      interceptLogout(vi.fn());
      await flushPromises();
      expect(w.get('[data-logout-held]').text()).toContain('могут быть только на этом компьютере');
      expect(w.get('[data-logout-stop]').text()).toBe('Отключить всё равно');
    });

    it('both sources fail: says it could not check and offers «Отключить всё равно» (never silent)', async () => {
      h.getSafety.mockRejectedValue(new Error('500'));
      const w = mountHost();
      interceptLogout(vi.fn());
      await flushPromises();
      const warn = w.get('[data-logout-only-here]');
      expect(warn.text()).toContain('Не удалось проверить, есть ли файлы только на этом компьютере');
      expect(warn.attributes('data-unknown')).toBe('true');
      expect(w.get('[data-logout-stop]').text()).toBe('Отключить всё равно');
      expect(w.get('[data-logout-stop]').attributes('disabled')).toBeUndefined();
    });

    it('a summary that hangs is given up after 10 s; the button is never blocked for good', async () => {
      vi.useFakeTimers();
      try {
        h.getSafety.mockReturnValue(new Promise(() => undefined));
        h.getStorageMap.mockReturnValue(new Promise(() => undefined));
        const w = mountHost();
        interceptLogout(vi.fn());
        await flushPromises();
        expect(w.get('[data-logout-stop]').attributes('disabled')).toBeDefined();
        await vi.advanceTimersByTimeAsync(10_000);
        await flushPromises();
        expect(w.get('[data-logout-only-here]').attributes('data-unknown')).toBe('true');
        expect(w.get('[data-logout-stop]').attributes('disabled')).toBeUndefined();
        expect(w.get('[data-logout-stop]').text()).toBe('Отключить всё равно');
      } finally {
        vi.useRealTimers();
      }
    });

    it('stacks the three buttons with the main action first', async () => {
      const w = mountHost();
      interceptLogout(vi.fn());
      await flushPromises();
      const labels = w.findAll('[data-logout-sync] .dlg-a button').map((b) => b.attributes()['data-logout-stop'] !== undefined ? 'stop' : b.attributes()['data-logout-keep'] !== undefined ? 'keep' : 'cancel');
      expect(labels).toEqual(['stop', 'keep', 'cancel']);
    });

    it('«Остановить и выйти» stops the service first, then signs out normally', async () => {
      h.logout.mockResolvedValue({});
      const w = mountHost();
      const signOut = vi.fn(() => { expect(interceptLogout(signOut)).toBe(false); });
      expect(interceptLogout(signOut)).toBe(true);
      await flushPromises();
      expect(signOut).not.toHaveBeenCalled();
      await w.get('[data-logout-stop]').trigger('click');
      await flushPromises();
      expect(h.logout).toHaveBeenCalledTimes(1);
      expect(signOut).toHaveBeenCalledTimes(1);
      expect(w.find('[data-logout-sync]').exists()).toBe(false);
    });

    it('«Выйти, не останавливая» signs out without touching the service', async () => {
      const w = mountHost();
      const signOut = vi.fn();
      interceptLogout(signOut);
      await flushPromises();
      await w.get('[data-logout-keep]').trigger('click');
      expect(h.logout).not.toHaveBeenCalled();
      expect(signOut).toHaveBeenCalledTimes(1);
    });

    it('service_still_running: says so and keeps the person signed in', async () => {
      h.logout.mockRejectedValue(new DesktopError('service_still_running', 'still up'));
      const w = mountHost();
      const signOut = vi.fn();
      interceptLogout(signOut);
      await flushPromises();
      await w.get('[data-logout-stop]').trigger('click');
      await flushPromises();
      expect(w.get('[data-logout-error]').text()).toContain('Служба ещё не остановилась');
      expect(signOut).not.toHaveBeenCalled();
      expect(w.get('[data-logout-stop]').attributes('disabled')).toBeUndefined();
    });

    it('any other logout failure also keeps the person signed in', async () => {
      h.logout.mockRejectedValue(new DesktopError('timeout', 'slow'));
      const w = mountHost();
      const signOut = vi.fn();
      interceptLogout(signOut);
      await flushPromises();
      await w.get('[data-logout-stop]').trigger('click');
      await flushPromises();
      expect(w.get('[data-logout-error]').text()).toContain('slow');
      expect(signOut).not.toHaveBeenCalled();
    });

    it('cancel leaves everything as it was', async () => {
      const w = mountHost();
      const signOut = vi.fn();
      interceptLogout(signOut);
      await flushPromises();
      await w.get('[data-logout-cancel]').trigger('click');
      expect(signOut).not.toHaveBeenCalled();
      expect(h.logout).not.toHaveBeenCalled();
      expect(w.find('[data-logout-sync]').exists()).toBe(false);
    });

    it('a second press of the stop button does not stop twice', async () => {
      let finish!: (v: unknown) => void;
      h.logout.mockReturnValue(new Promise((r) => { finish = r; }));
      const w = mountHost();
      interceptLogout(vi.fn());
      await flushPromises();
      await w.get('[data-logout-stop]').trigger('click');
      await w.get('[data-logout-stop]').trigger('click');
      expect(h.logout).toHaveBeenCalledTimes(1);
      finish({});
      await flushPromises();
    });
  });
});
