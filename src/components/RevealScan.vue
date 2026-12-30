<script setup lang="ts">
import { ref, watch } from 'vue'
import { feedBoxes, scanPainter, type ScanBox } from '../brand/revealScan'

const props = defineProps<{ viewport?: HTMLElement | null }>()
const canvas = ref<HTMLCanvasElement | null>(null)

watch([canvas, () => props.viewport], ([layer, viewport], _, cleanup) => {
  if (!layer || viewport === null || !window.ResizeObserver) return
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const host = viewport ?? layer
  let ctx: CanvasRenderingContext2D | null = null
  let paint: ReturnType<typeof scanPainter> | undefined
  let boxes: ScanBox[] = []
  let width = 0, height = 0, frame = 0, last = 0, dirty = true
  let visible = !window.IntersectionObserver

  function measure() {
    const origin = layer!.getBoundingClientRect()
    width = layer!.clientWidth
    height = layer!.clientHeight
    if (width < 24 || height < 24) return []
    if (!viewport) return feedBoxes(width, height)
    const result: ScanBox[] = []
    for (const el of viewport.querySelectorAll('[data-scan-pending], .pf-feed-skeleton-tile')) {
      const r = el.getBoundingClientRect()
      const x = r.left - origin.left, y = r.top - origin.top
      if (x >= width || y >= height || x + r.width <= 0 || y + r.height <= 0 || r.width < 3 || r.height < 3) continue
      if (el.classList.contains('pf-skeleton')) {
        // The existing virtual row reserves one long strip until its items arrive.
        const top = Math.max(0, y), end = Math.min(height, y + r.height)
        for (let row = top; row < end; row += 162)
          for (let col = 0; col < r.width; col += 162)
            result.push({ x: x + col, y: row, width: Math.min(160, r.width - col), height: Math.min(160, end - row) })
      } else result.push({ x, y, width: r.width, height: r.height })
    }
    return result
  }

  function draw(now: number) {
    frame = 0
    if (motion.matches || !visible || document.hidden) {
      boxes = []
      if (ctx) ctx.clearRect(0, 0, width, height)
      return
    }
    if (!dirty && now - last < 32) return schedule()
    // WAAPI does not mutate style at the end of the FLIP. Remeasure after
    // either finish or cancel, never cache a mid-zoom rectangle over a photo.
    const wall = viewport?.querySelector('.pf-sizer')
    if (wall?.getAnimations?.().some(a => a.id === 'zoom-layer' && a.playState === 'running')) {
      ctx?.clearRect(0, 0, width, height)
      dirty = true
      return schedule()
    }
    if (dirty) {
      dirty = false
      boxes = measure()
      if (!boxes.length) {
        // Do not retain a viewport-sized backing store in a settled media wall.
        if (layer!.width) layer!.width = 0
        return
      }
      const dpr = Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(1450000 / (width * height)))
      const w = Math.round(width * dpr), h = Math.round(height * dpr)
      if (layer!.width !== w || layer!.height !== h) {
        layer!.width = w
        layer!.height = h
      }
      ctx ??= layer!.getContext('2d')
      if (!ctx) return
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      paint ??= scanPainter(ctx)
    }
    if (!ctx || !paint || !boxes.length) return
    ctx.clearRect(0, 0, width, height)
    paint(now / 1000, width, height, boxes, Boolean(viewport))
    last = now
    schedule()
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(draw)
  }
  function invalidate() { dirty = true; schedule() }

  const resize = new ResizeObserver(invalidate)
  resize.observe(host)
  const intersection = window.IntersectionObserver && new IntersectionObserver(([entry]) => {
    visible = Boolean(entry?.isIntersecting)
    invalidate()
  })
  intersection?.observe(host)
  const changes = new MutationObserver(invalidate)
  if (viewport) {
    changes.observe(viewport, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'data-scan-pending'] })
    viewport.addEventListener('scroll', invalidate, { passive: true })
  }
  motion.addEventListener?.('change', invalidate)
  document.addEventListener('visibilitychange', invalidate)
  invalidate()
  cleanup(() => {
    cancelAnimationFrame(frame)
    resize.disconnect()
    intersection?.disconnect()
    changes.disconnect()
    viewport?.removeEventListener('scroll', invalidate)
    motion.removeEventListener?.('change', invalidate)
    document.removeEventListener('visibilitychange', invalidate)
  })
}, { flush: 'post' })
</script>

<template>
  <canvas ref="canvas" class="reveal-scan" :class="{ 'reveal-wall': viewport }" aria-hidden="true" />
</template>

<style scoped>
.reveal-scan {
  display: block;
  width: 100%;
  height: clamp(190px, calc(76dvh - 146px), 520px);
  pointer-events: none;
  user-select: none;
}
.reveal-wall { position: absolute; inset: 0; height: 100%; }
@media (max-width: 575px) {
  .reveal-scan:not(.reveal-wall) { height: clamp(226px, 46dvh, 394px); }
}
@media (prefers-reduced-motion: no-preference) {
  .reveal-scan { animation: scan-appear 280ms cubic-bezier(.23, 1, .32, 1) both; }
  @keyframes scan-appear { from { opacity: 0; } }
}
@media (prefers-reduced-motion: reduce) { .reveal-scan { display: none; } }
</style>
