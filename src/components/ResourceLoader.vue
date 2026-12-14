<script setup lang="ts">
import { useI18n } from '../composables/useI18n'

const { t } = useI18n()
</script>

<template>
  <div class="q-loading-screen resource-loader" role="status" :aria-label="t('loadingDots')">
    <div class="startup-mark" aria-hidden="true">
      <img class="startup-left" src="/qcanva-logo.png" alt="" />
      <img class="startup-right" src="/qcanva-logo.png" alt="" />
      <img class="startup-base" src="/qcanva-logo.png" alt="" />
      <img class="startup-whole" src="/qcanva-logo.png" alt="" />
    </div>
    <span>QCanva</span>
  </div>
</template>
