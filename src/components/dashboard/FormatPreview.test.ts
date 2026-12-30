// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import FileTypeIcon from './FileTypeIcon.vue';
import FormatPreview from './FormatPreview.vue';
import { useI18n } from '../../composables/useI18n';
import { resolveEntityPreview } from '../../dashboard/entity-preview';

describe('FormatPreview', () => {
  it.each([
    ['Планы.xLsX', 'XLSX', 'sheet'], ['brief.docx', 'DOCX', 'document'],
    ['show.pptx', 'PPTX', 'slides'], ['a.b.tar.gz', 'TAR.GZ', 'archive'],
    ['my.woff2', 'WOFF2', 'font'], ['object.unknown', 'UNKNOWN', 'text'],
  ])('renders a full-bleed vector tile for %s', (name, label, family) => {
    const wrapper = mount(FormatPreview, { props: { name } });
    expect(wrapper.classes()).toContain('is-' + family);
    expect(wrapper.find('.format-blueprint-grid').exists()).toBe(true);
    expect(wrapper.find('.format-blueprint-art').exists()).toBe(true);
    expect(wrapper.get('[data-file-placeholder-text]').text()).toBe(label);
    expect(wrapper.find('img').exists()).toBe(false);
  });

  it.each(['README', '.env', 'report.'])('uses the localized file label for %s', (name) => {
    const wrapper = mount(FormatPreview, { props: { name } });
    expect(wrapper.text()).toBe(useI18n().t('addFile').toUpperCase());
  });

  it('unifies Q Space text-document and .md files via UnifiedEntityRef (T-045 + T-065)', () => {
    const docDesc = resolveEntityPreview({ source: 'qdisk', kind: 'text-document', title: 'План экспедиции' });
    const mdDesc = resolveEntityPreview({ source: 'qdisk', kind: 'file', title: 'Снаряжение.md', mime: 'text/markdown' });
    expect(docDesc.family).toBe(mdDesc.family);
    expect(docDesc.visualKind).toBe('markdown');
    expect(mdDesc.visualKind).toBe('markdown');
    expect(docDesc.badgeLabel).toBe('MD');
    expect(mdDesc.badgeLabel).toBe('MD');
    expect(docDesc.isDocumentUnified).toBe(true);
    expect(mdDesc.isDocumentUnified).toBe(true);

    const w = mount(FormatPreview, {
      props: {
        entity: { source: 'qdisk', id: 'd1', kind: 'text-document', title: 'План', snippet: '# День 1\nСбор группы у моста' },
      },
    });
    expect(w.classes()).toContain('is-unified-doc');
    expect(w.classes()).toContain('has-snippet');
    expect(w.get('[data-file-placeholder-text]').text()).toBe('MD');
    expect(w.text()).toContain('День 1');
  });

  it('renders compact layout with inline chip for gallery placeholders', () => {
    const wrapper = mount(FormatPreview, {
      props: { name: 'IMG_4021.CR3', kind: 'photo', mime: 'image/x-canon-cr3', compact: true },
    });
    expect(wrapper.classes()).toContain('is-compact');
    expect(wrapper.find('.format-chip-top').exists()).toBe(false);
    expect(wrapper.find('.format-chip-compact').exists()).toBe(true);
    expect(wrapper.get('[data-file-placeholder-text]').text()).toBe('CR3');
  });
});

describe('one colour per kind', () => {
  it.each(['a.pdf', 'b.xlsx', 'c.mp4', 'd.jpg', 'e.zip', 'f.bin'])('the tile of %s takes the colour of its inline icon', (name) => {
    const page = mount(FormatPreview, { props: { name } }).element as HTMLElement;
    const small = mount(FileTypeIcon, { props: { name } }).element as HTMLElement;
    expect(page.style.getPropertyValue('--tone')).toBe(small.style.getPropertyValue('--tone'));
    expect(page.style.getPropertyValue('--tone')).toMatch(/^#/);
  });
});
