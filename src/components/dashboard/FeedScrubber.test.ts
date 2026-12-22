// @vitest-environment jsdom
import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import FeedScrubber from './FeedScrubber.vue';
import PhotosScrubber from '../photos/PhotosScrubber.vue';

const groups = [
  { key: 'a', label: 'Октябрь 2026', count: 10 },
  { key: 'b "x"', label: 'Декабрь 2025', count: 30 },
];

const rect = (top: number, height: number, right = 1000) => () => (
  { top, left: 0, right, bottom: top + height, width: right, height, x: 0, y: top, toJSON() {} }) as DOMRect;

let wrapper: VueWrapper | null = null;
let frames: FrameRequestCallback[] = [];
const runFrames = async () => { for (const frame of frames.splice(0)) frame(0); await nextTick(); };

/** A 500px scroller with `content` px of feed: two sections of 600 and the rest. */
function page(content: number) {
  const scroller = document.createElement('div');
  scroller.style.overflowY = 'auto';
  const root = document.createElement('div');
  scroller.appendChild(root);
  document.body.appendChild(scroller);
  Object.defineProperty(scroller, 'clientHeight', { value: 500 });
  Object.defineProperty(scroller, 'scrollHeight', { value: content });
  scroller.getBoundingClientRect = rect(0, 500);
  root.getBoundingClientRect = () => rect(-scroller.scrollTop, content)();
  [0, 600].forEach((top, i) => {
    const section = document.createElement('section');
    section.dataset.feedGroup = groups[i]!.key;
    section.getBoundingClientRect = () => rect(top - scroller.scrollTop, 600)();
    root.appendChild(section);
  });
  return { scroller, root };
}

async function mountScrubber(root: HTMLElement, extra: Record<string, unknown> = {}) {
  wrapper = mount(FeedScrubber, { props: { groups, kind: 'date', root, ...extra }, attachTo: document.body });
  await nextTick();
  return wrapper;
}

beforeEach(() => {
  frames = [];
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
  vi.stubGlobal('cancelAnimationFrame', () => {});
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('FeedScrubber', () => {
  it('reserves a gutter, follows the scroll and jumps 1:1', async () => {
    const { scroller, root } = page(1200);
    const w = await mountScrubber(root);
    const rail = w.findComponent(PhotosScrubber);
    expect(rail.exists()).toBe(true);
    expect(rail.props('groups').map((g) => g.short)).toEqual(['2026', '2025']);
    expect(root.style.getPropertyValue('--feed-scrubber-gutter')).toBe('94px');

    scroller.scrollTop = 660;
    scroller.dispatchEvent(new Event('scroll'));
    scroller.dispatchEvent(new Event('scroll'));
    expect(frames).toHaveLength(1);
    await runFrames();
    expect(rail.props('current')).toMatchObject({ key: 'b "x"' });
    expect(rail.props('current')!.frac).toBeCloseTo(0.1, 1);

    rail.vm.$emit('jump', 'b "x"', 0.5);
    expect(scroller.scrollTop).toBe(900);
  });

  it('is not shown for short content or a single group, and leaves nothing behind', async () => {
    const short = page(700);
    await mountScrubber(short.root);
    expect(document.querySelector('[data-feed-scrubber]')).toBeNull();
    wrapper!.unmount();

    const long = page(1200);
    const w = await mountScrubber(long.root, { groups: [groups[0]] });
    expect(document.querySelector('[data-feed-scrubber]')).toBeNull();
    await w.setProps({ groups });
    await nextTick();
    await nextTick();
    expect(document.querySelector('[data-feed-scrubber]')).not.toBeNull();
    const removed = vi.spyOn(long.scroller, 'removeEventListener');
    w.unmount();
    wrapper = null;
    expect(removed).toHaveBeenCalledWith('scroll', expect.any(Function));
    expect(long.root.hasAttribute('data-feed-scrubber-gutter')).toBe(false);
    expect(document.querySelector('[data-feed-scrubber]')).toBeNull();
  });
});
