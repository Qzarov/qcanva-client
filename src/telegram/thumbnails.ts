import { shallowReactive } from 'vue'
import type { TelegramAttachment } from './history'

/** Bound both the worker queue and the live object URLs. No persistent browser cache. */
export function telegramThumbnails(read: (id: number, signal: AbortSignal) => Promise<Blob>) {
  const urls = shallowReactive(new Map<number, string>())
  const pending = new Map<number, AbortController>()
  const failed = new Set<number>()
  const queue = new Set<number>()
  const pump = () => {
    while (queue.size && pending.size < 3) {
      const id = queue.values().next().value!
      queue.delete(id)
      const task = new AbortController()
      pending.set(id, task)
      void read(id, task.signal).then(blob => {
        if (task.signal.aborted) return
        if (blob.size > 1024 * 1024) throw new Error('thumbnail')
        while (urls.size >= 128) {
          const oldest = urls.keys().next().value!
          URL.revokeObjectURL(urls.get(oldest)!)
          urls.delete(oldest)
        }
        urls.set(id, URL.createObjectURL(blob))
      }).catch(() => {
        if (!task.signal.aborted) failed.add(id)
      }).finally(() => {
        if (pending.get(id) === task) pending.delete(id)
        pump()
      })
    }
  }
  return {
    url(item: TelegramAttachment) {
      const id = item.thumbnailId
      if (!item.canDownload || !id) return ''
      const result = urls.get(id)
      if (result || failed.has(id) || pending.has(id)) return result || ''
      if (queue.size < 128) queue.add(id)
      pump()
      return ''
    },
    clear() {
      queue.clear()
      pending.forEach(task => task.abort())
      pending.clear()
      failed.clear()
      urls.forEach(url => URL.revokeObjectURL(url))
      urls.clear()
    },
  }
}
