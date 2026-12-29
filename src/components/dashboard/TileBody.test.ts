// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import TileBody from './TileBody.vue';

describe('TileBody', () => {
  it('a picture fills the tile; the kind is told by the picture itself', () => {
    const w = mount(TileBody, { props: { kind: 'file', name: 'Скалы.jpg', preview: '/a.jpg', video: true, meta: 'Аня' } });
    expect(w.classes()).toContain('is-picture');
    expect(w.get('[data-tile-preview]').attributes('src')).toBe('/a.jpg');
    expect(w.find('.q-tile-play').exists()).toBe(true);
    expect(w.find('.q-tile-kind').exists()).toBe(false);
    expect(w.get('[data-tile-meta]').text()).toBe('Аня');
  });

  it('a page keeps its caption on a plate, with the icon of its kind', () => {
    const w = mount(TileBody, { props: { kind: 'text-document', name: 'План', video: true }, slots: { page: '<i data-page />' } });
    expect(w.classes()).toContain('is-page');
    expect(w.find('[data-page]').exists()).toBe(true);
    expect(w.find('.q-tile-kind').exists()).toBe(true);
    expect(w.find('.q-tile-play').exists()).toBe(false);
  });

  it('a folder shows four pictures or one, and its icon when none can be loaded', async () => {
    const w = mount(TileBody, { props: { kind: 'folder', name: 'Сплав', coverUrls: ['/1', '/2', '/3', '/4', '/5'] } });
    expect(w.findAll('.q-tile-covers img')).toHaveLength(4);
    await w.findAll('.q-tile-covers img')[0]!.trigger('error');
    expect(w.findAll('.q-tile-covers img')).toHaveLength(4);
    await w.setProps({ coverUrls: ['/7', '/8'] });
    expect(w.findAll('.q-tile-covers img')).toHaveLength(1);
    await w.get('.q-tile-covers img').trigger('error');
    await w.get('.q-tile-covers img').trigger('error');
    expect(w.find('.q-tile-covers').exists()).toBe(false);
    expect(w.classes()).toContain('is-page');
  });

  it('reports a picture that did not load', async () => {
    const w = mount(TileBody, { props: { kind: 'file', name: 'a', preview: '/a' } });
    await w.get('[data-tile-preview]').trigger('error');
    expect(w.emitted('preview-error')).toHaveLength(1);
  });

  describe('lazy', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('away from the screen keeps only the caption, near it shows everything', async () => {
      const seen: Array<(near: boolean) => void> = [];
      vi.stubGlobal('IntersectionObserver', class {
        private readonly callback: IntersectionObserverCallback;
        constructor(callback: IntersectionObserverCallback) { this.callback = callback; }
        observe(target: Element) {
          seen.push((isIntersecting) => this.callback([{ target, isIntersecting } as IntersectionObserverEntry], this as unknown as IntersectionObserver));
        }
        unobserve() {}
      });
      const w = mount(TileBody, { props: { kind: 'text-document', name: 'План', meta: 'Аня', lazy: true }, slots: { page: '<i data-page />' } });
      await nextTick();
      expect(w.text()).toContain('План');
      expect(w.text()).toContain('Аня');
      expect(w.find('[data-page], svg').exists()).toBe(false);

      seen[0]!(false);
      await nextTick();
      expect(w.find('[data-page]').exists()).toBe(false);

      seen[0]!(true);
      await nextTick();
      expect(w.find('[data-page]').exists()).toBe(true);
      expect(w.find('.q-tile-kind svg').exists()).toBe(true);
    });
  });
});
