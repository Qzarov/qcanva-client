// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { h } from 'vue'
import { describe, expect, it } from 'vitest'
import ChatPanel from '../ChatPanel.vue'
import type { TelegramMessage } from '../../telegram/history'
import { chatRows } from './chatRows'

function message(id: number, albumId?: string, chatId = -7): TelegramMessage {
  return {
    id,
    chatId,
    date: 1760000000,
    albumId,
    text: String(id),
    author: 'Alex',
    attachments: [
      {
        key: String(id),
        fileId: id,
        messageId: id,
        chatId,
        kind: 'photo',
        date: 1760000000,
        size: 123,
        mime: 'image/jpeg',
        name: 'test.jpg',
        canDownload: true,
      },
    ],
  }
}

describe('Read-only chat history', () => {
  it('renders attachments in the original message and excludes reply and compose', () => {
    const wrapper = mount(ChatPanel, {
      props: { messages: [message(1)], canPost: false, attachedNode: null, canAttach: false },
      slots: { attachment: ({ message }) => h('b', String(message.id)) },
    })
    expect(wrapper.find('.chat-reply-btn,textarea').exists()).toBe(false)
    expect(wrapper.get('[data-mid="1"] b').text()).toBe('1')
    wrapper.unmount()
  })

  it('groups adjacent posts from the same album and chat without changing source data', () => {
    const source = [message(1, '7'), message(2, '7'), message(3), message(4, '7'), message(5, '7', -8)]
    const rows = chatRows(source)
    expect(rows.map((row) => row.id)).toEqual([1, 3, 4, 5])
    expect(rows[0]?.attachments.map((item) => item.key)).toEqual(['1', '2'])
    expect(rows[0]?.text).toBe('1\n2')
    expect(rows[0]?.authorName).toBe('Alex')
    expect(rows[0]?.createdAt).toBe(new Date(1760000000000).toISOString())
    expect(source[0]?.attachments).toHaveLength(1)
  })

  it('never groups absent and zero album IDs', () => {
    expect(chatRows([message(1), message(2), message(3, '0'), message(4, '0')])).toHaveLength(4)
  })
})
