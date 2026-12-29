export const defaultLabels = {
  saved: 'Избранное',
  self: 'Вы',
  participant: 'Участник',
  restricted: 'Просмотр этого сообщения ограничен в Telegram',
  unsupported: 'Этот тип сообщения пока не поддерживается',
  rateLimit: 'Telegram ограничил частоту запросов. Повторите позже.',
  signIn: 'Войдите в Telegram заново.',
  accessDenied: 'Нет доступа к этому чату.',
  retry: 'Не удалось получить продолжение истории. Повторите загрузку.',
  unavailable: 'Не удалось загрузить данные Telegram. Повторите попытку.',
}

export type TelegramHistoryLabels = typeof defaultLabels

export class TelegramHistoryError extends Error {
  readonly code: number
  /** Earliest allowed retry in Unix milliseconds. */
  readonly retryAt?: number

  constructor(code: number, labels: TelegramHistoryLabels = defaultLabels, retryAt?: number) {
    super(code === 429 ? labels.rateLimit : code === 401 ? labels.signIn
      : code === 403 ? labels.accessDenied : code === 0 ? labels.retry : labels.unavailable)
    this.name = 'TelegramHistoryError'
    this.code = code
    this.retryAt = retryAt
  }
}
