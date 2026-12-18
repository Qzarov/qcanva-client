// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import CanvasParticipants from './CanvasParticipants.vue';

const users = Array.from({ length: 7 }, (_, i) => ({
  id: String(i), socketId: String(i), name: 'Guest ' + i, email: '', color: '#00ad70',
}));
describe('CanvasParticipants', () => {
  it('hides the trigger when empty and reveals every name for a large stack', async () => {
    const view = mount(CanvasParticipants, { props: { users: [] } });
    expect(view.find('button').exists()).toBe(false);
    await view.setProps({ users });
    expect(view.get('.surplus').text()).toBe('+4');
    await view.trigger('pointerenter', { pointerType: 'mouse' });
    expect(view.findAll('li')).toHaveLength(users.length);
    expect(view.get('ul').text()).toContain('Guest 6');
    await view.trigger('pointerleave', { pointerType: 'mouse' });
    expect(view.get('button').attributes('aria-expanded')).toBe('false');
    view.unmount();
  });

  it('suppresses hover without suppressing direct activation', async () => {
    const view = mount(CanvasParticipants, { props: { users, suppressHover: true } });
    const button = view.get('button');
    await view.trigger('pointerenter', { pointerType: 'mouse' });
    expect(button.attributes('aria-expanded')).toBe('false');
    await button.trigger('click');
    expect(button.attributes('aria-expanded')).toBe('true');
    await button.trigger('click');
    expect(button.attributes('aria-expanded')).toBe('false');
    await view.setProps({ suppressHover: false });
    await view.trigger('pointerenter', { pointerType: 'mouse' });
    await button.trigger('click');
    await view.trigger('pointerleave', { pointerType: 'mouse' });
    expect(button.attributes('aria-expanded')).toBe('true');
    view.unmount();
  });

  it('opens on keyboard focus and keeps the list open on first activation', async () => {
    const view = mount(CanvasParticipants, { props: { users }, attachTo: document.body });
    const button = view.get('button');
    button.element.focus();
    await view.vm.$nextTick();
    expect(button.attributes('aria-expanded')).toBe('true');
    await button.trigger('click');
    expect(button.attributes('aria-expanded')).toBe('true');
    await button.trigger('keydown', { key: 'Escape' });
    expect(button.attributes('aria-expanded')).toBe('false');
    view.unmount();
  });

  it('allows touch activation and dismisses with Escape', async () => {
    const view = mount(CanvasParticipants, { props: { users } });
    await view.trigger('pointerenter', { pointerType: 'touch' });
    const button = view.get('button');
    expect(button.attributes('aria-expanded')).toBe('false');
    const tap = async () => {
      button.element.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      await view.vm.$nextTick();
    };
    await tap();
    expect(button.attributes('aria-expanded')).toBe('true');
    await tap();
    expect(button.attributes('aria-expanded')).toBe('false');
    await tap();
    expect(button.attributes('aria-expanded')).toBe('true');
    await button.trigger('keydown', { key: 'Escape' });
    expect(button.attributes('aria-expanded')).toBe('false');
    view.unmount();
  });
});
