// @vitest-environment jsdom
import { DOMWrapper, mount, type VueWrapper } from '@vue/test-utils'
import { nextTick, reactive } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runBackHandlers } from '../../composables/useBackHandler'
import { useI18n } from '../../composables/useI18n'
import type { TelegramMessage } from '../../telegram/history'
import TelegramLayer from './TelegramLayer.vue'
import TelegramChatChoice from './TelegramChatChoice.vue'

vi.mock('../../telegram/context', () => ({ useTelegram: () => tg }))

function session() {
  const chats = [
    { id: 1, title: 'One', kind: 'private' },
    { id: -2, title: 'Two', kind: 'group' },
  ]
  return reactive({
    active: true,
    phone: true,
    connected: true,
    wide: false,
    panel: false,
    expanded: false,
    chosen: chats,
    chats,
    selected: [1],
    chat: null as number | null,
    conversation: null as number | null,
    label: 'Telegram',
    conversationLabel: 'Chats',
    host: 'media',
    focus: '',
    preview: '',
    modal: '',
    auth: { step: 'phone', link: '' },
    loading: false,
    loadingChats: false,
    messages: [] as TelegramMessage[],
    error: '',
    go: vi.fn(),
    openChat: vi.fn(),
    applySelection: vi.fn(),
    reveal: vi.fn(),
    submit: vi.fn(),
    requestQr: vi.fn(),
    disconnect: vi.fn(),
    view: vi.fn(),
    thumbnail: vi.fn(),
  })
}
let tg: ReturnType<typeof session>
const mounted: VueWrapper[] = []
function layer() {
  const wrapper = mount(TelegramLayer, {
    props: { drawerOpen: false },
    attachTo: document.body,
    global: { stubs: { QrcodeCanvas: true } },
  })
  mounted.push(wrapper)
  return new DOMWrapper(document.body)
}

beforeEach(() => {
  tg = session()
})
afterEach(() => {
  while (mounted.length) mounted.pop()?.unmount()
  useI18n().setLocale('ru')
})

describe('Telegram panels', () => {
  it('chooses a conversation without changing the media filter, and closes with Back', async () => {
    tg.panel = true
    const w = layer()
    await nextTick()
    expect(w.find('.tg-chat header button').exists()).toBe(false)
    expect(w.get('.tg-chat').attributes('data-winter-frost')).toBeDefined()
    await w.get('.tg-chat [data-peer-id="-2"]').trigger('click')
    expect(tg.openChat).toHaveBeenCalledWith(null, -2)
    expect(tg.go).not.toHaveBeenCalled()
    expect(runBackHandlers()).toBe(true)
    expect(tg.panel).toBe(false)
  })

  it('tracks the finger on the grip, dismisses on an outside tap and resets only after closing', async () => {
    vi.useFakeTimers()
    try {
      const w = layer()
      await nextTick()
      const grip = w.get('[data-tg-pull]')
      const touch = (clientX: number) => ({ clientX, clientY: 100, identifier: 1 })
      await grip.trigger('touchstart', { touches: [touch(300)] })
      await grip.trigger('touchmove', { touches: [touch(130)] })
      expect(w.get<HTMLElement>('.tg-track').element.style.transform).toContain('-170px')
      await grip.trigger('touchend', { touches: [], changedTouches: [touch(130)] })
      expect(tg.panel).toBe(true)
      tg.conversation = -2
      await vi.advanceTimersByTimeAsync(350)
      await w.get('.tg-veil').trigger('click')
      expect(tg.panel).toBe(false)
      expect(tg.conversation).toBe(-2)
      await vi.advanceTimersByTimeAsync(250)
      expect(tg.conversation).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not intercept vertical scrolling, short gestures or previews', async () => {
    const w = layer()
    await nextTick()
    const grip = w.get('[data-tg-pull]')
    for (const [x, y] of [
      [190, 230],
      [178, 100],
    ]) {
      const touch = { clientX: 200, clientY: 100, identifier: 1 }
      const end = { ...touch, clientX: x, clientY: y }
      await grip.trigger('touchstart', { touches: [touch] })
      await grip.trigger('touchmove', { touches: [end] })
      await grip.trigger('touchend', { touches: [], changedTouches: [end] })
      expect(tg.panel).toBe(false)
    }
    tg.preview = 'sample'
    await nextTick()
    expect(w.find('[data-tg-pull]').exists()).toBe(false)
  })

  it('loads no hidden previews and opens only allowed attachments on their own key', async () => {
    tg.chat = tg.conversation = 1
    const item = {
      key: '1:2',
      chatId: 1,
      messageId: 2,
      fileId: 3,
      thumbnailId: 4,
      kind: 'photo' as const,
      name: 'pic.jpg',
      size: 100,
      mime: 'image/jpeg',
      date: 1700000000,
      canDownload: true,
    }
    tg.messages = [{ id: 2, chatId: 1, author: 'Alex', text: 'post', date: item.date, attachments: [item] }]
    const w = layer()
    await nextTick()
    expect(tg.thumbnail).not.toHaveBeenCalled()
    tg.panel = true
    await nextTick()
    await w.get('[data-attachment="1:2"]').trigger('click')
    expect(tg.view).toHaveBeenCalledWith(item)
    tg.messages[0]!.restricted = true
    await nextTick()
    expect(w.find('[data-attachment]').exists()).toBe(false)
    expect(w.get('.chat-msg-text').text()).not.toContain('post')
  })

  it('opens the picker from the header, switches within the host and clears the filter', async () => {
    const choice = mount(TelegramChatChoice)
    mounted.push(choice)
    const w = layer()
    await choice.get('[data-tg-choice]').trigger('click')
    await w.get('.tg-dialog [data-peer-id="1"]').trigger('click')
    expect(tg.go).toHaveBeenCalledWith(1, 'media')
    await w.get('.tg-dialog footer button').trigger('click')
    expect(tg.go).toHaveBeenCalledWith(null, 'media')
  })

  it('keeps selection in a draft across filtering and applies numeric IDs only on confirmation', async () => {
    tg.modal = 'pick'
    const w = layer()
    await w.get('[type="search"]').setValue('two')
    await w.get('[data-peer-id="-2"] input').setValue(true)
    expect(tg.selected).toEqual([1])
    await w.get('.tg-dialog footer .ui-button--primary').trigger('click')
    expect(tg.applySelection).toHaveBeenCalledWith([1, -2])
  })

  it('retains a password verbatim only for submission and clears it when changing steps or closing', async () => {
    tg.active = false
    tg.connected = false
    tg.modal = 'auth'
    tg.auth.step = 'password'
    const w = layer()
    expect(w.find('.tg-chat').exists()).toBe(false)
    const field = w.get<HTMLInputElement>('input[type="password"]')
    await field.setValue(' sample ')
    await field.trigger('keydown', { key: 'Enter' })
    expect(tg.submit).toHaveBeenCalledWith(' sample ')
    expect(field.element.isConnected).toBe(true)
    expect(w.get<HTMLInputElement>('input[type="password"]').element === field.element).toBe(true)
    expect(field.element.value).toBe('')
    await field.setValue('sample')
    tg.auth.step = 'emailCode'
    await nextTick()
    expect(w.get<HTMLInputElement>('input').element.value).toBe('')
    const next = w.get<HTMLInputElement>('input')
    await next.setValue('sample')
    tg.modal = ''
    expect(next.element.value).toBe('')
  })

  it('offers QR sign-in in English and renders a local QR without external images', async () => {
    useI18n().setLocale('en')
    tg.modal = 'auth'
    const w = layer()
    const qr = w.findAll('footer button').find((button) => button.text().includes('QR'))
    await qr?.trigger('click')
    expect(tg.requestQr).toHaveBeenCalledOnce()
    tg.auth.step = 'qr'
    tg.auth.link = 'sample'
    await nextTick()
    expect(w.find('qrcode-canvas-stub').exists()).toBe(true)
    expect(w.find('img').exists()).toBe(false)
  })

  it('keeps the read-only conversation expandable on desktop and handles Escape', async () => {
    tg.phone = false
    tg.wide = true
    tg.panel = true
    tg.conversation = 1
    const w = layer()
    await w.get('.tg-chat header button').trigger('click')
    expect(tg.expanded).toBe(true)
    expect(tg.reveal).toHaveBeenCalled()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(tg.panel).toBe(false)
    expect(tg.expanded).toBe(false)
  })
})
