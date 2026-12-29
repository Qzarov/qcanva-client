import { shallowReactive } from 'vue';

/** A folder of a Yandex Disk attached to a Space; `title` is what its address shows. */
type KnownSource = { id: string; title: string };

/** Yandex folders of the Spaces whose details have been read: an address names one, a section keeps its id. */
const known = shallowReactive(new Map<string, readonly KnownSource[]>());

export function learnSpaceSources(space: { id: string; sources?: ReadonlyArray<{ id: string; kind?: string; title?: string | null }> } | null | undefined): void {
  if (!space?.sources) return;
  const next = space.sources.filter((source) => source.kind === 'yandex').map((source) => ({ id: source.id, title: source.title ?? '' }));
  const before = known.get(space.id);
  if (before?.length === next.length && before.every((source, i) => source.id === next[i]!.id && source.title === next[i]!.title)) return;
  known.set(space.id, next);
}

/** `undefined`: the Space has not been read yet. */
export const spaceSourcesOf = (spaceId: string): readonly KnownSource[] | undefined => known.get(spaceId);

/** Tests only. */
export function resetSpaceSources(): void {
  known.clear();
}
