// @vitest-environment jsdom

import { ref } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  setCleanup: vi.fn(),
  refresh: vi.fn(),
}));
const node = vi.hoisted(() => ({ current: null as any }));

vi.mock('../../desktop/bridge', () => ({ bridge: { setCleanup: h.setCleanup } }));
vi.mock('../../desktop/useLocalNode', () => ({ useLocalNode: () => node.current }));

import { useI18n } from '../../composables/useI18n';
import CleanupMode from './CleanupMode.vue';

function makeNode(over: Record<string, unknown> = {}) {
  return {
    ownership: ref('own'),
    features: ref(['pause', 'cleanup']),
    cleanupUntil: ref<number | null>(null),
    refresh: h.refresh,
    ...over,
  };
}

async function holdOn(w: ReturnType<typeof mount>) {
  await w.find('[data-cleanup-hold]').trigger('pointerdown');
  vi.advanceTimersByTime(1700);
  await flushPromises();
}

describe('CleanupMode', () => {
  const { setLocale } = useI18n();
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-22T10:00:00Z'));
    vi.clearAllMocks();
    setLocale('ru');
    node.current = makeNode();
    h.setCleanup.mockResolvedValue({ ok: true });
    h.refresh.mockResolvedValue(undefined);
  });
  afterEach(() => vi.useRealTimers());

  it('is absent when the service does not list "cleanup"', () => {
    node.current = makeNode({ features: ref(['pause']) });
    const w = mount(CleanupMode);
    expect(w.find('[data-cleanup-switch]').exists()).toBe(false);
  });

  it('is absent unless the service is confirmed as own', () => {
    for (const o of ['other', 'unknown']) {
      node.current = makeNode({ ownership: ref(o) });
      expect(mount(CleanupMode).find('[data-cleanup-switch]').exists()).toBe(false);
    }
  });

  it('opens a red panel with the plain warning and a duration choice, 15 min by default', async () => {
    const w = mount(CleanupMode);
    const sw = w.find('[data-cleanup-switch]');
    expect(sw.attributes('aria-checked')).toBe('false');
    await sw.trigger('click');
    expect(w.find('[data-cleanup-text]').text()).toBe(
      'Массовые удаления и перезаписи не будут останавливаться. Подмену папки и отключённый диск защита ловит по-прежнему',
    );
    expect(w.findAll('[data-cleanup-minutes]').map((e) => e.attributes('value'))).toEqual(['15', '60', '120']);
    expect((w.find('[data-cleanup-minutes="15"]').element as HTMLInputElement).checked).toBe(true);
  });

  it('the switch has no aria-expanded, says the current stop is not lifted, and is neutral while off', async () => {
    const w = mount(CleanupMode);
    const sw = w.find('[data-cleanup-switch]');
    expect(sw.attributes('aria-expanded')).toBeUndefined();
    await sw.trigger('click');
    expect(w.find('[data-cleanup-note]').text()).toBe('Текущую остановку режим не снимает.');
    const src = (await import('./CleanupMode.vue?raw')).default as string;
    const off = /\.sw-track \{[^}]*\}/.exec(src)![0] + /\.sw-knob \{[^}]*\}/.exec(src)![0];
    expect(off).not.toContain('--ui-danger');
  });

  it('does not turn on without the hold, and a click does nothing', async () => {
    const w = mount(CleanupMode);
    await w.find('[data-cleanup-switch]').trigger('click');
    await w.find('[data-cleanup-hold]').trigger('click');
    vi.advanceTimersByTime(5000);
    expect(h.setCleanup).not.toHaveBeenCalled();
  });

  it('turns on with the chosen duration after the hold', async () => {
    const w = mount(CleanupMode);
    await w.find('[data-cleanup-switch]').trigger('click');
    await w.find('[data-cleanup-minutes="60"]').setValue(true);
    await holdOn(w);
    expect(h.setCleanup).toHaveBeenCalledWith(60);
    expect(h.refresh).toHaveBeenCalled();
  });

  it('shows the service refusal', async () => {
    h.setCleanup.mockRejectedValueOnce(new Error('invalid_minutes'));
    const w = mount(CleanupMode);
    await w.find('[data-cleanup-switch]').trigger('click');
    await holdOn(w);
    expect(w.find('[data-cleanup-error]').text()).toContain('invalid_minutes');
  });

  it('bar: red bar with a live countdown, text, and "Выключить"', async () => {
    node.current = makeNode({ cleanupUntil: ref(Date.parse('2026-12-22T10:15:00Z')) });
    const w = mount(CleanupMode, { props: { part: 'bar' } });
    expect(w.find('[data-cleanup-countdown-line]').text()).toBe('Режим уборки включён. Осталось 15:00');
    expect(w.find('[data-cleanup-bar-text]').text()).toContain('Подмену папки и отключённый диск защита ловит по-прежнему');
    vi.advanceTimersByTime(61_000);
    await flushPromises();
    expect(w.find('[data-cleanup-countdown-line]').text()).toBe('Режим уборки включён. Осталось 13:59');
    await w.find('[data-cleanup-off]').trigger('click');
    await flushPromises();
    expect(h.setCleanup).toHaveBeenCalledWith(0);
  });

  it('bar: not shown for a service of another account, shown while the owner is unknown', () => {
    node.current = makeNode({ cleanupUntil: ref(Date.parse('2026-12-22T10:15:00Z')), ownership: ref('other') });
    expect(mount(CleanupMode, { props: { part: 'bar' } }).find('[data-cleanup-bar]').exists()).toBe(false);
    // owner not known yet: the warning is not hidden
    node.current = makeNode({ cleanupUntil: ref(Date.parse('2026-12-22T10:15:00Z')), ownership: ref('unknown') });
    expect(mount(CleanupMode, { props: { part: 'bar' } }).find('[data-cleanup-bar]').exists()).toBe(true);
  });

  it('bar: hours format, and it disappears when the time is up', async () => {
    node.current = makeNode({ cleanupUntil: ref(Date.parse('2026-12-22T11:30:00Z')) });
    const w = mount(CleanupMode, { props: { part: 'bar' } });
    expect(w.find('[data-cleanup-countdown-line]').text()).toContain('1:30:00');
    vi.advanceTimersByTime(90 * 60_000 + 1000);
    await flushPromises();
    expect(w.find('[data-cleanup-bar]').exists()).toBe(false);
  });

  it('bar: absent while off or when the time has already passed', () => {
    expect(mount(CleanupMode, { props: { part: 'bar' } }).find('[data-cleanup-bar]').exists()).toBe(false);
    node.current = makeNode({ cleanupUntil: ref(Date.parse('2026-12-22T09:00:00Z')) });
    expect(mount(CleanupMode, { props: { part: 'bar' } }).find('[data-cleanup-bar]').exists()).toBe(false);
  });

  it('while on, the switch is checked and a click turns it off at once', async () => {
    node.current = makeNode({ cleanupUntil: ref(Date.parse('2026-12-22T10:30:00Z')) });
    const w = mount(CleanupMode);
    const sw = w.find('[data-cleanup-switch]');
    expect(sw.attributes('aria-checked')).toBe('true');
    await sw.trigger('click');
    await flushPromises();
    expect(h.setCleanup).toHaveBeenCalledWith(0);
  });

  it('clears the countdown timer on unmount', () => {
    node.current = makeNode({ cleanupUntil: ref(Date.parse('2026-12-22T10:30:00Z')) });
    const w = mount(CleanupMode, { props: { part: 'bar' } });
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    w.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
