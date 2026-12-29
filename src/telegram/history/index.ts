import { defaultLabels, TelegramHistoryError, type TelegramHistoryLabels } from './labels'
import { body, project, restrictedBody, type Entry, type TdObject, type TelegramAttachment, type TelegramMessage } from './message'

export type { TelegramMessage, TelegramAttachment } from './message'
export { TelegramHistoryError, type TelegramHistoryLabels } from './labels'

export interface TelegramHistoryClient {
  send(request: Record<string, any>): Promise<any>
}

export interface TelegramChat {
  id: number
  title: string
  kind: 'saved' | 'private' | 'group' | 'channel' | 'other'
}

interface Dialog {
  id: number
  title: string
  userId?: number
  groupKey?: string
  protected: boolean
  order: string
}

interface HistoryPage {
  messages: Map<number, Entry>
  cursor: number
  hasMore: boolean
  loading?: Promise<void>
  // Only concurrent updates need replay against an outstanding getChatHistory.
  edits: Map<number, TdObject>
  deleted: Set<number>
}

function newHistory(): HistoryPage {
  return { messages: new Map(), cursor: 0, hasMore: true, edits: new Map(), deleted: new Set() }
}

function orderOf(positions: TdObject[]): string {
  const main = positions.find(p => p.list?.['@type'] === 'chatListMain')
  return String(main?.order ?? 0)
}

function byPosition(a: Dialog, b: Dialog): number {
  // TDLib sends int64 as decimal strings. Converting these to Number loses adjacent ranks.
  if (a.order === b.order) return b.id - a.id
  return b.order.length - a.order.length || (a.order < b.order ? 1 : -1)
}

function validMessage(m: TdObject, chatId: number): boolean {
  return m?.chat_id === chatId && Number.isSafeInteger(m.id) && m.id > 0 &&
    Number.isSafeInteger(m.date) && !!m.content && !m.scheduling_state && !m.is_channel_post
}

/** One in-memory projection per local connection. Subscribe before calling loadChats. */
export class TelegramHistory {
  private readonly client: TelegramHistoryClient
  private readonly onChange?: () => void
  private readonly dialogs = new Map<number, Dialog>()
  private readonly labels: TelegramHistoryLabels
  private readonly excludedGroups = new Set<string>()
  private readonly users = new Map<number, string>()
  private readonly pages = new Map<number, HistoryPage>()
  private selfId?: number
  private disposed = false
  private retryAt = 0
  private chatsLoading?: Promise<void>
  private moreChats = true

  constructor(client: TelegramHistoryClient, onChange?: () => void, labels?: Partial<TelegramHistoryLabels>) {
    this.labels = { ...defaultLabels, ...labels }
    this.client = client
    this.onChange = onChange
  }

  private async request(request: TdObject): Promise<TdObject> {
    if (this.retryAt > Date.now()) throw new TelegramHistoryError(429, this.labels, this.retryAt)
    try {
      const result = await this.client.send(request)
      if (!result || result['@type'] === 'error') throw result
      return result
    } catch (error) {
      const e = error as TdObject | null
      const code = Number(e?.code) || 0
      if (code === 429) {
        const delay = Number(e?.retry_after ?? /(?:retry after |FLOOD_WAIT_)(\d+)/i.exec(e?.message)?.[1])
        const until = Number(e?.retryAt) || Date.now() + 1000 * (delay > 0 ? delay : 1)
        this.retryAt = Math.max(this.retryAt, until)
        throw new TelegramHistoryError(code, this.labels, this.retryAt)
      }
      // Raw transport text can contain private data or strings TDLib forbids displaying.
      throw new TelegramHistoryError(code, this.labels)
    }
  }

  private visible(chat: Dialog): boolean {
    if (chat.groupKey && this.excludedGroups.has(chat.groupKey)) return false
    return chat.order !== '0' || (chat.userId !== undefined && chat.userId === this.selfId)
  }

  get chats(): TelegramChat[] {
    return [...this.dialogs.values()].filter(chat => this.visible(chat)).sort(byPosition)
      .map<TelegramChat>(chat => {
        const saved = chat.userId !== undefined && chat.userId === this.selfId
        return { id: chat.id, title: saved ? this.labels.saved : chat.title, kind: saved ? 'saved' : chat.userId ? 'private' : 'group' }
      })
      .sort((a, b) => Number(b.kind === 'saved') - Number(a.kind === 'saved'))
  }

  get accountName(): string {
    return this.selfId === undefined ? '' : this.users.get(this.selfId) || ''
  }

  get hasMoreChats(): boolean {
    return !this.disposed && this.moreChats
  }

  loadChats(): Promise<void> {
    if (!this.hasMoreChats) return Promise.resolve()
    this.chatsLoading ??= this.fetchChats().finally(() => { this.chatsLoading = undefined })
    return this.chatsLoading
  }

  private async fetchChats(): Promise<void> {
    if (this.selfId === undefined) {
      const self = await this.request({ '@type': 'getMe' })
      if (this.disposed) return
      if (!Number.isSafeInteger(self.id) || self.id <= 0) throw new TelegramHistoryError(0, this.labels)
      this.selfId = self.id
      const name = [self.first_name, self.last_name].filter(Boolean).join(' ')
      if (name) this.users.set(self.id, name)
      this.onChange?.()
      // Resolve an existing self-dialog (including archived Saved Messages) without force or loading its history.
      if (!this.dialogs.has(self.id)) {
        try {
          const chat = await this.request({ '@type': 'createPrivateChat', user_id: self.id, force: false })
          if (!this.disposed && chat.type?.user_id === self.id && !this.dialogs.has(chat.id)) {
            this.update({ '@type': 'updateNewChat', chat })
          }
        } catch (e) {
          if (e instanceof TelegramHistoryError && [401, 429].includes(e.code)) throw e
          // Unavailable self-dialog must not suppress the main chat list.
        }
      }
    }
    if (this.disposed) return
    try {
      // TDLib streams the actual dialogs through updates. A short batch is not EOF.
      await this.request({ '@type': 'loadChats', chat_list: { '@type': 'chatListMain' }, limit: 50 })
    } catch (error) {
      if (this.disposed) return
      if (!(error instanceof TelegramHistoryError) || error.code !== 404) throw error
      this.moreChats = false
      this.onChange?.()
    }
  }

  hasMore(chatId: number): boolean {
    const chat = this.dialogs.get(chatId)
    return !!chat && this.visible(chat) && (this.pages.get(chatId)?.hasMore ?? true)
  }

  loadOlder(chatId: number): Promise<void> {
    if (!this.hasMore(chatId)) return Promise.resolve()
    const state = this.pages.get(chatId) ?? newHistory()
    this.pages.set(chatId, state)
    state.loading ??= this.fetchPage(chatId, state).finally(() => {
      state.edits.clear()
      state.deleted.clear()
      state.loading = undefined
    })
    return state.loading
  }

  private async fetchPage(chatId: number, state: HistoryPage): Promise<void> {
    let page: TdObject
    try {
      page = await this.request({
        '@type': 'getChatHistory', chat_id: chatId, from_message_id: state.cursor,
        offset: 0, limit: 50, only_local: false,
      })
    } catch (error) {
      if (this.pages.get(chatId) !== state) return
      if (error instanceof TelegramHistoryError && (error.code === 403 || error.code === 401)) this.forget(chatId)
      throw error
    }
    const chat = this.dialogs.get(chatId)
    if (!chat || this.pages.get(chatId) !== state) return
    const rows: TdObject[] = page.messages
    if (!Array.isArray(rows)) throw new TelegramHistoryError(0, this.labels)
    if (rows.length === 0) {
      state.hasMore = false
    } else {
      let oldest = state.cursor || Infinity
      for (const raw of rows) {
        if (!validMessage(raw, chatId) || raw.id >= (state.cursor || Infinity)) continue
        oldest = Math.min(oldest, raw.id)
        if (state.deleted.has(raw.id) || state.messages.has(raw.id)) continue
        state.messages.set(raw.id, project(raw, chat.protected, this.labels, state.edits.get(raw.id)))
      }
      if (oldest === state.cursor || oldest === Infinity) throw new TelegramHistoryError(0, this.labels)
      state.cursor = oldest
    }
    this.onChange?.()
  }

  caption(chatId: number, messageId: number): string {
    return this.pages.get(chatId)?.messages.get(messageId)?.data.text ?? ''
  }

  messages(chatId: number): TelegramMessage[] {
    const state = this.pages.get(chatId)
    if (!state) return []
    return [...state.messages.values()].map(entry => {
      const sender = entry.senderUserId
      const author = entry.outgoing || (sender && sender === this.selfId) ? this.labels.self
        : entry.signature || (sender && this.users.get(sender)) ||
          (entry.senderChatId && this.dialogs.get(entry.senderChatId)?.title) ||
          (this.dialogs.get(chatId)?.userId === sender && sender && this.dialogs.get(chatId)?.title) || this.labels.participant
      return { ...entry.data, author }
    }).sort((a, b) => a.date - b.date || a.id - b.id)
  }

  attachments(chatIds: number[]): TelegramAttachment[] {
    const result: TelegramAttachment[] = []
    for (const id of new Set(chatIds)) {
      const page = this.pages.get(id)
      if (page) for (const entry of page.messages.values()) result.push(...entry.data.attachments)
    }
    return result.sort((a, b) => b.date - a.date || b.chatId - a.chatId || b.messageId - a.messageId)
  }

  update(event: TdObject): void {
    if (this.disposed) return
    const type = event['@type']
    if (type === 'updateUser') {
      const user = event.user
      const name = [user.first_name, user.last_name].filter(Boolean).join(' ')
      if (this.users.get(user.id) === name) return
      this.users.set(user.id, name)
      if (this.pages.size) this.onChange?.()
      return
    }
    if (type === 'updateSupergroup' || type === 'updateBasicGroup') {
      const group = event.supergroup ?? event.basic_group
      const key = (event.supergroup ? 'super:' : 'basic:') + group.id
      const status = group.status?.['@type']
      const excluded = status === 'chatMemberStatusBanned' || status === 'chatMemberStatusLeft' ||
        (status === 'chatMemberStatusRestricted' && !group.status.is_member) ||
        group.is_channel || group.restriction_reason || group.restriction_info || group.is_active === false
      if (this.excludedGroups.has(key) === Boolean(excluded)) return
      if (excluded) this.excludedGroups.add(key)
      else this.excludedGroups.delete(key)
      for (const chat of this.dialogs.values()) {
        if (chat.groupKey === key) this.syncDialog(chat)
      }
      return
    }
    if (type === 'updateNewChat') {
      const raw = event.chat
      const kind = raw.type?.['@type']
      const allowed = kind === 'chatTypePrivate' || kind === 'chatTypeBasicGroup' ||
        (kind === 'chatTypeSupergroup' && raw.type.is_channel === false)
      if (!allowed || !Number.isSafeInteger(raw.id) || !raw.id) {
        if (this.dialogs.delete(raw.id)) {
          this.pages.delete(raw.id)
          this.onChange?.()
        }
        return
      }
      const chat: Dialog = {
        id: raw.id, title: raw.title, userId: raw.type.user_id, order: orderOf(raw.positions ?? []),
        groupKey: raw.type.supergroup_id ? 'super:' + raw.type.supergroup_id
          : raw.type.basic_group_id ? 'basic:' + raw.type.basic_group_id : undefined,
        protected: raw.has_protected_content === true,
      }
      this.dialogs.set(chat.id, chat)
      this.syncDialog(chat)
      return
    }

    const chat = this.dialogs.get(event.chat_id ?? event.message?.chat_id)
    if (!chat) return
    switch (type) {
      case 'updateChatTitle':
        chat.title = event.title
        break
      case 'updateChatRemovedFromList':
        if (event.chat_list?.['@type'] !== 'chatListMain') return
        chat.order = '0'
        break
      case 'updateChatPosition':
        if (event.position.list?.['@type'] !== 'chatListMain') return
        chat.order = String(event.position.order)
        break
      case 'updateChatLastMessage':
      case 'updateChatDraftMessage':
        chat.order = orderOf(event.positions)
        break
      case 'updateChatHasProtectedContent':
        if (chat.protected && !event.has_protected_content) this.pages.delete(chat.id)
        chat.protected = event.has_protected_content
        break
      default:
        this.updateMessages(chat, event)
        return
    }
    this.syncDialog(chat)
  }

  private syncDialog(chat: Dialog): void {
    if (!this.visible(chat)) this.pages.delete(chat.id)
    const state = this.pages.get(chat.id)
    if (state && chat.protected) {
      state.edits.clear()
      for (const entry of state.messages.values()) Object.assign(entry.data, restrictedBody(this.labels))
    }
    this.onChange?.()
  }

  private updateMessages(chat: Dialog, event: TdObject): void {
    const state = this.pages.get(chat.id)
    if (!state) return
    switch (event['@type']) {
      case 'updateNewMessage':
        if (!validMessage(event.message, chat.id) || state.deleted.has(event.message.id)) return
        state.messages.set(event.message.id, project(event.message, chat.protected, this.labels))
        break
      case 'updateMessageContent': {
        const entry = state.messages.get(event.message_id)
        if (!entry) {
          if (state.loading && !chat.protected) state.edits.set(event.message_id, event.new_content)
          return
        }
        if (entry.data.restricted) return
        Object.assign(entry.data, body(entry.data, event.new_content, this.labels))
        break
      }
      case 'updateDeleteMessages':
        if (event.from_cache) return
        for (const id of event.message_ids) {
          state.messages.delete(id)
          if (state.loading) state.deleted.add(id)
          state.edits.delete(id)
        }
        break
      default:
        return
    }
    this.onChange?.()
  }

  forget(chatId: number): void {
    if (this.pages.delete(chatId)) this.onChange?.()
  }

  dispose(): void {
    this.disposed = true
    this.dialogs.clear()
    this.users.clear()
    this.excludedGroups.clear()
    this.pages.clear()
    this.selfId = undefined
  }
}
