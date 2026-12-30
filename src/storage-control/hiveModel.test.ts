import { describe, expect, it } from 'vitest';
import type { LocalNodeOwnership } from '../desktop/types';
import { dropVerdict } from './dropRules';
import { confirmedShare, heldRows, splitHeld } from './hiveModel';
import { fullBytes, maximalRows, type Place, type StorageRow } from './model';
import type { StoragePlace } from './useStorageControl';

const GB = 1024 ** 3;
const place = (over: Partial<Place> = {}): Place => ({ mode: 'on_demand', haveFiles: 0, haveBytes: 0, onlyHereFiles: 0, state: 'on_demand', percent: 0, online: true, known: true, ...over });
const row = (id: string, bytes: number, places: Record<string, Place>, over: Partial<StorageRow> = {}): StorageRow =>
  ({ id, kind: 'folder', name: id, ownerName: null, files: 10, bytes, unsafe: false, places, ...over });
const sp = (id: string, over: Partial<StoragePlace> = {}): StoragePlace =>
  ({ id, kind: 'pc', name: id, online: true, isThisDevice: false, policyKnown: true, supportsSubscriptions: true, materializedBytes: null, progress: null, device: null, ...over });

describe('heldRows', () => {
  it('lists what a place keeps: the at-risk first, then the big ones', () => {
    const rows = [
      row('small', 1 * GB, { hub: place({ mode: null, haveFiles: 5 }), pc: place({ mode: 'full', haveFiles: 10, haveBytes: GB, state: 'stored' }) }),
      row('big', 9 * GB, { hub: place({ mode: null, haveFiles: 5 }), pc: place({ mode: 'full', haveFiles: 10, haveBytes: 9 * GB, state: 'stored' }) }),
      row('risky', 2 * GB, { hub: place({ mode: null, haveFiles: 0 }), pc: place({ mode: 'full', haveFiles: 10, haveBytes: 2 * GB, state: 'stored' }) }, { unsafe: true }),
      row('away', 5 * GB, { hub: place({ mode: null, haveFiles: 0 }), pc: place() }),
    ];
    expect(heldRows(rows, 'pc').map((r) => r.id)).toEqual(['risky', 'big', 'small']);
    expect(heldRows(rows, 'hub').map((r) => r.id)).toEqual(['big', 'small']);
  });

  it('shows 4 and counts the rest', () => {
    const rows = Array.from({ length: 8 }, (_, i) => row(`r${i}`, GB, { hub: place({ mode: null, haveFiles: 1 }) }));
    const split = splitHeld(heldRows(rows, 'hub'));
    expect(split.shown).toHaveLength(4);
    expect(split.rest).toBe(4);
    expect(splitHeld(heldRows(rows.slice(0, 4), 'hub')).rest).toBe(0);
  });
});

describe('confirmedShare', () => {
  it('is the confirmed bytes against the bytes the place is set to store', () => {
    const rows = [
      row('a', 4 * GB, { pc: place({ mode: 'full', haveBytes: 2 * GB, haveFiles: 5 }) }),
      row('b', 4 * GB, { pc: place({ mode: 'full', haveBytes: 4 * GB, haveFiles: 10 }) }),
      row('c', 100 * GB, { pc: place({ mode: 'on_demand', haveBytes: 0 }) }),
    ];
    expect(confirmedShare(rows, 'pc')).toBeCloseTo(0.75, 5);
  });
  it('is 0 for an empty place and never above 1', () => {
    expect(confirmedShare([], 'pc')).toBe(0);
    expect(confirmedShare([row('a', GB, { pc: place({ mode: 'full', haveBytes: 5 * GB }) })], 'pc')).toBe(1);
  });
});

describe('dropVerdict', () => {
  const r = row('docs', 10 * GB, { pc: place(), phone: place(), hub: place({ mode: null }) });
  const ctx = { thisId: 'pc', ownership: 'own' as LocalNodeOwnership, freeBytes: 100 * GB };

  it('takes a folder on a known device', () => {
    expect(dropVerdict(r, sp('phone'), ctx)).toEqual({ ok: true });
    expect(dropVerdict(r, sp('pc', { isThisDevice: true }), ctx)).toEqual({ ok: true });
  });
  it('rejects Q Hub: it is read-only', () => {
    expect(dropVerdict(r, sp('hub', { kind: 'hub' }), ctx)).toMatchObject({ ok: false, why: 'read_only' });
  });
  it('rejects this computer when its service is not confirmed as own', () => {
    for (const ownership of ['other', 'unknown'] as LocalNodeOwnership[]) {
      expect(dropVerdict(r, sp('pc'), { ...ctx, ownership })).toMatchObject({ ok: false, why: 'not_own' });
    }
    // Another device is not affected by this computer's ownership.
    expect(dropVerdict(r, sp('phone'), { ...ctx, ownership: 'other' })).toEqual({ ok: true });
  });
  it('rejects a device whose policy is unknown', () => {
    expect(dropVerdict(r, sp('phone', { policyKnown: false }), ctx)).toMatchObject({ ok: false, why: 'policy_unknown' });
  });
  it('rejects an album on a device that cannot keep albums', () => {
    const album = { ...r, kind: 'album' as const };
    expect(dropVerdict(album, sp('phone', { supportsSubscriptions: false }), ctx)).toMatchObject({ ok: false, why: 'no_albums' });
    expect(dropVerdict(album, sp('phone'), ctx)).toEqual({ ok: true });
  });
  it('rejects when this computer lacks the room, counting what it already holds', () => {
    expect(dropVerdict(r, sp('pc'), { ...ctx, freeBytes: 4 * GB })).toMatchObject({ ok: false, why: 'no_space', need: 10 * GB, free: 4 * GB });
    const partly = row('docs', 10 * GB, { pc: place({ haveBytes: 8 * GB, haveFiles: 8 }) });
    expect(dropVerdict(partly, sp('pc'), { ...ctx, freeBytes: 3 * GB })).toEqual({ ok: true });
    // Unknown free space does not block.
    expect(dropVerdict(r, sp('pc'), { ...ctx, freeBytes: null })).toEqual({ ok: true });
    // Other devices are not measured against this computer's disk.
    expect(dropVerdict(r, sp('phone'), { ...ctx, freeBytes: 0 })).toEqual({ ok: true });
  });
  it('does nothing for a place that already stores it', () => {
    const stored = row('docs', GB, { phone: place({ mode: 'full', state: 'stored' }) });
    expect(dropVerdict(stored, sp('phone'), ctx)).toMatchObject({ ok: false, why: 'already' });
  });
});

describe('nested rows in the hive', () => {
  const rows = [
    row('top', 8 * GB, { hub: place({ mode: null, haveFiles: 5 }), pc: place({ mode: 'full', haveFiles: 10, haveBytes: 8 * GB, state: 'stored' }) }),
    row('sub', 3 * GB, { hub: place({ mode: null, haveFiles: 5 }), pc: place({ mode: 'full', haveFiles: 10, haveBytes: 3 * GB, state: 'stored' }) }, { parentId: 'top', depth: 1 }),
  ];
  it('heldRows_lists_subfolders_as_folders', () => {
    expect(heldRows(rows, 'pc').map((r) => r.id)).toEqual(['top', 'sub']);
    expect(heldRows(rows, 'hub').map((r) => r.id)).toEqual(['top', 'sub']);
  });
  it('confirmedShare_does_not_count_a_subfolder_twice', () => {
    expect(confirmedShare(rows, 'pc')).toBe(1);
  });
  const half = (n: number) => place({ mode: 'full', haveFiles: 1, haveBytes: n * GB / 2, state: 'partial' });
  const idle = place({ mode: 'on_demand', haveFiles: 0, haveBytes: 0 });
  it('nested_full_under_a_non_full_parent_counts', () => {
    const rs = [
      row('folder:p', 10 * GB, { pc: idle }),
      row('folder:c', 4 * GB, { pc: half(4) }, { parentId: 'p', depth: 1 }),
    ];
    expect(confirmedShare(rs, 'pc')).toBe(0.5);
    expect(fullBytes(rs, 'pc')).toBe(4 * GB);
  });
  it('full_parent_with_full_child_counts_once', () => {
    const rs = [row('folder:p', 10 * GB, { pc: half(10) }), row('folder:c', 4 * GB, { pc: half(4) }, { parentId: 'p', depth: 1 })];
    expect(fullBytes(rs, 'pc')).toBe(10 * GB);
    expect(confirmedShare(rs, 'pc')).toBe(0.5);
  });
  it('orphan_counts_as_a_root', () => {
    const rs = [row('o', 3 * GB, { pc: half(3) }, { mapParentId: 'missing' })];
    expect(fullBytes(rs, 'pc')).toBe(3 * GB);
  });
  it('parent_loop_counts_the_lowest_id_once', () => {
    const rs = [
      row('folder:b', 5 * GB, { pc: half(5) }, { mapParentId: 'a' }),
      row('folder:a', 5 * GB, { pc: half(5) }, { mapParentId: 'b' }),
    ];
    expect(fullBytes(rs, 'pc')).toBe(5 * GB);
    const only = [rs[0]!, { ...rs[1]!, places: { pc: idle } }];
    expect(maximalRows(only, (r) => r.places.pc?.mode === 'full').map((r) => r.id)).toEqual(['folder:b']);
  });
});
