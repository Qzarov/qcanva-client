// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { registerBackHandler, runBackHandlers } from '../../composables/useBackHandler';
import { useI18n } from '../../composables/useI18n';
import ExplorerHeadroomBar from './ExplorerHeadroomBar.vue';
import ExplorerInlineSearch from './ExplorerInlineSearch.vue';

enableAutoUnmount(afterEach);

function mockMatchMedia(predicate: (query: string) => boolean) {
  const original = window.matchMedia;
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: predicate(query),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
  return () => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: original,
    });
  };
}

describe('ExplorerInlineSearch (Variant A redesign)', () => {
  let restoreMatchMedia: (() => void) | null = null;

  beforeEach(() => {
    useI18n().setLocale('ru');
    restoreMatchMedia = mockMatchMedia(() => false);
  });

  afterEach(() => {
    restoreMatchMedia?.();
    restoreMatchMedia = null;
    document.body.innerHTML = '';
  });

  it('never renders .s2-scope-pill or .s2-kbd inside .s2-box even when scoped', () => {
    const wrapper = mount(ExplorerInlineSearch, {
      attachTo: document.body,
      props: {
        modelValue: '',
        scopeMode: 'current',
        scopeLabel: 'Поездки',
      },
    });

    expect(wrapper.find('[data-s2-scope-pill]').exists()).toBe(false);
    expect(wrapper.find('.s2-scope-pill').exists()).toBe(false);
    expect(wrapper.find('.s2-kbd').exists()).toBe(false);
    expect(wrapper.find('.s2-divider').exists()).toBe(false);
    expect(wrapper.get('[data-s2-input]').attributes('title')).toContain('(Ctrl+K)');
  });

  it('renders contextual placeholders for folder, global, Home, legacy Q Disk, and Gallery', async () => {
    const wrapper = mount(ExplorerInlineSearch, {
      attachTo: document.body,
      props: {
        modelValue: '',
        scopeMode: 'current',
        scopeLabel: 'Поездки',
      },
    });

    expect(wrapper.get('[data-s2-input]').attributes('placeholder')).toBe('Поиск в «Поездки»…');

    await wrapper.setProps({ scopeMode: 'global' });
    expect(wrapper.get('[data-s2-input]').attributes('placeholder')).toBe('Поиск по всему Q Space…');

    await wrapper.setProps({ scopeMode: 'current', scopeLabel: null });
    expect(wrapper.get('[data-s2-input]').attributes('placeholder')).toBe('Поиск в Q Space…');

    await wrapper.setProps({ scopeLabel: 'Область: «Q Disk»' });
    expect(wrapper.get('[data-s2-input]').attributes('placeholder')).toBe('Поиск в Q Space…');
    expect(wrapper.get('[data-s2-input]').attributes('placeholder')).not.toContain('Q disk');

    await wrapper.setProps({ inGallery: true, scopeLabel: null, scopeMode: 'current' });
    expect(wrapper.get('[data-s2-input]').attributes('placeholder')).toBe('Поиск по фото, тексту и смыслу…');

    await wrapper.setProps({ inGallery: true, scopeLabel: 'Отпуск', scopeMode: 'current' });
    expect(wrapper.get('[data-s2-input]').attributes('placeholder')).toBe('Поиск в «Отпуск»…');
  });

  it('in default inlineResultsMode, NEVER opens a floating search results dropdown on focus or typing', async () => {
    const wrapper = mount(ExplorerInlineSearch, {
      attachTo: document.body,
      props: {
        modelValue: '',
        scopeMode: 'current',
        scopeLabel: 'Поездки',
        folders: [{ id: 'f1', name: 'Поездки' }],
        items: [{ id: 'i1', title: 'План.md', type: 'document' }],
      },
    });

    const input = wrapper.get('[data-s2-input]');
    await input.trigger('focus');
    await nextTick();
    expect(document.body.querySelector('[data-s2-popover]')).toBeNull();

    await input.setValue('План');
    await wrapper.setProps({ modelValue: 'План' });
    await nextTick();
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['План']);
    expect(wrapper.find('.s2-divider').exists()).toBe(true);
    expect(document.body.querySelector('[data-s2-popover]')).toBeNull();
  });

  it('never synthesizes fake fallback tags and hides «Теги» section when 0 candidate tags exist', async () => {
    const wrapper = mount(ExplorerInlineSearch, {
      attachTo: document.body,
      props: {
        modelValue: '',
        scopeMode: 'current',
        scopeLabel: 'Скриншоты',
        tagOptions: [],
      },
    });

    await wrapper.get('[data-testid="s2-filter-toggle"]').trigger('click');
    await flushPromises();

    const pop = document.body.querySelector('[data-testid="s2-filter-popover"]') as HTMLElement | null;
    expect(pop).not.toBeNull();
    expect(pop!.querySelector('[data-testid="s2-tags-heading"]')).toBeNull();
    expect(pop!.querySelectorAll('[data-s2-tag-chip]')).toHaveLength(0);
    expect(pop!.textContent).not.toContain('закат');
    expect(pop!.textContent).not.toContain('природа');
  });

  it('shows facet counts on type/tag chips, collapses >= 10 tags with + ещё N, and filters tags via mini-search', async () => {
    const twelveTags = Array.from({ length: 12 }, (_, idx) => ({
      name: `тег-${idx + 1}`,
      count: 12 - idx,
    }));

    const wrapper = mount(ExplorerInlineSearch, {
      attachTo: document.body,
      props: {
        modelValue: '',
        scopeMode: 'current',
        scopeLabel: 'Поездки',
        selectedTypes: [],
        selectedTags: [],
        currentScopeCount: 9,
        globalScopeCount: 42,
        typeOptions: [
          { id: 'pdf', label: 'PDF', icon: 'pdf', count: 3 },
          { id: 'doc', label: 'Документы', icon: 'doc', count: 4 },
          { id: 'file', label: 'Файлы', icon: 'file', count: 2 },
        ],
        tagOptions: twelveTags,
      },
    });

    await wrapper.get('[data-testid="s2-filter-toggle"]').trigger('click');
    await flushPromises();

    const pop = document.body.querySelector('[data-testid="s2-filter-popover"]') as HTMLElement;
    expect(pop).not.toBeNull();
    expect(pop.querySelector('[data-s2-scope-count="current"]')?.textContent?.trim()).toBe('9');
    expect(pop.querySelector('[data-s2-scope-count="global"]')?.textContent?.trim()).toBe('42');

    // Type facet counts
    const pdfChip = pop.querySelector('[data-s2-type-chip="pdf"]') as HTMLButtonElement;
    expect(pdfChip.querySelector('[data-s2-type-count]')?.textContent?.trim()).toBe('3');
    expect(pop.querySelector('[data-s2-type-chip="file"]')).not.toBeNull();

    // Top 10 tags initially + "+ ещё 2" button + mini-search input
    expect(pop.querySelectorAll('[data-s2-tag-chip]')).toHaveLength(10);
    expect(pop.querySelector('[data-s2-tag-chip="тег-1"] [data-s2-tag-count]')?.textContent?.trim()).toBe('12');
    const expandBtn = pop.querySelector('[data-testid="s2-tags-expand"]') as HTMLButtonElement;
    expect(expandBtn.textContent?.trim()).toBe('+ ещё 2');

    // Mini-search filters tags live
    const miniSearch = pop.querySelector('[data-testid="s2-tag-mini-search"]') as HTMLInputElement;
    expect(miniSearch).not.toBeNull();
    miniSearch.value = 'тег-12';
    miniSearch.dispatchEvent(new Event('input'));
    await nextTick();
    expect(Array.from(pop.querySelectorAll('[data-s2-tag-chip]')).map((el) => el.getAttribute('data-s2-tag-chip'))).toEqual(['тег-12']);

    // Clear mini-search & click "+ ещё 2" to expand all 12
    miniSearch.value = '';
    miniSearch.dispatchEvent(new Event('input'));
    await nextTick();
    (pop.querySelector('[data-testid="s2-tags-expand"]') as HTMLButtonElement).click();
    await nextTick();
    expect(pop.querySelectorAll('[data-s2-tag-chip]')).toHaveLength(12);
    expect(pop.querySelector('[data-testid="s2-tags-expand"]')).toBeNull();
  });

  it('deduplicates legacy tags + mlTags without # and emits type/tag/scope/reset updates', async () => {
    const wrapper = mount(ExplorerInlineSearch, {
      attachTo: document.body,
      props: {
        modelValue: '',
        scopeMode: 'current',
        scopeLabel: 'Поездки',
        selectedTypes: [],
        tags: ['#работа', 'отпуск'],
        mlTags: ['билеты', '#Отпуск'],
        selectedTags: [],
      },
    });

    expect(wrapper.find('[data-testid="s2-filter-count"]').exists()).toBe(false);

    await wrapper.get('[data-testid="s2-filter-toggle"]').trigger('click');
    await flushPromises();

    const pop = document.body.querySelector('[data-testid="s2-filter-popover"]') as HTMLElement;
    expect(pop.querySelector('[data-testid="s2-tags-heading"]')?.textContent?.trim()).toBe('Теги');
    expect(pop.textContent).not.toContain('#');

    const tagChips = Array.from(pop.querySelectorAll<HTMLButtonElement>('[data-s2-tag-chip]')).map((b) => b.textContent?.trim());
    expect(tagChips).toEqual(['работа', 'отпуск', 'билеты']);

    (pop.querySelector('[data-s2-type-chip="photo"]') as HTMLButtonElement).click();
    await nextTick();
    expect(wrapper.emitted('update:selectedTypes')?.[0]).toEqual([['photo']]);

    (pop.querySelector('[data-s2-tag-chip="билеты"]') as HTMLButtonElement).click();
    await nextTick();
    expect(wrapper.emitted('toggle-tag')?.[0]).toEqual(['билеты']);
    expect(wrapper.emitted('update:selectedTags')?.[0]).toEqual([['билеты']]);

    await wrapper.setProps({ selectedTypes: ['photo'], selectedTags: ['билеты'] });
    await nextTick();
    expect(wrapper.get('[data-testid="s2-filter-count"]').text()).toBe('2');

    (pop.querySelector('[data-s2-scope-option="global"]') as HTMLButtonElement).click();
    await nextTick();
    expect(wrapper.emitted('update:scopeMode')?.[0]).toEqual(['global']);

    (pop.querySelector('[data-testid="s2-filter-reset"]') as HTMLButtonElement).click();
    await nextTick();
    expect(wrapper.emitted('reset-filters')).toHaveLength(1);
    expect(wrapper.emitted('update:selectedTypes')?.slice(-1)[0]).toEqual([[]]);
    expect(wrapper.emitted('update:selectedTags')?.slice(-1)[0]).toEqual([[]]);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await nextTick();
    expect(document.body.querySelector('[data-testid="s2-filter-popover"]')).toBeNull();
  });

  it('mobile / touch mode: expands search with back button, opens Bottom Sheet filters, and dismisses LIFO on Escape and Android Back', async () => {
    restoreMatchMedia?.();
    restoreMatchMedia = mockMatchMedia((q) => q.includes('768px') || q.includes('coarse'));

    const wrapper = mount(ExplorerInlineSearch, {
      attachTo: document.body,
      props: {
        modelValue: 'Аэрофлот',
        scopeMode: 'current',
        scopeLabel: 'Поездки',
        totalMatchedCount: 5,
      },
    });

    // No desktop Ctrl+K tooltip on coarse pointers
    expect(wrapper.get('[data-s2-input]').attributes('title')).toBeUndefined();

    // Focusing input expands mobile search and shows back button
    await wrapper.get('[data-s2-input]').trigger('focus');
    await nextTick();
    expect(wrapper.emitted('update:mobileExpanded')?.slice(-1)[0]).toEqual([true]);
    expect(wrapper.find('[data-testid="s2-mobile-back"]').exists()).toBe(true);

    // Opening filters renders Liquid Glass Bottom Sheet + scrim + sticky CTA
    await wrapper.get('[data-testid="s2-filter-toggle"]').trigger('click');
    await flushPromises();

    const sheet = document.body.querySelector('[data-testid="s2-filter-popover"]') as HTMLElement | null;
    expect(sheet).not.toBeNull();
    expect(sheet!.classList.contains('is-sheet')).toBe(true);
    expect(document.body.querySelector('[data-testid="s2-sheet-backdrop"]')).not.toBeNull();
    expect(sheet!.querySelector('[data-testid="s2-sheet-apply"]')?.textContent?.trim()).toBe('Показать результаты (5)');

    // 1st Escape closes ONLY the filter sheet, keeping mobile search expanded and query intact
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await nextTick();
    expect(document.body.querySelector('[data-testid="s2-filter-popover"]')).toBeNull();
    expect(wrapper.find('[data-testid="s2-mobile-back"]').exists()).toBe(true);
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();

    // 2nd Escape exits mobile search and clears query
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await nextTick();
    expect(wrapper.emitted('update:mobileExpanded')?.slice(-1)[0]).toEqual([false]);
    expect(wrapper.emitted('update:modelValue')?.slice(-1)[0]).toEqual(['']);

    // Verify Android Back LIFO stack via useBackHandler
    await wrapper.setProps({ modelValue: 'Билеты' });
    await wrapper.get('[data-s2-input]').trigger('focus');
    await wrapper.get('[data-testid="s2-filter-toggle"]').trigger('click');
    await flushPromises();
    expect(document.body.querySelector('[data-testid="s2-filter-popover"]')).not.toBeNull();

    // 1st Back closes sheet only
    expect(runBackHandlers()).toBe(true);
    await nextTick();
    expect(document.body.querySelector('[data-testid="s2-filter-popover"]')).toBeNull();
    expect(wrapper.find('[data-testid="s2-mobile-back"]').exists()).toBe(true);

    // 2nd Back exits mobile search
    expect(runBackHandlers()).toBe(true);
    await nextTick();
    expect(wrapper.find('[data-testid="s2-mobile-back"]').exists()).toBe(false);
  });

  it('Android Back LIFO stays above parent handlers registered after mount (DashboardView / DrivePhotos)', async () => {
    restoreMatchMedia?.();
    restoreMatchMedia = mockMatchMedia((q) => q.includes('768px') || q.includes('coarse'));

    const wrapper = mount(ExplorerInlineSearch, {
      attachTo: document.body,
      props: {
        modelValue: 'Отчёт',
        scopeMode: 'current',
        scopeLabel: 'Поездки',
      },
    });

    // Simulate parent view (DashboardView / DrivePhotos) registering its back handler in parent onMounted
    let parentCalled = 0;
    const unregisterParent = registerBackHandler(() => {
      parentCalled += 1;
      return true;
    });

    try {
      await wrapper.get('[data-s2-input]').trigger('focus');
      await wrapper.get('[data-testid="s2-filter-toggle"]').trigger('click');
      await flushPromises();
      expect(document.body.querySelector('[data-testid="s2-filter-popover"]')).not.toBeNull();
      expect(wrapper.find('[data-testid="s2-mobile-back"]').exists()).toBe(true);

      // 1st Back: closes Filter Bottom Sheet ONLY (parent untouched, mobile search stays expanded)
      expect(runBackHandlers()).toBe(true);
      await nextTick();
      expect(parentCalled).toBe(0);
      expect(document.body.querySelector('[data-testid="s2-filter-popover"]')).toBeNull();
      expect(wrapper.find('[data-testid="s2-mobile-back"]').exists()).toBe(true);

      // 2nd Back: exits mobile search (parent still untouched)
      expect(runBackHandlers()).toBe(true);
      await nextTick();
      expect(parentCalled).toBe(0);
      expect(wrapper.find('[data-testid="s2-mobile-back"]').exists()).toBe(false);

      // 3rd Back: reaches parent handler
      expect(runBackHandlers()).toBe(true);
      expect(parentCalled).toBe(1);
    } finally {
      unregisterParent();
    }
  });

  it('mobile / touch mode: blurs search input BEFORE opening Filters sheet (#4) and supports swipe-down dismiss (#5)', async () => {
    restoreMatchMedia?.();
    restoreMatchMedia = mockMatchMedia((q) => q.includes('768px') || q.includes('coarse'));

    const wrapper = mount(ExplorerInlineSearch, {
      attachTo: document.body,
      props: {
        modelValue: '',
        scopeMode: 'current',
        scopeLabel: 'Поездки',
      },
    });

    // At rest on mobile with empty query, renders compact 44x44 icon trigger instead of inline input (#2)
    expect(wrapper.find('[data-testid="s2-mobile-trigger"]').exists()).toBe(true);
    expect(wrapper.find('[data-s2-input]').exists()).toBe(false);

    // Tapping trigger expands mobile search and focuses input
    await wrapper.get('[data-testid="s2-mobile-trigger"]').trigger('click');
    await nextTick();
    expect(wrapper.emitted('update:mobileExpanded')?.slice(-1)[0]).toEqual([true]);
    const inputEl = wrapper.get('[data-s2-input]').element as HTMLInputElement;
    inputEl.focus();
    expect(document.activeElement).toBe(inputEl);

    const blurSpy = vi.spyOn(inputEl, 'blur');

    // Tapping Filters blurs input BEFORE opening sheet (#4)
    await wrapper.get('[data-testid="s2-filter-toggle"]').trigger('click');
    await flushPromises();

    expect(blurSpy).toHaveBeenCalled();
    expect(document.activeElement).not.toBe(inputEl);
    const sheet = document.body.querySelector('[data-testid="s2-filter-popover"]') as HTMLElement | null;
    expect(sheet).not.toBeNull();
    expect(sheet!.classList.contains('is-sheet')).toBe(true);
    expect(sheet!.querySelector('[data-sheet-handle]')).not.toBeNull();
  });

  it('mobile Enter submit collapses active search into a compact tappable query pill so topbar controls return', async () => {
    restoreMatchMedia?.();
    restoreMatchMedia = mockMatchMedia((q) => q.includes('768px') || q.includes('coarse'));

    const wrapper = mount(ExplorerInlineSearch, {
      attachTo: document.body,
      props: {
        modelValue: '',
        scopeMode: 'current',
        scopeLabel: 'Поездки',
      },
    });

    await wrapper.get('[data-testid="s2-mobile-trigger"]').trigger('click');
    await nextTick();
    await wrapper.setProps({ modelValue: 'Билеты' });
    await nextTick();

    await wrapper.get('[data-s2-input]').trigger('keydown', { key: 'Enter' });
    await nextTick();

    expect(wrapper.emitted('submit')?.[0]).toEqual(['Билеты']);
    expect(wrapper.emitted('update:mobileExpanded')?.slice(-1)[0]).toEqual([false]);
    const pill = wrapper.get('[data-testid="s2-mobile-query-pill"]');
    expect(pill.text()).toContain('Билеты');

    // Tapping × on the pill clears the query and returns to compact icon trigger
    await pill.get('[data-s2-clear]').trigger('click');
    await wrapper.setProps({ modelValue: '' });
    await nextTick();
    expect(wrapper.find('[data-testid="s2-mobile-query-pill"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="s2-mobile-trigger"]').exists()).toBe(true);
  });

  it('ExplorerHeadroomBar shows compact mobile search trigger, hides scope/count in ActiveFiltersStrip on mobile, and toggles view mode with single button', async () => {
    restoreMatchMedia?.();
    restoreMatchMedia = mockMatchMedia((q) => q.includes('768px'));

    const wrapper = mount(ExplorerHeadroomBar, {
      attachTo: document.body,
      props: {
        viewMode: 'grid',
        searchQuery: '',
        searchScopeMode: 'current',
        searchScopeLabel: 'Поездки',
        searchSelectedTypes: [],
        searchSelectedTags: [],
        searchResultsCount: 3,
      },
    });

    // Single view-mode toggle button switches directly between grid and table (#13)
    const viewBtn = wrapper.get('[data-explorer-view-toggle]');
    expect(viewBtn.element.tagName).toBe('BUTTON');
    await viewBtn.trigger('click');
    expect(wrapper.emitted('update:viewMode')?.[0]).toEqual(['table']);

    // Hidden at rest
    expect(wrapper.find('[data-testid="active-filters-strip"]').exists()).toBe(false);

    // Tapping compact mobile search trigger expands .ws-header on mobile (#2)
    await wrapper.get('[data-testid="s2-mobile-trigger"]').trigger('click');
    await nextTick();
    expect(wrapper.get('.ws-header').classes()).toContain('is-mobile-search-expanded');

    // Typing a query alone on mobile does NOT clutter ActiveFiltersStrip with scope toggle or count (#9)
    await wrapper.setProps({ searchQuery: 'Аэрофлот' });
    await nextTick();
    expect(wrapper.find('[data-testid="afs-scope-toggle"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="afs-results-count"]').exists()).toBe(false);

    // Activate type & tag -> chips render without '#' and reset works
    await wrapper.setProps({
      searchSelectedTypes: ['photo'],
      searchSelectedTags: ['#природа'],
    });
    await nextTick();
    const strip = wrapper.get('[data-testid="active-filters-strip"]');
    expect(strip.find('[data-testid="afs-scope-toggle"]').exists()).toBe(false);
    expect(strip.find('[data-testid="afs-results-count"]').exists()).toBe(false);
    expect(strip.text()).toContain('Фото');
    expect(strip.text()).toContain('природа');
    expect(strip.text()).not.toContain('#');

    await wrapper.get('[data-testid="active-filters-reset"]').trigger('click');
    expect(wrapper.emitted('reset-search-filters')).toHaveLength(1);
    expect(wrapper.emitted('update:searchSelectedTypes')?.slice(-1)[0]).toEqual([[]]);
    expect(wrapper.emitted('update:searchSelectedTags')?.slice(-1)[0]).toEqual([[]]);
  });

  it('legacy fallback: when inlineResultsMode=false, shows results ONLY after typing starts and hides .md/.markdown', async () => {
    const wrapper = mount(ExplorerInlineSearch, {
      attachTo: document.body,
      props: {
        modelValue: '',
        inlineResultsMode: false,
        scopeMode: 'global',
        folders: [],
        items: [
          { id: 'drive-file:f-1', fileId: 'f-1', title: 'Field Note.md', type: 'document', mimeType: 'text/markdown' },
          { id: 'yandex:/note.markdown', title: 'Cloud Note.markdown', type: 'document', mimeType: 'text/markdown' },
          { id: 'drive-file:f-2', fileId: 'f-2', title: 'Notes.pdf', type: 'pdf', mimeType: 'application/pdf' },
        ],
      },
    });

    const input = wrapper.get('[data-s2-input]');
    await input.trigger('focus');
    await nextTick();
    expect(document.body.querySelector('[data-s2-popover]')).toBeNull();

    await wrapper.setProps({ modelValue: 'note' });
    await input.trigger('focus');
    await nextTick();
    await flushPromises();

    const driveTitle = document.body.querySelector('[data-s2-item="drive-file:f-1"] .s2-res-title');
    const yandexTitle = document.body.querySelector('[data-s2-item="yandex:/note.markdown"] .s2-res-title');
    const pdfTitle = document.body.querySelector('[data-s2-item="drive-file:f-2"] .s2-res-title');
    expect(driveTitle?.textContent).toBe('Field Note');
    expect(driveTitle?.getAttribute('title')).toBe('Field Note.md');
    expect(yandexTitle?.textContent).toBe('Cloud Note');
    expect(pdfTitle?.textContent).toBe('Notes.pdf');
  });
});

describe('ExplorerInlineSearch custom facet groups', () => {
  const groups = [
    { key: 'spaces', label: 'Spaces', options: [{ key: '__none__', label: 'Без Space', count: 2, active: true }, { key: 'z', label: 'Зима', count: 1, active: false }] },
    { key: 'roles', label: 'Права', options: [] },
  ];

  beforeEach(() => {
    useI18n().setLocale('ru');
  });

  it('replaces scope/type/tag sections, counts active options and routes toggles and reset', async () => {
    const wrapper = mount(ExplorerInlineSearch, {
      attachTo: document.body,
      props: { modelValue: '', scopeLabel: 'Поездки', typeOptions: [{ id: 'doc', label: 'Документы', icon: 'doc' }], customFacetGroups: groups },
    });
    expect(wrapper.findAll('[data-testid="s2-filter-toggle"]')).toHaveLength(1);
    expect(wrapper.get('[data-testid="s2-filter-count"]').text()).toBe('1');
    await wrapper.get('[data-testid="s2-filter-toggle"]').trigger('click');
    await nextTick();
    const body = document.body;
    expect(body.querySelector('[data-s2-facet-group="spaces"]')).not.toBeNull();
    expect(body.querySelector('[data-s2-facet-group="roles"]')).toBeNull();
    expect(body.querySelector('[data-s2-type-chip]')).toBeNull();
    expect(body.querySelector('[data-s2-scope-option]')).toBeNull();
    expect(body.querySelector('[data-s2-facet-option="spaces:z"] [data-s2-facet-count]')?.textContent).toBe('1');
    (body.querySelector('[data-s2-facet-option="spaces:z"]') as HTMLElement).click();
    expect(wrapper.emitted('toggle-custom-facet')?.[0]).toEqual(['spaces', 'z']);
    (body.querySelector('[data-testid="s2-filter-reset"]') as HTMLElement).click();
    expect(wrapper.emitted('reset-filters')).toHaveLength(1);
    expect(wrapper.emitted('update:selectedTypes')).toBeUndefined();
  });

  it('keeps the Drive filters when no custom facets are given', async () => {
    const wrapper = mount(ExplorerInlineSearch, { attachTo: document.body, props: { modelValue: '', scopeLabel: 'Поездки' } });
    await wrapper.get('[data-testid="s2-filter-toggle"]').trigger('click');
    await nextTick();
    expect(document.body.querySelector('[data-s2-type-chip]')).not.toBeNull();
    expect(document.body.querySelector('[data-s2-facet-group]')).toBeNull();
  });

  it('ExplorerHeadroomBar forwards facet groups and toggles through the single filter button', async () => {
    const wrapper = mount(ExplorerHeadroomBar, { attachTo: document.body, props: { searchQuery: '', searchCustomFacetGroups: groups } });
    await wrapper.get('[data-testid="s2-filter-toggle"]').trigger('click');
    await nextTick();
    (document.body.querySelector('[data-s2-facet-option="spaces:z"]') as HTMLElement).click();
    expect(wrapper.emitted('toggle-search-facet')?.[0]).toEqual(['spaces', 'z']);
    expect(wrapper.findAll('[data-testid="s2-filter-toggle"]')).toHaveLength(1);
  });
});
