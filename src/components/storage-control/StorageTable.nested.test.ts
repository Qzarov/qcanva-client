// @vitest-environment jsdom

import { mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it } from 'vitest';
import { useI18n } from '../../composables/useI18n';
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
  it('treegrid_has_level_and_expanded_on_rows_and_no_level_noise_for_a_flat_map', () => {
    const w = mountTable();
    expect(w.get('[data-storage-table]').attributes('role')).toBe('treegrid');
    expect(w.get('[data-row="folder:b"]').attributes('aria-level')).toBe('2');
    expect(w.get('[data-row="folder:a"]').attributes('aria-expanded')).toBe('true');
    expect(w.get('[data-row="folder:z"]').attributes('aria-expanded')).toBeUndefined();
    w.unmount();
    const flat = mount(StorageTable, { props: { rows: [row('a', 'A'), row('z', 'Z')], places, quota: null }, attachTo: document.body });
    expect(flat.get('[data-row="folder:a"]').attributes('aria-level')).toBeUndefined();
    flat.unmount();
  });

  it('keyboard_right_left_follow_the_treegrid_pattern', async () => {
    const w = mountTable();
    const key = async (el: Element, k: string) => { await (el as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); await w.vm.$nextTick(); };
    const twistA = w.get('[data-twist="folder:a"]').element;
    (twistA as HTMLElement).focus();
    await key(twistA, 'ArrowLeft'); // open -> collapse
    expect(w.get('[data-row="folder:a"]').attributes('aria-expanded')).toBe('false');
    await key(twistA, 'ArrowRight'); // collapsed -> expand
    expect(w.get('[data-row="folder:a"]').attributes('aria-expanded')).toBe('true');
    await key(twistA, 'ArrowRight'); // expanded -> first child
    expect(document.activeElement).toBe(w.get('[data-twist="folder:b"]').element);
    await key(document.activeElement!, 'ArrowLeft'); // b is open: collapses itself first
    expect(w.get('[data-row="folder:b"]').attributes('aria-expanded')).toBe('false');
    await key(document.activeElement!, 'ArrowLeft'); // closed: to the parent
    expect(document.activeElement).toBe(w.get('[data-twist="folder:a"]').element);
    w.unmount();
  });

  it('collapsed_parent_with_a_differing_hidden_child_says_so_and_expanded_does_not', async () => {
    const diff = [
      row('a', 'Alpha'),
      row('b', 'Sub', { parentId: 'a', depth: 1, places: { hub: place({ mode: null }), pc: place({ mode: 'none' }) } }),
    ];
    const w = mount(StorageTable, { props: { rows: diff, places, quota: null }, attachTo: document.body });
    expect(w.find('[data-nested-differs]').exists()).toBe(false);
    await w.get('[data-twist="folder:a"]').trigger('click');
    expect(w.get('[data-nested-differs]').text()).toContain('Внутри есть папки с другим режимом');
    w.unmount();
    const same = mount(StorageTable, { props: { rows: [row('a', 'A'), row('b', 'B', { parentId: 'a', depth: 1 })], places, quota: null }, attachTo: document.body });
    await same.get('[data-twist="folder:a"]').trigger('click');
    expect(same.find('[data-nested-differs]').exists()).toBe(false);
    same.unmount();
  });

  it('collapsed_ids_of_vanished_folders_are_pruned', () => {
    localStorage.setItem('qspace.storageControl.collapsed', JSON.stringify(['folder:a', 'folder:gone']));
    const w = mountTable();
    expect(JSON.parse(localStorage.getItem('qspace.storageControl.collapsed')!)).toEqual(['folder:a']);
    w.unmount();
  });

  beforeEach(() => localStorage.clear());

  it('nested_rows_are_indented_and_marked_inherited', () => {
    const w = mountTable();
    expect(w.findAll('[data-row]').map((r) => r.attributes('data-depth'))).toEqual(['0', '1', '2', '0']);
    const sub = w.get('[data-row="folder:b"]');
    expect(sub.get('.name').attributes('style')).toContain('padding-left: 28px');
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
    expect(w.get('[data-row="folder:a"]').attributes('aria-expanded')).toBe('false');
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

describe('download source', () => {
  it('is written under the downloading device in the column head', () => {
    useI18n().setLocale('ru');
    const tower = { ...places[1]!, id: 'pc2', name: 'Tower', isThisDevice: false, device: { id: 'pc2', syncStatusAt: new Date().toISOString(), syncStatus: { state: 'syncing', download: { activeFiles: 1, fromHub: 0, fromPeers: 0 } } } } as unknown as StoragePlace;
    const w = mount(StorageTable, { props: { rows, places: [...places, tower], quota: null, thisId: 'pc' } });
    expect(w.get('[data-device-btn="pc2"] [data-device-download]').text()).toBe('Скачивается · 1 файл');
    expect(w.findAll('[data-device-download]')).toHaveLength(1);
    w.unmount();
  });
});
