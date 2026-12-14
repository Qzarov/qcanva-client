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
const mark = ref<HTMLElement | null>(null)

onMounted(() => {
  // On a direct link, continue the frame painted before Vue started.
  const startup = document.getElementById('q-startup')
  const time = elapsed(startup) ?? handoffTime
  if (time !== undefined && mark.value) {
    for (const animation of mark.value.getAnimations({ subtree: true })) animation.currentTime = time
  }
  startup?.remove()
})

onBeforeUnmount(() => {
  handoffTime = elapsed(mark.value)
  queueMicrotask(() => { handoffTime = undefined })
})
</script>

<template>
  <div class="q-loading-screen resource-loader" role="status" :aria-label="t('loadingDots')">
    <div ref="mark" class="startup-mark" aria-hidden="true">
      <img class="startup-left" src="/qcanva-logo.png" alt="" />
      <img class="startup-right" src="/qcanva-logo.png" alt="" />
      <img class="startup-base" src="/qcanva-logo.png" alt="" />
      <img class="startup-whole" src="/qcanva-logo.png" alt="" />
    </div>
    <span>QCanva</span>
  </div>
</template>
