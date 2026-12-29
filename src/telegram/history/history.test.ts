import { describe, expect, it, vi } from 'vitest'
import { TelegramHistory } from './index'

const main = { '@type': 'chatListMain' }
const position = (order: string) => ({ '@type': 'chatPosition', list: main, order })
const chat = (id: number, order = '1') => ({
  '@type': 'chat', id, title: 'Чат ' + id, positions: [position(order)], has_protected_content: false,
  type: id > 0
    ? { '@type': 'chatTypePrivate', user_id: id }
    : { '@type': 'chatTypeSupergroup', supergroup_id: -id, is_channel: false },
})
const newChat = (data: object) => ({ '@type': 'updateNewChat', chat: data })
const text = (value: string) => ({ '@type': 'messageText', text: { text: value } })
const file = (id: number, size = 100) => ({
  '@type': 'file', id, size, expected_size: 0, local: { can_be_downloaded: true },
})
const photo = (id: number) => ({
  '@type': 'messagePhoto',
  caption: { text: 'Подпись' },
  photo: { sizes: [
    { width: 800, height: 1000, photo: file(id) },
    { width: 80, height: 100, photo: file(id + 1) },
    { width: 300, height: 400, photo: file(id + 2) },
  ] },
})
const message = (id: number, content: object = text(String(id)), chatId = 7) => ({
  '@type': 'message', chat_id: chatId, id, date: 100 + id, content, can_be_saved: true,
  sender_id: { '@type': 'messageSenderUser', user_id: 7 }, media_album_id: '0',
})
const page = (...messages: object[]) => ({ '@type': 'messages', messages })
const incoming = (data: object) => ({ '@type': 'updateNewMessage', message: data })
const edit = (id: number, content: object) => ({
  '@type': 'updateMessageContent', chat_id: 7, message_id: id, new_content: content,
})

function setup(...replies: unknown[]) {
  const send = vi.fn(async (request: Record<string, any>) => {
    if (request['@type'] === 'getMe') return { '@type': 'user', id: 11, first_name: 'Анна' }
    if (!replies.length) throw new Error('Unexpected request')
    return await replies.shift()
  })
  const change = vi.fn()
  const history = new TelegramHistory({ send }, change)
  history.update(newChat(chat(7)))
  return { history, send, change }
}

function pendingPage() {
  let resolve!: (value: ReturnType<typeof page>) => void
  const promise = new Promise<ReturnType<typeof page>>(done => { resolve = done })
  return { resolve, promise }
}

describe('TelegramHistory chat list', () => {
  it('obtains Saved Messages even if the self chat is outside the first page', async () => {
    const { history, send } = setup({ ...chat(11), '@type':'chat', positions:[] }, { '@type':'ok' })
    await history.loadChats()
    expect(history.accountName).toBe('Анна')
    expect(history.chats[0]).toMatchObject({ id: 11, kind: 'saved' })
    expect(send).toHaveBeenCalledWith({ '@type': 'createPrivateChat', user_id: 11, force: false })
    expect(history.messages(11)).toEqual([])
  })
  it('keeps eligible dialogs in exact TDLib order, applies positions and titles, identifies self', async () => {
    const { history, send } = setup({ '@type': 'ok' }, { '@type': 'error', code: 404 })
    history.update(newChat(chat(11)))
    history.update(newChat(chat(-100, '9223372036854775806')))
    history.update(newChat({ ...chat(-200, '9223372036854775807'), type: { '@type': 'chatTypeBasicGroup' } }))
    history.update(newChat({ ...chat(8), type: { '@type': 'chatTypeSecret' } }))
    history.update(newChat({ ...chat(-9), type: { '@type': 'chatTypeSupergroup', is_channel: true } }))
    history.update(newChat({ ...chat(99), positions: [] }))
    history.update({ '@type': 'updateChatTitle', chat_id: -100, title: 'Работа' })
    await Promise.all([history.loadChats(), history.loadChats()])
    expect(history.chats.map(c => [c.id, c.kind, c.title])).toEqual([
      [11, 'saved', 'Избранное'], [-200, 'group', 'Чат -200'], [-100, 'group', 'Работа'], [7, 'private', 'Чат 7'],
    ])
    expect(history.hasMoreChats).toBe(true)
    history.update({ '@type': 'updateChatPosition', chat_id: 7, position: position('0') })
    history.update({ '@type': 'updateChatLastMessage', chat_id: -100, positions: [position('999999999999999999')] })
    expect(history.chats.map(c => c.id)).toEqual([11, -200, -100])
    await history.loadChats()
    await history.loadChats()
    expect(history.hasMoreChats).toBe(false)
    expect(send.mock.calls.map(([r]) => r['@type'])).toEqual(['getMe', 'loadChats', 'loadChats'])
    expect(send.mock.calls[1]?.[0]).toMatchObject({ chat_list: main })
    for (const id of [-9, 8, 99, 7]) {
      expect(history.hasMore(id)).toBe(false)
      await history.loadOlder(id)
      expect(history.messages(id)).toEqual([])
    }
    expect(send).toHaveBeenCalledTimes(3)
  })

  it('ignores traffic before selecting a chat, resolves user names from updates, never marks reads', async () => {
    const { history, send } = setup(page(message(1)))
    history.update(incoming(message(2)))
    expect(history.messages(7)).toEqual([])
    await history.loadOlder(7)
    history.update({ '@type': 'updateUser', user: { id: 7, first_name: 'Лев', last_name: 'Лисов' } })
    history.update(incoming({ ...message(3), is_outgoing: true }))
    expect(history.messages(7).map(m => [m.id, m.author])).toEqual([[1, 'Лев Лисов'], [3, 'Вы']])
    expect(send.mock.calls).toEqual([[{
      '@type': 'getChatHistory', chat_id: 7, from_message_id: 0, offset: 0, limit: 50, only_local: false,
    }]])
  })
})

describe('TelegramHistory pages', () => {
  it('advances over text and overlap, keeps 64-bit album ids across short pages and uses distinct keys per chat', async () => {
    const album = '9223372036854775806'
    const a = { ...message(5, photo(15)), media_album_id: album }
    const b = { ...message(4, photo(14)), media_album_id: album, date: a.date }
    const { history, send } = setup(page(message(6)), page(message(6), a), page(a, b, b), page(), page(message(5, photo(15), -1)))
    history.update(newChat(chat(-1)))
    await history.loadOlder(7)
    expect(history.hasMore(7)).toBe(true)
    expect(history.attachments([7])).toEqual([])
    await history.loadOlder(7)
    await history.loadOlder(7)
    expect(history.messages(7).map(m => [m.id, m.albumId])).toEqual([[4, album], [5, album], [6, undefined]])
    expect(history.attachments([7]).map(a => a.messageId)).toEqual([5, 4])
    expect(history.attachments([7])[0]).toMatchObject({
      fileId: 15, thumbnailId: 16, kind: 'photo', date: 105, size: 100, mime: 'image/jpeg', albumId: album,
    })
    expect(history.messages(7)[1]?.text).toBe('Подпись')
    await history.loadOlder(7)
    await history.loadOlder(7)
    expect(history.hasMore(7)).toBe(false)
    expect(history.hasMore(-1)).toBe(true)
    await history.loadOlder(-1)
    expect(send.mock.calls.map(([request]) => request.from_message_id)).toEqual([0, 6, 5, 4, 0])
    expect(new Set(history.attachments([7, -1, 7]).map(a => a.key)).size).toBe(3)
    expect(history.attachments([7, -1, 7])).toEqual(history.attachments([-1, 7]))
  })

  it('preserves live edits, replacements and deletion over a late response, ignoring cache eviction', async () => {
    const late = pendingPage()
    const { history, send } = setup(late.promise)
    const first = history.loadOlder(7)
    const duplicate = history.loadOlder(7)
    history.update(incoming(message(8, photo(80))))
    history.update(edit(8, photo(81)))
    history.update(edit(6, text('Новая подпись')))
    history.update({ '@type': 'updateDeleteMessages', chat_id: 7, message_ids: [7], from_cache: false, is_permanent: true })
    late.resolve(page(message(8, photo(82)), message(7, photo(70)), message(6, photo(60))))
    await Promise.all([first, duplicate])
    expect(send).toHaveBeenCalledTimes(1)
    expect(history.messages(7).map(m => [m.id, m.text])).toEqual([[6, 'Новая подпись'], [8, 'Подпись']])
    expect(history.attachments([7]).map(a => a.fileId)).toEqual([81])
    history.update({ '@type': 'updateDeleteMessages', chat_id: 7, message_ids: [8], from_cache: true })
    expect(history.attachments([7])).toHaveLength(1)
    history.update({ '@type': 'updateDeleteMessages', chat_id: 7, message_ids: [8], from_cache: false, is_permanent: false })
    expect(history.attachments([7])).toHaveLength(0)
  })

  it('does not advance on errors or repeated boundaries, retries the last cursor and prevents tight loops', async () => {
    const { history, send } = setup(page(message(5)), { '@type': 'error', code: 500, message: 'personal' },
      page(message(5)), page(message(5), message(4)))
    await history.loadOlder(7)
    await expect(history.loadOlder(7)).rejects.toMatchObject({ code: 500, message: expect.not.stringContaining('personal') })
    await expect(history.loadOlder(7)).rejects.toThrow()
    expect(history.hasMore(7)).toBe(true)
    await history.loadOlder(7)
    expect(send.mock.calls.map(([r]) => r.from_message_id)).toEqual([0, 5, 5, 5])
    expect(history.messages(7).map(m => m.id)).toEqual([4, 5])
  })

  it('honours flood wait across dialogs without resending, then allows retry', async () => {
    const { history, send } = setup({ '@type': 'error', code: 429, message: 'Too Many Requests: retry after 12' }, page())
    history.update(newChat(chat(8)))
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000)
    try {
      await expect(history.loadOlder(7)).rejects.toMatchObject({ code: 429, retryAt: 13000 })
      await expect(history.loadOlder(8)).rejects.toMatchObject({ code: 429, retryAt: 13000 })
      expect(send).toHaveBeenCalledTimes(1)
      now.mockReturnValue(13000)
      await history.loadOlder(8)
      expect(history.hasMore(8)).toBe(false)
    } finally {
      now.mockRestore()
    }
  })

  it('drops late pages on deselection and disposal, including after immediate reselection', async () => {
    const old = pendingPage()
    const fresh = pendingPage()
    const { history, change } = setup(old.promise, page(message(2)), fresh.promise)
    const previous = history.loadOlder(7)
    history.forget(7)
    await history.loadOlder(7)
    old.resolve(page(message(1, photo(11))))
    await previous
    expect(history.messages(7).map(m => m.id)).toEqual([2])
    const loading = history.loadOlder(7)
    history.dispose()
    change.mockClear()
    fresh.resolve(page(message(1)))
    await loading
    history.update(newChat(chat(8)))
    history.update(incoming(message(3)))
    expect(history.chats).toEqual([])
    expect(history.messages(7)).toEqual([])
    expect(history.hasMore(7)).toBe(false)
    expect(history.hasMoreChats).toBe(false)
    expect(change).not.toHaveBeenCalled()
  })
})

describe('TelegramHistory content and permissions', () => {
  it('keeps file metadata and a separate preview only when supplied by Telegram', async () => {
    const { history } = setup(page(
      message(4, { '@type': 'messageVideo', video: {
        video: { ...file(10, 0), expected_size: 4294967297 },
        mime_type: 'video/webm', file_name: 'clip.webm', thumbnail: { file: file(11) },
      } }),
      message(3, { '@type': 'messageDocument', document: {
        document: file(20), file_name: '../accounts.pdf', mime_type: 'application/pdf',
      } }),
      message(2, { '@type': 'messageAudio', audio: {
        audio: file(21), file_name: 'voice.ogg', mime_type: 'audio/ogg', album_cover_thumbnail: { file: file(22) },
      } }),
      message(1, { '@type': 'messagePhoto', photo: { sizes: [{ photo: file(30) }] } }),
    ))
    await history.loadOlder(7)
    const files = history.attachments([7])
    expect(files).toMatchObject([
      { kind: 'video', fileId: 10, name: 'clip.webm', mime: 'video/webm', thumbnailId: 11, size: 4294967297 },
      { kind: 'document', fileId: 20, name: 'accounts.pdf', mime: 'application/pdf', canDownload: true },
      { kind: 'audio', fileId: 21, name: 'voice.ogg', mime: 'audio/ogg', thumbnailId: 22 },
      { kind: 'photo', fileId: 30 },
    ])
    expect(files[3]?.thumbnailId).toBeUndefined()
    expect(files[3]?.albumId).toBeUndefined()
  })

  it('hides sensitive text, file IDs and previews for protected, paid, expiring or unsupported preview content', async () => {
    const rows = [
      { can_be_saved: false }, { can_be_saved: undefined }, { ttl: 5 }, { self_destruct_type: { '@type': 'messageSelfDestructTypeImmediately' } },
      { restriction_reason: 'blocked' }, { auto_delete_in: 42 }, { content: { ...photo(1), is_secret: true } },
      { content: { ...photo(1), has_spoiler: true } }, { content: { '@type': 'messagePaidMedia', caption: { text: 'Закрыто' } } },
      { restriction_info: { restriction_reason: 'restricted' } },
    ].map((flags, index) => ({ ...message(index + 1, photo(1)), ...flags }))
    const { history } = setup(page(...rows))
    await history.loadOlder(7)
    expect(history.attachments([7])).toEqual([])
    expect(history.messages(7)).toHaveLength(rows.length)
    for (const m of history.messages(7)) {
      expect(m.restricted).toBe(true)
      expect(m.text).toBeTruthy()
      expect(m.text).not.toMatch(/Подпись|Закрыто/)
    }
    history.update(edit(1, photo(2)))
    expect(history.attachments([7])).toEqual([])
  })

  it('revokes all views on protection changes and invalidates pending results on access loss', async () => {
    const late = pendingPage()
    const { history } = setup(page(message(3, photo(10))), late.promise)
    await history.loadOlder(7)
    const request = history.loadOlder(7)
    history.update({ '@type': 'updateChatHasProtectedContent', chat_id: 7, has_protected_content: true })
    expect(history.messages(7)[0]?.restricted).toBe(true)
    expect(history.attachments([7])).toEqual([])
    history.update(incoming(message(4, photo(40))))
    expect(history.attachments([7])).toEqual([])
    history.update({ '@type': 'updateChatPosition', chat_id: 7, position: position('0') })
    late.resolve(page(message(2, photo(20))))
    await request
    expect(history.messages(7)).toEqual([])
    expect(history.hasMore(7)).toBe(false)
  })

  it('removes stale content on chat access denial and does not leak the transport error', async () => {
    const { history, send } = setup(page(message(2, photo(20))))
    await history.loadOlder(7)
    send.mockRejectedValueOnce(Object.assign(new Error('sensitive detail'), { code: 403 }))
    await expect(history.loadOlder(7)).rejects.toMatchObject({ code: 403, message: expect.not.stringContaining('sensitive') })
    expect(history.attachments([7])).toEqual([])
  })
})

describe('TelegramHistory lifecycle', () => {
  it('uses caller labels for chat names, placeholder bodies and safe errors', async () => {
    const history = new TelegramHistory({ send: async request => {
      switch (request['@type']) {
        case 'getMe': return { id: 7 }
        case 'loadChats': return { '@type': 'ok' }
        default: return page(
          { ...message(1, photo(1)), can_be_saved: false },
          message(2, { '@type': 'messageUnsupported' }),
        )
      }
    } }, undefined, { saved: 'Saved', self: 'Me', restricted: 'Blocked', unsupported: 'Unsupported', retry: 'Retry' })
    history.update(newChat(chat(7)))
    await history.loadChats()
    await history.loadOlder(7)
    expect(history.chats[0]?.title).toBe('Saved')
    expect(history.messages(7).map(m => [m.author, m.text])).toEqual([['Me', 'Blocked'], ['Me', 'Unsupported']])
    await expect(history.loadOlder(7)).rejects.toThrow('Retry')
  })

  it('withdraws the projection if the current user leaves or is banned, even before chat metadata arrives', async () => {
    const { history } = setup(page(message(1, photo(10), -1)))
    history.update(newChat(chat(-1)))
    await history.loadOlder(-1)
    history.update({ '@type': 'updateSupergroup', supergroup: { id: 1, status: { '@type': 'chatMemberStatusBanned' } } })
    expect(history.hasMore(-1)).toBe(false)
    expect(history.attachments([-1])).toEqual([])
    history.update({ '@type': 'updateBasicGroup', basic_group: { id: 2, status: { '@type': 'chatMemberStatusLeft' } } })
    history.update(newChat({ ...chat(-2), type: { '@type': 'chatTypeBasicGroup', basic_group_id: 2 } }))
    expect(history.chats.map(c => c.id)).toEqual([7])
    history.update({ '@type': 'updateSupergroup', supergroup: { id: 1, status: { '@type': 'chatMemberStatusMember' } } })
    expect(history.hasMore(-1)).toBe(true)
    expect(history.messages(-1)).toEqual([])
    history.update({ '@type': 'updateChatRemovedFromList', chat_id: -1, chat_list: main })
    expect(history.hasMore(-1)).toBe(false)
  })
})
