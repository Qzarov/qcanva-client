// @vitest-environment jsdom
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import ExplorerTableView, { type ExplorerTableRow } from './ExplorerTableView.vue';
import { useI18n } from '../../composables/useI18n';

enableAutoUnmount(afterEach);

describe('ExplorerTableView (#7 tag hash stripping & #2/#3 row menu)', () => {
  const rows: ExplorerTableRow[] = [
    {
      key: 'file:1',
      id: '1',
      kind: 'file',
      name: 'photo.jpg',
      updatedAt: '2026-12-01T10:00:00Z',
      sizeBytes: 2048,
      sourceLabel: 'Q Space',
      albumNames: [{ id: 'a1', name: '#Отпуск' }, '##Семья'],
      raw: {},
    },
    {
      key: 'file:2',
      id: '2',
      kind: 'file',
      name: 'notes.md',
      updatedAt: '2026-12-02T10:00:00Z',
      sizeBytes: 512,
      sourceLabel: 'Q Space',
      albumNames: [],
      raw: {},
    },
  ];

  beforeEach(() => {
    useI18n().setLocale('ru');
  });

  it('strips leading # prefix from displayed pills (#7)', () => {
    const wrapper = mount(ExplorerTableView, {
      props: { rows },
    });
    const pills = wrapper.findAll('.album-pill').map((p) => p.text());
    expect(pills).toEqual(['Отпуск', 'Семья']);
    expect(pills.some((p) => p.startsWith('#'))).toBe(false);
  });

  it('shows row ⋯ button on single selection, emits contextmenu, and hides it when >1 rows are selected (#2, #3)', async () => {
    const wrapper = mount(ExplorerTableView, {
      props: { rows, selectedKeys: [] },
    });

    const btn = wrapper.get('[data-row-menu-btn="file:1"]');
    await btn.trigger('click');
    expect(wrapper.emitted('contextmenu')?.[0]?.[1]).toMatchObject({ key: 'file:1' });

    await wrapper.setProps({ selectedKeys: ['file:1', 'file:2'] });
    expect(wrapper.find('[data-row-menu-btn="file:1"]').exists()).toBe(false);
    expect(wrapper.find('[data-row-menu-btn="file:2"]').exists()).toBe(false);
  });

  it('renders wishlist icon and type label for interactive-template wishlist rows', () => {
    const wrapper = mount(ExplorerTableView, {
      props: {
        rows: [
          {
            key: 'interactive-template:wl-1',
            id: 'wl-1',
            kind: 'interactive-template',
            templateType: 'wishlist',
            name: 'День рождения',
            updatedAt: '2026-12-03T10:00:00Z',
            sizeBytes: null,
            sourceLabel: 'Q Space',
            albumNames: [{ id: 'a1', name: 'Праздники' }],
            raw: {},
          },
        ],
      },
    });
    const row = wrapper.get('[data-row-key="interactive-template:wl-1"]');
    expect(row.get('.resource-icon').attributes('data-resource-kind')).toBe('wishlist');
    expect(row.text()).toContain('Вишлист');
    expect(row.get('.album-pill').text()).toBe('Праздники');
  });

  it('hides .md/.markdown extension in displayed name for markdown file rows while keeping full title tooltip', () => {
    const wrapper = mount(ExplorerTableView, {
      props: {
        rows: [
          {
            key: 'drive-file:md-1',
            id: 'md-1',
            kind: 'file',
            name: 'Roadmap.md',
            updatedAt: '2026-12-03T10:00:00Z',
            sizeBytes: 120,
            sourceLabel: 'Q Space',
            raw: {},
          },
          {
            key: 'yandex:md-2',
            id: '/spec.markdown',
            kind: 'yandex-file',
            name: 'spec.markdown',
            updatedAt: '2026-12-03T10:00:00Z',
            sizeBytes: 120,
            sourceLabel: 'Yandex Disk',
            raw: {},
          },
          {
            key: 'drive-file:pdf-1',
            id: 'pdf-1',
            kind: 'file',
            name: 'Contract.pdf',
            updatedAt: '2026-12-03T10:00:00Z',
            sizeBytes: 120,
            sourceLabel: 'Q Space',
            raw: {},
          },
        ],
      },
    });
    expect(wrapper.get('[data-row-key="drive-file:md-1"] .exp-name-text').text()).toBe('Roadmap');
    expect(wrapper.get('[data-row-key="drive-file:md-1"] .exp-name-text').attributes('title')).toBe('Roadmap.md');
    expect(wrapper.get('[data-row-key="yandex:md-2"] .exp-name-text').text()).toBe('spec');
    expect(wrapper.get('[data-row-key="drive-file:pdf-1"] .exp-name-text').text()).toBe('Contract.pdf');
    expect(wrapper.get('[data-row-key="drive-file:pdf-1"] .exp-name-text').attributes('title')).toBe('Contract.pdf');
  });
});
