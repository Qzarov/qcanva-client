// @vitest-environment jsdom

import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { defineComponent, KeepAlive, ref } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runBackHandlers } from '../../composables/useBackHandler';
import { useWinterTheme } from '../../composables/useWinterTheme';
import { useI18n } from '../../composables/useI18n';
import { useWishlistClaims } from '../../composables/useWishlistClaims';
import { tokenizeWishlistText } from '../../utils/wishlistText';

const api = vi.hoisted(() => ({
  uploadImage: vi.fn(),
  get: vi.fn(),
  setPublicLink: vi.fn(),
  permissions: vi.fn(),
  share: vi.fn(),
  revoke: vi.fn(),
  confirm: vi.fn(),
}));
vi.mock('../../api/client', () => ({
  uploadImage: api.uploadImage,
  wishlists: { get: api.get, setPublicLink: api.setPublicLink },
  contactsApi: { list: () => Promise.resolve({ contacts: [] }), suggestions: () => Promise.resolve({ suggestions: [] }) },
  interactiveTemplates: { permissions: api.permissions, share: api.share, revoke: api.revoke },
}));
vi.mock('../../composables/appDialog', () => ({ confirmDialog: api.confirm }));
vi.mock('../../api/public-origin', () => ({ getPublicOrigin: () => 'https://q.test' }));

import WishlistItemModal from './WishlistItemModal.vue';
import WishlistHeaderModal from './WishlistHeaderModal.vue';
import WishlistReserveModal from './WishlistReserveModal.vue';
import WishlistSpoilModal from './WishlistSpoilModal.vue';
import WishlistShareModal from './WishlistShareModal.vue';
import WishlistRichText from './WishlistRichText.vue';

enableAutoUnmount(afterEach);
beforeEach(() => {
  useI18n().setLocale('ru');
  localStorage.clear();
  vi.clearAllMocks();
});

describe('WishlistReserveModal', () => {
  it('blocks an empty name with an inline error and does not emit', async () => {
    const wrapper = mount(WishlistReserveModal, { props: { itemTitle: 'Лампа' } });
    await wrapper.get('form').trigger('submit');
    expect(wrapper.emitted('confirm')).toBeUndefined();
    expect(wrapper.get('[role="alert"]').text()).toContain('Напишите, как вас зовут');
  });

  it('emits trimmed name and note, remembers the name, uses the exact placeholder', async () => {
    const wrapper = mount(WishlistReserveModal, { props: { itemTitle: 'Лампа' } });
    expect(wrapper.get('[data-testid="reserve-note"]').attributes('placeholder')).toBe('Этот подарок достоин дарить только я!');
    await wrapper.get('[data-testid="reserve-name"]').setValue('  Маша ');
    await wrapper.get('[data-testid="reserve-note"]').setValue('');
    await wrapper.get('form').trigger('submit');
    expect(wrapper.emitted('confirm')).toEqual([[{ guestName: 'Маша', guestNote: null }]]);
    expect(localStorage.getItem('qspace:wishlist-guest-name')).toBe('Маша');
  });

  it('prefills the last guest name', () => {
    localStorage.setItem('qspace:wishlist-guest-name', 'Петя');
    const wrapper = mount(WishlistReserveModal, { props: { itemTitle: 'Лампа' } });
    expect((wrapper.get('[data-testid="reserve-name"]').element as HTMLInputElement).value).toBe('Петя');
  });
});

describe('WishlistItemModal', () => {
  it.each(['create', 'edit'] as const)('shows the addressed envelope only in winter and preserves the %s form', async mode => {
    const { winterEnabled } = useWinterTheme();
    const initial = winterEnabled.value;
    winterEnabled.value = true;
    try {
      const modal = mount(WishlistItemModal, { props: { mode, item: { title: 'Книга' } } });
      expect(modal.find('.has-winter-decor .wl-addressed-envelope').exists()).toBe(true);
      if (mode === 'edit') expect(modal.find('[data-testid="item-save-more"]').exists()).toBe(false);
      await modal.get('[data-testid="item-title"]').setValue('Мой подарок');
      winterEnabled.value = false;
      await flushPromises();
      expect(modal.find('.wl-addressed-envelope').exists()).toBe(false);
      expect((modal.get('[data-testid="item-title"]').element as HTMLTextAreaElement).value).toBe('Мой подарок');
    } finally {
      winterEnabled.value = initial;
    }
  });

  it('toggles Одын / Несколько, omits hot-toggle, respects defaultPriority, and emits a payload without price', async () => {
    const wrapper = mount(WishlistItemModal, { props: { mode: 'create', defaultPriority: 'high' } });
    const [one, many] = wrapper.findAll('[data-testid="qty-option"]');
    expect(one!.text()).toBe('Одын');
    expect(many!.text()).toBe('Несколько');
    expect(one!.attributes('aria-pressed')).toBe('true');
    await many!.trigger('click');
    expect(many!.attributes('aria-pressed')).toBe('true');
    expect(one!.attributes('aria-pressed')).toBe('false');

    expect(wrapper.find('[data-testid="hot-toggle"]').exists()).toBe(false);

    await wrapper.get('[data-testid="item-title"]').setValue('Лампа');
    await wrapper.get('[data-testid="item-save"]').trigger('click');
    expect(wrapper.emitted('save')).toEqual([[{
      title: 'Лампа', description: '', url: null, imageUrl: null, priority: 'high', allowMultiple: true,
    }, false]]);
    expect(Object.keys((wrapper.emitted('save')![0] as any[])[0])).not.toContain('price');
  });

  it('requires a title and an http(s) url', async () => {
    const wrapper = mount(WishlistItemModal, { props: { mode: 'create' } });
    await wrapper.get('[data-testid="item-save"]').trigger('click');
    expect(wrapper.emitted('save')).toBeUndefined();
    expect(wrapper.text()).toContain('Укажите название желания');
    await wrapper.get('[data-testid="item-title"]').setValue('Лампа');
    await wrapper.get('[data-testid="item-url"]').setValue('javascript:alert(1)');
    await wrapper.get('[data-testid="item-save"]').trigger('click');
    expect(wrapper.emitted('save')).toBeUndefined();
    expect(wrapper.text()).toContain('http://');
  });

  it('uploads an image pasted from the clipboard and removes the listener on unmount', async () => {
    api.uploadImage.mockResolvedValue({ key: 'k', url: 'https://cdn.test/a.png' });
    const wrapper = mount(WishlistItemModal, { props: { mode: 'create' }, attachTo: document.body });
    const file = new File(['x'], 'a.png', { type: 'image/png' });
    const event = new Event('paste') as any;
    event.clipboardData = { items: [{ kind: 'file', type: 'image/png', getAsFile: () => file }], files: [file] };
    document.dispatchEvent(event);
    await flushPromises();
    expect(api.uploadImage).toHaveBeenCalledWith(file);
    expect(wrapper.find('[data-testid="item-image"]').exists()).toBe(true);
    await wrapper.get('[data-testid="item-title"]').setValue('Лампа');
    await wrapper.get('[data-testid="item-save"]').trigger('click');
    expect((wrapper.emitted('save')![0] as any[])[0].imageUrl).toBe('https://cdn.test/a.png');

    wrapper.unmount();
    api.uploadImage.mockClear();
    document.dispatchEvent(event);
    expect(api.uploadImage).not.toHaveBeenCalled();
  });

  it('previews a picked photo from the local file right away (the stored URL is not servable yet)', async () => {
    const created: string[] = [];
    const revoked: string[] = [];
    const origCreate = (URL as any).createObjectURL;
    const origRevoke = (URL as any).revokeObjectURL;
    (URL as any).createObjectURL = vi.fn(() => { const u = `blob:local-${created.length}`; created.push(u); return u; });
    (URL as any).revokeObjectURL = vi.fn((u: string) => revoked.push(u));
    try {
      let finish!: (v: { key: string; url: string }) => void;
      api.uploadImage.mockReturnValue(new Promise((r) => { finish = r; }));
      const wrapper = mount(WishlistItemModal, { props: { mode: 'create' }, attachTo: document.body });
      const file = new File(['x'], 'a.png', { type: 'image/png' });
      const event = new Event('paste') as any;
      event.clipboardData = { items: [{ kind: 'file', type: 'image/png', getAsFile: () => file }], files: [file] };
      document.dispatchEvent(event);
      await flushPromises();
      expect(wrapper.get('[data-testid="item-image"]').attributes('src')).toBe('blob:local-0');
      finish({ key: 'k', url: '/api/canvas/files/images/u.png' });
      await flushPromises();
      expect(wrapper.get('[data-testid="item-image"]').attributes('src')).toBe('blob:local-0');
      await wrapper.get('[data-testid="item-image-remove"]').trigger('click');
      expect(revoked).toContain('blob:local-0');
      wrapper.unmount();
    } finally {
      (URL as any).createObjectURL = origCreate;
      (URL as any).revokeObjectURL = origRevoke;
    }
  });

  it('shows the existing photo of an edited wish through resolveImage', () => {
    const wrapper = mount(WishlistItemModal, {
      props: { mode: 'edit', item: { title: 'Лампа', imageUrl: '/api/canvas/files/images/u.png' }, resolveImage: (u: string) => `${u}?t=tok` },
      attachTo: document.body,
    });
    expect(wrapper.get('[data-testid="item-image"]').attributes('src')).toBe('/api/canvas/files/images/u.png?t=tok');
    expect(wrapper.get('button.wl-replace-photo').attributes('aria-label')).toBe('Заменить фото');
  });

  it('shows an upload error inline', async () => {
    api.uploadImage.mockRejectedValue(new Error('boom'));
    const wrapper = mount(WishlistItemModal, { props: { mode: 'create' }, attachTo: document.body });
    const file = new File(['x'], 'a.png', { type: 'image/png' });
    const event = new Event('paste') as any;
    event.clipboardData = { items: [{ kind: 'file', type: 'image/png', getAsFile: () => file }], files: [file] };
    document.dispatchEvent(event);
    await flushPromises();
    expect(wrapper.get('[data-testid="item-photo-error"]').text()).toContain('boom');
    wrapper.unmount();
  });

  it('invalidates an in-flight upload on removePhoto, newer attach, reset and unmount, and rejects non-image drops/pastes', async () => {
    const created: string[] = [];
    const revoked: string[] = [];
    const origCreate = (URL as any).createObjectURL;
    const origRevoke = (URL as any).revokeObjectURL;
    (URL as any).createObjectURL = vi.fn(() => { const u = `blob:race-${created.length}`; created.push(u); return u; });
    (URL as any).revokeObjectURL = vi.fn((u: string) => revoked.push(u));
    try {
      let resolve1!: (v: { key: string; url: string }) => void;
      let resolve2!: (v: { key: string; url: string }) => void;
      let resolve3!: (v: { key: string; url: string }) => void;
      api.uploadImage
        .mockReturnValueOnce(new Promise((r) => { resolve1 = r; }))
        .mockReturnValueOnce(new Promise((r) => { resolve2 = r; }))
        .mockReturnValueOnce(new Promise((r) => { resolve3 = r; }));

      const wrapper = mount(WishlistItemModal, { props: { mode: 'create' }, attachTo: document.body });
      const paste = (file: File) => {
        const event = new Event('paste') as any;
        event.clipboardData = { items: [{ kind: 'file', type: file.type, getAsFile: () => file }], files: [file] };
        document.dispatchEvent(event);
      };

      // Non-image paste & drop show inline error without uploading
      paste(new File(['txt'], 'note.txt', { type: 'text/plain' }));
      await flushPromises();
      expect(api.uploadImage).not.toHaveBeenCalled();
      expect(wrapper.get('[data-testid="item-photo-error"]').text()).toContain('картинку');

      const dropzone = wrapper.get('.wl-dropzone');
      await dropzone.trigger('drop', { dataTransfer: { files: [new File(['pdf'], 'doc.pdf', { type: 'application/pdf' })] } });
      await flushPromises();
      expect(api.uploadImage).not.toHaveBeenCalled();
      expect(wrapper.get('[data-testid="item-photo-error"]').text()).toContain('картинку');

      // removePhoto cancels in-flight upload #1
      paste(new File(['1'], 'one.png', { type: 'image/png' }));
      await flushPromises();
      await wrapper.get('[data-testid="item-image-remove"]').trigger('click');
      expect(revoked).toContain('blob:race-0');
      expect((wrapper.get('[data-testid="item-save"]').element as HTMLButtonElement).disabled).toBe(false);
      resolve1({ key: 'k1', url: '/img/1.png' });
      await flushPromises();
      expect(wrapper.find('[data-testid="item-image"]').exists()).toBe(false);

      // Newer attach supersedes upload #2
      paste(new File(['2'], 'two.png', { type: 'image/png' }));
      await flushPromises();
      paste(new File(['3'], 'three.png', { type: 'image/png' }));
      await flushPromises();
      expect(revoked).toContain('blob:race-1');
      resolve2({ key: 'k2', url: '/img/stale-2.png' });
      await flushPromises();
      expect((wrapper.get('[data-testid="item-save"]').element as HTMLButtonElement).disabled).toBe(true);
      resolve3({ key: 'k3', url: '/img/fresh-3.png' });
      await flushPromises();
      expect((wrapper.get('[data-testid="item-save"]').element as HTMLButtonElement).disabled).toBe(false);
      await wrapper.get('[data-testid="item-title"]').setValue('Лампа');
      await wrapper.get('[data-testid="item-save"]').trigger('click');
      expect((wrapper.emitted('save')![0] as any[])[0].imageUrl).toBe('/img/fresh-3.png');

      // reset() invalidates in-flight upload #4
      let resolve4!: (v: { key: string; url: string }) => void;
      api.uploadImage.mockReturnValueOnce(new Promise((r) => { resolve4 = r; }));
      paste(new File(['4'], 'four.png', { type: 'image/png' }));
      await flushPromises();
      (wrapper.vm as any).reset();
      await flushPromises();
      resolve4({ key: 'k4', url: '/img/4.png' });
      await flushPromises();
      expect(wrapper.find('[data-testid="item-image"]').exists()).toBe(false);

      // unmount invalidates in-flight upload #5 and revokes its URL
      let resolve5!: (v: { key: string; url: string }) => void;
      api.uploadImage.mockReturnValueOnce(new Promise((r) => { resolve5 = r; }));
      paste(new File(['5'], 'five.png', { type: 'image/png' }));
      await flushPromises();
      wrapper.unmount();
      expect(revoked).toContain('blob:race-4');
      expect(() => resolve5({ key: 'k5', url: '/img/5.png' })).not.toThrow();
      await flushPromises();
    } finally {
      (URL as any).createObjectURL = origCreate;
      (URL as any).revokeObjectURL = origRevoke;
    }
  });

  it('suspends paste and Android Back handlers while deactivated inside KeepAlive', async () => {
    api.uploadImage.mockResolvedValue({ key: 'k', url: 'https://cdn.test/a.png' });
    const onClose = vi.fn();
    const showModal = ref(true);
    const Host = defineComponent({
      components: { KeepAlive, WishlistItemModal },
      setup() {
        return { showModal, onClose };
      },
      template: `<KeepAlive><WishlistItemModal v-if="showModal" mode="create" @close="onClose" /><div v-else /></KeepAlive>`,
    });
    const wrapper = mount(Host, { attachTo: document.body });
    const file = new File(['x'], 'a.png', { type: 'image/png' });
    const dispatchPaste = () => {
      const event = new Event('paste') as any;
      event.clipboardData = { items: [{ kind: 'file', type: 'image/png', getAsFile: () => file }], files: [file] };
      document.dispatchEvent(event);
    };

    // Deactivate (tab sleep): paste and Back must do nothing
    showModal.value = false;
    await flushPromises();
    dispatchPaste();
    await flushPromises();
    expect(api.uploadImage).not.toHaveBeenCalled();
    expect(runBackHandlers()).toBe(false);
    expect(onClose).not.toHaveBeenCalled();

    // Reactivate (tab wake): paste and Back work again
    showModal.value = true;
    await flushPromises();
    dispatchPaste();
    await flushPromises();
    expect(api.uploadImage).toHaveBeenCalledTimes(1);
    expect(runBackHandlers()).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });

  it('save-and-add-more emits with more=true and keeps the input until the parent calls reset()', async () => {
    const wrapper = mount(WishlistItemModal, { props: { mode: 'create' } });
    await wrapper.get('[data-testid="item-title"]').setValue('Лампа');
    await wrapper.get('[data-testid="item-save-more"]').trigger('click');
    expect(wrapper.emitted('save')).toHaveLength(1);
    expect((wrapper.emitted('save')![0] as any[])[1]).toBe(true);
    expect((wrapper.get('[data-testid="item-title"]').element as HTMLInputElement).value).toBe('Лампа');
    (wrapper.vm as any).reset();
    await wrapper.vm.$nextTick();
    expect((wrapper.get('[data-testid="item-title"]').element as HTMLInputElement).value).toBe('');
    const edit = mount(WishlistItemModal, { props: { mode: 'edit', item: { title: 'A', description: 'd', url: null, imageUrl: null, priority: 'high', allowMultiple: true } } });
    expect(edit.find('[data-testid="item-save-more"]').exists()).toBe(false);
    expect(edit.find('[data-testid="hot-toggle"]').exists()).toBe(false);
    expect((edit.get('[data-testid="item-title"]').element as HTMLInputElement).value).toBe('A');
    await edit.get('[data-testid="item-save"]').trigger('click');
    expect(edit.emitted('save')).toEqual([[{
      title: 'A', description: 'd', url: null, imageUrl: null, priority: 'high', allowMultiple: true,
    }, false]]);
  });
});

describe('WishlistHeaderModal', () => {
  it('emits title, event date (empty -> null) and description', async () => {
    const wrapper = mount(WishlistHeaderModal, { props: { title: 'ДР', eventDate: null, description: '' } });
    await wrapper.get('[data-testid="header-title"]').setValue('Мой ДР');
    await wrapper.get('[data-testid="header-note"]').setValue('Привет');
    await wrapper.get('form').trigger('submit');
    expect(wrapper.emitted('save')).toEqual([[{ title: 'Мой ДР', eventDate: null, description: 'Привет' }]]);
  });
});

describe('WishlistSpoilModal', () => {
  it('keeps focus on the safe choice and inherits winter decor from UiModal', async () => {
    const { winterEnabled } = useWinterTheme();
    const initial = winterEnabled.value;
    const itemTitle = 'Подарок'.repeat(50);
    try {
      winterEnabled.value = true;
      const wrapper = mount(WishlistSpoilModal, { attachTo: document.body, props: { itemTitle } });
      const cancel = wrapper.get('[data-spoil="cancel"]').element;
      expect(document.activeElement).toBe(cancel);
      expect(wrapper.get('.wl-spoil-item').text()).toBe(itemTitle);
      expect(wrapper.get('.ui-modal').classes()).toContain('has-winter-decor');
      expect(wrapper.find('.winter-dialog-decor').exists()).toBe(true);
      winterEnabled.value = false;
      useI18n().setLocale('en');
      await flushPromises();
      expect(wrapper.get('.ui-modal').classes()).not.toContain('has-winter-decor');
      expect(wrapper.find('.winter-dialog-decor').exists()).toBe(false);
      expect(wrapper.get('h2').text()).toBe('Reveal the surprise?');
      expect(document.activeElement).toBe(cancel);
      await wrapper.get('[data-testid="modal-close"]').trigger('click');
      expect(wrapper.emitted('cancel')).toHaveLength(1);
    } finally {
      winterEnabled.value = initial;
      useI18n().setLocale('ru');
    }
  });

  it('asks the question and emits cancel / status / who', async () => {
    const wrapper = mount(WishlistSpoilModal, { props: { itemTitle: 'Лампа' } });
    expect(wrapper.get('h2').text()).toBe('Раскрыть сюрприз?');
    expect(wrapper.get('.wl-spoil-hint').text()).toBe('Проверьте бронь без имён или узнайте, кто выбрал подарок и что написал.');
    expect(wrapper.get('[role="dialog"]').attributes('aria-describedby')).toBe(wrapper.get('.wl-spoil-description').attributes('id'));
    expect(wrapper.text()).toContain('Лампа');
    const buttons = wrapper.findAll('button[data-spoil]');
    expect(buttons.map((b) => b.text())).toEqual(['Оставить сюрприз', 'Проверить бронь', 'Показать дарителей']);
    await buttons[0]!.trigger('click');
    await buttons[1]!.trigger('click');
    await buttons[2]!.trigger('click');
    expect(wrapper.emitted('cancel')).toHaveLength(1);
    expect(wrapper.emitted('status')).toHaveLength(1);
    expect(wrapper.emitted('who')).toHaveLength(1);
  });
});

describe('WishlistShareModal', () => {
  const owner = { publicEnabled: true, publicToken: 'tok123' };
  let writeTextMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    api.get.mockResolvedValue(owner);
    api.permissions.mockResolvedValue([]);
    writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });
  });

  it('renders two horizontal sections with a single centered Copy-Link hub switching between /w/:token and /templates/:id', async () => {
    api.setPublicLink.mockResolvedValue({ publicEnabled: false, publicToken: 'tok123' });
    const wrapper = mount(WishlistShareModal, { props: { templateId: 't1', title: 'ДР', role: 'owner' } });
    await flushPromises();

    expect(wrapper.findAll('[data-testid="share-copy"]')).toHaveLength(1);
    expect(wrapper.find('[data-testid="wl-share-public-section"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="wl-share-grants-section"]').exists()).toBe(true);
    expect(wrapper.get('[data-testid="wl-share-public-section"] .wl-share-section-title').text()).toBe('Публичный доступ');
    expect(wrapper.get('[data-testid="wl-share-grants-section"] .wl-share-section-title').text()).toBe('Доступ для аккаунтов');
    expect(wrapper.get('[data-testid="wl-share-copy-status-pill"]').text()).toContain('Публичная ссылка');
    expect(wrapper.get('[data-testid="share-copy"]').attributes('title')).toBe('https://q.test/w/tok123');

    await wrapper.get('[data-testid="share-copy"]').trigger('click');
    expect(writeTextMock).toHaveBeenCalledWith('https://q.test/w/tok123');

    // Toggle public link OFF -> copy hub stays single and switches to direct private URL /templates/t1
    await wrapper.get('[data-testid="share-public-switch"]').setValue(false);
    await flushPromises();
    expect(api.setPublicLink).toHaveBeenCalledWith('t1', { enabled: false });
    expect(wrapper.find('[data-testid="share-regenerate"]').exists()).toBe(false);
    expect(wrapper.get('[data-testid="wl-share-copy-status-pill"]').text()).toContain('Для приглашённых');
    expect(wrapper.get('[data-testid="share-copy"]').attributes('title')).toBe('https://q.test/templates/t1');

    await wrapper.get('[data-testid="share-copy"]').trigger('click');
    expect(writeTextMock).toHaveBeenLastCalledWith('https://q.test/templates/t1');
  });

  it('uses UiModal backdropClass, semantic role="switch" with aria-checked, and no inline hint style', async () => {
    api.setPublicLink.mockResolvedValue({ publicEnabled: false, publicToken: 'tok123' });
    const wrapper = mount(WishlistShareModal, { props: { templateId: 't1', title: 'ДР', role: 'owner', backdropClass: 'dashboard-modal-backdrop' } });
    await flushPromises();
    expect(wrapper.get('.ui-modal-backdrop').classes()).toContain('dashboard-modal-backdrop');
    const sw = wrapper.get('[data-testid="share-public-switch"]');
    expect(sw.attributes('role')).toBe('switch');
    expect(sw.attributes('aria-checked')).toBe('true');
    expect(wrapper.get('.wl-switch-hint').attributes('style')).toBeUndefined();
    await sw.setValue(false);
    await flushPromises();
    expect(sw.attributes('aria-checked')).toBe('false');
  });

  it('regenerates only after confirmation and updates the centered Copy-Link URL', async () => {
    api.confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    api.setPublicLink.mockResolvedValue({ publicEnabled: true, publicToken: 'new456' });
    const wrapper = mount(WishlistShareModal, { props: { templateId: 't1', title: 'ДР', role: 'owner' } });
    await flushPromises();
    await wrapper.get('[data-testid="share-regenerate"]').trigger('click');
    await flushPromises();
    expect(api.setPublicLink).not.toHaveBeenCalled();
    await wrapper.get('[data-testid="share-regenerate"]').trigger('click');
    await flushPromises();
    expect(api.setPublicLink).toHaveBeenCalledWith('t1', { enabled: true, regenerate: true });
    expect(wrapper.get('[data-testid="share-copy"]').attributes('title')).toBe('https://q.test/w/new456');
  });

  it('gives editors a read-only copy hub without owner controls when public token is exposed', async () => {
    const wrapper = mount(WishlistShareModal, { props: { templateId: 't1', title: 'ДР', role: 'edit' } });
    await flushPromises();
    expect(wrapper.find('[data-testid="share-public-switch"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="share-regenerate"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="share-invite-form"]').exists()).toBe(false);
    expect(wrapper.get('[data-testid="share-copy"]').attributes('title')).toBe('https://q.test/w/tok123');
    expect(wrapper.get('[data-testid="wl-share-copy-status-pill"]').text()).toContain('Публичная ссылка');
  });

  it('tells an editor the owner manages the link when token is hidden and copies only direct /templates/:id without leaking /w/', async () => {
    api.get.mockResolvedValue({ publicEnabled: true, publicToken: null });
    const wrapper = mount(WishlistShareModal, { props: { templateId: 't1', title: 'ДР', role: 'edit' } });
    await flushPromises();
    expect(wrapper.get('[data-testid="share-link-note"]').text()).toBe('Публичная ссылка включена — ею управляет владелец');
    expect(wrapper.get('[data-testid="wl-share-copy-status-pill"]').text()).toContain('Для приглашённых');
    await wrapper.get('[data-testid="share-copy"]').trigger('click');
    expect(writeTextMock).toHaveBeenCalledWith('https://q.test/templates/t1');
  });

  it('tells an editor the link is off and lets them copy the direct link /templates/:id', async () => {
    api.get.mockResolvedValue({ publicEnabled: false, publicToken: null });
    const wrapper = mount(WishlistShareModal, { props: { templateId: 't1', title: 'ДР', role: 'edit' } });
    await flushPromises();
    expect(wrapper.get('[data-testid="share-link-note"]').text()).toBe('Публичная ссылка выключена');
    await wrapper.get('[data-testid="share-copy"]').trigger('click');
    expect(writeTextMock).toHaveBeenCalledWith('https://q.test/templates/t1');
  });

  it('invites by email through the template API', async () => {
    api.share.mockResolvedValue({});
    const wrapper = mount(WishlistShareModal, { props: { templateId: 't1', title: 'ДР', role: 'owner' } });
    await flushPromises();
    await wrapper.get('[data-testid="share-invite-email"] input').setValue('a@b.co');
    await wrapper.get('[data-testid="share-invite-form"]').trigger('submit');
    await flushPromises();
    expect(api.share).toHaveBeenCalledWith('t1', 'a@b.co', 'edit');
  });

  it('derives non-owner state from snapshot.role === "read" and never renders owner controls or calls permissions()', async () => {
    api.get.mockResolvedValueOnce({ role: 'read', publicEnabled: true, publicToken: null });
    const wrapper = mount(WishlistShareModal, { props: { templateId: 't1', title: 'ДР', role: 'owner' } });
    await flushPromises();
    expect(api.permissions).not.toHaveBeenCalled();
    expect(wrapper.find('[data-testid="share-public-switch"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="share-invite-form"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="share-regenerate"]').exists()).toBe(false);
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    expect(wrapper.get('[data-testid="share-link-note"]').text()).toBe('Публичная ссылка включена — ею управляет владелец');
  });

  it('upgrades to owner controls when caller fails closed to role="read" and server snapshot confirms role="owner"', async () => {
    api.get.mockResolvedValueOnce({ role: 'owner', publicEnabled: true, publicToken: 'tok123' });
    const wrapper = mount(WishlistShareModal, { props: { templateId: 't1', title: 'ДР', role: 'read' } });
    await flushPromises();
    expect(api.permissions).toHaveBeenCalledWith('t1');
    expect(wrapper.find('[data-testid="share-public-switch"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="share-invite-form"]').exists()).toBe(true);
  });

  it('switches mobile tabs cleanly on < 760px while keeping a single Copy-Link button and desktop panes unaffected', async () => {
    api.permissions.mockResolvedValueOnce([{ userId: 'u2', email: 'anna@example.com', name: 'Анна', role: 'edit' }]);
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
      matches: query.includes('759px'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })));
    try {
      const wrapper = mount(WishlistShareModal, { props: { templateId: 't1', title: 'ДР', role: 'owner' } });
      await flushPromises();

      const linkTab = wrapper.get('[data-testid="wl-share-tab-link"]');
      const emailTab = wrapper.get('[data-testid="wl-share-tab-email"]');
      expect(wrapper.get('[data-testid="wl-share-tabs-label"]').text()).toBe('Доступ');
      expect(wrapper.get('[role="tablist"]').attributes('aria-labelledby')).toBe('wl-share-tabs-label');
      expect(linkTab.text()).toContain('Публичный');
      expect(emailTab.text()).toContain('Аккаунты');
      expect(linkTab.attributes('aria-selected')).toBe('true');
      expect(emailTab.attributes('aria-selected')).toBe('false');
      expect(wrapper.find('[data-testid="wl-share-tab-link-dot"]').exists()).toBe(true);
      expect(wrapper.get('[data-testid="wl-share-tab-email-badge"]').text()).toBe('1');
      expect(wrapper.get('[data-testid="wl-share-grants-section"]').attributes('aria-hidden')).toBe('true');
      expect(wrapper.get('[data-testid="wl-share-copy-status-pill"]').text()).toContain('Публичная');
      expect(wrapper.findAll('[data-testid="share-copy"]')).toHaveLength(1);

      await emailTab.trigger('click');
      expect(emailTab.attributes('aria-selected')).toBe('true');
      expect(wrapper.get('[data-testid="wl-share-public-section"]').attributes('aria-hidden')).toBe('true');
      expect(wrapper.get('[data-testid="wl-share-grants-section"]').attributes('aria-hidden')).toBeUndefined();
      expect(wrapper.findAll('[data-testid="share-copy"]')).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('tokenizeWishlistText', () => {
  it('linkifies https urls and strips trailing punctuation', () => {
    expect(tokenizeWishlistText('см. https://ozon.ru/x, ок')).toEqual([
      { type: 'text', value: 'см. ' },
      { type: 'link', value: 'https://ozon.ru/x', href: 'https://ozon.ru/x' },
      { type: 'text', value: ', ок' },
    ]);
  });
  it('keeps balanced parentheses in URLs and strips outer parentheses and Russian/quote punctuation', () => {
    expect(tokenizeWishlistText('(см. https://ru.wikipedia.org/wiki/Лампа_(значения)), «https://ozon.ru/a»… https://a.b/c”]')).toEqual([
      { type: 'text', value: '(см. ' },
      { type: 'link', value: 'https://ru.wikipedia.org/wiki/Лампа_(значения)', href: 'https://ru.wikipedia.org/wiki/Лампа_(значения)' },
      { type: 'text', value: '), «' },
      { type: 'link', value: 'https://ozon.ru/a', href: 'https://ozon.ru/a' },
      { type: 'text', value: '»… ' },
      { type: 'link', value: 'https://a.b/c', href: 'https://a.b/c' },
      { type: 'text', value: '”]' },
    ]);
  });
  it('leaves javascript: and data: as plain text', () => {
    expect(tokenizeWishlistText('javascript:alert(1)')).toEqual([{ type: 'text', value: 'javascript:alert(1)' }]);
    expect(tokenizeWishlistText('x http://')).toEqual([{ type: 'text', value: 'x http://' }]);
  });
  it('renders links with a safe rel and no HTML injection', () => {
    const wrapper = mount(WishlistRichText, { props: { text: '<img src=x onerror=1> https://a.b/c' } });
    expect(wrapper.find('img').exists()).toBe(false);
    const a = wrapper.get('a');
    expect(a.attributes('rel')).toBe('noopener noreferrer nofollow');
    expect(a.attributes('target')).toBe('_blank');
  });
});

describe('useWishlistClaims', () => {
  it('saves, lists and removes claims per template', () => {
    const claims = useWishlistClaims(ref('t1'));
    claims.saveClaim({ itemId: 'i', reservationId: 'r1', claimToken: 'c1' });
    claims.saveClaim({ itemId: 'i', reservationId: 'r2', claimToken: 'c2' });
    expect(claims.getClaims().map((c) => c.reservationId)).toEqual(['r1', 'r2']);
    expect(useWishlistClaims(ref('t2')).getClaims()).toEqual([]);
    claims.removeClaim('r1');
    expect(claims.getClaims().map((c) => c.reservationId)).toEqual(['r2']);
    expect(localStorage.getItem('qspace:wishlist-claims:t1')).toBeTruthy();
  });
  it('keeps at most 50 claims, dropping the oldest', () => {
    const claims = useWishlistClaims(ref('t1'));
    for (let i = 0; i < 55; i++) claims.saveClaim({ itemId: 'i', reservationId: `r${i}`, claimToken: `c${i}` });
    const list = claims.getClaims();
    expect(list).toHaveLength(50);
    expect(list[0]!.reservationId).toBe('r5');
  });
  it('tolerates corrupted storage and storage exceptions', () => {
    localStorage.setItem('qspace:wishlist-claims:t1', '{not json');
    const claims = useWishlistClaims(ref('t1'));
    expect(claims.getClaims()).toEqual([]);
    localStorage.setItem('qspace:wishlist-claims:t1', JSON.stringify([{ foo: 1 }, { itemId: 'i', reservationId: 'r', claimToken: 'c' }]));
    expect(claims.getClaims()).toHaveLength(1);
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    try {
      expect(() => claims.saveClaim({ itemId: 'i', reservationId: 'x', claimToken: 'y' })).not.toThrow();
      expect(() => claims.setLastGuestName('Маша')).not.toThrow();
      // In-memory mirror retains session claims even when storage writes fail
      expect(claims.getClaims().map((c) => c.reservationId)).toEqual(['r', 'x']);
    } finally {
      spy.mockRestore();
    }

    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    try {
      expect(claims.getClaims().map((c) => c.reservationId)).toEqual(['r', 'x']);
      expect(claims.getLastGuestName()).toBe('Маша');
      // A fresh instance with no prior session saves returns empty safely
      const fresh = useWishlistClaims(ref('t1'));
      expect(fresh.getClaims()).toEqual([]);
      expect(fresh.getLastGuestName()).toBe('');
    } finally {
      get.mockRestore();
    }
  });
  it('remembers the guest name', () => {
    const claims = useWishlistClaims(ref('t1'));
    claims.setLastGuestName('Маша');
    expect(claims.getLastGuestName()).toBe('Маша');
    expect(localStorage.getItem('qspace:wishlist-guest-name')).toBe('Маша');
  });
  it('re-reads the current key when the templateId ref changes and ignores empty keys', () => {
    const id = ref('');
    const claims = useWishlistClaims(id);
    claims.saveClaim({ itemId: 'i', reservationId: 'r0', claimToken: 'c0' });
    expect(claims.getClaims()).toEqual([]);
    expect(localStorage.getItem('qspace:wishlist-claims:')).toBeNull();
    id.value = 't1';
    claims.saveClaim({ itemId: 'i', reservationId: 'r1', claimToken: 'c1' });
    expect(claims.getClaims().map((c) => c.claimToken)).toEqual(['c1']);
    id.value = 't2';
    expect(claims.getClaims()).toEqual([]);
    id.value = 't1';
    expect(claims.getClaims().map((c) => c.claimToken)).toEqual(['c1']);
  });
});
