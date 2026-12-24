// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import FileTypeIcon from './FileTypeIcon.vue';

const icon = (name: string) => mount(FileTypeIcon, { props: { name } });

describe('FileTypeIcon', () => {
  it('names the extension on the colour of its kind', () => {
    expect(icon('Договор.pdf').text()).toBe('PDF');
    expect(icon('Договор.pdf').classes()).toContain('is-pdf');
    expect(icon('Смета.xlsx').classes()).toContain('is-sheet');
    expect(icon('a.tar.gz').classes()).toContain('is-archive');
    expect(icon('main.py').classes()).toContain('is-code');
  });

  it('shows an unknown extension too, a long one shortened, and a plain page without any', () => {
    expect(icon('дамп.firmware').text()).toBe('FIRMW');
    expect(icon('дамп.xyz').classes()).toContain('is-text');
    expect(icon('.env').find('svg').exists()).toBe(true);
    expect(icon('README').find('[data-file-type]').exists()).toBe(false);
  });
});
