// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import FileTypeIcon from './FileTypeIcon.vue';
import FormatPreview from './FormatPreview.vue';
import { useI18n } from '../../composables/useI18n';

describe('FormatPreview', () => {
  it.each([
    ['Планы.xLsX', 'XLSX', 'sheet'], ['brief.docx', 'DOCX', 'document'],
    ['show.pptx', 'PPTX', 'slides'], ['a.b.tar.gz', 'TAR.GZ', 'archive'],
    ['my.woff2', 'WOFF2', 'font'], ['object.unknown', 'UNKNOWN', 'text'],
  ])('shows the format of %s', (name, label, family) => {
    const wrapper = mount(FormatPreview, { props: { name } });
    expect(wrapper.classes()).toContain('is-' + family);
    expect(wrapper.get('[data-file-placeholder-text]').text()).toBe(label);
    expect(wrapper.find('img').exists()).toBe(false);
  });

  it.each(['README', '.env', 'report.'])('uses the localized file label for %s', name => {
    const wrapper = mount(FormatPreview, { props: { name } });
    expect(wrapper.text()).toBe(useI18n().t('addFile').toUpperCase());
  });
});

describe('one colour per kind', () => {
  it.each(['a.pdf', 'b.xlsx', 'c.mp4', 'd.jpg', 'e.zip', 'f.bin'])('the page of %s takes the colour of its small label', (name) => {
    const page = mount(FormatPreview, { props: { name } }).element as HTMLElement;
    const small = mount(FileTypeIcon, { props: { name } }).element as HTMLElement;
    expect(page.style.getPropertyValue('--tone')).toBe(small.style.getPropertyValue('--tone'));
    expect(page.style.getPropertyValue('--tone')).toMatch(/^#/);
  });
});
