<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { Siren } from '@lucide/vue';
import { useI18n } from '../../composables/useI18n';
import { bridge } from '../../desktop/bridge';
import { useLocalNode } from '../../desktop/useLocalNode';
import HoldToConfirm from './HoldToConfirm.vue';

const props = withDefaults(defineProps<{
  /** `bar`: the red bar with the countdown; `switch`: the red switch with the duration choice. */
  part?: 'bar' | 'switch';
}>(), { part: 'switch' });

const { t } = useI18n();
const node = useLocalNode();

const DURATIONS = [
  { minutes: 15, key: 'qcClD15' },
  { minutes: 60, key: 'qcClD60' },
  { minutes: 120, key: 'qcClD120' },
] as const;

const now = ref(Date.now());
let ticker: ReturnType<typeof setInterval> | null = null;

const remainingMs = computed(() => {
  const until = node.cleanupUntil.value;
  return until === null ? 0 : Math.max(0, until - now.value);
});
const active = computed(() => remainingMs.value > 0);

watch(active, (on) => {
  if (on && ticker === null) {
    now.value = Date.now();
    ticker = setInterval(() => { now.value = Date.now(); }, 1000);
  } else if (!on && ticker !== null) {
    clearInterval(ticker);
    ticker = null;
  }
}, { immediate: true });
// The countdown must start from the real clock even when the `until` value arrives late.
watch(() => node.cleanupUntil.value, () => { now.value = Date.now(); });
onBeforeUnmount(() => {
  if (ticker !== null) clearInterval(ticker);
  ticker = null;
});

const countdown = computed(() => {
  const total = Math.ceil(remainingMs.value / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
});

/** Only this computer, only a service that confirmed it knows cleanup mode, only a service that is the person's own. */
const available = computed(() =>
  node.ownership.value === 'own' && node.features.value.includes('cleanup'));

const open = ref(false);
const minutes = ref<number>(15);
const busy = ref(false);
const error = ref<string | null>(null);

async function apply(value: number) {
  if (busy.value) return;
  busy.value = true;
  error.value = null;
  try {
    await bridge.setCleanup(value);
    open.value = false;
    await node.refresh();
  } catch (err) {
    error.value = t('qcClFailed').replace('{msg}', err instanceof Error ? err.message : String(err));
  } finally {
    busy.value = false;
  }
}

function onSwitch() {
  if (active.value) {
    void apply(0);
    return;
  }
  open.value = !open.value;
  error.value = null;
}
function confirmOn() {
  void apply(minutes.value);
}
</script>

<template>
  <div v-if="props.part === 'bar' && active && node.ownership.value !== 'other'" class="bar" role="status" data-cleanup-bar>
    <Siren :size="20" aria-hidden="true" class="bar-mark" />
    <div class="bar-text">
      <strong data-cleanup-countdown-line>{{ t('qcClBar').replace('{time}', countdown) }}</strong>
      <span data-cleanup-bar-text>{{ t('qcClText') }}</span>
    </div>
    <button type="button" class="bar-off" data-cleanup-off :disabled="busy" @click="apply(0)">
      {{ t('qcClOff') }}
    </button>
    <p v-if="error" class="err" data-cleanup-error>{{ error }}</p>
  </div>

  <section v-else-if="props.part === 'switch' && (available || active)" class="cleanup" data-cleanup-switch-block>
    <button
      type="button"
      class="sw"
      role="switch"
      :aria-checked="active"
      :disabled="busy"
      data-cleanup-switch
      @click="onSwitch"
    >
      <span class="sw-track" aria-hidden="true"><span class="sw-knob" /></span>
      <span class="sw-label">{{ t('qcClTitle') }}</span>
    </button>

    <div v-if="open && !active" class="panel" data-cleanup-panel>
      <p class="warn" data-cleanup-text>{{ t('qcClText') }}</p>
      <p class="hint" data-cleanup-note>{{ t('qcClNote') }}</p>
      <fieldset class="durs">
        <legend>{{ t('qcClDuration') }}</legend>
        <label v-for="d in DURATIONS" :key="d.minutes" class="dur">
          <input v-model="minutes" type="radio" name="cleanup-minutes" :value="d.minutes" :data-cleanup-minutes="d.minutes">
          <span>{{ t(d.key) }}</span>
        </label>
      </fieldset>
      <HoldToConfirm :label="t('qcClHold')" :disabled="busy" data-cleanup-hold @confirm="confirmOn" />
      <p class="hint">{{ t('qcHoldHint') }}</p>
    </div>
    <p v-if="error && props.part === 'switch'" class="err" data-cleanup-error>{{ error }}</p>
  </section>
</template>

<style scoped>
.bar {
  display: flex; align-items: center; gap: 12px; flex-wrap: wrap;
  padding: 10px 16px; border-radius: var(--radius-md, 12px);
  background: var(--ui-danger); color: var(--ui-danger-on, #fff);
  position: sticky; top: 0; z-index: var(--z-sticky-chrome, 30);
}
.bar-mark { flex: none; }
.bar-text { display: flex; flex-direction: column; gap: 2px; flex: 1 1 260px; font-size: 13.5px; }
.bar-text strong { font-size: 15px; font-variant-numeric: tabular-nums; }
.bar-off {
  min-height: 40px; padding: 8px 16px; border-radius: var(--radius-sm, 8px);
  border: 2px solid currentColor; background: transparent; color: inherit; font: inherit; font-weight: 600; cursor: pointer;
}
.bar-off:focus-visible, .sw:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 2px; }
.cleanup { display: flex; flex-direction: column; gap: 10px; }
.sw {
  display: inline-flex; align-items: center; gap: 12px; align-self: flex-start;
  min-height: 40px; padding: 4px 0; background: none; border: 0; color: var(--ui-text); font: inherit; cursor: pointer;
}
.sw-track { width: 40px; height: 22px; border-radius: 11px; border: 1px solid var(--ui-border); background: transparent; position: relative; flex: none; }
.sw-knob { position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: var(--ui-text-muted); transition: transform 140ms ease, background-color 140ms ease; }
.sw[aria-checked='true'] .sw-track { background: var(--ui-danger); border-color: var(--ui-danger); }
.sw[aria-checked='true'] .sw-knob { transform: translateX(18px); background: var(--ui-danger-on, #fff); }
.panel { display: flex; flex-direction: column; gap: 12px; padding: 14px 16px; border-radius: var(--radius-md, 12px); border: 1px solid var(--ui-border); background: var(--ui-surface-subtle); }
.warn { margin: 0; font-size: 13.5px; line-height: 1.45; color: var(--ui-text); }
.durs { display: flex; gap: 16px; flex-wrap: wrap; border: 0; margin: 0; padding: 0; }
.durs legend { font-size: 13px; color: var(--ui-text-muted); margin-bottom: 6px; padding: 0; }
.dur { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; font-size: 14px; cursor: pointer; }
.hint { margin: 0; font-size: 12.5px; color: var(--ui-text-muted); }
.err { margin: 0; font-size: 13px; color: var(--ui-danger-foreground); }
.bar .err { color: inherit; flex-basis: 100%; }
@media (prefers-reduced-motion: reduce) {
  .sw-knob { transition: none; }
}
</style>
