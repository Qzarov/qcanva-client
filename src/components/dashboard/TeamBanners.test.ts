// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, expect, it, vi } from 'vitest';
import TeamBanners from './TeamBanners.vue';

const item = {
  kind: 'promo', art: 'keys',
  ru: { title: 'Заголовок', body: 'Подробнее' },
  en: { title: 'Title', body: '<img src=x>' },
};

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('loads announcements as text, changes language and opens details', async () => {
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => [null, {}, item] });
  vi.stubGlobal('fetch', fetch);
  const wrapper = mount(TeamBanners, { props: { locale: 'ru' } });
  await flushPromises();
  expect(fetch).toHaveBeenCalledWith('/team-messages.json', expect.objectContaining({ cache: 'no-store' }));
  expect(wrapper.findAll('.banner')).toHaveLength(1);
  expect(wrapper.text()).toContain('Акция');
  await wrapper.setProps({ locale: 'en' });
  const dialog = wrapper.get('dialog').element as HTMLDialogElement;
  dialog.showModal = vi.fn();
  dialog.close = vi.fn();
  await wrapper.get('.banner').trigger('click');
  await flushPromises();
  expect(dialog.showModal).toHaveBeenCalled();
  expect(dialog.textContent).toContain('<img src=x>');
  expect(dialog.querySelector('img')).toBeNull();
  await wrapper.get('.close').trigger('click');
  expect(dialog.close).toHaveBeenCalled();
  wrapper.unmount();
});

it.each([[], [{}], null, 'offline'])('leaves no blank row when content is unavailable (%j)', async value => {
  vi.stubGlobal('fetch', async () => {
    if (value === 'offline') throw new Error();
    return { ok: true, json: async () => value };
  });
  const wrapper = mount(TeamBanners, { props: { locale: 'en' } });
  await flushPromises();
  expect(wrapper.find('.messages').exists()).toBe(false);
  wrapper.unmount();
});
