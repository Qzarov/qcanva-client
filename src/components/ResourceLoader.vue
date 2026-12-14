<script lang="ts">
// The template resolver can swap to a second loading view during one Vue patch.
let handoffTime: number | undefined

function elapsed(root: Element | null) {
  const time = root?.querySelector('.startup-whole')?.getAnimations?.()[0]?.currentTime
  return typeof time === 'number' ? time : undefined
}
</script>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from '../composables/useI18n'

const { t } = useI18n()
const screen = ref<HTMLElement | null>(null)

onMounted(() => {
  // On a direct link, continue the frame painted before Vue started.
  const startup = document.getElementById('q-startup')
  const time = elapsed(startup) ?? handoffTime
  if (time !== undefined && screen.value) {
    for (const animation of screen.value.getAnimations({ subtree: true })) animation.currentTime = time
  }
  startup?.remove()
})

onBeforeUnmount(() => {
  handoffTime = elapsed(screen.value)
  queueMicrotask(() => { handoffTime = undefined })
})
</script>

<template>
  <div ref="screen" class="q-loading-screen resource-loader" role="status" :aria-label="t('loadingDots')">
    <div class="startup-mark" aria-hidden="true">
      <img class="startup-left" src="/qcanva-logo.png" alt="" />
      <img class="startup-right" src="/qcanva-logo.png" alt="" />
      <img class="startup-base" src="/qcanva-logo.png" alt="" />
      <svg class="startup-vortex" viewBox="0 0 512 512" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="resource-jade" x1="0%" y1="30%" x2="100%" y2="65%">
            <stop stop-color="#0a584a" />
            <stop offset=".25" stop-color="#129575" />
            <stop offset=".51" stop-color="#4df691" />
            <stop offset=".78" stop-color="#087851" />
            <stop offset="1" stop-color="#0c443e" />
          </linearGradient>
          <linearGradient id="resource-glint">
            <stop stop-color="#21a48a" />
            <stop offset=".44" stop-color="#92ffbd" />
            <stop offset=".66" stop-color="#dcfff1" />
            <stop offset="1" stop-color="#14d781" />
          </linearGradient>
        </defs>
        <g transform="translate(256 322.33) scale(1.043 1)" stroke-linejoin="round">
          <g class="startup-blade" transform="rotate(0)">
            <path class="blade-body" fill="url(#resource-jade)" stroke="#0ab180" stroke-width="3" />
            <path class="blade-bevel" fill="#003e35" opacity=".56" />
            <path class="blade-rim" stroke="url(#resource-glint)" stroke-width="5" />
            <path class="blade-crest" stroke="url(#resource-glint)" stroke-width="4" />
          </g>
          <g class="startup-blade" transform="rotate(120)">
            <path class="blade-body" fill="url(#resource-jade)" stroke="#0ab180" stroke-width="3" />
            <path class="blade-bevel" fill="#003e35" opacity=".56" />
            <path class="blade-rim" stroke="url(#resource-glint)" stroke-width="5" />
            <path class="blade-crest" stroke="url(#resource-glint)" stroke-width="4" />
          </g>
          <g class="startup-blade" transform="rotate(240)">
            <path class="blade-body" fill="url(#resource-jade)" stroke="#0ab180" stroke-width="3" />
            <path class="blade-bevel" fill="#003e35" opacity=".56" />
            <path class="blade-rim" stroke="url(#resource-glint)" stroke-width="5" />
            <path class="blade-crest" stroke="url(#resource-glint)" stroke-width="4" />
          </g>
        </g>
      </svg>
      <img class="startup-whole" src="/qcanva-logo.png" alt="" />
    </div>
    <span class="startup-word" role="img" aria-label="QSpace">
      <span class="startup-letters" aria-hidden="true"><span>Q</span><span>S</span><span>p</span><span>a</span><span>c</span><span>e</span></span>
    </span>
  </div>
</template>
