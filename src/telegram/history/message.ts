import type { TelegramHistoryLabels } from './labels'

/** JSON boundary of TDLib. Only the fields used by the three views survive projection. */
export type TdObject = Record<string, any>

export interface TelegramMessage {
  id: number
  chatId: number
  author: string
  text: string
  /** Unix seconds, as supplied by TDLib. */
  date: number
  /** TDLib int64, scoped to this chat. */
  albumId?: string
  attachments: TelegramAttachment[]
  restricted?: boolean
}

export interface TelegramAttachment {
  key: string
  chatId: number
  messageId: number
  albumId?: string
  fileId: number
  thumbnailId?: number
  kind: 'photo' | 'video' | 'document' | 'audio'
  name: string
  size: number
  mime: string
  /** Unix seconds. */
  date: number
  canDownload: boolean
}

type Identity = Pick<TelegramMessage, 'chatId' | 'id' | 'date' | 'albumId'>
type Body = Pick<TelegramMessage, 'text' | 'attachments' | 'restricted'>

export interface Entry {
  data: Identity & Body
  senderUserId?: number
  senderChatId?: number
  outgoing: boolean
  signature: string
}

export function restrictedBody(labels: TelegramHistoryLabels): Body {
  return { text: labels.restricted, attachments: [], restricted: true }
}

function safeName(input: unknown, fallback: string): string {
  if (typeof input !== 'string') return fallback
  const name = input.split(/[/\\]/).pop()?.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim()
  return name && name !== '.' && name !== '..' ? name : fallback
}

function validFile(file: TdObject | undefined): file is TdObject {
  return Boolean(file && Number.isSafeInteger(file.id) && file.id > 0)
}

function attachment(
  message: Identity, kind: TelegramAttachment['kind'], file: TdObject | undefined,
  thumbnail: TdObject | undefined, media: TdObject, defaultMime: string, extension: string,
): TelegramAttachment[] {
  if (!validFile(file)) return []
  const { id, chatId, albumId, date } = message
  const size = file.size || file.expected_size
  return [{
    // Identity is per source message. The file IDs are version-specific handles.
    key: chatId + ':' + id,
    chatId, messageId: id, albumId, date, kind, fileId: file.id,
    thumbnailId: validFile(thumbnail) && thumbnail.id !== file.id ? thumbnail.id : undefined,
    name: safeName(media.file_name, kind + '-' + id + extension),
    size: Number.isSafeInteger(size) && size > 0 ? size : 0,
    mime: media.mime_type || defaultMime,
    canDownload: file.local?.can_be_downloaded === true || file.local?.is_downloading_completed === true,
  }]
}

function attachments(message: Identity, content: TdObject): TelegramAttachment[] {
  switch (content['@type']) {
    case 'messagePhoto': {
      const sizes: TdObject[] = content.photo?.sizes ?? []
      const area = (size: TdObject) => (size.width || 0) * (size.height || 0)
      const ordered = sizes.filter(size => validFile(size.photo)).sort((a, b) => area(a) - area(b))
      const full = ordered[ordered.length - 1]
      // A lone full-resolution photo is never its own thumbnail.
      const small = ordered[0]
      const preview = small && full && area(small) < area(full) ? small.photo : undefined
      return attachment(message, 'photo', full?.photo, preview, {}, 'image/jpeg', '.jpg')
    }
    case 'messageVideo':
      return attachment(message, 'video', content.video?.video, content.video?.thumbnail?.file,
        content.video, 'video/mp4', '.mp4')
    case 'messageVideoNote':
      return attachment(message, 'video', content.video_note?.video, content.video_note?.thumbnail?.file,
        content.video_note, 'video/mp4', '.mp4')
    case 'messageAudio':
      return attachment(message, 'audio', content.audio?.audio, content.audio?.album_cover_thumbnail?.file,
        content.audio, 'audio/mpeg', '.mp3')
    case 'messageVoiceNote':
      return attachment(message, 'audio', content.voice_note?.voice, undefined, content.voice_note, 'audio/ogg', '.ogg')
    case 'messageDocument':
      return attachment(message, 'document', content.document?.document, content.document?.thumbnail?.file,
        content.document, 'application/octet-stream', '')
    default:
      return []
  }
}

export function body(message: Identity, content: TdObject, labels: TelegramHistoryLabels): Body {
  const type = content['@type']
  if (content.is_secret || content.has_spoiler || type === 'messagePaidMedia' ||
    type?.startsWith('messageExpired') || content.is_paid || content.self_destruct_type) {
    return restrictedBody(labels)
  }
  const formatted = type === 'messageText' ? content.text : content.caption
  // The read-only views have no reveal control for spoilers.
  if (formatted?.entities?.some((e: TdObject) => e.type?.['@type'] === 'textEntityTypeSpoiler')) return restrictedBody(labels)
  const files = attachments(message, content)
  return {
    text: formatted?.text || (files.length ? '' : labels.unsupported),
    attachments: files,
  }
}

export function project(raw: TdObject, protectedChat: boolean, labels: TelegramHistoryLabels, edit?: TdObject): Entry {
  // Old and current TDLib versions expose different time-to-live indicators.
  const restricted = protectedChat || raw.can_be_saved !== true || raw.restriction_reason ||
    raw.restriction_info || raw.is_content_secret || raw.self_destruct_type || raw.self_destruct_in > 0 ||
    raw.ttl > 0 || raw.ttl_expires_in > 0 || raw.auto_delete_in > 0 || raw.is_paid_star_suggested_post ||
    raw.is_paid_gram_suggested_post || raw.ephemeral_content || raw.ephemeral_message_id
  const album = String(raw.media_album_id ?? 0)
  const identity: Identity = {
    chatId: raw.chat_id, id: raw.id, date: raw.date,
    albumId: /^-?[1-9]\d*$/.test(album) ? album : undefined,
  }
  return {
    data: { ...identity, ...(restricted ? restrictedBody(labels) : body(identity, edit ?? raw.content, labels)) },
    senderUserId: raw.sender_id?.user_id,
    senderChatId: raw.sender_id?.chat_id,
    outgoing: raw.is_outgoing === true,
    signature: raw.author_signature || '',
  }
}
