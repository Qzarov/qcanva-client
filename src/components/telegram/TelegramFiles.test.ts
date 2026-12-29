// @vitest-environment jsdom
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { nextTick, reactive } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TelegramAttachment } from '../../telegram/history'
import TelegramFiles from './TelegramFiles.vue'

const source = vi.hoisted(() => ({ session: {} as Record<string, unknown> }))
vi.mock('../../telegram/context', () => ({ useTelegram: () => source.session }))
enableAutoUnmount(afterEach)

const photo: TelegramAttachment = {
  key: '31:1', chatId: 31, messageId: 1, fileId: 44, name: 'Lake.jpg',
  thumbnailId: 16, kind: 'photo', size: 3000, mime: 'image/jpeg', date: 100, canDownload: true,
}
const documentFile: TelegramAttachment = {
  ...photo, key: '31:2', messageId: 2, name: 'Route.pdf', thumbnailId: undefined,
  kind: 'document', mime: 'application/pdf', date: 90, fileId: 47,
}
const peer = { id: 31, title: 'Family', kind: 'group' }

function session() {
  return reactive({
    active: true, connected: true, chat: null as number | null, phone: false, full: false,
    panel: false, modal: '', preview: '', label: 'Family', query: '', error: '',
    loadingHistory: false, hasMore: true, chosen: [peer, { ...peer, id: 32, title: 'Sports' }],
    hidden: new Set<string>(), fileSort: new Map(), positions: new Map<string, number>(),
    get attachments() { return [photo, documentFile].filter(item => !this.hidden.has(item.key)) },
    thumbnail: vi.fn((item: TelegramAttachment): string => item.thumbnailId ? 'blob:local-preview' : ''),
    caption: (item: TelegramAttachment) => item.key === photo.key ? 'Canoe' : '',
    view: vi.fn(), download: vi.fn(), go: vi.fn(), openChat: vi.fn(), loadMore: vi.fn(),
  })
}
let tg: ReturnType<typeof session>
beforeEach(() => {
  tg = session()
  source.session = tg
})
function render(mode: 'grid' | 'table' = 'grid') {
  return mount(TelegramFiles, {
    props: { showExpand: true, viewMode: mode }, attachTo: document.body,
    global: { stubs: { WinterGarland: true } },
  })
}

describe('TelegramFiles', () => {
  it('lists only selected chat folders at the root and preserves desktop selection and double click', async () => {
    const wrapper = render()
    expect(wrapper.findAll('.q-tile.subfolder-card')).toHaveLength(2)
    expect(wrapper.text()).not.toContain('Lake.jpg')
    const tile = wrapper.get('.subfolder-card')
    await tile.trigger('click')
    expect(tg.go).not.toHaveBeenCalled()
    expect(tile.attributes('data-selected')).toBe('true')
    await tile.trigger('dblclick')
    expect(tg.go).toHaveBeenCalledWith(31, 'files')
    await wrapper.get('[data-s2-input]').setValue('sport')
    expect(tg.query).toBe('sport')
    expect(wrapper.findAll('.subfolder-card')).toHaveLength(1)
    expect(wrapper.get('.subfolder-card').text()).toContain('Sports')
    expect(tg.loadMore).not.toHaveBeenCalled()
    await wrapper.get('[data-sidebar-expand-btn]').trigger('click')
    expect(wrapper.emitted('expand')).toHaveLength(1)
    await wrapper.get('[data-view-mode="table"]').trigger('click')
    expect(wrapper.emitted('view-mode')).toEqual([['table']])
  })

  it('keeps mobile navigation in the existing header and filters files by caption locally', async () => {
    tg.phone = true
    tg.chat = 31
    const wrapper = render()
    expect(wrapper.find('.ws-header > .tg-chat-slot').exists()).toBe(true)
    expect(wrapper.find('[data-tg-chat]').exists()).toBe(false)
    expect(wrapper.findAll('.canvas-card')).toHaveLength(2)
    await nextTick()
    expect(wrapper.get('img[data-tile-preview]').attributes('src')).toBe('blob:local-preview')
    await wrapper.get('[data-s2-input]').setValue('canoe')
    expect(wrapper.findAll('.canvas-card')).toHaveLength(1)
    expect(wrapper.get('.canvas-card').text()).toContain('Lake')
    await wrapper.get('.canvas-card').trigger('keydown.enter')
    expect(tg.view).toHaveBeenCalledWith(photo, expect.arrayContaining([photo]))
    await wrapper.get('[data-tg-choice]').trigger('click')
    expect(tg.modal).toBe('quick')
  })

  it('uses a read-only Explorer menu with chat, local hiding and recovery', async () => {
    tg.chat = 31
    const wrapper = render()
    await wrapper.get('.canvas-card .card-manage').trigger('click')
    const menu = wrapper.get('[data-explorer-context-menu]')
    expect(menu.find('[data-ctx-action="delete"]').exists()).toBe(false)
    expect(menu.find('[data-ctx-action="move"]').exists()).toBe(false)
    await menu.get('[data-ctx-action="chat"]').trigger('click')
    expect(tg.openChat).toHaveBeenCalledWith(photo)
    await wrapper.get('.canvas-card').trigger('contextmenu')
    await wrapper.get('[data-ctx-action="hide"]').trigger('click')
    expect(tg.hidden.has(photo.key)).toBe(true)
    expect(wrapper.findAll('.canvas-card')).toHaveLength(1)
    await wrapper.get('[data-tg-restore]').trigger('click')
    expect(wrapper.findAll('.canvas-card')).toHaveLength(2)
  })

  it('uses the native table without publishing drag data and restores the scroll position per folder', async () => {
    tg.chat = 31
    tg.positions.set('files:31', 250)
    const wrapper = render('table')
    await nextTick()
    const main = wrapper.get('main.dashboard').element as HTMLElement
    expect(main.scrollTop).toBe(250)
    const row = wrapper.get('.exp-row')
    const drag = new Event('dragstart', { bubbles: true, cancelable: true })
    row.element.dispatchEvent(drag)
    expect(drag.defaultPrevented).toBe(true)
    await row.get('[data-row-menu-btn]').trigger('click')
    await wrapper.get('[data-ctx-action="download"]').trigger('click')
    expect(tg.download).toHaveBeenCalledWith(photo)
    main.scrollTop = 310
    await wrapper.get('main.dashboard').trigger('scroll')
    tg.chat = null
    await nextTick()
    expect(tg.positions.get('files:31')).toBe(310)
    expect(main.scrollTop).toBe(0)
    expect(wrapper.findAll('[data-row-kind="folder"]')).toHaveLength(2)
  })

  it('sorts locally and closes the desktop popup on escape or outside interaction', async () => {
    tg.chat = 31
    const wrapper = render()
    const sort = wrapper.get('[data-sort-menu-trigger]')
    await sort.trigger('click')
    await wrapper.get('[data-sort-option="updated-asc"]').trigger('click')
    expect(wrapper.get('.canvas-card').text()).toContain('Route')
    await sort.trigger('click')
    await sort.trigger('keydown', { key: 'Escape' })
    expect(wrapper.find('[data-sort-menu]').exists()).toBe(false)
    await sort.trigger('click')
    await wrapper.get('.canvas-card').trigger('pointerdown')
    expect(wrapper.find('[data-sort-menu]').exists()).toBe(false)
  })

  it('never renders an external thumbnail location', async () => {
    tg.chat = 31
    tg.thumbnail.mockReturnValue('https://external.invalid/file')
    const wrapper = render()
    await nextTick()
    expect(wrapper.find('img[data-tile-preview]').exists()).toBe(false)
    expect(wrapper.find('a[href]').exists()).toBe(false)
    expect(wrapper.find('input[type="file"]').exists()).toBe(false)
  })

  it('exposes loading and errors without starting a search against the hub', async () => {
    tg.chat = 31
    tg.error = 'Try again'
    const wrapper = render()
    expect(wrapper.get('[role="alert"]').text()).toContain('Try again')
    await wrapper.get('.folder-files-more').trigger('click')
    expect(tg.loadMore).toHaveBeenCalledOnce()
    tg.loadingHistory = true
    await nextTick()
    expect(wrapper.get('.folder-files-more').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-tg-chat]').trigger('click')
    expect(tg.openChat).toHaveBeenCalled()
  })
})
