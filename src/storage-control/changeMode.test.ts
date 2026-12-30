// @vitest-environment jsdom

import { ref } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import { changeMode, refusalText } from './changeMode';
import { HUB_PLACE_ID, hubFeatures, normalizeHubRule, type Place, type StorageRow } from './model';
import { StorageControlError } from './useStorageControl';

function place(over: Partial<Place> = {}): Place {
  return { mode: 'full', haveFiles: 10, haveBytes: 100, onlyHereFiles: 0, state: 'stored', percent: 100, online: true, known: true, name: 'X', ...over };
}

function setup(rowOver: Partial<StorageRow> = {}, places: Record<string, Place> = {}) {
  const row: StorageRow = {
    id: 'folder:f1', kind: 'folder', name: 'Docs', ownerName: null, files: 10, bytes: 100, unsafe: false,
    places: { [HUB_PLACE_ID]: place({ mode: null, name: 'Q Hub', haveFiles: 0 }), pc: place({ name: 'PC' }), phone: place({ name: 'Phone' }), ...places },
    ...rowOver,
  };
  const undo = vi.fn(async () => undefined);
  const setMode = vi.fn(async () => ({ undo }));
  const sc = { rows: ref([row]), setMode };
  return { row, sc, setMode, undo };
}

describe('changeMode', () => {
  it('releases at once when another full copy is online', async () => {
    const { sc, setMode } = setup();
    const r = await changeMode(sc, 'folder:f1', 'pc', 'on_demand', { confirmed: false });
    expect(r.ok).toBe(true);
    expect(setMode).toHaveBeenCalledWith('folder:f1', 'pc', 'on_demand', undefined);
  });

  it('undo_of_upgrade_asks_on_warn', async () => {
    // pc was on_demand; the only other full copy is offline: undoing the upgrade is a release that must ask
    const { sc, undo } = setup({}, {
      pc: place({ mode: 'on_demand', haveFiles: 0, state: 'on_demand' }),
      phone: place({ name: 'Phone', online: false }),
    });
    const r = await changeMode(sc, 'folder:f1', 'pc', 'full', { confirmed: false });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // after the upgrade the row shows pc as full with files
    sc.rows.value = [{ ...sc.rows.value[0]!, places: { ...sc.rows.value[0]!.places, pc: place({ name: 'PC' }) } }];
    const back = await r.undo!();
    expect(back).toEqual({ ok: false, ask: 'warn', offline: ['Phone'] });
    expect(undo).not.toHaveBeenCalled();
    const done = await r.undo!({ confirmed: true });
    expect(done.ok).toBe(true);
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it('last_copy_refused', async () => {
    const { sc, setMode } = setup({}, { pc: place({ name: 'PC', onlyHereFiles: 3 }) });
    const r = await changeMode(sc, 'folder:f1', 'pc', 'on_demand', { confirmed: true });
    expect(r).toEqual({ ok: false, refuse: 'last_copy' });
    expect(setMode).not.toHaveBeenCalled();
  });

  it('below_required_refused_with_text', async () => {
    const { sc, setMode } = setup({ hubRule: { mode: 'device_only', allowSingleCopy: false, fromFolderId: 'f1', requiredCopies: 2 } });
    const r = await changeMode(sc, 'folder:f1', 'pc', 'on_demand', { confirmed: true });
    expect(r).toEqual({ ok: false, refuse: 'below_required' });
    expect(setMode).not.toHaveBeenCalled();
    const t = vi.fn((k: string) => `T:${k}`);
    expect(refusalText('below_required', t as never)).toBe('T:qcErrBelowRequired');
    expect(refusalText('last_copy', t as never)).toBe('T:qcErrLast');
  });

  it('below_required allows release when enough device copies remain', async () => {
    const { sc, setMode } = setup(
      { hubRule: { mode: 'device_only', allowSingleCopy: true, fromFolderId: 'f1', requiredCopies: 1 } },
    );
    const r = await changeMode(sc, 'folder:f1', 'pc', 'on_demand', { confirmed: false });
    expect(r.ok).toBe(true);
    expect(setMode).toHaveBeenCalledTimes(1);
  });

  it('asks on warn without calling the hook, then sends plain once confirmed', async () => {
    const { sc, setMode } = setup({}, { phone: place({ name: 'Phone', online: false }) });
    const ask = await changeMode(sc, 'folder:f1', 'pc', 'on_demand', { confirmed: false });
    expect(ask).toEqual({ ok: false, ask: 'warn', offline: ['Phone'] });
    expect(setMode).not.toHaveBeenCalled();
    await changeMode(sc, 'folder:f1', 'pc', 'on_demand', { confirmed: true });
    expect(setMode).toHaveBeenCalledWith('folder:f1', 'pc', 'on_demand', undefined);
  });

  it('unknown_confirmed_sends_confirm_flag', async () => {
    const { sc, setMode } = setup({}, { pc: place({ name: 'PC', onlyHereFiles: null }) });
    const ask = await changeMode(sc, 'folder:f1', 'pc', 'on_demand', { confirmed: false });
    expect(ask).toEqual({ ok: false, ask: 'unknown', offline: [] });
    expect(setMode).not.toHaveBeenCalled();
    const r = await changeMode(sc, 'folder:f1', 'pc', 'on_demand', { confirmed: true });
    expect(r.ok).toBe(true);
    expect(setMode).toHaveBeenCalledWith('folder:f1', 'pc', 'on_demand', { confirmed: true });
  });

  it('turns unknown_copies from the hook into a question, other hook errors into error', async () => {
    const { sc, setMode } = setup();
    setMode.mockRejectedValueOnce(new StorageControlError('unknown_copies', 'x'));
    expect(await changeMode(sc, 'folder:f1', 'pc', 'on_demand', { confirmed: false })).toEqual({ ok: false, ask: 'unknown', offline: [] });
    const err = new StorageControlError('changed_elsewhere', 'y');
    setMode.mockRejectedValueOnce(err);
    expect(await changeMode(sc, 'folder:f1', 'pc', 'on_demand', { confirmed: false })).toEqual({ ok: false, error: err });
  });
});

describe('below_required with the hub holding the bytes', () => {
  const rule = { mode: 'device_only' as const, allowSingleCopy: false, fromFolderId: 'f1', requiredCopies: 2 };

  it('below_required_hub_present_one_device_allowed', async () => {
    const { sc, setMode } = setup(
      { hubRule: rule },
      { [HUB_PLACE_ID]: place({ mode: null, name: 'Q Hub', haveFiles: 10 }) },
    );
    const r = await changeMode(sc, 'folder:f1', 'pc', 'on_demand', { confirmed: false });
    expect(r.ok).toBe(true);
    expect(setMode).toHaveBeenCalledTimes(1);
  });

  it('below_required_refuses_without_hub_and_one_device', async () => {
    const { sc, setMode } = setup({ hubRule: rule });
    const r = await changeMode(sc, 'folder:f1', 'pc', 'on_demand', { confirmed: true });
    expect(r).toEqual({ ok: false, refuse: 'below_required' });
    expect(setMode).not.toHaveBeenCalled();
  });
});

describe('normalizeHubRule', () => {
  it('accepts the effective shape and the GET shape, and fails open on anything else', () => {
    const eff = { mode: 'device_only', allowSingleCopy: false, fromFolderId: 'f1', requiredCopies: 2 };
    expect(normalizeHubRule(eff)).toEqual(eff);
    // the real hub shapes: the map's own rule, and the GET answer
    expect(normalizeHubRule({ mode: 'device_only', allowSingleCopy: true })).toEqual({ mode: 'device_only', allowSingleCopy: true });
    expect(normalizeHubRule({ folderId: 'f1', own: { mode: 'device_only', allowSingleCopy: false }, effective: { mode: 'device_only', allowSingleCopy: false, fromFolderId: 'f1' }, requiredCopies: 2 }))
      .toEqual({ mode: 'device_only', allowSingleCopy: false, fromFolderId: 'f1', requiredCopies: 2 });
    expect(normalizeHubRule({ folderId: 'f1', own: null, effective: null, requiredCopies: 0 })).toBeNull();
    expect(normalizeHubRule({ own: true, effective: { mode: 'device_only', allowSingleCopy: true, fromFolderId: 'f1' }, requiredCopies: 1 }))
      .toEqual({ mode: 'device_only', allowSingleCopy: true, fromFolderId: 'f1', requiredCopies: 1 });
    expect(normalizeHubRule({ foo: 1 })).toBeNull();
    expect(normalizeHubRule('x')).toBeNull();
    expect(normalizeHubRule(null)).toBeNull();
  });
});

describe('hubFeatures', () => {
  it('hubFeatures_old_hub_all_false', () => {
    const off = { rules: false, move: false, drop: false, bytesQuota: false, downloadSource: false };
    expect(hubFeatures(null)).toEqual(off);
    expect(hubFeatures({})).toEqual(off);
    expect(hubFeatures({ features: {} })).toEqual(off);
  });
  it('reads the flags the hub sends', () => {
    expect(hubFeatures({ features: { rules: true, move: true, drop: true, bytesQuota: false, downloadSource: true } }))
      .toEqual({ rules: true, move: true, drop: true, bytesQuota: false, downloadSource: true });
  });
});
