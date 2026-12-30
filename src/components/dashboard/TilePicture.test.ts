// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { pictureDensity } from '../../composables/useSoftPicture';
import TilePicture from './TilePicture.vue';

const SMALL = '/api/media/abc/rendition?size=thumbnail&t=x';

/** jsdom lays nothing out: the sizes are given. */
async function load(
  src: string,
  naturalW: number,
  naturalH: number,
  box: number,
  ratio: number,
  backdrop = false,
  forceCover = false,
) {
  vi.stubGlobal('devicePixelRatio', ratio);
  const w = mount(TilePicture, { props: { src, backdrop, forceCover }, attrs: { 'data-own': '' } });
  const img = w.get('[data-own]');
  for (const [key, value] of Object.entries({
    naturalWidth: naturalW,
    naturalHeight: naturalH,
    offsetWidth: box,
    offsetHeight: box,
  })) {
    Object.defineProperty(img.element, key, { value, configurable: true });
  }
  await img.trigger('load');
  await nextTick();
  await nextTick();
  return w;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('TilePicture', () => {
  it('puts the larger picture over the small one only when the tile is too big for it', async () => {
    expect((await load(SMALL, 250, 250, 88, 3)).findAll('img')).toHaveLength(1);
    const big = await load(SMALL, 250, 250, 366, 3);
    expect(big.findAll('img').map((img) => img.attributes('src'))).toEqual([
      SMALL,
      '/api/media/abc/rendition?size=preview&t=x',
    ]);
  });

  it('keeps the small one when there is no larger, and does not call that an error', async () => {
    const w = await load(SMALL, 250, 250, 366, 3);
    await w.get('.q-tile-larger').trigger('error');
    await nextTick();
    expect(w.findAll('img')).toHaveLength(1);
    expect(w.emitted('error')).toBeUndefined();
    expect((await load('blob:x', 250, 250, 366, 3)).findAll('img')).toHaveLength(1);
  });

  it('uses cover for standard camera photos and contain+backdrop for panoramas and tall frames', async () => {
    const photo43 = await load(SMALL, 400, 300, 220, 1, true);
    expect(photo43.get('[data-own]').attributes('data-fit')).toBe('cover');
    expect(photo43.get('[data-own]').classes()).toContain('is-loaded');
    expect(photo43.find('.q-tile-back').exists()).toBe(false);

    const pano41 = await load(SMALL, 1000, 250, 220, 1, true);
    expect(pano41.get('[data-own]').attributes('data-fit')).toBe('contain');
    expect(pano41.get('[data-own]').classes()).toContain('is-loaded');
    expect(pano41.find('.q-tile-back').exists()).toBe(true);

    const tall916 = await load(SMALL, 250, 444, 220, 1, true);
    expect(tall916.get('[data-own]').attributes('data-fit')).toBe('contain');
    expect(tall916.find('.q-tile-back').exists()).toBe(true);
  });

  it('forces cover without backdrop in 4-cell folder mosaics', async () => {
    const cell = await load(SMALL, 1000, 250, 110, 1, false, true);
    expect(cell.get('[data-own]').attributes('data-fit')).toBe('cover');
    expect(cell.find('.q-tile-back').exists()).toBe(false);
  });

  it('keeps document pages (no backdrop) whole and upgrades to preview when soft', async () => {
    const pdf = await load('/api/drive/thumbs/pdf-1?t=x', 250, 354, 366, 3, false);
    expect(pdf.get('[data-own]').attributes('data-fit')).toBe('contain');
    expect(pdf.find('.q-tile-back').exists()).toBe(false);
    expect(pdf.find('.q-tile-larger').attributes('src')).toBe('/api/drive/thumbs/pdf-1?t=x&size=preview');
  });

  it('counts pixels by the side that decides the scale', () => {
    const box = { width: 100, height: 100 };
    expect(pictureDensity({ width: 400, height: 100 }, box, 'cover', 1)).toBe(1);
    expect(pictureDensity({ width: 400, height: 100 }, box, 'contain', 2)).toBe(2);
    expect(pictureDensity({ width: 0, height: 0 }, box, 'cover', 1)).toBe(Infinity);
  });
});
