import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useHorizontalSwipeTabs } from '../../composables/useHorizontalSwipeTabs'
import { DRAWER_EDGE_ZONE_PX } from '../../composables/useDrawerSwipePhysics'
import { useViewActivity } from '../../composables/useViewActivity'
import { registerBackHandler } from '../../composables/useBackHandler'
import { MOTION_DURATION, MOTION_EASING, prefersReducedMotion } from '../../dashboard/motion'
import { useTelegram } from '../../telegram/context'
import { hasActiveTopOverlay } from '../../ui/topLayerGuard'

// One existing dashboard underneath, one sliding surface. The empty first
// half of the track lets the normal two-tab pager stop at 0 and -50%.
export function useChatMotion(props: { drawerOpen: boolean }) {
  const tg = useTelegram()
  const { active } = useViewActivity({
    onShow: () => window.addEventListener('keydown', key),
    onHide: () => window.removeEventListener('keydown', key),
  })
  const track = ref<HTMLElement | null>(null)
  const panelEl = ref<HTMLElement | null>(null)
  const viewport = ref<HTMLElement | null>(null)
  const mobile = computed(() => tg.phone && tg.active && tg.connected && tg.chosen.length > 0)
  const index = ref(tg.panel ? 1 : 0)
  const pager = useHorizontalSwipeTabs({
    viewportEl: panelEl,
    trackEl: track,
    activeIndex: index,
    autoBind: false,
    enabled: mobile,
    onChange(i) {
      tg.panel = i === 1
      tg.expanded = false
    },
  })
  useKeyboardInsets(tg, () => active.value)
  const shown = computed(() => tg.panel || pager.phase.value !== 'idle')
  const pullOffset = ref(0)
  const scrollingFiles = ref(false)
  let placeTimer: number | undefined
  function placePull() {
    const host = viewport.value
    scrollingFiles.value = false
    if (!mobile.value || tg.host !== 'files' || !host) {
      pullOffset.value = 0
      return
    }
    const frame = host.getBoundingClientRect()
    const middle = frame.top + frame.height / 2
    const controls = Array.from(host.querySelectorAll('main.dashboard .card-manage'), (el) =>
      el.getBoundingClientRect(),
    ).filter((r) => r.width && r.right > frame.right - 52)
    // Keep the pull away from the ellipsis on the rightmost file tile.
    const fits = (offset: number) =>
      controls.every((r) => middle + offset + 30 <= r.top || middle + offset - 30 >= r.bottom)
    pullOffset.value = [0, 56, -56, 80, -80].find(fits) ?? 0
  }
  function queuePlacement(delay = 100) {
    clearTimeout(placeTimer)
    placeTimer = window.setTimeout(placePull, delay)
  }
  watch(
    () => [mobile.value, tg.host, tg.chat, tg.version, tg.modal, tg.preview, props.drawerOpen],
    () => {
      pullOffset.value = 0
      if (mobile.value) queuePlacement(300)
    },
    { flush: 'post', immediate: true },
  )
  const shade = computed(() => ({
    opacity: String(
      Math.min(
        1,
        Math.max(0, index.value - pager.dragOffsetPx.value / (panelEl.value?.clientWidth || innerWidth)),
      ) * 0.2,
    ),
    transition:
      pager.phase.value === 'settling' && !prefersReducedMotion()
        ? 'opacity 220ms cubic-bezier(.23,1,.32,1)'
        : 'none',
  }))
  let first: { x: number; y: number; id: number; locked: boolean; mouse: boolean } | null = null
  let swallowUntil = 0
  const eligible = (el: Element, x: number) => {
    if (
      !mobile.value ||
      props.drawerOpen ||
      tg.preview ||
      tg.modal ||
      x <= DRAWER_EDGE_ZONE_PX ||
      (x >= innerWidth - DRAWER_EDGE_ZONE_PX && !el.closest('[data-tg-pull]'))
    )
      return false
    if (
      !el.closest('main.dashboard,.tg-chat .chat-messages,.tg-chat .tg-peers,.tg-veil,[data-tg-pull]') ||
      el.closest(
        'header,nav,input,textarea,select,a,[contenteditable],.card-manage,[role="menu"],[role="dialog"],[data-testid="scrubber"],[data-tile-check],.dp-tile-check,[data-no-tab-swipe],.dp-top,.dp-float-sort,.explorer-ctx-menu,.dp-ctx-menu',
      )
    )
      return false
    if (
      hasActiveTopOverlay() ||
      document.querySelector(
        '.dashboard-sidebar.mobile-open,[data-floating-multiselect-bar],.ui-modal-backdrop:not([aria-hidden="true"]),[data-explorer-context-menu],.dp-ctx-menu,.pvb-pop,.dsm-sheet,.s2-pop,.is-mobile-search-expanded,.dashboard-selecting,.dashboard-marquee-active,.pv',
      )
    )
      return false
    if (window.getSelection()?.toString()) return false
    for (let n = el as HTMLElement; n && n !== viewport.value; n = n.parentElement!) {
      if (n.scrollWidth > n.clientWidth + 4 && /auto|scroll/.test(getComputedStyle(n).overflowX)) return false
    }
    return true
  }

  function cancel() {
    if (first?.locked) swallowUntil = performance.now() + 280
    first = null
    // A focus change before axis lock is still a tap. Do not start a
    // settling animation that hides its target before pointerup.
    if (pager.phase.value === 'idle') pager.reset()
    else pager.onTouchCancel()
  }
  function begin(e: TouchEvent, mouse = false) {
    swallowUntil = 0
    if (e.touches.length !== 1) {
      cancel()
      return
    }
    const t = e.touches[0]!
    if (!(e.target instanceof Element) || !eligible(e.target, t.clientX)) return
    first = { x: t.clientX, y: t.clientY, id: t.identifier, locked: false, mouse }
    pager.onTouchStart(e)
  }
  function move(e: TouchEvent) {
    if (!first) return
    const t = e.touches[0]
    if (e.touches.length !== 1 || !t || t.identifier !== first.id || tg.modal || tg.preview || props.drawerOpen) {
      cancel()
      return
    }
    if (!first.locked) {
      const dx = t.clientX - first.x,
        dy = t.clientY - first.y
      if (Math.hypot(dx, dy) < 8) return
      if (
        Math.abs(dx) <= 1.25 * Math.abs(dy) ||
        (pager.phase.value !== 'settling' && (tg.panel ? dx < 0 : dx > 0))
      ) {
        cancel()
        return
      }
      if (
        document.querySelector(
          '[data-floating-multiselect-bar],.explorer-ctx-menu,.dp-ctx-menu,.dashboard-selecting',
        )
      ) {
        cancel()
        return
      }
      first.locked = true
    }
    pager.onTouchMove(e)
  }
  function end(e: TouchEvent) {
    if (!first) return
    if (first.locked) {
      swallowUntil = performance.now() + 320
      const t = e.changedTouches[0]
      if (!t || Math.abs(t.clientX - first.x) < 26) {
        cancel()
        return
      }
    }
    first = null
    pager.onTouchEnd(e)
  }
  function blockTap(e: Event) {
    if (performance.now() < swallowUntil) {
      swallowUntil = 0
      e.preventDefault()
      e.stopImmediatePropagation()
    }
  }
  // Compact windows also support dragging with a mouse. Pass the same coordinates
  // to the same pager, without dispatching synthetic input on the page.
  function point(e: PointerEvent, up = false) {
    const t = { clientX: e.clientX, clientY: e.clientY, identifier: e.pointerId }
    return {
      target: e.target,
      touches: up ? [] : [t],
      changedTouches: [t],
      cancelable: e.cancelable,
      preventDefault: () => e.preventDefault(),
    } as unknown as TouchEvent
  }
  watch([() => active.value && mobile.value, track], ([enabled, el], _, clean) => {
    if (!enabled || !el?.parentElement) return
    const abort = new AbortController()
    const host = (viewport.value = el.parentElement)
    clean(() => {
      abort.abort()
      clearTimeout(placeTimer)
      viewport.value = null
      cancel()
    })
    const opts = { signal: abort.signal, capture: true }
    host.addEventListener('touchstart', (e) => begin(e), { ...opts, passive: true })
    host.addEventListener('touchmove', move, { ...opts, passive: false })
    host.addEventListener('touchend', end, { ...opts, passive: true })
    host.addEventListener('touchcancel', cancel, opts)
    host.addEventListener('click', blockTap, opts)
    host.addEventListener(
      'pointerdown',
      (e) => {
        swallowUntil = 0
        if (e.pointerType === 'mouse' && e.button === 0) begin(point(e), true)
      },
      opts,
    )
    host.addEventListener(
      'pointermove',
      (e) => {
        if (!first?.mouse || first.id !== e.pointerId) return
        if (!first.locked && hasActiveTopOverlay()) {
          cancel()
          return
        }
        if (!(e.buttons & 1)) {
          cancel()
          return
        }
        move(point(e))
        if (first?.locked && !host.hasPointerCapture?.(e.pointerId)) host.setPointerCapture?.(e.pointerId)
      },
      opts,
    )
    host.addEventListener(
      'pointerup',
      (e) => {
        if (first?.mouse) end(point(e, true))
      },
      opts,
    )
    host.addEventListener(
      'pointercancel',
      (e) => {
        if (e.pointerType === 'mouse') cancel()
      },
      opts,
    )
    host.addEventListener(
      'dragstart',
      (e) => {
        if (first?.mouse) e.preventDefault()
      },
      opts,
    )
    host.addEventListener(
      'selectstart',
      (e) => {
        if (first?.mouse) e.preventDefault()
      },
      opts,
    )
    // A toolbar button losing focus during pointerdown must not cancel a new drag.
    window.addEventListener('blur', cancel, { signal: abort.signal })
    window.addEventListener('resize', cancel, opts)
    window.addEventListener('resize', () => queuePlacement(), opts)
    host.addEventListener(
      'scroll',
      (e) => {
        if (
          !mobile.value ||
          tg.host !== 'files' ||
          tg.panel ||
          !(e.target instanceof Element) ||
          !e.target.closest('main.dashboard')
        )
          return
        scrollingFiles.value = true
        queuePlacement(140)
      },
      { ...opts, passive: true },
    )
    const layout = new MutationObserver((changes) => {
      if (
        tg.host === 'files' &&
        mobile.value &&
        changes.some(
          (c) =>
            c.target instanceof Element &&
            c.target.closest('main.dashboard') &&
            [...c.addedNodes, ...c.removedNodes].some(
              (n) =>
                n instanceof Element &&
                n.matches('.q-tile,.card-manage,.folder-manager-body,.folder-files,.folder-grid'),
            ),
        )
      )
        queuePlacement()
    })
    layout.observe(host, { subtree: true, childList: true })
    abort.signal.addEventListener('abort', () => layout.disconnect(), { once: true })
  })
  function key(e: KeyboardEvent) {
    if (
      e.key !== 'Escape' ||
      !tg.active ||
      tg.modal ||
      tg.preview ||
      !tg.panel ||
      props.drawerOpen ||
      e.defaultPrevented ||
      hasActiveTopOverlay()
    )
      return
    e.preventDefault()
    tg.panel = false
    tg.expanded = false
  }
  onBeforeUnmount(() => {
    clearTimeout(placeTimer)
    cancel()
  })
  watch(
    () => [mobile.value, tg.chat, tg.host],
    () => {
      cancel()
      index.value = tg.panel ? 1 : 0
      if (mobile.value && !tg.panel && tg.chat !== null) tg.reveal()
    },
    { flush: 'post' },
  )
  watch(
    () => tg.panel,
    (open) => {
      const target = open ? 1 : 0
      if (mobile.value && target !== index.value) pager.selectTab(target)
      else if (!mobile.value) index.value = target
    },
    { flush: 'sync' },
  )
  // Keep the source conversation mounted through its closing animation.
  watch(
    [() => tg.panel, pager.phase],
    ([open, phase]) => {
      if (tg.active && !open && phase === 'idle') {
        tg.conversation = tg.chat
        tg.focus = ''
      }
    },
    { flush: 'post' },
  )
  watch(
    () => active.value && mobile.value && tg.panel,
    (open, _, clean) => {
      if (open)
        clean(
          registerBackHandler(() => {
            if (tg.modal || tg.preview || props.drawerOpen || hasActiveTopOverlay()) return false
            tg.panel = false
            return true
          }),
        )
    },
    { immediate: true },
  )
  watch(
    () => active.value && tg.phone && Boolean(tg.modal),
    (open, _, clean) => {
      if (open)
        clean(
          registerBackHandler(() => {
            if (!tg.modal) return false
            tg.modal = ''
            return true
          }),
        )
    },
    { immediate: true },
  )
  watch(
    () => [tg.preview, tg.modal, props.drawerOpen],
    () => {
      if (first) cancel()
    },
  )
  // Reuse the standard modal shell on steps such as quick picker -> settings.
  // Interpolate its actual height, while fading just the new contents.
  let resize: Animation | undefined, swap: Animation | undefined
  watch(
    () => tg.modal,
    async (key, old) => {
      if (!old || !key || prefersReducedMotion()) return
      const el = document.querySelector<HTMLElement>('.tg-dialog:not([aria-hidden])')
      if (!el || typeof el.animate !== 'function') return
      const from = el.getBoundingClientRect().height
      resize?.cancel()
      swap?.cancel()
      await nextTick()
      if (!el.isConnected || tg.modal !== key) return
      const to = el.getBoundingClientRect().height
      if (Math.abs(to - from) > 1)
        resize = el.animate([{ height: from + 'px' }, { height: to + 'px' }], {
          duration: MOTION_DURATION,
          easing: MOTION_EASING,
        })
      swap = el.querySelector('.ui-modal-body')?.animate(
        [
          { opacity: 0.38, translate: '0 5px' },
          { opacity: 1, translate: 'none' },
        ],
        { duration: 180, easing: MOTION_EASING },
      )
    },
  )
  watch(
    () => tg.conversation,
    async (chat, previous) => {
      if (!previous || !chat || !tg.panel || prefersReducedMotion()) return
      await nextTick()
      const list = track.value?.querySelector<HTMLElement>('.chat-messages')
      if (!list) return
      list.setAttribute('data-switch', '')
      list.addEventListener('animationend', () => list.removeAttribute('data-switch'), { once: true })
    },
  )
  watch(
    () => tg.expanded,
    async (expanded) => {
      if (!tg.active || !tg.wide || !tg.panel || prefersReducedMotion()) return
      const panel = track.value?.querySelector<HTMLElement>('.tg-chat')
      if (!panel || typeof panel.animate !== 'function') return
      const before = panel.getBoundingClientRect()
      await nextTick()
      if (!panel.isConnected) return
      const after = panel.getBoundingClientRect()
      const left = Math.max(0, after.width - before.width)
      if (expanded && left)
        panel.animate([{ clipPath: 'inset(0 0 0 ' + left + 'px)' }, { clipPath: 'inset(0)' }], {
          duration: MOTION_DURATION,
          easing: MOTION_EASING,
        })
      panel.querySelector('.chat-panel')?.animate(
        [
          { opacity: 0.5, translate: expanded ? '12px 0' : '-12px 0' },
          { opacity: 1, translate: 'none' },
        ],
        { duration: 200, easing: MOTION_EASING },
      )
    },
  )
  return { track, panelEl, mobile, shown, shade, phase: pager.phase, pullOffset, scrollingFiles }
}

function useKeyboardInsets(tg: ReturnType<typeof useTelegram>, isActive: () => boolean) {
  watch(
    () => isActive() && tg.phone && (tg.active || Boolean(tg.modal)),
    (enabled, _, clean) => {
      if (!enabled) return
      const root = document.documentElement
      const controller = new AbortController()
      const opts = { signal: controller.signal }
      const reset = () => {
        root.classList.remove('tg-keyboard')
        for (const name of ['--tg-free', '--tg-vtop', '--tg-covered']) root.style.removeProperty(name)
      }
      let fullHeight = innerHeight,
        frame = 0
      const update = () => {
        frame = 0
        const v = window.visualViewport
        const h = Math.round(v?.height ?? innerHeight),
          top = Math.round(v?.offsetTop ?? 0)
        const editing = document.activeElement?.matches(
          'input:not([type=checkbox],[type=radio]),textarea,[contenteditable=true]',
        )
        if (!editing && innerHeight > fullHeight) fullHeight = innerHeight
        const keyboard =
          (v?.scale ?? 1) < 1.05 &&
          (innerHeight - h - top > 80 || Boolean(editing && (fullHeight - h > 80 || h < 480)))
        if (!keyboard) {
          reset()
          return
        }
        root.classList.add('tg-keyboard')
        root.style.setProperty('--tg-free', h + 'px')
        root.style.setProperty('--tg-vtop', top + 'px')
        root.style.setProperty('--tg-covered', Math.max(0, innerHeight - h - top) + 'px')
      }
      const schedule = () => {
        if (!frame) frame = requestAnimationFrame(update)
      }
      for (const target of [window.visualViewport, window]) target?.addEventListener('resize', schedule, opts)
      window.visualViewport?.addEventListener('scroll', schedule, opts)
      document.addEventListener('focusin', schedule, opts)
      document.addEventListener('focusout', schedule, opts)
      window.addEventListener(
        'orientationchange',
        () => {
          fullHeight = innerHeight
          schedule()
        },
        opts,
      )
      update()
      clean(() => {
        controller.abort()
        cancelAnimationFrame(frame)
        reset()
      })
    },
    { immediate: true },
  )
}
