// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import FeedLayoutToggle from './FeedLayoutToggle.vue';

describe('FeedLayoutToggle', () => {
  it('marks the current layout and asks only for the other one', async () => {
    const w = mount(FeedLayoutToggle, { props: { mode: 'feed' } });
    const feed = w.get('[data-feed-layout="feed"]');
    const tree = w.get('[data-feed-layout="tree"]');
    expect(w.attributes('role')).toBe('group');
    expect(feed.attributes('aria-pressed')).toBe('true');
    expect(tree.attributes('aria-pressed')).toBe('false');
    expect(tree.attributes('aria-label')).toBeTruthy();

    await feed.trigger('click');
    expect(w.emitted('update:mode')).toBeUndefined();
    await tree.trigger('click');
    expect(w.emitted('update:mode')).toEqual([['tree']]);

    await w.setProps({ mode: 'tree' });
    expect(w.get('.feed-layout-thumb').classes()).toContain('is-second');
  });
});
