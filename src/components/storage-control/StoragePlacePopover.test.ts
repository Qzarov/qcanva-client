// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it } from 'vitest';
import { useI18n } from '../../composables/useI18n';
import type { Place, StorageRow } from '../../storage-control/model';
import type { StoragePlace } from '../../storage-control/useStorageControl';
import StoragePlacePopover from './StoragePlacePopover.vue';

const place = (over: Partial<Place> = {}): Place => ({ mode: 'full', haveFiles: 4, haveBytes: 208, onlyHereFiles: 0, state: 'stored', percent: 100, online: true, known: true, ...over });
const row = (kind: 'folder' | 'album', hub: Partial<Place> = {}): StorageRow => ({
  id: `${kind}:x`, kind, name: 'X', ownerName: null, files: 4, bytes: 208, unsafe: false,
  places: { hub: place({ mode: null, ...hub }), pc: place(), nas: place() },
});
const sp = (id: string, kind = 'pc'): StoragePlace => ({ id, kind: kind as StoragePlace['kind'], name: id, online: true, isThisDevice: id === 'pc', policyKnown: true, supportsSubscriptions: true, materializedBytes: null, progress: null, device: null });
function mountPop(kind: 'folder' | 'album', placeId: string, isThis: boolean, devKind = 'pc', hub: Partial<Place> = {}) {
  return mount(StoragePlacePopover, { props: { row: row(kind, hub), place: sp(placeId, devKind), freeBytes: 1e9, ownership: 'own', isThisComputer: isThis } });
}

describe('StoragePlacePopover: honest words about the space (service moves files to its trash for 30 days)', () => {
  beforeEach(() => useI18n().setLocale('ru'));

  it('this computer, row fully on the hub: «Уберёт … с компьютера», no trash note, preview = freed bytes (negative)', async () => {
    const w = mountPop('folder', 'pc', true);
    for (const mode of ['on_demand', 'none']) {
      expect(w.get(`[data-opt-hint="${mode}"]`).text()).toContain('Уберёт 208 B с компьютера');
      expect(w.find(`[data-opt-note="${mode}"]`).exists()).toBe(false);
    }
    expect(w.text()).not.toContain('Освободит');
    await w.get('[data-opt="on_demand"]').trigger('pointerenter');
    await w.get('[data-opt="none"]').trigger('focus');
    expect(w.emitted('preview')).toEqual([[-208], [-208]]);
  });

  it('this computer, hub holds only part of the row: partial note, preview null', async () => {
    const w = mountPop('folder', 'pc', true, 'pc', { haveFiles: 2, haveBytes: 100, state: 'partial', percent: 50 });
    for (const mode of ['on_demand', 'none']) {
      expect(w.get(`[data-opt-hint="${mode}"]`).text()).toContain('Уберёт 208 B с компьютера');
      expect(w.get(`[data-opt-note="${mode}"]`).text()).toBe('Файлы, которых нет на сервере, полежат в корзине Q Space 30 дней');
    }
    await w.get('[data-opt="on_demand"]').trigger('pointerenter');
    expect(w.emitted('preview')).toEqual([[null]]);
  });

  it('this computer, hub none or unknown: partial note, preview null', async () => {
    const none = mountPop('folder', 'pc', true, 'pc', { haveFiles: 0, haveBytes: 0, state: 'hidden', percent: 0 });
    expect(none.get('[data-opt-note="none"]').text()).toContain('полежат в корзине');
    const unknown = mountPop('folder', 'pc', true, 'pc', { known: false, haveFiles: null, haveBytes: null, state: 'hidden', percent: null });
    expect(unknown.get('[data-opt-note="on_demand"]').text()).toContain('полежат в корзине');
    await unknown.get('[data-opt="none"]').trigger('focus');
    expect(unknown.emitted('preview')).toEqual([[null]]);
  });

  it('any other computer says «Уберёт … с компьютера» too, a phone «с устройства»; never «Освободит»', () => {
    const nas = mountPop('folder', 'nas', false);
    expect(nas.get('[data-opt-hint="on_demand"]').text()).toContain('Уберёт 208 B с компьютера');
    expect(nas.get('[data-opt-note="none"]').text()).toContain('через 30 дней');
    const phone = mountPop('folder', 'nas', false, 'phone');
    expect(phone.get('[data-opt-hint="on_demand"]').text()).toContain('Уберёт 208 B с устройства');
    expect(phone.find('[data-opt-note="on_demand"]').exists()).toBe(true);
    expect(nas.text() + phone.text()).not.toContain('Освободит');
  });

  it('an album says nothing about freed space, on any device', () => {
    for (const [id, isThis] of [['pc', true], ['nas', false]] as const) {
      const w = mountPop('album', id, isThis);
      expect(w.text()).not.toMatch(/Освободит|Уберёт|освободится/);
      expect(w.find('[data-opt-note]').exists()).toBe(false);
    }
  });

  it('«Хранится» still previews the added bytes (none to add: the place already holds all 208)', async () => {
    const w = mountPop('folder', 'pc', true, 'pc', { haveFiles: 0, haveBytes: 0, state: 'hidden', percent: 0 });
    await w.get('[data-opt="full"]').trigger('pointerenter');
    expect(w.emitted('preview')).toEqual([[0]]);
  });
});

describe('StoragePlacePopover: nested note', () => {
  beforeEach(() => useI18n().setLocale('ru'));
  it('says a subfolder has its own mode when the row would not reach it', () => {
    const w = mount(StoragePlacePopover, { props: { row: row('folder'), place: sp('pc'), freeBytes: 1e9, ownership: 'own', isThisComputer: true, nestedDiffers: true } });
    expect(w.get('[data-pp-nested]').text()).toBe('Внутри есть папки с другим режимом');
    const plain = mount(StoragePlacePopover, { props: { row: row('folder'), place: sp('pc'), freeBytes: 1e9, ownership: 'own', isThisComputer: true } });
    expect(plain.find('[data-pp-nested]').exists()).toBe(false);
  });
});
