import { ref } from 'vue'

export interface ToastAction {
  label: string
  onClick: () => void
}

export interface Toast {
  id: number
  message: string
  type: 'success' | 'error' | 'info'
  /** Toasts with the same key replace each other in place instead of stacking. */
  key?: string
  action?: ToastAction
}

export interface ToastOptions {
  key?: string
  action?: ToastAction
}

const toasts = ref<Toast[]>([])
let nextId = 0
const timers = new Map<number, ReturnType<typeof setTimeout>>()

function dismiss(id: number) {
  const timer = timers.get(id)
  if (timer) clearTimeout(timer)
  timers.delete(id)
  toasts.value = toasts.value.filter(t => t.id !== id)
}

export function useToast() {
  function show(message: string, type: Toast['type'] = 'info', duration = 3500, options: ToastOptions = {}) {
    const existing = options.key ? toasts.value.find(t => t.key === options.key) : undefined
    if (existing) {
      // Same key: update the visible toast and restart its timer (no wall of toasts).
      const timer = timers.get(existing.id)
      if (timer) clearTimeout(timer)
      toasts.value = toasts.value.map(t => (t.id === existing.id
        ? { ...t, message, type, action: options.action }
        : t))
      timers.set(existing.id, setTimeout(() => dismiss(existing.id), duration))
      return existing.id
    }
    const id = nextId++
    toasts.value.push({ id, message, type, key: options.key, action: options.action })
    timers.set(id, setTimeout(() => dismiss(id), duration))
    return id
  }
  return { toasts, show, dismiss }
}
