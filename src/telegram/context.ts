import { computed, inject, nextTick, onMounted, onBeforeUnmount, provide, reactive, shallowRef, toRefs, watch, type InjectionKey } from 'vue'
import { Capacitor } from '@capacitor/core'
import { onAuthChanged, request } from '../api/client'
import type { HubResponse } from '../api/hub-types'
import { useI18n } from '../composables/useI18n'
import { TelegramHistory, type TelegramAttachment } from './history'
import type { TelegramAuthState, TelegramWebClient, createTelegramWebClient } from './web'
import type { DashboardSortMode } from '../components/dashboard/DashboardSortMenu.vue'
import { telegramThumbnails } from './thumbnails'

type Host = 'files' | 'media'
type Modal = '' | 'connect' | 'quick' | 'pick' | 'account' | 'auth'
interface Settings {
  apiId: number
  apiHash: string
  onNavigate: () => void
  factory: typeof createTelegramWebClient
}
type Flag = HubResponse<'/api/integrations/telegram', 'get'>
export async function telegramAllowed(enabled: boolean, loggedIn: boolean, get: () => Promise<Flag>) {
  if (!enabled || !loggedIn) return false
  try { return (await get()).enabled === true } catch { return false }
}

const errorKeys = {
  TELEGRAM_CONFIG: 'tgSetup', TELEGRAM_BUSY: 'tgBusy', TELEGRAM_RUNTIME: 'tgRuntime',
  TELEGRAM_TIMEOUT: 'tgRuntime', TELEGRAM_AUTH: 'tgAuth', TELEGRAM_AUTH_UNSUPPORTED: 'tgAuthOther',
  TELEGRAM_FILE_TOO_LARGE: 'tgLimit', TELEGRAM_FILE_UNAVAILABLE: 'tgFile',
  TELEGRAM_LOGOUT_UNCONFIRMED: 'tgRevoke', TELEGRAM_CLEANUP_FAILED: 'tgCleanup',
  TELEGRAM_CLOSED: 'tgSignIn', TELEGRAM_UNAVAILABLE: 'tgWeb',
} as const

export function createTelegramSession(settings: Settings) {
  const { t } = useI18n()
  const state = reactive({
    active: false, phone: false, wide: false, panel: false, expanded: false, canConnect: false,
    loading: false, loadingChats: false, version: 0, query: '', tree: false,
    host: 'files' as Host, chat: null as number | null, conversation: null as number | null,
    locateKey: '', focus: '', modal: '' as Modal, preview: '', error: '',
    auth: { step: 'closed' } as TelegramAuthState, selected: [] as number[],
    hidden: new Set<string>(), positions: new Map<string, number>(),
    fileSort: new Map<number | null, DashboardSortMode>(),
  })
  let epoch = 0
  let returnToPhoto: { key: string; order: string[] } | null = null
  let temporaryQuery = false
  let clearing = false
  let client: TelegramWebClient | undefined
  let history: TelegramHistory | undefined
  const queries = new Map<string, string>()
  const sequence = shallowRef<string[]>([])
  const reading = reactive(new Set<number>())
  const loaded = new Set<number>()
  const transfers = new Set<AbortController>()
  const downloads = new Set<string>()
  const thumbs = telegramThumbnails((id, signal) => client ? client.readFile(id, signal) : Promise.reject())
  const connected = computed(() => state.auth.step === 'ready')
  const current = () => { void state.version; return history }
  const chats = computed(() => (current()?.chats ?? []).filter(p => ['private', 'saved', 'group'].includes(p.kind)))
  const chosen = computed(() => chats.value.filter(c => state.selected.includes(c.id)))
  const title = (id: number | null) => chosen.value.find(c => c.id === id)?.title || t('tgPanelAll')
  const ids = computed(() => chosen.value.filter(c => state.chat === null || c.id === state.chat).map(c => c.id))
  const messages = computed(() => state.conversation === null ? [] : current()?.messages(state.conversation) ?? [])
  const all = computed(() => current()?.attachments(chosen.value.map(c => c.id)) ?? [])
  const attachments = computed(() => all.value.filter(item =>
    (state.chat === null || item.chatId === state.chat) && !state.hidden.has(item.key)))
  const isMedia = (a: TelegramAttachment) => a.kind === 'photo' || a.kind === 'video'
  const viewerItems = computed(() => {
    const byKey = new Map(all.value.filter(isMedia).map(item => [item.key, item]))
    return sequence.value.flatMap(key => byKey.get(key) ?? [])
  })
  const caption = (item: TelegramAttachment) => current()?.caption(item.chatId, item.messageId) ?? ''
  function explain(e: unknown) {
    const key = e instanceof Error ? e.message : String(e)
    return t(Object.prototype.hasOwnProperty.call(errorKeys, key) ? errorKeys[key as keyof typeof errorKeys] : 'tgUnavailable')
  }
  function rememberQuery() {
    if (state.active && (!temporaryQuery || state.query)) queries.set(state.host + ':' + state.chat, state.query)
    temporaryQuery = false
  }
  function leave() {
    returnToPhoto = null
    sequence.value = []
    rememberQuery()
    Object.assign(state, { active: false, locateKey: '', panel: false, expanded: false, modal: '', preview: '', focus: '', query: '', conversation: null })
  }
  function clearFiles() {
    thumbs.clear()
    transfers.forEach(c => c.abort())
    transfers.clear()
    downloads.forEach(url => URL.revokeObjectURL(url))
    downloads.clear()
  }
  async function disconnect(logout = true, reason = '') {
    const run = ++epoch
    const old = client
    history?.dispose()
    history = client = undefined
    reading.clear()
    loaded.clear()
    clearFiles()
    clearing = true
    leave()
    clearing = false
    state.positions.clear()
    state.fileSort.clear()
    queries.clear()
    state.hidden.clear()
    Object.assign(state, { chat: null, selected: [], auth: { step: 'closed' }, tree: false,
      loading: false, loadingChats: false, error: reason, version: state.version + 1 })
    if (reason) state.modal = 'auth'
    try { await old?.close(logout) } catch (e) {
      if (epoch === run) {
        state.error = explain(e)
        state.modal = 'auth'
      }
    }
  }
  async function loadMoreChats() {
    const h = history
    if (!h || state.loadingChats) return
    state.loadingChats = true
    state.error = ''
    try { await h.loadChats() }
    catch (e) { if (h === history) state.error = e instanceof Error ? e.message : t('tgUnavailable') }
    finally { if (h === history) { state.loadingChats = false; state.version++ } }
  }
  async function connect() {
    if (!state.canConnect || state.loading || connected.value) return
    if (client) await disconnect()
    const run = ++epoch
    state.loading = true
    state.error = ''
    state.modal = 'auth'
    state.auth = { step: 'starting' }
    const { apiId, apiHash } = settings
    history = new TelegramHistory({ send: req => client ? client.send(req) : Promise.reject() }, () => {
      if (run === epoch) state.version++
    }, {
      saved: t('tgSaved'), self: t('tgYou'), participant: t('tgParticipant'), restricted: t('tgRestricted'),
      unsupported: t('tgUnsupported'), rateLimit: t('tgRate'), signIn: t('tgSignIn'), accessDenied: t('tgDenied'),
      retry: t('tgRetry'), unavailable: t('tgUnavailable'),
    })
    // The initial observer ran without a history object. Rebind before synchronous first-page updates.
    state.version++
    try {
      const next = await settings.factory({ apiId, apiHash,
        onUpdate: event => { if (run === epoch) history?.update(event) },
        onAuth: auth => {
          if (run !== epoch) return
          if (auth.step === 'closed' || (connected.value && auth.step !== 'ready')) {
            void disconnect(false, t('tgSignIn'))
            return
          }
          const wasReady = connected.value
          state.auth = { ...auth, error: auth.error ? explain(auth.error) : undefined }
          if (auth.step === 'ready' && !wasReady) {
            state.modal = 'pick'
            void nextTick().then(() => { if (run === epoch) return loadMoreChats() })
          }
        },
      })
      if (run === epoch) client = next
      else await next.close()
    } catch (e) {
      if (run === epoch) state.auth = { step: 'error', error: explain(e) }
    } finally { if (run === epoch) state.loading = false }
  }
  async function authAction(action: (instance: TelegramWebClient) => Promise<void>) {
    const instance = client
    if (!instance || state.loading) return
    state.loading = true
    state.error = ''
    state.auth.error = undefined
    try { await action(instance) } catch (e) { if (client === instance) state.error = explain(e) }
    finally { if (client === instance) state.loading = false }
  }
  watch(() => state.modal, (modal, previous) => {
    if (clearing || modal) return
    if (previous === 'pick' && !state.selected.length && connected.value) void disconnect()
    else if (previous === 'auth' && !connected.value && state.auth.step !== 'closed') void disconnect()
  }, { flush: 'sync' })
  watch(() => state.panel, open => {
    if (open || !returnToPhoto) return
    const { key, order } = returnToPhoto
    returnToPhoto = null
    if (all.value.some(a => a.key === key && a.canDownload)) {
      sequence.value = order
      state.preview = key
    }
  }, { flush: 'sync' })
  async function pages(list: number[]) {
    const h = history
    if (!h) return
    state.error = ''
    const queue = list.filter(id => !reading.has(id))
    async function next() {
      while (queue.length && history === h) {
        const id = queue.shift()!
        if (!state.selected.includes(id) || reading.has(id)) continue
        reading.add(id)
        try {
          await h!.loadOlder(id)
          if (history === h && state.selected.includes(id)) loaded.add(id)
        } catch (e) {
          if (history === h && state.selected.includes(id)) state.error = e instanceof Error ? e.message : t('tgUnavailable')
        } finally {
          if (history === h) { reading.delete(id); state.version++ }
        }
      }
    }
    await Promise.all([next(), next()])
  }
  function reveal() {
    if (typeof requestAnimationFrame !== 'function') return
    void nextTick().then(() => requestAnimationFrame(() => {
      const root = document.querySelector<HTMLElement>('.tg-chat .chat-messages')
      if (!root) return
      const item = Array.from(root.querySelectorAll<HTMLElement>('[data-attachment]')).find(el => el.dataset.attachment === state.focus)
      if (item) root.scrollTop += item.getBoundingClientRect().top - root.getBoundingClientRect().top - (root.clientHeight - item.offsetHeight) / 2
      else root.scrollTop = root.scrollHeight
    }))
  }
  function go(id: number | null, host: Host = state.host) {
    if (!connected.value || (id !== null && !state.selected.includes(id))) return
    returnToPhoto = null
    rememberQuery()
    settings.onNavigate()
    Object.assign(state, { active: true, locateKey: '', chat: id, host, conversation: id, modal: '', focus: '', preview: '',
      query: queries.get(host + ':' + id) ?? '', tree: true, panel: id !== null && state.wide, expanded: false })
    if (state.panel) reveal()
    void pages(ids.value.filter(id => !loaded.has(id)))
  }
  async function openSource(host: Host, id: number | null = null) {
    if (!state.canConnect) return
    if (connected.value && state.selected.length) return go(id, host)
    settings.onNavigate()
    state.host = host
    if (connected.value) state.modal = 'pick'
    else {
      state.error = ''
      state.modal = 'connect'
    }
  }
  function applySelection(input: number[]) {
    const selected = [...new Set(input)].filter(id => chats.value.some(c => c.id === id))
    if (!selected.length) return
    const removed = state.selected.filter(id => !selected.includes(id))
    for (const id of removed) { history?.forget(id); loaded.delete(id) }
    if (removed.length) {
      clearFiles()
      state.hidden.clear()
      state.positions.clear()
      state.fileSort.clear()
      queries.clear()
      state.query = ''
    }
    const first = state.selected.length === 0
    state.selected = selected
    const keep = state.chat !== null && selected.includes(state.chat) ? state.chat : null
    go(first && selected.length === 1 ? selected[0]! : keep)
  }
  function locate(item: TelegramAttachment, host: Host) {
    if (!state.selected.includes(item.chatId) || !all.value.some(a => a.key === item.key)) return
    if (state.hidden.has(item.key)) {
      state.error = t('tgHiddenTarget')
      return
    }
    go(item.chatId, host)
    temporaryQuery = Boolean(state.query)
    state.query = ''
    state.locateKey = item.key
    state.panel = false
    state.error = ''
  }
  function openChat(item?: TelegramAttachment | null, peer?: number) {
    const target = item?.chatId ?? peer ?? state.chat
    if (target !== null && !state.selected.includes(target)) return
    if (item && state.preview === item.key) returnToPhoto = { key: item.key, order: sequence.value }
    Object.assign(state, { conversation: target, focus: item?.key ?? '', panel: true, preview: '', modal: '' })
    if (target !== null && !loaded.has(target)) void pages([target])
    reveal()
  }
  async function original(item: TelegramAttachment, signal: AbortSignal) {
    const live = () => all.value.some(a => a.key === item.key && a.fileId === item.fileId && a.canDownload)
    if (!client || !live() || signal.aborted) throw new Error('TELEGRAM_FILE_UNAVAILABLE')
    if (item.size > 32 * 1024 * 1024) throw new Error('TELEGRAM_FILE_TOO_LARGE')
    const ctrl = new AbortController()
    const abort = () => ctrl.abort()
    signal.addEventListener('abort', abort)
    transfers.add(ctrl)
    try {
      const blob = await client.readFile(item.fileId, ctrl.signal)
      if (ctrl.signal.aborted || !live()) throw new Error('TELEGRAM_FILE_UNAVAILABLE')
      return blob
    } finally {
      transfers.delete(ctrl)
      signal.removeEventListener('abort', abort)
    }
  }
  async function download(item: TelegramAttachment) {
    const run = epoch
    try {
      const blob = await original(item, new AbortController().signal)
      if (epoch !== run) return
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      downloads.add(link.href)
      link.download = item.name
      link.click()
      setTimeout(() => { if (downloads.delete(link.href)) URL.revokeObjectURL(link.href) }, 30000)
    } catch (e) { if (run === epoch) state.error = explain(e) }
  }
  const view = (item: TelegramAttachment, order?: TelegramAttachment[]) => {
    if (!item.canDownload) return
    if (!isMedia(item)) { void download(item); return }
    if (!state.preview) {
      const source = order ?? (state.panel ? all.value.filter(a => a.chatId === item.chatId) : attachments.value)
      const keys = source.filter(a => isMedia(a) && a.canDownload &&
        (!item.albumId || (item.chatId === a.chatId && item.albumId === a.albumId))).map(a => a.key)
      sequence.value = keys.includes(item.key) ? [...new Set(keys)] : [item.key]
    }
    state.preview = item.key
  }
  // Only the visible conversation is open. Loading a folder or thumbnails is passive.
  watch(() => state.active && state.panel && !state.preview && !state.modal ? state.conversation : null,
    (id, _, cleanup) => {
      const td = client
      if (!td || id === null || !state.selected.includes(id)) return
      void td.send({ '@type': 'openChat', chat_id: id }).catch(() => {})
      cleanup(() => { if (td === client) void td.send({ '@type': 'closeChat', chat_id: id }).catch(() => {}) })
    })
  watch(all, entries => {
    if (returnToPhoto && !entries.some(a => a.key === returnToPhoto?.key && a.canDownload)) returnToPhoto = null
    if (state.preview && !entries.some(a => a.key === state.preview && a.canDownload)) state.preview = ''
  })
  return reactive({
    ...toRefs(state), connected, chats, chosen, messages, attachments, viewerItems, title, caption, explain,
    accountName: computed(() => current()?.accountName || ''),
    label: computed(() => title(state.chat)), conversationLabel: computed(() => title(state.conversation)),
    split: computed(() => state.wide && state.panel && !state.expanded),
    full: computed(() => state.panel && (!state.wide || state.expanded)),
    hasMoreChats: computed(() => current()?.hasMoreChats ?? false),
    hasMoreMessages: computed(() => state.conversation !== null && !!current()?.hasMore(state.conversation)),
    hasMore: computed(() => ids.value.some(id => current()?.hasMore(id))),
    loadingMessages: computed(() => state.conversation !== null && reading.has(state.conversation)),
    loadingHistory: computed(() => reading.size > 0),
    loadMore: () => pages(ids.value.filter(id => history?.hasMore(id))),
    loadMoreMessages: () => state.conversation === null ? Promise.resolve() : pages([state.conversation]),
    loadMoreChats, go, locate, openSource, openChat, reveal, applySelection, view, original, download,
    thumbnail: thumbs.url, leave, connect, disconnect,
    submit: (value: string) => authAction(c => c.submit(value)),
    requestQr: () => authAction(c => c.requestQr()),
  })
}

export type TelegramSession = ReturnType<typeof createTelegramSession>
const source: InjectionKey<TelegramSession> = Symbol('Telegram')
export const useTelegramOptional = () => inject(source, null)
export function useTelegram() {
  const tg = useTelegramOptional()
  if (!tg) throw new Error('No Telegram source')
  return tg
}

export function provideTelegram(loggedIn: boolean, onNavigate: () => void) {
  const tg = createTelegramSession({
    apiId: Number(import.meta.env.VITE_QSPACE_TELEGRAM_API_ID),
    apiHash: import.meta.env.VITE_QSPACE_TELEGRAM_API_HASH ?? '',
    factory: async options => (await import('./web')).createTelegramWebClient(options),
    onNavigate,
  })
  provide(source, tg)
  let disposed = false
  let off: (() => void) | undefined
  const resize = () => {
    tg.phone = window.innerWidth <= 768
    const wide = window.innerWidth >= 990
    if (wide !== tg.wide && tg.active && tg.chat !== null) {
      tg.panel = wide
      tg.expanded = false
      if (wide) tg.reveal()
    }
    tg.wide = wide
  }
  const reset = () => { void tg.disconnect() }
  const storage = (event: StorageEvent) => {
    if (event.key === null || ['token', 'currentUser'].includes(event.key)) reset()
  }
  onMounted(async () => {
    if (import.meta.env.VITE_QSPACE_TELEGRAM_CLOUD_ENABLED !== '1'
        || !loggedIn || Capacitor.isNativePlatform() || '__TAURI_INTERNALS__' in window) return
    const enabled = await telegramAllowed(true, loggedIn,
      () => request<Flag>('/integrations/telegram', { skipAuthRedirect: true }))
    if (!enabled || disposed) return
    tg.canConnect = true
    resize()
    off = onAuthChanged(reset)
    window.addEventListener('resize', resize)
    window.addEventListener('storage', storage)
    window.addEventListener('pagehide', reset)
  })
  onBeforeUnmount(() => {
    disposed = true
    off?.()
    window.removeEventListener('resize', resize)
    window.removeEventListener('storage', storage)
    window.removeEventListener('pagehide', reset)
    reset()
  })
  return tg
}
