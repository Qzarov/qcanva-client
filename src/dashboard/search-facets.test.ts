import { describe, expect, it } from 'vitest';
import {
  SEARCH_FACET_TYPE_ORDER,
  classifySearchItemType,
  cleanTagLabel,
  computeSearchFacets,
  matchesSearchQuery,
  normalizeTagKey,
  type SearchFacetCandidate,
} from './search-facets';
import { matchesSelectedTags } from './resource-filters';

describe('search-facets', () => {
  describe('tag normalization', () => {
    it('strips leading # and trims whitespace in cleanTagLabel', () => {
      expect(cleanTagLabel('#Работа')).toBe('Работа');
      expect(cleanTagLabel('  ##срочно  ')).toBe('срочно');
      expect(cleanTagLabel('отпуск')).toBe('отпуск');
    });

    it('lowercases and strips # in normalizeTagKey', () => {
      expect(normalizeTagKey('#Работа')).toBe('работа');
      expect(normalizeTagKey('  РАБОТА ')).toBe('работа');
      expect(normalizeTagKey('###TagName')).toBe('tagname');
      expect(normalizeTagKey('   #   ')).toBe('');
    });
  });

  describe('classifySearchItemType', () => {
    it('classifies folders, canvases, boards, and html documents', () => {
      expect(classifySearchItemType({ rawType: 'folder', name: 'Поездки' })).toBe('folder');
      expect(classifySearchItemType({ rawType: 'canvas', name: 'Архитектура' })).toBe('canvas');
      expect(classifySearchItemType({ rawType: 'interactive-template', name: 'Доска задач' })).toBe('board');
      expect(classifySearchItemType({ rawType: 'board', name: 'Канбан' })).toBe('board');
      expect(classifySearchItemType({ rawType: 'sheet', name: 'Бюджет' })).toBe('board');
      expect(classifySearchItemType({ rawType: 'wishlist', name: 'Подарки' })).toBe('board');
      expect(classifySearchItemType({ rawType: 'html-document', name: 'Лендинг' })).toBe('html');
      expect(classifySearchItemType({ rawType: 'file', name: 'index.html', mime: 'text/html' })).toBe('html');
      expect(classifySearchItemType({ rawType: 'file', name: 'page.htm' })).toBe('html');
    });

    it('classifies PDF, photo, video, and document files accurately', () => {
      expect(classifySearchItemType({ rawType: 'file', name: 'Билеты.pdf' })).toBe('pdf');
      expect(classifySearchItemType({ rawType: 'file', name: 'scan', mime: 'application/pdf' })).toBe('pdf');
      expect(classifySearchItemType({ rawType: 'file', name: 'IMG_001.HEIC', mime: 'application/octet-stream' })).toBe('photo');
      expect(classifySearchItemType({ rawType: 'photo', name: 'photo.jpg' })).toBe('photo');
      expect(classifySearchItemType({ rawType: 'file', name: 'diagram.svg', mime: 'image/svg+xml' })).toBe('photo');
      expect(classifySearchItemType({ rawType: 'file', name: 'clip.mp4' })).toBe('video');
      expect(classifySearchItemType({ rawType: 'video', name: 'raw', mime: 'video/quicktime' })).toBe('video');
      expect(classifySearchItemType({ rawType: 'text-document', name: 'Заметка' })).toBe('doc');
      expect(classifySearchItemType({ rawType: 'document', name: 'Спецификация' })).toBe('doc');
      expect(classifySearchItemType({ rawType: 'doc', name: 'Черновик' })).toBe('doc');
      expect(classifySearchItemType({ rawType: 'file', name: 'README.md' })).toBe('doc');
      expect(classifySearchItemType({ rawType: 'file', name: 'notes.txt' })).toBe('doc');
      expect(classifySearchItemType({ rawType: 'file', name: 'contract.docx' })).toBe('doc');
      expect(classifySearchItemType({ rawType: 'file', name: 'letter.rtf' })).toBe('doc');
      expect(classifySearchItemType({ rawType: 'file', name: 'essay.odt' })).toBe('doc');
    });

    it('falls back to file for unknown extensions and archives', () => {
      expect(classifySearchItemType({ rawType: 'file', name: 'archive.zip', mime: 'application/zip' })).toBe('file');
      expect(classifySearchItemType({ rawType: 'unknown', name: 'blob.bin' })).toBe('file');
    });
  });

  describe('matchesSearchQuery', () => {
    it('requires every whitespace-separated word to match across title, folderPath, or tags', () => {
      const candidate: SearchFacetCandidate = {
        id: '1',
        kind: 'pdf',
        title: 'Билеты Аэрофлот.pdf',
        folderPath: 'Поездки / Алтай',
        tags: ['#Отпуск', 'срочно'],
      };

      expect(matchesSearchQuery(candidate, '')).toBe(true);
      expect(matchesSearchQuery(candidate, '   ')).toBe(true);
      expect(matchesSearchQuery(candidate, 'аэрофлот алтай')).toBe(true);
      expect(matchesSearchQuery(candidate, 'билеты отпуск')).toBe(true);
      expect(matchesSearchQuery(candidate, 'билеты #отпуск')).toBe(true);
      expect(matchesSearchQuery(candidate, 'билеты договор')).toBe(false);
    });
  });

  describe('computeSearchFacets', () => {
    const candidates: SearchFacetCandidate[] = [
      { id: 'f1', kind: 'folder', title: 'Алтай', folderPath: 'Поездки' },
      { id: 'p1', kind: 'pdf', title: 'Билеты.pdf', folderPath: 'Поездки / Документы', tags: ['#Работа', 'срочно'] },
      { id: 'd1', kind: 'doc', title: 'Маршрут.md', folderPath: 'Поездки', tags: ['работа', 'маршрут'] },
      { id: 'img1', kind: 'photo', title: 'Горы.jpg', folderPath: 'Поездки / Алтай', tags: ['природа'] },
      { id: 'vid1', kind: 'video', title: 'Перевал.mp4', folderPath: 'Поездки / Алтай' },
    ];

    it('returns only types and tags with count > 0 in SEARCH_FACET_TYPE_ORDER and zero fake tags when pool has no tags', () => {
      const screenshots: SearchFacetCandidate[] = [
        { id: 's1', kind: 'photo', title: 'shot-1.png' },
        { id: 's2', kind: 'photo', title: 'shot-2.png' },
      ];

      const res = computeSearchFacets({
        candidates: screenshots,
        query: '',
        selectedTypes: [],
        selectedTags: [],
      });

      expect(res.matchedCandidates).toHaveLength(2);
      expect(res.typeOptions).toEqual([{ id: 'photo', count: 2, selected: false }]);
      expect(res.tagOptions).toEqual([]);
      expect(SEARCH_FACET_TYPE_ORDER).toEqual([
        'folder',
        'doc',
        'pdf',
        'canvas',
        'board',
        'photo',
        'video',
        'html',
        'file',
      ]);
    });

    it('combines selectedTypes via OR and selectedTags via AND while merging #Работа and работа', () => {
      const orTypes = computeSearchFacets({
        candidates,
        query: '',
        selectedTypes: ['pdf', 'doc'],
        selectedTags: [],
      });

      expect(orTypes.matchedCandidates.map((c) => c.id)).toEqual(['p1', 'd1']);
      // #Работа and работа merge into one facet with count 2
      const workTag = orTypes.tagOptions.find((t) => normalizeTagKey(t.name) === 'работа');
      expect(workTag).toBeDefined();
      expect(workTag?.count).toBe(2);
      expect(workTag?.name.startsWith('#')).toBe(false);
      // Unrelated photo tag 'природа' is excluded because selectedTypes only keeps pdf + doc
      expect(orTypes.tagOptions.some((t) => normalizeTagKey(t.name) === 'природа')).toBe(false);

      // Narrow with AND across two tags
      const andTags = computeSearchFacets({
        candidates,
        query: '',
        selectedTypes: [],
        selectedTags: ['работа', 'срочно'],
      });

      expect(andTags.matchedCandidates.map((c) => c.id)).toEqual(['p1']);
      // Only pdf has both работа + срочно
      expect(andTags.typeOptions).toEqual([{ id: 'pdf', count: 1, selected: false }]);
      // Co-occurring tags exclude 'маршрут' and 'природа' (count 0, unselected)
      expect(andTags.tagOptions.map((t) => normalizeTagKey(t.name))).toEqual(['работа', 'срочно']);
      expect(andTags.tagOptions.every((t) => t.selected && t.count === 1)).toBe(true);
    });

    it('keeps already-selected type or tag with count: 0 and selected: true when query narrows them out', () => {
      const res = computeSearchFacets({
        candidates,
        query: 'Горы',
        selectedTypes: ['pdf'],
        selectedTags: ['договор'],
      });

      expect(res.matchedCandidates).toEqual([]);
      expect(res.typeOptions).toContainEqual({ id: 'pdf', count: 0, selected: true });
      expect(res.tagOptions).toContainEqual({ name: 'договор', count: 0, selected: true });
    });

    it('sorts tagOptions by selected desc, count desc, ru locale asc', () => {
      const pool: SearchFacetCandidate[] = [
        { id: '1', kind: 'doc', title: 'A', tags: ['бета', 'альфа', 'гамма'] },
        { id: '2', kind: 'doc', title: 'B', tags: ['альфа', 'бета'] },
        { id: '3', kind: 'doc', title: 'C', tags: ['гамма', 'дельта'] },
      ];

      const res = computeSearchFacets({
        candidates: pool,
        query: '',
        selectedTypes: [],
        selectedTags: ['дельта'],
      });

      // Only item 3 matches tag 'дельта', so 'дельта' (selected, 1) comes before 'гамма' (unselected, 1)
      expect(res.tagOptions).toEqual([
        { name: 'дельта', count: 1, selected: true },
        { name: 'гамма', count: 1, selected: false },
      ]);
    });
  });

  describe('resource-filters matchesSelectedTags', () => {
    it('defaults to AND mode with case-insensitive # normalization', () => {
      const tags = [{ name: '#Работа' }, { name: 'Срочно' }];
      expect(matchesSelectedTags(tags, ['работа'])).toBe(true);
      expect(matchesSelectedTags(tags, ['работа', '#срочно'])).toBe(true);
      expect(matchesSelectedTags(tags, ['работа', 'отпуск'])).toBe(false);
      expect(matchesSelectedTags(tags, ['работа', 'отпуск'], 'or')).toBe(true);
      expect(matchesSelectedTags([], [])).toBe(true);
    });
  });
});
