// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it } from 'vitest';
import { useI18n } from '../../composables/useI18n';
import type { Place, StorageRow } from '../../storage-control/model';
import type { StoragePlace } from '../../storage-control/useStorageControl';
import StoragePlacePopover from './StoragePlacePopover.vue';

const place = (over: Partial<Place> = {}): Place => ({ mode: 'full', haveFiles: 4, haveBytes: 208, onlyHereFiles: 0, state: 'stored', percent: 100, online: true, known: true, ...over });
const row = (kind: 'folder' | 'album'): StorageRow => ({
  id: `${kind}:x`, kind, name: 'X', ownerName: null, files: 4, bytes: 208, unsafe: false,
  places: { hub: place({ mode: null }), pc: place(), nas: place() },
});
const sp = (id: string, kind = 'pc'): StoragePlace => ({ id, kind: kind as StoragePlace['kind'], name: id, online: true, isThisDevice: id === 'pc', policyKnown: true, supportsSubscriptions: true, materializedBytes: null, progress: null, device: null });
function mountPop(kind: 'folder' | 'album', placeId: string, isThis: boolean, devKind = 'pc') {
  return mount(StoragePlacePopover, { props: { row: row(kind), place: sp(placeId, devKind), freeBytes: 1e9, ownership: 'own', isThisComputer: isThis } });
}

describe('StoragePlacePopover: honest words about the space (service moves files to its trash for 30 days)', () => {
  beforeEach(() => useI18n().setLocale('ru'));

  it('this computer, folder: «Уберёт … с компьютера» and the 30-day note, never «Освободит»', () => {
    const w = mountPop('folder', 'pc', true);
    for (const mode of ['on_demand', 'none']) {
      expect(w.get(`[data-opt-hint="${mode}"]`).text()).toContain('Уберёт 208 B с компьютера');
      expect(w.get(`[data-opt-note="${mode}"]`).text()).toContain('через 30 дней');
    }
    expect(w.text()).not.toContain('Освободит');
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

  it('the capacity preview of a lower mode promises nothing (null); «Хранится» still previews the added bytes', async () => {
    const w = mountPop('folder', 'pc', true);
    await w.get('[data-opt="on_demand"]').trigger('pointerenter');
    await w.get('[data-opt="none"]').trigger('focus');
    expect(w.emitted('preview')).toEqual([[null], [null]]);
  });
});
