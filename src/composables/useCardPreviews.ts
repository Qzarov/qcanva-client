import { onScopeDispose, reactive } from 'vue';
import { driveApi, resolveDownloadUrl } from '../api/drive';

/** What a feed card needs to have its picture found. */
export interface CardPreviewSource {
  /** Identity of the card's object (`file:<id>`). */
  key: string;
  /** Q Space Drive file id; `null` = the picture can only come from `previewUrl`. */
  fileId: string | null;
  /** The hub's own preview route, when it gave one. */
  previewUrl?: string | null;
  mime?: string | null;
}

const LINKS_BATCH = 200;
const PENDING_RETRY_MS = 5000;
const MAX_PENDING_RETRIES = 6;

/** Drive routes need the session header, which `<img>` never sends; only signed and share-token URLs load. */
const isLoadableByImg = (url: string) => !/^(https?:\/\/[^/]+)?\/api\/drive\/files\//.test(url);

/**
 * Card pictures for feeds that list objects of many folders at once. Drive files get signed links
 * from `POST /drive/thumbs/links` (asked in batches, asked again while a picture is being made);
 * everything else uses the hub's `previewUrl`. A picture that fails is asked for once more, then
 * the card keeps its icon.
 */
export function useCardPreviews() {
  const urls = reactive<Record<string, string>>({});
  const broken = reactive(new Set<string>());
  const asked = new Set<string>();
  const refreshed = new Set<string>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let disposed = false;

  async function askLinks(sources: readonly CardPreviewSource[], attempt = 0): Promise<void> {
    for (let i = 0; i < sources.length; i += LINKS_BATCH) {
      const batch = sources.slice(i, i + LINKS_BATCH);
      let links: Awaited<ReturnType<typeof driveApi.getThumbLinks>>['links'] = {};
      try {
        links = (await driveApi.getThumbLinks(batch.map((s) => s.fileId as string)))?.links ?? {};
      } catch {
        // The icon stays; a reload of the feed asks again.
        for (const source of batch) asked.delete(source.key);
        continue;
      }
      if (disposed) return;
      const pending: CardPreviewSource[] = [];
      for (const source of batch) {
        const link = links[source.fileId as string];
        if (link?.status === 'ready') urls[source.key] = resolveDownloadUrl(link.url);
        else if (link?.status === 'pending') pending.push(source);
      }
      if (pending.length && attempt < MAX_PENDING_RETRIES) {
        const timer = setTimeout(() => {
          timers.delete(timer);
          void askLinks(pending, attempt + 1);
        }, PENDING_RETRY_MS);
        timers.add(timer);
      }
    }
  }

  /** Find pictures for the cards not asked about yet. Safe to call on every list change. */
  function load(sources: readonly CardPreviewSource[]): Promise<void> {
    const wanted: CardPreviewSource[] = [];
    for (const source of sources) {
      if (asked.has(source.key)) continue;
      if (source.previewUrl && isLoadableByImg(source.previewUrl)) {
        asked.add(source.key);
        urls[source.key] = resolveDownloadUrl(source.previewUrl);
      } else if (source.fileId) {
        asked.add(source.key);
        wanted.push(source);
      }
    }
    return askLinks(wanted);
  }

  const previewOf = (key: string): string | null => (broken.has(key) ? null : urls[key] ?? null);

  /** `<img @error>`: a signed link may have expired, so it is renewed once. */
  function onError(source: CardPreviewSource): void {
    delete urls[source.key];
    if (source.fileId && !refreshed.has(source.key)) {
      refreshed.add(source.key);
      void askLinks([source], MAX_PENDING_RETRIES);
      return;
    }
    broken.add(source.key);
  }

  onScopeDispose(() => {
    disposed = true;
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
  });

  return { load, previewOf, onError };
}
