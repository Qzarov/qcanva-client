// @vitest-environment jsdom
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { reactive } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TelegramAttachment } from '../../telegram/history'
import { useI18n } from '../../composables/useI18n'
import PhotoViewer from '../photos/PhotoViewer.vue'
import TelegramViewer from './TelegramViewer.vue'

const hub = vi.hoisted(() => ({
  rendition: vi.fn(), link: vi.fn(), download: vi.fn(), details: vi.fn(), preview: vi.fn(),
}))
vi.mock('../../api/photos', async importOriginal => ({
  ...await importOriginal<typeof import('../../api/photos')>(),
  renditionUrl: hub.rendition, photosApi: { details: hub.details },
}))
vi.mock('../../api/drive', async importOriginal => ({
  ...await importOriginal<typeof import('../../api/drive')>(),
  driveApi: { getDownloadLink: hub.link }, downloadDriveFile: hub.download,
}))
vi.mock('../../composables/useLocalImagePreviewCache', async importOriginal => ({
  ...await importOriginal<typeof import('../../composables/useLocalImagePreviewCache')>(),
  getLocalPreview: hub.preview, hydrateLocalPreview: hub.preview,
}))
vi.mock('../../telegram/context', () => ({ useTelegram: () => tg }))

function media(id: number, kind: 'photo' | 'video' = 'photo'): TelegramAttachment {
  return {
    key: '7:' + id, chatId: 7, messageId: id, fileId: 500 + id, date: 1700000000,
    kind, name: id + (kind === 'photo' ? '.jpg' : '.mp4'), size: 2048,
    mime: kind === 'photo' ? 'image/jpeg' : 'video/mp4', canDownload: true,
  }
}

const tg = reactive({
  preview: '', error: '', viewerItems: [] as TelegramAttachment[],
  original: vi.fn(async (_item: TelegramAttachment, _signal: AbortSignal) => new Blob(['photo'])),
  thumbnail: vi.fn((_item: TelegramAttachment) => ''),
  download: vi.fn(), openChat: vi.fn(),
  view(item: TelegramAttachment) { tg.preview = item.key },
  caption: (item: TelegramAttachment) => 'Подпись ' + item.messageId + ' <a>',
  title: (id: number) => 'Семья ' + id,
  explain: () => 'Файл недоступен',
})

let wrapper: VueWrapper
const created = vi.fn()
const revoked = vi.fn()
async function open() {
  wrapper = mount(TelegramViewer, { attachTo: document.body })
  await flushPromises()
  return wrapper
}

describe('Telegram in the existing photo viewer', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useI18n().setLocale('ru')
    tg.preview = '7:2'
    tg.error = ''
    tg.viewerItems = [media(1), media(2), media(3, 'video')]
    tg.thumbnail.mockReturnValue('')
    vi.stubGlobal('URL', class extends URL {
      static override createObjectURL = created.mockImplementation(() => 'blob:media-' + created.mock.calls.length)
      static override revokeObjectURL = revoked
    })
  })

  afterEach(() => {
    wrapper?.unmount()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
    for (const method of Object.values(hub)) expect(method).not.toHaveBeenCalled()
  })

  it('loads only the current original, navigates the filmstrip and revokes every blob URL', async () => {
    const w = await open()
    expect(w.findComponent(PhotoViewer).exists()).toBe(true)
    expect(w.get('[data-viewer-image]').attributes('src')).toBe('blob:media-1')
    expect(w.findAll('[data-filmstrip-id]')).toHaveLength(3)
    expect(tg.original.mock.calls.map(([item]) => item.messageId)).toEqual([2])
    expect(w.find('[data-viewer-mobile-capsule]').exists()).toBe(false)
    expect(w.find('[data-viewer-fav], [data-viewer-share], [data-viewer-delete], [data-viewer-album]').exists()).toBe(false)
    await w.get('[data-viewer-next]').trigger('click')
    await flushPromises()
    expect(w.get('video').attributes('src')).toBe('blob:media-2')
    expect(revoked).toHaveBeenCalledWith('blob:media-1')
    await w.get('[data-filmstrip-id="telegram:7:1:501"]').trigger('click')
    await flushPromises()
    expect(tg.preview).toBe('7:1')
    expect(revoked).toHaveBeenCalledWith('blob:media-2')
    await w.get('[data-viewer-close]').trigger('click')
    expect(tg.preview).toBe('')
    expect(revoked).toHaveBeenCalledWith('blob:media-3')
  })

  it('anchors the overflow menu to its trigger and renders current local metadata without requesting details', async () => {
    const w = await open()
    const more = w.get('[data-viewer-mobile-more]')
    vi.spyOn(more.element, 'getBoundingClientRect').mockReturnValue(new DOMRect(window.innerWidth - 56, 17, 44, 44))
    await more.trigger('click')
    const backdrop = w.get('[data-viewer-more-backdrop]')
    expect(backdrop.attributes('style')).toContain('67px')
    expect(backdrop.attributes('style')).toContain('12px')
    expect(w.get('[data-viewer-more-sheet]').findAll('[role=menuitem]').map(b => b.text())).toEqual([
      'Показать в чате', 'Скачать', 'Сведения',
    ])
    await backdrop.trigger('click')
    expect(w.find('[data-viewer-more-sheet]').exists()).toBe(false)
    await more.trigger('click')
    await w.get('[data-viewer-more-info]').trigger('click')
    const panel = w.get('[data-viewer-side-panel]')
    expect(panel.text()).toContain('Подпись 2 <a>')
    expect(panel.find('a').exists()).toBe(false)
    expect(panel.text()).toContain('Семья 7')
    expect(panel.text()).toContain('image/jpeg')
    await panel.get('[data-panel-close]').trigger('click')
    await w.get('[data-viewer-download]').trigger('click')
    expect(tg.download).toHaveBeenCalledWith(tg.viewerItems[1])
    await more.trigger('click')
    await w.get('[data-viewer-more-sheet] [data-tg-message]').trigger('click')
    expect(tg.openChat).toHaveBeenCalledWith(tg.viewerItems[1])
    expect(w.find('[data-viewer-more-sheet]').exists()).toBe(false)
  })

  it('aborts stale requests on replacement and never creates a URL after withdrawal', async () => {
    let finish!: (blob: Blob) => void
    tg.original.mockImplementationOnce(() => new Promise<Blob>(done => { finish = done }))
    const w = await open()
    const signal = tg.original.mock.calls[0]![1]
    tg.viewerItems[1] = { ...media(2), fileId: 700 }
    await flushPromises()
    expect(signal.aborted).toBe(true)
    expect(tg.original.mock.calls.map(([a]) => a.fileId)).toEqual([502, 700])
    tg.viewerItems = []
    await flushPromises()
    finish(new Blob(['stale']))
    await flushPromises()
    expect(w.find('[data-photo-viewer]').exists()).toBe(false)
    expect(created).toHaveBeenCalledTimes(1)
    expect(revoked).toHaveBeenCalledTimes(1)
  })

  it('keeps the live thumbnail window well inside the device cache when browsing long histories', async () => {
    tg.viewerItems = Array.from({ length: 350 }, (_, i) => media(i + 1))
    tg.preview = '7:175'
    const w = await open()
    const thumbnails = new Set(tg.thumbnail.mock.calls.map(([item]) => item.key))
    expect(thumbnails.has('7:175')).toBe(true)
    expect(thumbnails.size).toBeLessThan(100)
    expect(w.get('[data-viewer-mobile-counter]').text()).toContain('175 из 350')
    expect(tg.original).toHaveBeenCalledTimes(1)
  })

  it('retains a late cover when the original failed before the thumbnail arrived', async () => {
    tg.preview = '7:3'
    tg.original.mockRejectedValueOnce(new Error('large'))
    const w = await open()
    tg.thumbnail.mockReturnValue('blob:cover')
    tg.viewerItems = [...tg.viewerItems]
    await flushPromises()
    expect(w.get('[data-viewer-video-unavailable] img').attributes('src')).toBe('blob:cover')
    expect(tg.original).toHaveBeenCalledTimes(1)
  })

  it('keeps the thumbnail and a localized reason for large files, with no fallback to Hub', async () => {
    tg.preview = '7:3'
    tg.thumbnail.mockReturnValue('blob:thumb')
    tg.original.mockRejectedValueOnce(new Error('private transport message'))
    const w = await open()
    expect(w.get('[data-viewer-video-unavailable] img').attributes('src')).toBe('blob:thumb')
    expect(w.text()).toContain('Файл недоступен')
    expect(w.text()).not.toContain('private transport message')
    await w.get('[data-viewer-download-fallback]').trigger('click')
    expect(tg.download).toHaveBeenCalledWith(tg.viewerItems[2])
  })

  it('never falls back to drive links when a Telegram photo cannot be decoded', async () => {
    const w = await open()
    await w.get('[data-viewer-image]').trigger('error')
    await flushPromises()
    expect(w.find('[data-viewer-not-processed]').exists()).toBe(true)
  })
})
