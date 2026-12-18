// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import TextDocumentMobileMenu from './TextDocumentMobileMenu.vue';

describe('TextDocumentMobileMenu', () => {
  it('keeps the document action trigger and menu hooks stable', async () => {
    const wrapper = mount(TextDocumentMobileMenu, {
      props: { open: true, isOwner: true, style: { position: 'fixed' } },
    });

    expect(wrapper.get('.text-doc-menu-trigger').attributes('aria-label')).toBeTruthy();
    const popover = document.querySelector<HTMLElement>('.text-doc-menu-popover');
    expect(popover?.getAttribute('style')).toContain('position: fixed');
    expect(document.querySelectorAll('.text-doc-menu-item')).toHaveLength(3);
    document.querySelector<HTMLElement>('.text-doc-menu-item')?.click();
    await nextTick();
    expect(wrapper.emitted('share')).toHaveLength(1);
    wrapper.unmount();
  });

  it('hides owner-only sharing for readers and emits close from the backdrop', async () => {
    const wrapper = mount(TextDocumentMobileMenu, {
      props: { open: true, isOwner: false },
    });

    expect(document.querySelectorAll('.text-doc-menu-item')).toHaveLength(2);
    document.querySelector<HTMLElement>('.text-doc-menu-backdrop')?.click();
    await nextTick();
    expect(wrapper.emitted('close')).toHaveLength(1);
    wrapper.unmount();
  });

  afterEach(() => { vi.unstubAllEnvs(); });
  it.each([undefined, '1'])('shows download action in normal mode with flag %s', async flag => {
    vi.stubEnv('VITE_QSPACE_MARKDOWN_META_ENABLED', flag);
    const hubMenu = mount(TextDocumentMobileMenu, {
      props: { open: true, isOwner: false, fileMode: false, canDownload: true },
    });
    const buttons = Array.from(document.querySelectorAll<HTMLElement>('.text-doc-menu-item'));
    expect(buttons).toHaveLength(3);
    expect(buttons[2]?.textContent?.includes('Markdown (.md)')).toBe(flag === '1');
    buttons[2]?.click();
    await nextTick();
    expect(hubMenu.emitted('download-file')).toHaveLength(1);
    hubMenu.unmount();
  });

  it('offers PDF and HTML next to Markdown for hub documents only', async () => {
    const menu = mount(TextDocumentMobileMenu, {
      props: { open: true, isOwner: false, canDownload: true, showDocumentExport: true },
    });
    const buttons = document.querySelectorAll<HTMLElement>('.text-doc-menu-item');
    expect(buttons).toHaveLength(5);
    buttons[3]?.click();
    buttons[4]?.click();
    expect(menu.emitted('export')).toEqual([['pdf'], ['html']]);
    await menu.setProps({ fileMode: true });
    expect(document.querySelectorAll('.text-doc-menu-item')).toHaveLength(1);
    menu.unmount();
  });

  it('shows download action in file mode without hub-only actions', async () => {
    const fileMenu = mount(TextDocumentMobileMenu, {
      props: { open: true, isOwner: true, fileMode: true, canDownload: true },
    });
    const buttons = Array.from(document.querySelectorAll<HTMLElement>('.text-doc-menu-item'));
    expect(buttons).toHaveLength(1);
    buttons[0]?.click();
    await nextTick();
    expect(fileMenu.emitted('download-file')).toHaveLength(1);
    expect(fileMenu.emitted('share')).toBeUndefined();
    fileMenu.unmount();
  });
});
