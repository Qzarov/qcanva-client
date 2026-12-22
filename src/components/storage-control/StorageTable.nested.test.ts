// @vitest-environment jsdom

import { mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it } from 'vitest';
import StorageTable from './StorageTable.vue';
import type { Place, StorageRow } from '../../storage-control/model';
import type { StoragePlace } from '../../storage-control/useStorageControl';

const place = (over: Partial<Place> = {}): Place => ({ mode: 'on_demand', haveFiles: 4, haveBytes: 400, onlyHereFiles: 0, state: 'stored', percent: 100, online: true, known: true, ...over });
const row = (key: string, name: string, over: Partial<StorageRow> = {}): StorageRow => ({
  id: `folder:${key}`, kind: 'folder', name, ownerName: null, files: 4, bytes: 400, unsafe: false,
  places: { hub: place({ mode: null }), pc: place() }, ...over,
});
const places = [
  { id: 'hub', kind: 'hub', name: 'Q Hub', online: true, isThisDevice: false, policyKnown: true, supportsSubscriptions: true, materializedBytes: null, progress: null, device: null },
  { id: 'pc', kind: 'pc', name: 'PC', online: true, isThisDevice: true, policyKnown: true, supportsSubscriptions: true, materializedBytes: null, progress: null, device: null },
] as unknown as StoragePlace[];

const rows = [
  row('a', 'Alpha'),
  row('b', 'Sub', { parentId: 'a', depth: 1, places: { hub: place({ mode: null }), pc: place({ mode: 'full', inheritedFrom: 'a' }) }, hubRule: { mode: 'device_only', allowSingleCopy: false, fromFolderId: 'a' } }),
  row('c', 'Leaf', { parentId: 'b', depth: 2 }),
  row('z', 'Zed'),
];
const mountTable = (focusTarget: string | null = null) =>
  mount(StorageTable, { props: { rows, places, quota: null, hubRules: true, focusTarget }, attachTo: document.body });

describe('StorageTable nested rows', () => {
  beforeEach(() => localStorage.clear());

  it('nested_rows_are_indented_and_marked_inherited', () => {
    const w = mountTable();
    expect(w.findAll('[data-row]').map((r) => r.attributes('data-depth'))).toEqual(['0', '1', '2', '0']);
    const sub = w.get('[data-row="folder:b"]');
    expect(sub.get('.name').attributes('style')).toContain('padding-left: 18px');
    expect(sub.find('[data-inherited]').exists()).toBe(true);
    expect(sub.get('[data-hub-off-tag]').attributes('data-inherited')).toBe('true');
    expect(sub.get('[data-hub-off-tag]').text()).toContain('Alpha');
    w.unmount();
  });

  it('collapsing_a_folder_hides_its_subtree_and_is_remembered', async () => {
    const w = mountTable();
    expect(w.find('[data-twist="folder:c"]').exists()).toBe(false);
    await w.get('[data-twist="folder:a"]').trigger('click');
    expect(w.findAll('[data-row]').map((r) => r.attributes('data-row'))).toEqual(['folder:a', 'folder:z']);
    expect(w.get('[data-twist="folder:a"]').attributes('aria-expanded')).toBe('false');
    expect(JSON.parse(localStorage.getItem('qspace.storageControl.collapsed')!)).toEqual(['folder:a']);
    w.unmount();
    const again = mountTable();
    expect(again.findAll('[data-row]')).toHaveLength(2);
    again.unmount();
  });

  it('focus_on_a_hidden_nested_row_opens_its_folders', async () => {
    localStorage.setItem('qspace.storageControl.collapsed', JSON.stringify(['folder:a']));
    const w = mountTable('folder:c');
    await new Promise((r) => setTimeout(r, 0));
    expect(w.find('[data-row="folder:c"]').exists()).toBe(true);
    w.unmount();
  });
});
