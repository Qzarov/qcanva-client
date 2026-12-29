<script setup lang="ts">
import { ChevronDown } from '@lucide/vue'
import { useI18n } from '../../composables/useI18n'
import { useTelegram } from '../../telegram/context'

const { t } = useI18n()
const tg = useTelegram()
</script>

<template>
  <div class="tg-chat-slot">
    <button
      type="button"
      class="m-capsule tg-chat-choice"
      data-tg-choice
      :title="tg.label + ' · ' + t('tgPanelChange')"
      :aria-label="tg.label + ' · ' + t('tgPanelChange')"
      aria-haspopup="dialog"
      :aria-expanded="tg.modal === 'quick'"
      @click.stop="tg.modal = 'quick'"
    >
      <span>{{ tg.label }}</span
      ><ChevronDown :size="13" aria-hidden="true" />
    </button>
  </div>
</template>

<style>
.tg-chat-slot {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  pointer-events: none;
}
.tg-chat-choice.m-capsule {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  max-width: 100%;
  padding: 0 10px;
  box-sizing: border-box;
  height: 34px;
  min-width: 0;
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.2;
  color: var(--ui-text);
  cursor: pointer;
  border: 0;
  border-radius: 999px;
  pointer-events: auto;
  background: var(--ui-glass-tint), var(--ui-glass-btn-bg);
  box-shadow: inset 0 0 0 1px var(--ui-glass-border);
}
.tg-chat-choice > span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tg-chat-choice > svg {
  flex: none;
}
.tg-chat-choice[aria-expanded='true'] > svg {
  transform: rotate(180deg);
}
.tg-chat-choice:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}
@media (max-width: 768px) {
  /* Each side has two 44px controls, with 8px between the capsules. */
  .tg-source :is(.ws-header, .dp-top) > .tg-chat-slot {
    position: absolute;
    left: 50%;
    right: auto;
    transform: translateX(-50%);
    height: 44px;
    width: min(260px, calc(100% - 208px));
  }
  .tg-source :is(.ws-header, .dp-top) > .tg-chat-slot .tg-chat-choice {
    height: 44px;
    flex: none;
    width: 100%;
    display: grid;
    grid-template-columns: 15px minmax(0, 1fr) 15px;
    gap: 0;
    padding-inline: 6px;
    font-size: 14px;
    font-weight: 600;
    text-align: center;
  }
  .tg-source .tg-chat-choice > span {
    grid-column: 2;
  }
  .tg-source .tg-chat-choice > svg {
    display: block;
    grid-column: 3;
    width: 15px;
    height: 15px;
  }
  .tg-source .is-mobile-search-expanded > .tg-chat-slot {
    opacity: 0;
    visibility: hidden;
  }
  .tg-source .is-mobile-search-expanded > .tg-chat-slot .tg-chat-choice {
    pointer-events: none;
  }
  .tg-source .dp-top:has(.tg-chat-slot) .dp-top-center {
    display: none;
  }
  .tg-source .explorer-headroom .ws-header:has(.tg-chat-slot) .explorer-headroom-controls {
    margin-left: auto;
    flex: none;
  }
  .tg-source .dp-top .dp-top-right:not(#_) {
    flex: none;
    gap: 0;
  }
  .tg-source .dp-top:not(.is-mobile-search-expanded) .dp-top-left.m-capsule:not(#_) {
    gap: 0;
    max-width: calc(100% - 138px);
    flex: 0 1 auto;
    overflow: visible;
  }
  .tg-source .dp-top-left.m-capsule > .sb-expand-btn {
    flex: none;
  }
  .tg-source
    .dp-top:not(.is-mobile-search-expanded)
    .dp-top-left.m-capsule
    > .s2-wrap:not(.is-mobile-expanded):not(#_, #__) {
    width: 44px;
    min-width: 44px;
    flex: 0 0 44px;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .tg-chat-slot {
    transition:
      opacity 180ms ease,
      visibility 0s;
  }
  .is-mobile-search-expanded > .tg-chat-slot {
    transition:
      opacity 140ms ease,
      visibility 0s linear 140ms;
  }
  .tg-chat-choice,
  .tg-chat-choice > svg {
    transition: transform 180ms cubic-bezier(0.2, 0.72, 0.22, 1);
  }
  .tg-chat-choice:active {
    transform: scale(0.97);
  }
}
</style>
