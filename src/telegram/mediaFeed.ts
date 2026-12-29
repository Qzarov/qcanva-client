import type { FeedItem } from '../api/photos'
import type { TelegramAttachment } from './history'

export const mediaId = (item: TelegramAttachment) => 'telegram:' + item.key + ':' + item.fileId
export const chatId = (id: number) => 'telegram:' + id

/** Only the local view model sees Telegram IDs. Never send these rows to a hub API. */
export function mediaFeed(items: TelegramAttachment[], query: string, title: (chat: number) => string,
  caption: (item: TelegramAttachment) => string): FeedItem[] {
  const term = query.trim().toLowerCase()
  const feed: FeedItem[] = []
  for (const item of items) {
    if (item.kind !== 'photo' && item.kind !== 'video') continue
    const name = title(item.chatId)
    if (term && ![name, item.name, caption(item)].some(value => value.toLowerCase().includes(term))) continue
    const folderId = chatId(item.chatId)
    const timestamp = new Date(item.date * 1000).toISOString()
    feed.push({
      fileId: mediaId(item), hash: mediaId(item), name: item.name, bytes: item.size, mime: item.mime,
      kind: item.kind, takenAt: timestamp, localTakenAt: timestamp, uploadedAt: timestamp, modifiedAt: timestamp,
      ownerId: folderId, ownerName: name, folderId, albumIds: item.albumId ? [folderId + ':' + item.albumId] : [],
      width: null, height: null, durationSec: null, favorite: false, share: null,
      processed: false, previewSrc: null, thumbhash: null,
    })
  }
  return feed
}
