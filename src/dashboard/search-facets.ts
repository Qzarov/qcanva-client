import { isMarkdownFile, isPictureFile, isVideoFile } from './thumb-kinds';

export type SearchFacetTypeId =
  | 'folder'
  | 'doc'
  | 'pdf'
  | 'canvas'
  | 'board'
  | 'photo'
  | 'video'
  | 'html'
  | 'file';

export const SEARCH_FACET_TYPE_ORDER: readonly SearchFacetTypeId[] = [
  'folder',
  'doc',
  'pdf',
  'canvas',
  'board',
  'photo',
  'video',
  'html',
  'file',
];

const VALID_FACET_TYPES = new Set<string>(SEARCH_FACET_TYPE_ORDER);

const DOC_EXTENSIONS = new Set(['md', 'markdown', 'txt', 'doc', 'docx', 'rtf', 'odt']);
const DOC_MIMES = new Set([
  'text/plain',
  'text/markdown',
  'text/x-markdown',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/rtf',
  'text/rtf',
  'application/vnd.oasis.opendocument.text',
]);

export interface SearchFacetCandidate {
  id: string;
  kind: SearchFacetTypeId;
  title: string;
  folderId?: string | null;
  folderPath?: string | null;
  tags?: readonly string[];
}

export interface SearchFacetTypeOption {
  id: SearchFacetTypeId;
  count: number;
  selected: boolean;
}

export interface SearchFacetTagOption {
  name: string;
  count: number;
  selected: boolean;
}

export interface ComputeSearchFacetsInput {
  candidates: readonly SearchFacetCandidate[];
  query: string;
  selectedTypes: readonly string[];
  selectedTags: readonly string[];
}

export interface ComputeSearchFacetsResult {
  matchedCandidates: SearchFacetCandidate[];
  typeOptions: SearchFacetTypeOption[];
  tagOptions: SearchFacetTagOption[];
}

function getFileExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

export function cleanTagLabel(raw: string): string {
  return (raw || '').trim().replace(/^#+/, '').trim();
}

export function normalizeTagKey(raw: string): string {
  return cleanTagLabel(raw).toLocaleLowerCase();
}

export function classifySearchItemType(input: {
  rawType: string;
  name?: string | null;
  mime?: string | null;
}): SearchFacetTypeId {
  const rawType = (input.rawType || '').trim().toLowerCase();
  const name = (input.name || '').trim();
  const mime = (input.mime || '').trim().toLowerCase();
  const ext = getFileExtension(name);

  if (rawType === 'folder') return 'folder';
  if (rawType === 'canvas') return 'canvas';
  if (
    rawType === 'interactive-template'
    || rawType === 'board'
    || rawType === 'sheet'
    || rawType === 'wishlist'
  ) {
    return 'board';
  }
  if (
    rawType === 'html-document'
    || rawType === 'html'
    || mime === 'text/html'
    || ext === 'html'
    || ext === 'htm'
  ) {
    return 'html';
  }
  if (rawType === 'pdf' || mime === 'application/pdf' || ext === 'pdf') {
    return 'pdf';
  }
  if (rawType === 'video' || isVideoFile({ name, mime, kind: rawType })) {
    return 'video';
  }
  if (
    rawType === 'photo'
    || rawType === 'image'
    || mime.startsWith('image/')
    || isPictureFile({ name, mime, kind: rawType })
  ) {
    return 'photo';
  }
  if (
    rawType === 'text-document'
    || rawType === 'document'
    || rawType === 'doc'
    || isMarkdownFile({ name, mime })
    || DOC_EXTENSIONS.has(ext)
    || DOC_MIMES.has(mime)
  ) {
    return 'doc';
  }
  return 'file';
}

export function matchesSearchQuery(
  candidate: Pick<SearchFacetCandidate, 'title' | 'folderPath' | 'tags'>,
  query: string,
): boolean {
  const words = (query || '')
    .trim()
    .toLocaleLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return true;

  const tagText = (candidate.tags ?? [])
    .map((tag) => normalizeTagKey(tag))
    .filter(Boolean)
    .join(' ');
  const haystack = `${candidate.title || ''} ${candidate.folderPath || ''} ${tagText}`.toLocaleLowerCase();

  return words.every((word) => {
    if (haystack.includes(word)) return true;
    if (word.startsWith('#')) {
      const normalized = normalizeTagKey(word);
      return Boolean(normalized) && haystack.includes(normalized);
    }
    return false;
  });
}

function candidateHasAllTags(candidate: SearchFacetCandidate, requiredKeys: readonly string[]): boolean {
  if (requiredKeys.length === 0) return true;
  if (!candidate.tags || candidate.tags.length === 0) return false;
  const candidateKeys = new Set<string>();
  for (const raw of candidate.tags) {
    const key = normalizeTagKey(raw);
    if (key) candidateKeys.add(key);
  }
  return requiredKeys.every((key) => candidateKeys.has(key));
}

export function computeSearchFacets(input: ComputeSearchFacetsInput): ComputeSearchFacetsResult {
  const selectedTypeSet = new Set<SearchFacetTypeId>();
  for (const rawType of input.selectedTypes) {
    const normalized = rawType.trim().toLowerCase();
    if (VALID_FACET_TYPES.has(normalized)) {
      selectedTypeSet.add(normalized as SearchFacetTypeId);
    }
  }

  const selectedTagLabels = new Map<string, string>();
  for (const rawTag of input.selectedTags) {
    const key = normalizeTagKey(rawTag);
    if (!key || selectedTagLabels.has(key)) continue;
    selectedTagLabels.set(key, cleanTagLabel(rawTag));
  }
  const selectedTagKeys = Array.from(selectedTagLabels.keys());

  const queryMatched = input.candidates.filter((candidate) =>
    matchesSearchQuery(candidate, input.query),
  );

  const typeCountPool = queryMatched.filter((candidate) =>
    candidateHasAllTags(candidate, selectedTagKeys),
  );

  const typeCounts = new Map<SearchFacetTypeId, number>();
  for (const candidate of typeCountPool) {
    typeCounts.set(candidate.kind, (typeCounts.get(candidate.kind) ?? 0) + 1);
  }

  const typeOptions: SearchFacetTypeOption[] = [];
  for (const id of SEARCH_FACET_TYPE_ORDER) {
    const count = typeCounts.get(id) ?? 0;
    const selected = selectedTypeSet.has(id);
    if (count > 0 || selected) {
      typeOptions.push({ id, count, selected });
    }
  }

  const matchedCandidates = selectedTypeSet.size === 0
    ? typeCountPool
    : typeCountPool.filter((candidate) => selectedTypeSet.has(candidate.kind));

  const tagCounts = new Map<string, number>();
  const tagLabels = new Map<string, string>();

  for (const candidate of matchedCandidates) {
    if (!candidate.tags || candidate.tags.length === 0) continue;
    const seenOnCandidate = new Set<string>();
    for (const rawTag of candidate.tags) {
      const key = normalizeTagKey(rawTag);
      if (!key || seenOnCandidate.has(key)) continue;
      seenOnCandidate.add(key);
      tagCounts.set(key, (tagCounts.get(key) ?? 0) + 1);
      if (!tagLabels.has(key)) {
        tagLabels.set(key, cleanTagLabel(rawTag));
      }
    }
  }

  for (const [key, label] of selectedTagLabels.entries()) {
    if (!tagCounts.has(key)) {
      tagCounts.set(key, 0);
    }
    if (!tagLabels.has(key)) {
      tagLabels.set(key, label);
    }
  }

  const tagOptions: SearchFacetTagOption[] = [];
  for (const [key, count] of tagCounts.entries()) {
    const selected = selectedTagLabels.has(key);
    if (count > 0 || selected) {
      tagOptions.push({
        name: tagLabels.get(key) ?? key,
        count,
        selected,
      });
    }
  }

  tagOptions.sort(
    (a, b) =>
      Number(b.selected) - Number(a.selected)
      || b.count - a.count
      || a.name.localeCompare(b.name, 'ru'),
  );

  return {
    matchedCandidates,
    typeOptions,
    tagOptions,
  };
}
