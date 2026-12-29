import { expect, it } from 'vitest'
import { mediaFeed } from './mediaFeed'

it('uses chat-scoped album and file identities, filters only loaded media and never infers a remote preview', () => {
  const base = {
    fileId: 8, messageId: 9, albumId: '77', name: 'sun.jpg', mime: 'image/jpeg',
    size: 123, date: 420, canDownload: true, kind: 'photo' as const,
  }
  const items = [{ ...base, key: '1:9', chatId: 1 }, { ...base, key: '2:9', chatId: 2 },
    { ...base, key: '3:9', chatId: 3, kind: 'document' as const }]
  const all = mediaFeed(items, '', id => 'Name ' + id, () => 'Beach')
  expect(all.map(item => item.fileId)).toEqual(['telegram:1:9:8', 'telegram:2:9:8'])
  expect(all[0]?.albumIds).not.toEqual(all[1]?.albumIds)
  expect(all[0]?.previewSrc).toBeNull()
  expect(mediaFeed(items, 'BEACH', String, () => 'Beach')).toHaveLength(2)
  expect(mediaFeed(items, 'Name 2', id => 'Name ' + id, () => '')).toHaveLength(1)
})
