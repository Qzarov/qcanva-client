// @vitest-environment jsdom

import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import StorageTable from './StorageTable.vue';
import DevicePopover from './DevicePopover.vue';
import { useI18n } from '../../composables/useI18n';
import type { StoragePlace, StorageQuota } from '../../storage-control/useStorageControl';

const GB = 1024 ** 3;
const hub = { id: 'hub', kind: 'hub', name: 'Q Hub', online: true, isThisDevice: false, policyKnown: true, supportsSubscriptions: true, materializedBytes: null, progress: null, device: null } as unknown as StoragePlace;
const pc = { ...hub, id: 'pc', kind: 'pc', name: 'PC' } as unknown as StoragePlace;
const quota = (over: Partial<StorageQuota> = {}): StorageQuota => ({ hubBytes: 5 * GB, limitBytes: 50 * GB, totalBytes: null, planName: 'Pro', onHub: false, ...over });
const table = (q: StorageQuota) => mount(StorageTable, { props: { rows: [], places: [hub, pc], quota: q, thisId: 'pc' }, attachTo: document.body });

describe('quota lines in Q Control', () => {
  for (const lang of ['ru', 'en'] as const) {
    it(`table_and_popover_show_total_line_when_total_is_a_number_${lang}`, () => {
      useI18n().setLocale(lang);
      const q = quota({ totalBytes: 12 * GB, onHub: true });
      const w = table(q);
      expect(w.get('[data-quota]').text()).toContain('Q Hub');
      expect(w.get('[data-quota-total]').text()).toContain(lang === 'ru' ? 'на всех устройствах' : 'across all your devices');
      const p = mount(DevicePopover, { props: { place: hub, quota: q } });
      expect(p.get('[data-dp-quota]').text()).toContain('Q Hub');
      expect(p.get('[data-dp-quota-total]').text()).toContain('12');
      w.unmount();
    });
  }

  it('old_hub_keeps_the_old_line_and_has_no_total', () => {
    useI18n().setLocale('ru');
    const q = quota({ onHub: false });
    const w = table(q);
    expect(w.get('[data-quota]').text()).toBe('Занято 5 GB из 50 GB');
    expect(w.find('[data-quota-total]').exists()).toBe(false);
    const p = mount(DevicePopover, { props: { place: hub, quota: q } });
    expect(p.find('[data-dp-quota-total]').exists()).toBe(false);
    expect(p.get('[data-dp-quota]').text()).toContain('Занято');
    w.unmount();
  });
});

describe('DevicePopover download source', () => {
  it('shows the line for a downloading device', () => {
    useI18n().setLocale('ru');
    const place = { id: 'pc', kind: 'pc', name: 'PC', online: true, materializedBytes: null, progress: null,
      device: { syncStatusAt: new Date().toISOString(), syncStatus: { state: 'syncing', download: { activeFiles: 1, fromHub: 1, fromPeers: 0 } } } } as never;
    const p = mount(DevicePopover, { props: { place, quota: null, places: [place] } });
    expect(p.get('[data-dp-download]').text()).toBe('Скачивается · 1 файл · с Q Hub');
    p.unmount();
  });
});
