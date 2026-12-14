// @vitest-environment jsdom
import { reactive } from 'vue';
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import McpAuthorizeView from './McpAuthorizeView.vue';
import { ApiError, clearToken, getAccessToken, oauthConsent } from '../api/client';

const { route, replace } = vi.hoisted(() => ({
  route: { query: { requestId: 'req' }, fullPath: '/mcp/authorize?requestId=req' },
  replace: vi.fn(),
}));
vi.mock('vue-router', () => ({ useRoute: () => route, useRouter: () => ({ replace }) }));
vi.mock('../api/client', () => ({
  ApiError: class extends Error {
    status: number;
    body: unknown;
    constructor(status: number, message: string, body: unknown) {
      super(message);
      this.status = status;
      this.body = body;
    }
  },
  clearToken: vi.fn(),
  getAccessToken: vi.fn(),
  oauthConsent: { account: vi.fn(), get: vi.fn(), decide: vi.fn() },
  resourceFolders: { list: async () => ({ own: [{ id: 'f', name: 'Work' }], shared: [] }) },
  canvas: { list: async () => ({ own: [], shared: [] }) },
  htmlDocuments: { list: async () => ({ documents: [] }) },
  textDocuments: { list: async () => ({ documents: [] }) },
  interactiveTemplates: { list: async () => ({ templates: [] }) },
}));

const redirectUri = 'https://app.example.org/callback?source=mcp';
const redirectUrl = redirectUri + '&code=ok';
const navigate = vi.fn();
const matchMedia = vi.fn();
enableAutoUnmount(afterEach);
async function open() {
  const wrapper = mount(McpAuthorizeView);
  await flushPromises();
  return wrapper;
}

describe('MCP OAuth consent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    route.query = reactive({ requestId: 'req' });
    matchMedia.mockReturnValue({ matches: false });
    vi.stubGlobal('window', { self: window, top: window, Event, MouseEvent, matchMedia, setTimeout, clearTimeout, location: { replace: navigate } });
    vi.mocked(getAccessToken).mockReturnValue('session');
    vi.mocked(oauthConsent.account).mockResolvedValue({ id: '1', email: 'me@example.org', role: 'user', name: 'Me' });
    vi.mocked(oauthConsent.get).mockResolvedValue({ clientName: '<unverified>', redirectUri });
    vi.mocked(oauthConsent.decide).mockResolvedValue({ redirectUrl });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('shows the account, app and exact destination and waits for a read-only approval', async () => {
    const wrapper = await open();
    expect(wrapper.text()).toContain('me@example.org');
    expect(wrapper.text()).toContain('<unverified>');
    expect(wrapper.get('strong').text()).toBe('app.example.org');
    expect(wrapper.get('code').text()).toBe(redirectUri);
    expect(oauthConsent.decide).not.toHaveBeenCalled();
    const allow = wrapper.get('.btn-primary');
    await Promise.all([allow.trigger('click'), allow.trigger('click')]);
    await flushPromises();
    expect(oauthConsent.decide).toHaveBeenCalledTimes(1);
    expect(oauthConsent.decide).toHaveBeenCalledWith({
      requestId: 'req', approve: true, actions: ['read'], scope: { kind: 'all' }, expiresInDays: 30,
    });
    expect(wrapper.find('button').exists()).toBe(false);
    expect(wrapper.text()).toContain('Доступ разрешён');
    expect(wrapper.text()).toContain('Возвращаемся в приложение…');
    vi.advanceTimersByTime(1799);
    expect(navigate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(navigate).toHaveBeenCalledWith(redirectUrl);
    vi.advanceTimersByTime(5000);
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('returns immediately on approval when reduced motion is preferred', async () => {
    matchMedia.mockReturnValue({ matches: true });
    const wrapper = await open();
    await wrapper.get('.btn-primary').trigger('click');
    await flushPromises();
    expect(matchMedia).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)');
    expect(navigate).toHaveBeenCalledWith(redirectUrl);
    vi.advanceTimersByTime(1800);
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it.each(['unmount', 'request change'])('cancels a pending redirect on %s', async (event) => {
    const wrapper = await open();
    await wrapper.get('.btn-primary').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('Доступ разрешён');
    if (event === 'unmount') {
      wrapper.unmount();
    } else {
      route.query.requestId = 'other';
      await flushPromises();
      expect(oauthConsent.get).toHaveBeenLastCalledWith('other');
      expect(wrapper.find('.btn-primary').exists()).toBe(true);
    }
    vi.advanceTimersByTime(1800);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('requires a nonempty limited scope and sends only selected permissions', async () => {
    const wrapper = await open();
    await wrapper.get('[data-mcp-scope="limited"]').setValue(true);
    await wrapper.get('.btn-primary').trigger('click');
    expect(oauthConsent.decide).not.toHaveBeenCalled();
    await wrapper.get('[data-mcp-folder="f"]').trigger('change');
    await wrapper.get('[data-mcp-action="edit"]').trigger('change');
    await wrapper.get('[data-mcp-days="7"]').trigger('click');
    await wrapper.get('.btn-primary').trigger('click');
    expect(oauthConsent.decide).toHaveBeenCalledWith({
      requestId: 'req', approve: true, actions: ['read', 'edit'],
      scope: { kind: 'limited', folders: ['f'], resources: [] }, expiresInDays: 7,
    });
  });

  it('denies without submitting any grant even with an empty selection', async () => {
    const wrapper = await open();
    await wrapper.get('[data-mcp-scope="limited"]').setValue(true);
    await wrapper.get('.btn-ghost').trigger('click');
    await flushPromises();
    expect(oauthConsent.decide).toHaveBeenCalledWith({ requestId: 'req', approve: false });
    expect(navigate).toHaveBeenCalledWith(redirectUrl);
    vi.advanceTimersByTime(1800);
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('offers token management and still allows denial when the token limit is reached', async () => {
    vi.mocked(oauthConsent.decide).mockRejectedValueOnce(new ApiError(400, 'HTTP 400', {
      error: 'access_denied', error_description: 'Limit of 20 active tokens reached',
    }));
    const wrapper = await open();
    await wrapper.get('.btn-primary').trigger('click');
    await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain('20');
    expect(wrapper.get('[role="alert"] a').attributes('href')).toBe('/settings?section=mcp');
    await wrapper.get('.btn-ghost').trigger('click');
    expect(oauthConsent.decide).toHaveBeenLastCalledWith({ requestId: 'req', approve: false });
  });

  it('rejects changed sessions', async () => {
    const wrapper = await open();
    vi.mocked(getAccessToken).mockReturnValue('other');
    await wrapper.get('.btn-primary').trigger('click');
    expect(oauthConsent.decide).not.toHaveBeenCalled();
    expect(wrapper.find('[role="alert"]').exists()).toBe(true);
  });

  it('keeps the consent route for reauthentication', async () => {
    vi.mocked(oauthConsent.get).mockRejectedValueOnce(new ApiError(401, 'Expired'));
    await open();
    expect(clearToken).toHaveBeenCalled();
    expect(replace).toHaveBeenCalledWith({ name: 'login', query: { redirect: route.fullPath } });
  });

  it('does not load consent in an iframe', async () => {
    vi.stubGlobal('window', { self: {}, top: {} });
    const wrapper = await open();
    expect(wrapper.find('button').exists()).toBe(false);
    expect(oauthConsent.get).not.toHaveBeenCalled();
  });

  it.each(['javascript:alert(1)', 'https://other.example.org/callback', 'https://app.example.org/other'])(
    'blocks an unexpected redirect to %s', async (redirectUrl) => {
      vi.mocked(oauthConsent.decide).mockResolvedValueOnce({ redirectUrl });
      const wrapper = await open();
      await wrapper.get('.btn-primary').trigger('click');
      await flushPromises();
      vi.advanceTimersByTime(1800);
      expect(navigate).not.toHaveBeenCalled();
      expect(wrapper.find('[role="alert"]').exists()).toBe(true);
    },
  );
});
