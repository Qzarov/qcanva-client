// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import FormatPreview from './FormatPreview.vue';
import { useI18n } from '../../composables/useI18n';

describe('FormatPreview', () => {
  it.each([
    ['Планы.xLsX', 'XLSX', 'sheet'], ['brief.docx', 'DOCX', 'document'],
    ['show.pptx', 'PPTX', 'slides'], ['a.b.tar.gz', 'TAR.GZ', 'archive'],
    ['my.woff2', 'WOFF2', 'font'], ['object.unknown', 'UNKNOWN', 'file'],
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
