import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createTelegramSession, telegramAllowed } from './context'
import type { TelegramAttachment } from './history'
import type { TelegramAuthState, TelegramWebClient } from './web'

const peers = [{ id: 1, title: 'First', kind: 'private' }, { id: 2, title: 'Second', kind: 'group' }, { id: 3, title: 'Channel', kind: 'channel' }]
const read = vi.fn(), clean = vi.fn()
const fixtureFiles: TelegramAttachment[] = [
  { chatId: 1, messageId: 10, albumId: '7' }, { chatId: 1, messageId: 11, albumId: '7' },
  { chatId: 2, messageId: 10, albumId: '7' }, { chatId: 1, messageId: 15, albumId: undefined },
].map((row, i) => ({
  ...row, key: row.chatId + ':' + row.messageId, fileId: 200 + i,
  kind: 'photo', name: 'photo.jpg', size: 1280, mime: 'image/jpeg', date: 100 + i, canDownload: true,
}))
vi.mock('./history', () => ({
  TelegramHistory: class {
    chats = peers
    hasMoreChats = false
    messages = () => []
    attachments = (ids: number[]) => fixtureFiles.filter(item => ids.includes(item.chatId))
    hasMore = () => true
    loadOlder = read
    loadChats = vi.fn()
    forget = clean
    dispose = vi.fn()
    update = vi.fn()
  },
}))
function setup() {
  let auth!: (state: TelegramAuthState) => void
  const close = vi.fn(async () => {})
  const factory = vi.fn(async (options: {onAuth: typeof auth}) => {
    auth = options.onAuth
    return { close, send: vi.fn(async () => ({})) } as unknown as TelegramWebClient
  })
  const tg = createTelegramSession({ factory, apiId: 1, apiHash: '0'.repeat(32), onNavigate: vi.fn() })
  return { tg, factory, close, notify: (state: TelegramAuthState) => auth(state) }
}
afterEach(() => vi.clearAllMocks())
describe('Telegram source', () => {
  it('fails closed for an older hub, an unauthenticated browser or disabled client', async () => {
    const get = vi.fn().mockResolvedValue({enabled: true})
    expect(await telegramAllowed(false, true, get)).toBe(false)
    expect(await telegramAllowed(true, false, get)).toBe(false)
    expect(get).not.toHaveBeenCalled()
    expect(await telegramAllowed(true, true, get)).toBe(true)
    expect(await telegramAllowed(true, true, () => Promise.reject())).toBe(false)
  })
  it('waits for opt-in, loads only selected eligible chats and keeps section switches local', async () => {
    const { tg, factory, notify } = setup()
    await tg.connect()
    expect(factory).not.toHaveBeenCalled()
    tg.canConnect = true
    await tg.openSource('media')
    expect(tg.modal).toBe('connect')
    expect(factory).not.toHaveBeenCalled()
    await tg.connect()
    notify({step:'ready'})
    await nextTick()
    expect(tg.modal).toBe('pick')
    expect(read).not.toHaveBeenCalled()
    tg.applySelection([1, 1, 3, 2, 5])
    await nextTick()
    expect(tg.host).toBe('media')
    expect(tg.chat).toBe(null)
    expect(tg.selected).toEqual([1,2])
    expect(read.mock.calls.map(args=>args[0])).toEqual([1,2])
    tg.query = 'sun'
    tg.go(null, 'files')
    expect(tg.query).toBe('')
    tg.go(null, 'media')
    expect(tg.query).toBe('sun')
    tg.go(2, 'files')
    tg.openChat()
    expect(tg.conversation).toBe(2)
    tg.applySelection([1])
    expect(clean).toHaveBeenCalledWith(2)
    expect(tg.chat).toBeNull()
    expect(tg.conversation).toBeNull()
    expect(tg.panel).toBe(false)
    await tg.disconnect()
  })
  it('keeps the source order and chat boundary of an album, including the return from a conversation', async () => {
    const { tg, notify } = setup()
    tg.canConnect = true
    await tg.connect()
    notify({step:'ready'})
    await nextTick()
    tg.applySelection([1, 2])
    const photo = fixtureFiles[1]!
    tg.view(photo, [...fixtureFiles].reverse())
    expect(tg.viewerItems.map(i => i.key)).toEqual(['1:11', '1:10'])
    tg.openChat(photo)
    expect(tg.preview).toBe('')
    expect(tg.conversation).toBe(1)
    tg.view(fixtureFiles[3]!, [fixtureFiles[3]!])
    tg.preview = ''
    tg.panel = false
    expect(tg.preview).toBe('1:11')
    expect(tg.viewerItems.map(i => i.key)).toEqual(['1:11', '1:10'])
    tg.preview = ''
    tg.view(fixtureFiles[3]!, [fixtureFiles[3]!])
    expect(tg.viewerItems).toHaveLength(1)
    tg.go(1, 'files')
    tg.query = 'abc'
    tg.locate(photo, 'files')
    expect(tg.query).toBe('')
    tg.go(1, 'media')
    tg.go(1, 'files')
    expect(tg.query).toBe('abc')
    await tg.disconnect()
    expect(tg.viewerItems).toEqual([])
    expect(tg.preview).toBe('')
  })
  it('closes an unclaimed first session and starts a single selection inside its chat', async () => {
    const { tg, close, notify } = setup()
    tg.canConnect = true
    await tg.connect()
    notify({ step: 'ready' })
    await nextTick()
    tg.modal = ''
    await nextTick()
    expect(close).toHaveBeenCalledWith(true)
    expect(tg.connected).toBe(false)
    await tg.connect()
    notify({ step: 'ready' })
    await nextTick()
    tg.applySelection([2])
    expect(tg.chat).toBe(2)
    tg.modal = 'pick'
    await nextTick()
    tg.modal = ''
    await nextTick()
    expect(tg.connected).toBe(true)
    await tg.disconnect()
  })
  it('ignores late updates after cancellation, clears view state and reports failed logout', async () => {
    const { tg, close, notify } = setup()
    tg.canConnect = true
    await tg.openSource('files')
    await tg.connect()
    tg.modal = ''
    await nextTick()
    notify({step:'ready'})
    expect(tg.connected).toBe(false)
    expect(close).toHaveBeenCalledOnce()
    await tg.connect()
    notify({step:'ready'})
    await nextTick()
    tg.applySelection([1])
    close.mockRejectedValueOnce(new Error('TELEGRAM_LOGOUT_UNCONFIRMED'))
    await tg.disconnect()
    expect(tg.active).toBe(false)
    expect(tg.chosen).toEqual([])
    expect(tg.error).toBeTruthy()
    expect(tg.error).not.toContain('TELEGRAM_')
  })
})
