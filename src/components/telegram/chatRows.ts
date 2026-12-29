import type { TelegramMessage } from '../../telegram/history'

type ChatRow = TelegramMessage & { authorName: string; createdAt: string }

// TDLib returns a separate message for each file in an album. Keep every
// attachment key so a viewer can still jump to the exact tile within the row.
export function chatRows(messages: readonly TelegramMessage[]): ChatRow[] {
  const rows: ChatRow[] = []
  for (const message of messages) {
    const last = rows[rows.length - 1]
    if (
      last &&
      message.albumId &&
      message.albumId !== '0' &&
      last.albumId === message.albumId &&
      last.chatId === message.chatId
    ) {
      last.attachments.push(...message.attachments)
      if (message.text) last.text = [last.text, message.text].filter(Boolean).join('\n')
      last.restricted ||= message.restricted
      continue
    }
    rows.push({
      ...message,
      authorName: message.author,
      createdAt: new Date(message.date * 1000).toISOString(),
      attachments: [...message.attachments],
    })
  }
  return rows
}
