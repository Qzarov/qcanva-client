import { onBeforeUnmount, onMounted, onUnmounted } from 'vue'
import { planetEnabled } from './planet'

declare global {
  interface Window {
    qSpaceFlight?: (host: HTMLElement, previous?: HTMLElement) => boolean
  }
}

type Kind = 'screen' | 'section'
// Only consecutive screens in one Vue patch count as a handoff. Later
// navigation can fade in normally while the previous exit runs to completion.
let handoff: { node: HTMLElement, opacity: number } | undefined

// The route's v-if unmounts the entire loader, including any nested Transition.
// Measure before layout changes, then let the same image keep playing over the
// new content. No extra fetch, rewind, or wait for the rest of the orbit.
export function useLoaderFade(kind: Kind, element: () => HTMLElement | null) {
  const previous = kind === 'screen' ? handoff : undefined
  if (previous) handoff = undefined
  let exit: (() => void) | undefined

  onMounted(() => {
    if (previous && previous.opacity < 1) {
      element()?.animate?.([{ opacity: previous.opacity }, { opacity: 1 }], { duration: 200, easing: 'ease-out' })
    }
  })

  onBeforeUnmount(() => {
    if (!planetEnabled() || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const node = element()
    if (!node?.isConnected || !node.animate) return
    const opacity = Number(getComputedStyle(node).opacity)
    const { left, top, width, height } = node.getBoundingClientRect()
    if (!width || !height || opacity <= 0) return

    const current = { node, opacity }
    if (kind === 'screen') handoff = current
    exit = () => {
      if (kind === 'screen') {
        if (handoff !== current) return
        handoff = undefined
      }
      node.setAttribute('aria-hidden', 'true')
      node.style.pointerEvents = 'none'
      node.style.animation = 'none'
      node.style.transition = 'none'
      if (kind === 'section') {
        Object.assign(node.style, {
          position: 'fixed', left: left + 'px', top: top + 'px', margin: '0',
          width: width + 'px', height: height + 'px', zIndex: '1',
        })
      }
      document.body.appendChild(node)
      node.classList.add('flight-exit')
      const fade = node.animate([{ opacity }, { opacity: 0 }], {
        duration: kind === 'screen' ? 940 : 560, easing: 'cubic-bezier(.4, 0, .6, 1)', fill: 'both',
      })
      fade.oncancel = fade.onfinish = () => node.remove()
    }
  })
  onUnmounted(() => exit?.())
  return previous?.node
}
