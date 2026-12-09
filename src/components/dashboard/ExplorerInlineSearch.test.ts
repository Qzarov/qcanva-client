// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { nextTick } from 'vue';
import { useI18n } from '../../composables/useI18n';
import ExplorerHeadroomBar from './ExplorerHeadroomBar.vue';
import ExplorerInlineSearch from './ExplorerInlineSearch.vue';

enableAutoUnmount(afterEach);

describe('ExplorerInlineSearch (#7, #8.1–8.4)', () => {
  beforeEach(() => {
    useI18n().setLocale('ru');
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('#8.1 & #8.2: in default inlineResultsMode, NEVER opens a floating search results dropdown on focus or typing', async () => {
    const wrapper = mount(ExplorerInlineSearch, {
      attachTo: document.body,
      props: {
        modelValue: '',
        scopeMode: 'current',
        scopeLabel: 'Q Disk',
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
    // Still NO floating results overlay over the page — main page renders inline tiles/table!
    expect(document.body.querySelector('[data-s2-popover]')).toBeNull();
  });

  it('#8.1 legacy fallback: when inlineResultsMode=false, shows results ONLY after typing starts (never on empty focus)', async () => {
    const wrapper = mount(ExplorerInlineSearch, {
      attachTo: document.body,
      props: {
        modelValue: '',
        inlineResultsMode: false,
        scopeMode: 'current',
        scopeLabel: 'Поездки',
        folders: [{ id: 'f1', name: 'Поездки' }],
        items: [
          { id: 'i1', title: 'Билеты.pdf', type: 'pdf', mimeType: 'application/pdf', tags: ['#путешествие'] },
        ],
      },
    });

    const input = wrapper.get('[data-s2-input]');
    await input.trigger('focus');
    await nextTick();
    // Empty query must NOT pop up results even in legacy mode
    expect(document.body.querySelector('[data-s2-popover]')).toBeNull();

    await input.setValue('Билеты');
    await wrapper.setProps({ modelValue: 'Билеты' });
    await nextTick();
    const pop = document.body.querySelector('[data-s2-popover]');
    expect(pop).not.toBeNull();
    expect(pop?.querySelector('[data-s2-item="i1"]')?.textContent).toContain('Билеты.pdf');
    expect(pop?.querySelector('[data-s2-item="i1"]')?.textContent).not.toContain('#');
  });

  it('#8.4: formats Q Disk scope cleanly as "Q disk" and strips verbose "Область: «...»" prefix', async () => {
    const wrapper = mount(ExplorerInlineSearch, {
      attachTo: document.body,
      props: {
        modelValue: '',
        scopeMode: 'current',
        scopeLabel: 'Область: «Q Disk»',
      },
    });

    const pillText = wrapper.get('[data-s2-scope-pill]').text().trim();
    expect(pillText).toBe('Q disk');
    expect(pillText).not.toContain('Область');

    await wrapper.get('[data-testid="s2-filter-toggle"]').trigger('click');
    await nextTick();
    const scopeBtn = document.body.querySelector('[data-s2-scope-option="current"]');
    expect(scopeBtn?.textContent?.trim()).toBe('Q disk');
    expect(scopeBtn?.textContent).not.toContain('Область');
  });

  it('#8.3 & #7: unified Filters button inside search bar opens popover with Type filters, unified «Теги» WITHOUT #, and Scope toggle', async () => {
    const wrapper = mount(ExplorerInlineSearch, {
      attachTo: document.body,
      props: {
        modelValue: '',
        scopeMode: 'current',
        scopeLabel: 'Q Disk',
        selectedTypes: [],
        tags: ['#работа', 'отпуск'],
        mlTags: ['закат', '#Отпуск'],
        selectedTags: [],
      },
    });

    // No badge initially
    expect(wrapper.find('[data-testid="s2-filter-count"]').exists()).toBe(false);

    // Open unified Filters popover
    await wrapper.get('[data-testid="s2-filter-toggle"]').trigger('click');
    await flushPromises();

    const pop = document.body.querySelector('[data-testid="s2-filter-popover"]') as HTMLElement | null;
    expect(pop).not.toBeNull();

    // Must contain unified «Теги» heading, never «Смысловые ML-метки»
    expect(pop!.querySelector('[data-testid="s2-tags-heading"]')?.textContent?.trim()).toBe('Теги');
    expect(pop!.textContent).not.toContain('ML-метки');
    expect(pop!.textContent).not.toContain('#');

    // Deduplicated unified tags without '#'
    const tagChips = Array.from(pop!.querySelectorAll<HTMLButtonElement>('[data-s2-tag-chip]')).map((b) => b.textContent?.trim());
    expect(tagChips).toEqual(['работа', 'отпуск', 'закат']);

    // Type filters present
    expect(pop!.querySelector('[data-s2-type-chip="photo"]')).not.toBeNull();
    expect(pop!.querySelector('[data-s2-type-chip="video"]')).not.toBeNull();
    expect(pop!.querySelector('[data-s2-type-chip="doc"]')).not.toBeNull();
    expect(pop!.querySelector('[data-s2-type-chip="canvas"]')).not.toBeNull();
    expect(pop!.querySelector('[data-s2-type-chip="board"]')).not.toBeNull();
    expect(pop!.querySelector('[data-s2-type-chip="folder"]')).not.toBeNull();

    // Select a type & a tag -> emits updates & updates badge count
    (pop!.querySelector('[data-s2-type-chip="photo"]') as HTMLButtonElement).click();
    await nextTick();
    expect(wrapper.emitted('update:selectedTypes')?.[0]).toEqual([['photo']]);

    (pop!.querySelector('[data-s2-tag-chip="закат"]') as HTMLButtonElement).click();
    await nextTick();
    expect(wrapper.emitted('toggle-tag')?.[0]).toEqual(['закат']);
    expect(wrapper.emitted('update:selectedTags')?.[0]).toEqual([['закат']]);

    await wrapper.setProps({ selectedTypes: ['photo'], selectedTags: ['закат'] });
    await nextTick();
    expect(wrapper.get('[data-testid="s2-filter-count"]').text()).toBe('2');

    // Toggle scope to global
    (pop!.querySelector('[data-s2-scope-option="global"]') as HTMLButtonElement).click();
    await nextTick();
    expect(wrapper.emitted('update:scopeMode')?.[0]).toEqual(['global']);

    // Reset filters
    (pop!.querySelector('[data-testid="s2-filter-reset"]') as HTMLButtonElement).click();
    await nextTick();
    expect(wrapper.emitted('reset-filters')).toHaveLength(1);
    expect(wrapper.emitted('update:selectedTypes')?.slice(-1)[0]).toEqual([[]]);
    expect(wrapper.emitted('update:selectedTags')?.slice(-1)[0]).toEqual([[]]);

    // Escape closes filters popover
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await nextTick();
    expect(document.body.querySelector('[data-testid="s2-filter-popover"]')).toBeNull();
  });

  it('#8.5: ExplorerHeadroomBar renders ActiveFiltersStrip beneath header when filters are active', async () => {
    const wrapper = mount(ExplorerHeadroomBar, {
      attachTo: document.body,
      props: {
        searchQuery: '',
        searchScopeMode: 'current',
        searchScopeLabel: 'Q Disk',
        searchSelectedTypes: [],
        searchSelectedTags: [],
      },
    });

    // Hidden when no filters active
    expect(wrapper.find('[data-testid="active-filters-strip"]').exists()).toBe(false);

    // Activate type & tag -> strip appears directly inside headroom bar beneath header
    await wrapper.setProps({
      searchSelectedTypes: ['photo'],
      searchSelectedTags: ['#природа'],
    });
    await nextTick();

    const strip = wrapper.get('[data-testid="active-filters-strip"]');
    expect(strip.text()).toContain('Q disk');
    expect(strip.text()).toContain('Фото');
    expect(strip.text()).toContain('природа');
    expect(strip.text()).not.toContain('#');

    await wrapper.get('[data-testid="active-filters-reset"]').trigger('click');
    expect(wrapper.emitted('reset-search-filters')).toHaveLength(1);
    expect(wrapper.emitted('update:searchSelectedTypes')?.slice(-1)[0]).toEqual([[]]);
    expect(wrapper.emitted('update:searchSelectedTags')?.slice(-1)[0]).toEqual([[]]);
  });

  it('hides .md/.markdown extension on drive and yandex markdown file search results in legacy dropdown', async () => {
    const wrapper = mount(ExplorerInlineSearch, {
      attachTo: document.body,
      props: {
        modelValue: 'note',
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
    await wrapper.get('[data-s2-input]').trigger('focus');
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
