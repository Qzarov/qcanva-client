// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import FeedLayoutToggle from './FeedLayoutToggle.vue';

describe('FeedLayoutToggle', () => {
  it('is one button that names the current set and asks for the other', async () => {
    const w = mount(FeedLayoutToggle, { props: { mode: 'feed' } });
    const feedLabel = w.attributes('aria-label');
    expect(w.get('.is-on').text()).toBeTruthy();
    await w.trigger('click');
    expect(w.emitted('update:mode')).toEqual([['tree']]);

    await w.setProps({ mode: 'tree' });
    expect(w.attributes('aria-label')).not.toBe(feedLabel);
    await w.trigger('click');
    expect(w.emitted('update:mode')).toEqual([['tree'], ['feed']]);
  });

  it('keeps both words in place, so its width does not change', async () => {
    const w = mount(FeedLayoutToggle, { props: { mode: 'feed' } });
    const words = () => w.findAll('.feed-layout-words > span').map((el) => el.text());
    const before = words();
    await w.setProps({ mode: 'tree' });
    expect(words()).toEqual(before);
    expect(before).toHaveLength(2);
  });
});
