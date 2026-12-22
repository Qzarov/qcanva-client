import { describe, expect, it } from 'vitest';
import type {
  DriveDevice,
  DriveDevicePolicy,
  DriveSafetyFolderItem,
  DriveStorageMap,
} from '../api/drive';
import { HUB_PLACE_ID, buildMatrix, canRelease, hubRuleInherited, nestedDiffers, rowTarget, type StorageRow } from './model';

const NOW = Date.parse('2026-12-22T05:00:00Z');
const ONLINE_AT = '2026-12-22T04:59:30Z';
const OFFLINE_AT = '2026-12-22T04:40:00Z';

function makeDevice(overrides: Partial<DriveDevice> & { id: string; name: string }): DriveDevice {
  return {
    kind: 'pc',
    keeper: false,
    folderId: null,
    createdAt: '2026-12-01T00:00:00Z',
    lastSeenAt: ONLINE_AT,
    endpointId: null,
    relayUrl: null,
    defaultMode: 'on_demand',
    rootFiles: null,
    folders: [],
    syncStatus: { state: 'synced' },
    syncStatusAt: ONLINE_AT,
    ...overrides,
  };
}

function makePolicy(overrides: Partial<DriveDevicePolicy> = {}): DriveDevicePolicy {
  return {
    defaultMode: 'on_demand',
    rootFiles: null,
    rules: [],
    subscriptions: [],
    ...overrides,
  };
}

describe('buildMatrix & canRelease', () => {
  it('computes states, percent, and hub place accurately', () => {
    const devOnline = makeDevice({ id: 'd1', name: 'Laptop', lastSeenAt: ONLINE_AT });
    const devOffline = makeDevice({ id: 'd2', name: 'Desktop', lastSeenAt: OFFLINE_AT });

    const storageMap: DriveStorageMap = {
      folders: [
        {
          folderId: null,
          name: null,
          files: 0,
          bytes: 0,
          onHubFiles: 0,
          onHubBytes: 0,
          singleCopyFiles: 0,
          unsafeFiles: 0,
          devices: [],
        },
        {
          folderId: 'work',
          name: 'Work',
          files: 10,
          bytes: 1000,
          onHubFiles: 10,
          onHubBytes: 1000,
          singleCopyFiles: 0,
          unsafeFiles: 0,
          devices: [
            { nodeId: 'd1', files: 9, bytes: 1000, onlyHereFiles: 0 }, // 10th file is 0 bytes!
            { nodeId: 'd2', files: 4, bytes: 450, onlyHereFiles: 0 },
          ],
        },
        {
          folderId: 'media',
          name: 'Media',
          files: 5,
          bytes: 500,
          onHubFiles: 5,
          onHubBytes: 500,
          singleCopyFiles: 5,
          unsafeFiles: 0,
          devices: [],
        },
      ],
      albums: [],
    };

    const policies: Record<string, DriveDevicePolicy> = {
      d1: makePolicy({
        rootFiles: 'full',
        rules: [
          { folderId: 'work', mode: 'full' },
          { folderId: 'media', mode: 'on_demand' },
        ],
      }),
      d2: makePolicy({
        rootFiles: 'none',
        rules: [
          { folderId: 'work', mode: 'full' },
          { folderId: 'media', mode: 'none' },
        ],
      }),
    };

    const rows = buildMatrix({
      storageMap,
      devices: [devOnline, devOffline],
      policies,
      now: NOW,
    });

    const rootRow = rows.find((r) => r.kind === 'root_files')!;
    expect(rootRow.files).toBe(0);
    expect(rootRow.bytes).toBe(0);
    expect(rootRow.places.d1?.state).toBe('stored');
    expect(rootRow.places.d1?.percent).toBeNull();
    expect(rootRow.places.d2?.state).toBe('hidden');
    expect(rootRow.places[HUB_PLACE_ID]?.state).toBe('stored');
    expect(rootRow.places[HUB_PLACE_ID]?.mode).toBeNull();
    expect(rootRow.places[HUB_PLACE_ID]?.online).toBe(true);

    const workRow = rows.find((r) => r.name === 'Work')!;
    expect(workRow.unsafe).toBe(false);
    expect(workRow.places[HUB_PLACE_ID]).toMatchObject({
      mode: null,
      haveFiles: 10,
      haveBytes: 1000,
      onlyHereFiles: 0,
      state: 'stored',
      percent: 100,
      online: true,
      known: true,
    });
    expect(workRow.places.d1).toMatchObject({
      mode: 'full',
      haveFiles: 9,
      haveBytes: 1000,
      onlyHereFiles: 0,
      state: 'loading',
      percent: 99,
      online: true,
      known: true,
    });
    expect(workRow.places.d2).toMatchObject({
      mode: 'full',
      haveFiles: 4,
      haveBytes: 450,
      onlyHereFiles: 0,
      state: 'queued',
      percent: 45,
      online: false,
      known: true,
    });

    const mediaRow = rows.find((r) => r.name === 'Media')!;
    expect(mediaRow.places.d1?.state).toBe('on_demand');
    expect(mediaRow.places.d2?.state).toBe('hidden');
    expect(mediaRow.places[HUB_PLACE_ID]?.onlyHereFiles).toBe(5);
  });

  it('mode full on an offline device is NOT a copy', () => {
    const pc = makeDevice({ id: 'pc', name: 'PC', lastSeenAt: ONLINE_AT });
    const backup = makeDevice({ id: 'backup', name: 'Backup', lastSeenAt: OFFLINE_AT });

    const storageMap: DriveStorageMap = {
      folders: [
        {
          folderId: 'f1',
          name: 'Docs',
          files: 4,
          bytes: 400,
          onHubFiles: 0,
          onHubBytes: 0,
          singleCopyFiles: 4,
          unsafeFiles: 4,
          devices: [
            { nodeId: 'pc', files: 4, bytes: 400, onlyHereFiles: 4 },
            { nodeId: 'backup', files: 0, bytes: 0, onlyHereFiles: 0 },
          ],
        },
      ],
      albums: [],
    };

    const [row] = buildMatrix({
      storageMap,
      devices: [pc, backup],
      policies: {
        pc: makePolicy({ rules: [{ folderId: 'f1', mode: 'full' }] }),
        backup: makePolicy({ rules: [{ folderId: 'f1', mode: 'full' }] }),
      },
      now: NOW,
    });

    expect(row!.places.backup?.state).toBe('queued');
    expect(row!.places.backup?.haveFiles).toBe(0);
    expect(row!.unsafe).toBe(true);
    expect(canRelease(row!, 'pc')).toEqual({ ok: false, why: 'last_copy' });
  });

  it('half of a folder on each of two devices is NOT two copies', () => {
    const pc = makeDevice({ id: 'pc', name: 'PC', lastSeenAt: ONLINE_AT });
    const phone = makeDevice({ id: 'phone', name: 'Phone', lastSeenAt: ONLINE_AT, kind: 'phone' });

    const storageMap: DriveStorageMap = {
      folders: [
        {
          folderId: 'f1',
          name: 'Split',
          files: 2,
          bytes: 200,
          onHubFiles: 0,
          onHubBytes: 0,
          singleCopyFiles: 2,
          unsafeFiles: 2,
          devices: [
            { nodeId: 'pc', files: 1, bytes: 100, onlyHereFiles: 1 },
            { nodeId: 'phone', files: 1, bytes: 100, onlyHereFiles: 1 },
          ],
        },
      ],
      albums: [],
    };

    const [row] = buildMatrix({
      storageMap,
      devices: [pc, phone],
      policies: {
        pc: makePolicy({ rules: [{ folderId: 'f1', mode: 'on_demand' }] }),
        phone: makePolicy({ rules: [{ folderId: 'f1', mode: 'on_demand' }] }),
      },
      now: NOW,
    });

    expect(row!.unsafe).toBe(true);
    expect(row!.places.pc?.state).toBe('partial');
    expect(row!.places.phone?.state).toBe('partial');
    expect(canRelease(row!, 'pc')).toEqual({ ok: false, why: 'last_copy' });
    expect(canRelease(row!, 'phone')).toEqual({ ok: false, why: 'last_copy' });
  });

  it('counting-copy rules: only hub or known full non-releasing places count; warn on full offline, unknown on splits / unlisted / stale', () => {
    const pc = makeDevice({ id: 'pc', name: 'Work PC', lastSeenAt: ONLINE_AT });
    const nas = makeDevice({ id: 'nas', name: 'Home NAS', lastSeenAt: OFFLINE_AT, kind: 'home' });
    const fullPolicies = {
      pc: makePolicy({ rules: [{ folderId: 'f1', mode: 'full' }, { folderId: 'f2', mode: 'full' }, { folderId: 'f3', mode: 'full' }] }),
      nas: makePolicy({ rules: [{ folderId: 'f1', mode: 'full' }, { folderId: 'f2', mode: 'full' }, { folderId: 'f3', mode: 'full' }] }),
    };

    // Case 1: counting offline NAS has ALL 10/10 files -> warn with NAS name.
    const map1: DriveStorageMap = {
      folders: [
        {
          folderId: 'f1',
          name: 'Archive',
          files: 10,
          bytes: 1000,
          onHubFiles: 0,
          onHubBytes: 0,
          singleCopyFiles: 0,
          unsafeFiles: 0,
          devices: [
            { nodeId: 'pc', files: 10, bytes: 1000, onlyHereFiles: 0 },
            { nodeId: 'nas', files: 10, bytes: 1000, onlyHereFiles: 0 },
          ],
        },
      ],
      albums: [],
    };
    const [row1] = buildMatrix({ storageMap: map1, devices: [pc, nas], policies: fullPolicies, now: NOW });
    expect(canRelease(row1!, 'pc')).toEqual({ ok: 'warn', offline: ['Home NAS'] });

    // Case 1b: NAS is on_demand (not full) -> NAS does NOT count, but holds files in map -> unknown (not un-bypassable last_copy)!
    const [row1OnDemand] = buildMatrix({
      storageMap: map1,
      devices: [pc, nas],
      policies: {
        pc: makePolicy({ rules: [{ folderId: 'f1', mode: 'full' }] }),
        nas: makePolicy({ rules: [{ folderId: 'f1', mode: 'on_demand' }] }),
      },
      now: NOW,
    });
    expect(canRelease(row1OnDemand!, 'pc')).toEqual({ ok: false, why: 'unknown' });

    // Case 1c: NAS is full, online, but itself waiting for a release -> does NOT count -> unknown!
    const nasOnline = makeDevice({ id: 'nas', name: 'Home NAS', lastSeenAt: ONLINE_AT, kind: 'home' });
    const [row1Releasing] = buildMatrix({
      storageMap: map1,
      devices: [pc, nasOnline],
      policies: fullPolicies,
      releasingKeys: new Set(['nas:folder:f1']),
      now: NOW,
    });
    expect(canRelease(row1Releasing!, 'pc')).toEqual({ ok: false, why: 'unknown' });

    // Case 1d: NAS policy read failed (failedPolicyIds) -> does NOT count -> unknown!
    const [row1PolicyFailed] = buildMatrix({
      storageMap: map1,
      devices: [pc, nasOnline],
      policies: fullPolicies,
      failedPolicyIds: new Set(['nas']),
      now: NOW,
    });
    expect(row1PolicyFailed!.places.nas?.known).toBe(false);
    expect(canRelease(row1PolicyFailed!, 'pc')).toEqual({ ok: false, why: 'unknown' });

    // Case 1e: no copy of ANY file outside target in fresh map (even if onlyHereFiles were 0) -> last_copy!
    const mapNowhereElse: DriveStorageMap = {
      folders: [
        {
          folderId: 'f1',
          name: 'Solo',
          files: 10,
          bytes: 1000,
          onHubFiles: 0,
          onHubBytes: 0,
          singleCopyFiles: 0,
          unsafeFiles: 0,
          devices: [
            { nodeId: 'pc', files: 10, bytes: 1000, onlyHereFiles: 0 },
            { nodeId: 'nas', files: 0, bytes: 0, onlyHereFiles: 0 },
          ],
        },
      ],
      albums: [],
    };
    const [rowNowhereElse] = buildMatrix({
      storageMap: mapNowhereElse,
      devices: [pc, nasOnline],
      policies: fullPolicies,
      now: NOW,
    });
    expect(canRelease(rowNowhereElse!, 'pc')).toEqual({ ok: false, why: 'last_copy' });

    // Case 2: split between online hub (5/10) and counting NAS (5/10) -> counters cannot prove -> unknown!
    const map2: DriveStorageMap = {
      folders: [
        {
          folderId: 'f2',
          name: 'Mixed',
          files: 10,
          bytes: 1000,
          onHubFiles: 5,
          onHubBytes: 500,
          singleCopyFiles: 0,
          unsafeFiles: 0,
          devices: [
            { nodeId: 'pc', files: 10, bytes: 1000, onlyHereFiles: 0 },
            { nodeId: 'nas', files: 5, bytes: 500, onlyHereFiles: 0 },
          ],
        },
      ],
      albums: [],
    };
    const [row2] = buildMatrix({ storageMap: map2, devices: [pc, nas], policies: fullPolicies, now: NOW });
    expect(canRelease(row2!, 'pc')).toEqual({ ok: false, why: 'unknown' });

    // Case 3: hub (online) has ALL 10/10 files -> ok even if NAS is offline!
    const map3: DriveStorageMap = {
      folders: [
        {
          folderId: 'f3',
          name: 'Safe',
          files: 10,
          bytes: 1000,
          onHubFiles: 10,
          onHubBytes: 1000,
          singleCopyFiles: 0,
          unsafeFiles: 0,
          devices: [
            { nodeId: 'pc', files: 10, bytes: 1000, onlyHereFiles: 0 },
            { nodeId: 'nas', files: 5, bytes: 500, onlyHereFiles: 0 },
          ],
        },
      ],
      albums: [],
    };
    const [row3] = buildMatrix({ storageMap: map3, devices: [pc, nas], policies: fullPolicies, now: NOW });
    expect(canRelease(row3!, 'pc')).toEqual({ ok: true });

    // Case 4: logged_out counting device counts as offline -> warn with its name.
    const loggedOut = makeDevice({
      id: 'nas',
      name: 'Signed-out NAS',
      lastSeenAt: ONLINE_AT,
      syncStatus: { state: 'logged_out' },
    });
    const [row4] = buildMatrix({ storageMap: map1, devices: [pc, loggedOut], policies: fullPolicies, now: NOW });
    // A signed-out device is not a place and never a copy: the only holder left is «pc».
    expect(row4!.places.nas).toBeUndefined();
    expect(canRelease(row4!, 'pc')).toEqual({ ok: false, why: 'last_copy' });

    // Case 5: map names a device not in listDevices -> unknown when no counting place has all files.
    const mapUnlisted: DriveStorageMap = {
      folders: [
        {
          folderId: 'f1',
          name: 'Archive',
          files: 10,
          bytes: 1000,
          onHubFiles: 0,
          onHubBytes: 0,
          singleCopyFiles: 0,
          unsafeFiles: 0,
          devices: [
            { nodeId: 'pc', files: 10, bytes: 1000, onlyHereFiles: 0 },
            { nodeId: 'unlisted-dev', files: 10, bytes: 1000, onlyHereFiles: 0 },
          ],
        },
      ],
      albums: [],
    };
    const [rowUnlisted] = buildMatrix({
      storageMap: mapUnlisted,
      devices: [pc],
      policies: { pc: makePolicy({ rules: [{ folderId: 'f1', mode: 'full' }] }) },
      now: NOW,
    });
    expect(canRelease(rowUnlisted!, 'pc')).toEqual({ ok: false, why: 'unknown' });

    // Case 6: outdated map (storageMapFresh: false) -> onlyHereFiles is null, canRelease is unknown.
    const [rowStale] = buildMatrix({
      storageMap: map3,
      storageMapFresh: false,
      devices: [pc, nas],
      policies: fullPolicies,
      now: NOW,
    });
    expect(rowStale!.unsafe).toBeNull();
    expect(rowStale!.places.pc?.onlyHereFiles).toBeNull();
    expect(canRelease(rowStale!, 'pc')).toEqual({ ok: false, why: 'unknown' });
  });

  it('shows nested rules (both higher and lower than parent) as partial and excludes lower-nested folders from counting copies', () => {
    const pc = makeDevice({
      id: 'pc',
      name: 'PC',
      folders: [
        { folderId: null, name: null, mode: 'none' },
        { folderId: 'sub', name: 'Sub', mode: 'full', topFolderId: 'work', path: ['Work', 'Sub'] },
      ],
    });
    const home = makeDevice({
      id: 'home',
      name: 'Home',
      folders: [
        { folderId: 'work', name: 'Work', mode: 'full' },
        { folderId: 'sub', name: 'Sub', mode: 'none', topFolderId: 'work', path: ['Work', 'Sub'] },
      ],
    });
    const storageMap: DriveStorageMap = {
      folders: [
        {
          folderId: 'work',
          name: 'Work',
          files: 10,
          bytes: 1000,
          onHubFiles: 0,
          onHubBytes: 0,
          singleCopyFiles: 0,
          unsafeFiles: 0,
          devices: [
            { nodeId: 'pc', files: 10, bytes: 1000, onlyHereFiles: 0 },
            { nodeId: 'home', files: 6, bytes: 600, onlyHereFiles: 0 },
          ],
        },
      ],
      albums: [],
    };
    const policies: Record<string, DriveDevicePolicy> = {
      pc: makePolicy({
        rules: [
          { folderId: null, mode: 'none' },
          { folderId: 'sub', mode: 'full' },
        ],
      }),
      home: makePolicy({
        rules: [
          { folderId: 'work', mode: 'full' },
          { folderId: 'sub', mode: 'none' },
        ],
      }),
    };

    const [row] = buildMatrix({ storageMap, devices: [pc, home], policies, now: NOW });
    expect(row!.places.pc?.mode).toBe('none');
    expect(row!.places.pc?.state).toBe('stored');
    // Parent full + nested none with 6/10 files must be 'partial', NOT 'loading' forever!
    expect(row!.places.home?.mode).toBe('full');
    expect(row!.places.home?.state).toBe('partial');
    // home has an excluded nested subfolder (not counting), while it still holds files -> unknown!
    expect(canRelease(row!, 'pc')).toEqual({ ok: false, why: 'unknown' });
  });

  it('handles hub without storage-map (404 fallback): modes & sizes visible, unsafe & onlyHereFiles null, canRelease unknown', () => {
    const pc = makeDevice({
      id: 'pc',
      name: 'PC',
      folders: [{ folderId: 'work', name: 'Work', mode: 'full' }],
    });
    const safetyFolders: DriveSafetyFolderItem[] = [
      { folderId: null, name: null, files: 2, bytes: 200, onHubFiles: 2, onHubBytes: 200 },
      { folderId: 'work', name: 'Work', files: 8, bytes: 800, onHubFiles: 8, onHubBytes: 800 },
    ];

    const rows = buildMatrix({
      storageMap: null,
      safetyFolders,
      devices: [pc],
      policies: { pc: makePolicy({ rootFiles: 'on_demand', rules: [{ folderId: 'work', mode: 'full' }] }) },
      now: NOW,
    });

    expect(rows).toHaveLength(2);
    const work = rows.find((r) => r.name === 'Work')!;
    expect(work.files).toBe(8);
    expect(work.bytes).toBe(800);
    expect(work.unsafe).toBeNull();
    expect(work.places.pc?.mode).toBe('full');
    expect(work.places.pc?.onlyHereFiles).toBeNull();
    expect(work.places.pc?.haveFiles).toBeNull();
    expect(work.places.pc?.haveBytes).toBeNull();
    expect(work.places.pc?.percent).toBeNull();
    expect(work.places[HUB_PLACE_ID]?.onlyHereFiles).toBeNull();
    expect(work.places[HUB_PLACE_ID]?.haveFiles).toBe(8);
    expect(work.places[HUB_PLACE_ID]?.haveBytes).toBe(800);
    expect(canRelease(work, 'pc')).toEqual({ ok: false, why: 'unknown' });
    expect(canRelease(work, HUB_PLACE_ID)).toEqual({ ok: false, why: 'unknown' });
  });

  it('handles albums: device without subscription has mode none; device whose policy failed has known: false', () => {
    const pc = makeDevice({ id: 'pc', name: 'PC' });
    const phone = makeDevice({ id: 'phone', name: 'Phone', kind: 'phone' });
    const storageMap: DriveStorageMap = {
      folders: [],
      albums: [
        {
          albumId: 'alb-1',
          name: 'Summer',
          ownerName: 'Alice',
          files: 5,
          bytes: 500,
          onHubFiles: 5,
          onHubBytes: 500,
          singleCopyFiles: 0,
          unsafeFiles: 0,
          devices: [],
        },
      ],
    };

    const rows = buildMatrix({
      storageMap,
      devices: [pc, phone],
      policies: {
        pc: makePolicy({ subscriptions: [] }),
        phone: null,
      },
      now: NOW,
    });

    expect(rows).toHaveLength(1);
    const alb = rows[0]!;
    expect(alb.kind).toBe('album');
    expect(alb.ownerName).toBe('Alice');
    expect(alb.places.pc).toMatchObject({ mode: 'none', state: 'hidden', known: true });
    expect(alb.places.phone).toMatchObject({ mode: null, known: false });
  });

  it('hides albums when loaded device policies do not contain subscriptions', () => {
    const pc = makeDevice({ id: 'pc', name: 'PC' });
    const storageMap: DriveStorageMap = {
      folders: [
        {
          folderId: 'f1',
          name: 'Docs',
          files: 1,
          bytes: 100,
          onHubFiles: 1,
          onHubBytes: 100,
          singleCopyFiles: 0,
          unsafeFiles: 0,
          devices: [],
        },
      ],
      albums: [
        {
          albumId: 'alb-1',
          name: 'Summer',
          ownerName: 'Alice',
          files: 5,
          bytes: 500,
          onHubFiles: 5,
          onHubBytes: 500,
          singleCopyFiles: 0,
          unsafeFiles: 0,
          devices: [],
        },
      ],
    };

    const oldPolicy = {
      defaultMode: 'full' as const,
      rootFiles: null,
      rules: [],
    } as DriveDevicePolicy;

    const rows = buildMatrix({
      storageMap,
      devices: [pc],
      policies: { pc: oldPolicy },
      now: NOW,
    });

    expect(rows.map((r) => r.kind)).toEqual(['folder']);
  });

  it('rebuilds 500 rows x 7 places under 10 ms and keeps object identity for unchanged rows', () => {
    const devices: DriveDevice[] = Array.from({ length: 6 }, (_, i) =>
      makeDevice({ id: `d${i}`, name: `Device ${i}`, lastSeenAt: i % 2 === 0 ? ONLINE_AT : OFFLINE_AT }),
    );
    const policies: Record<string, DriveDevicePolicy> = {};
    for (const d of devices) {
      policies[d.id] = makePolicy({
        rules: Array.from({ length: 50 }, (_, j) => ({
          folderId: `f-${j}`,
          mode: j % 3 === 0 ? 'full' : j % 3 === 1 ? 'on_demand' : 'none',
        })),
      });
    }
    const folders: DriveStorageMap['folders'] = Array.from({ length: 500 }, (_, i) => ({
      folderId: `f-${i}`,
      name: `Folder ${String(i).padStart(3, '0')}`,
      files: 10,
      bytes: 10_000,
      onHubFiles: 10,
      onHubBytes: 10_000,
      singleCopyFiles: 0,
      unsafeFiles: 0,
      devices: devices.map((d) => ({ nodeId: d.id, files: 5, bytes: 5000, onlyHereFiles: 0 })),
    }));
    const storageMap: DriveStorageMap = { folders, albums: [] };

    const initial: StorageRow[] = buildMatrix({ storageMap, devices, policies, now: NOW });
    expect(initial).toHaveLength(500);
    expect(Object.keys(initial[0]!.places)).toHaveLength(7);

    const updatedFolders = folders.slice();
    updatedFolders[250] = {
      ...updatedFolders[250]!,
      devices: updatedFolders[250]!.devices.map((x) =>
        x.nodeId === 'd0' ? { ...x, files: 10, bytes: 10_000 } : x,
      ),
    };
    const updatedMap: DriveStorageMap = { folders: updatedFolders, albums: [] };

    const t0 = performance.now();
    const rebuilt = buildMatrix({
      storageMap: updatedMap,
      devices,
      policies,
      now: NOW,
      prevRows: initial,
    });
    const elapsedMs = performance.now() - t0;

    expect(elapsedMs).toBeLessThan(10);
    expect(rebuilt).toHaveLength(500);

    let sameCount = 0;
    let changedCount = 0;
    for (let i = 0; i < 500; i += 1) {
      if (rebuilt[i] === initial[i]) sameCount += 1;
      else changedCount += 1;
    }
    expect(sameCount).toBe(499);
    expect(changedCount).toBe(1);
    expect(rebuilt[250]!.places.d0?.state).toBe('stored');
  });
});

describe('signed-out devices (state: logged_out)', () => {
  const folder = (devices: DriveStorageMap['folders'][number]['devices'], over: Partial<DriveStorageMap['folders'][number]> = {}) => ({
    folderId: 'f1', name: 'Docs', files: 10, bytes: 1000, onHubFiles: 0, onHubBytes: 0,
    singleCopyFiles: 0, unsafeFiles: 0, devices, ...over,
  });
  const pc = makeDevice({ id: 'pc', name: 'PC' });
  const policies = { pc: makePolicy({ rules: [{ folderId: 'f1', mode: 'full' }] }), old: makePolicy({ rules: [{ folderId: 'f1', mode: 'full' }] }) };

  it('never counts as a copy: canRelease sees only the real places (hub-state and device-state, both shapes)', () => {
    const map: DriveStorageMap = {
      folders: [folder([
        { nodeId: 'pc', files: 10, bytes: 1000, onlyHereFiles: 0 },
        { nodeId: 'old', files: 10, bytes: 1000, onlyHereFiles: 0, state: 'logged_out' } as never,
      ])],
      albums: [],
    };
    // marked only in the map (new hub)
    const oldNew = makeDevice({ id: 'old', name: 'Old', syncStatus: { state: 'synced' } });
    const [a] = buildMatrix({ storageMap: map, devices: [pc, oldNew], policies, now: NOW });
    expect(canRelease(a!, 'pc')).toEqual({ ok: false, why: 'last_copy' });
    // marked only in the devices list, via top-level state (new hub)
    const mapPlain: DriveStorageMap = { folders: [folder([
      { nodeId: 'pc', files: 10, bytes: 1000, onlyHereFiles: 0 },
      { nodeId: 'old', files: 10, bytes: 1000, onlyHereFiles: 0 },
    ])], albums: [] };
    const oldTop = { ...makeDevice({ id: 'old', name: 'Old' }), state: 'logged_out' } as unknown as DriveDevice;
    const [b] = buildMatrix({ storageMap: mapPlain, devices: [pc, oldTop], policies, now: NOW });
    expect(canRelease(b!, 'pc')).toEqual({ ok: false, why: 'last_copy' });
    // and via syncStatus (today's hub)
    const oldSync = makeDevice({ id: 'old', name: 'Old', syncStatus: { state: 'logged_out' } });
    const [c] = buildMatrix({ storageMap: mapPlain, devices: [pc, oldSync], policies, now: NOW });
    expect(canRelease(c!, 'pc')).toEqual({ ok: false, why: 'last_copy' });
  });

  it('is not a place of the row (no column, no cell)', () => {
    const oldSync = makeDevice({ id: 'old', name: 'Old', syncStatus: { state: 'logged_out' } });
    const [row] = buildMatrix({ storageMap: { folders: [folder([])], albums: [] }, devices: [pc, oldSync], policies, now: NOW });
    expect(Object.keys(row!.places).sort()).toEqual([HUB_PLACE_ID, 'pc'].sort());
  });

  it('hub after 6693944: the map omits the signed-out device, the devices list marks it; nothing flags it unlisted or offline', () => {
    const oldSync = makeDevice({ id: 'old', name: 'Old', syncStatus: { state: 'logged_out' } });
    const map: DriveStorageMap = { folders: [folder([{ nodeId: 'pc', files: 10, bytes: 1000, onlyHereFiles: 0 }], { onHubFiles: 10, onHubBytes: 1000 })], albums: [] };
    const [row] = buildMatrix({ storageMap: map, devices: [pc, oldSync], policies, now: NOW });
    expect(row!.places.old).toBeUndefined();
    expect(row!.hasUnlistedDevice).toBeUndefined();
    expect(canRelease(row!, 'pc')).toEqual({ ok: true });
  });

  it('a row whose second copy was only on a signed-out device is unsafe', () => {
    const map: DriveStorageMap = { folders: [folder([
      { nodeId: 'pc', files: 10, bytes: 1000, onlyHereFiles: 0 },
      { nodeId: 'old', files: 10, bytes: 1000, onlyHereFiles: 0, state: 'logged_out' } as never,
    ])], albums: [] };
    const [row] = buildMatrix({ storageMap: map, devices: [pc], policies, now: NOW });
    expect(row!.unsafe).toBe(false); // pc holds everything itself
    const map2: DriveStorageMap = { folders: [folder([
      { nodeId: 'pc', files: 4, bytes: 400, onlyHereFiles: 0 },
      { nodeId: 'old', files: 10, bytes: 1000, onlyHereFiles: 0, state: 'logged_out' } as never,
    ])], albums: [] };
    const [row2] = buildMatrix({ storageMap: map2, devices: [pc], policies, now: NOW });
    expect(row2!.unsafe).toBe(true);
    expect(row2!.hasUnlistedDevice).toBeUndefined();
  });
});

describe('nested folders in the map (M3)', () => {
  const dev = makeDevice({ id: 'pc', name: 'PC' });
  const fold = (folderId: string, name: string, parentId: string | null, extra: Record<string, unknown> = {}) => ({
    folderId, name, parentId, files: 4, bytes: 400, onHubFiles: 4, onHubBytes: 400, singleCopyFiles: 0, unsafeFiles: 0, devices: [], ...extra,
  });
  const mapOf = (folders: unknown[], features?: unknown): DriveStorageMap =>
    ({ folders, albums: [], ...(features ? { features } : {}) }) as unknown as DriveStorageMap;
  const build = (map: DriveStorageMap, rules: Array<{ folderId: string; mode: 'full' | 'on_demand' | 'none' }> = []) =>
    buildMatrix({ storageMap: map, devices: [dev], policies: { pc: makePolicy({ rules }) }, now: NOW });

  it('nested_folder_row_has_parent_and_depth_under_its_parent', () => {
    const rows = build(mapOf([
      fold('z', 'Zed', null), fold('b', 'B-sub', 'a'), fold('a', 'Alpha', null), fold('c', 'deep', 'b'),
    ]));
    expect(rows.map((r) => [r.id, r.depth ?? 0, r.parentId ?? null])).toEqual([
      ['folder:a', 0, null], ['folder:b', 1, 'a'], ['folder:c', 2, 'b'], ['folder:z', 0, null],
    ]);
  });

  it('orphan_and_looping_parents_are_shown_not_lost', () => {
    const rows = build(mapOf([fold('o', 'Orphan', 'missing'), fold('x', 'X', 'y'), fold('y', 'Y', 'x')]));
    expect(rows.map((r) => r.id).sort()).toEqual(['folder:o', 'folder:x', 'folder:y']);
  });

  it('nested_folder_can_be_kept_on_the_computer_like_a_top_one', () => {
    const rows = build(mapOf([fold('a', 'Alpha', null), fold('b', 'Sub', 'a')]), [{ folderId: 'a', mode: 'on_demand' }]);
    const sub = rows.find((r) => r.id === 'folder:b')!;
    expect(rowTarget(sub)).toEqual({ kind: 'folder', folderId: 'b' });
    expect(sub.places.pc!.known).toBe(true);
  });

  it('nested_folder_inherits_device_mode_from_nearest_ancestor_rule', () => {
    const rows = build(mapOf([fold('a', 'A', null), fold('b', 'B', 'a'), fold('c', 'C', 'b')]), [{ folderId: 'a', mode: 'full' }]);
    expect(rows.find((r) => r.id === 'folder:c')!.places.pc).toMatchObject({ mode: 'full', inheritedFrom: 'a' });
    expect(rows.find((r) => r.id === 'folder:a')!.places.pc!.inheritedFrom).toBeUndefined();
  });

  it('parent_mode_does_not_override_child_with_its_own_rule', () => {
    const rules = [{ folderId: 'a', mode: 'full' as const }, { folderId: 'b', mode: 'none' as const }];
    const rows = build(mapOf([fold('a', 'A', null), fold('b', 'B', 'a'), fold('c', 'C', 'b')]), rules);
    expect(rows.find((r) => r.id === 'folder:b')!.places.pc).toMatchObject({ mode: 'none' });
    expect(rows.find((r) => r.id === 'folder:b')!.places.pc!.inheritedFrom).toBeUndefined();
    expect(rows.find((r) => r.id === 'folder:c')!.places.pc).toMatchObject({ mode: 'none', inheritedFrom: 'b' });
  });

  it('hub_rule_on_nested_folder_shows_inherited_from_the_parent', () => {
    const feats = { rules: true };
    const rows = build(mapOf([
      fold('a', 'A', null, { hubRule: { mode: 'device_only', allowSingleCopy: false } }),
      fold('b', 'B', 'a', { hubRule: null }),
      fold('c', 'C', 'a', { hubRule: { mode: 'keep', allowSingleCopy: false } }),
    ], feats));
    const [a, b, c] = ['a', 'b', 'c'].map((k) => rows.find((r) => r.id === `folder:${k}`)!);
    expect(b!.hubRule).toMatchObject({ mode: 'device_only', fromFolderId: 'a' });
    expect(hubRuleInherited(b!)).toBe(true);
    expect(hubRuleInherited(a!)).toBe(false);
    expect(c!.hubRule!.mode).toBe('keep');
    expect(hubRuleInherited(c!)).toBe(false);
  });

  it('flat_map_builds_the_same_rows_as_before', () => {
    const rows = build(mapOf([{ ...fold('a', 'A', null), parentId: undefined }, { ...fold('b', 'B', null), parentId: undefined }]));
    expect(rows.every((r) => r.parentId === undefined && r.depth === undefined)).toBe(true);
  });

  const rulesOn = { rules: true };
  const own = { mode: 'device_only', allowSingleCopy: false };

  it('hub_effective_rule_wins_over_the_client_walk', () => {
    const rows = build(mapOf([
      fold('a', 'A', null, { hubRule: own }),
      fold('b', 'B', 'a', { hubRule: null, effectiveHubRule: null }),
      fold('c', 'C', 'a', { hubRule: null, effectiveHubRule: { mode: 'device_only', allowSingleCopy: true, fromFolderId: 'a' } }),
    ], rulesOn));
    expect(rows.find((r) => r.id === 'folder:b')!.hubRule).toBeNull();
    expect(rows.find((r) => r.id === 'folder:c')!.hubRule).toMatchObject({ mode: 'device_only', allowSingleCopy: true, fromFolderId: 'a' });
  });

  it('missing_parent_is_unknown_not_no_rule_and_makes_no_inherited_tag', () => {
    const rows = build(mapOf([
      fold('g', 'G', null, { hubRule: own }),
      fold('c', 'C', 'unlisted', { hubRule: null }),
    ], rulesOn));
    const c = rows.find((r) => r.id === 'folder:c')!;
    expect(c.hubRule).toBeNull();
    expect(hubRuleInherited(c)).toBe(false);
  });

  it('parent_loop_gives_no_inherited_rule', () => {
    const rows = build(mapOf([
      fold('x', 'X', 'y', { hubRule: null }),
      fold('y', 'Y', 'x', { hubRule: null }),
    ], rulesOn));
    expect(rows.every((r) => r.hubRule === null)).toBe(true);
  });

  it('walk_is_the_fallback_when_the_hub_sends_no_effective_rule', () => {
    const rows = build(mapOf([
      fold('a', 'A', null, { hubRule: own }),
      fold('b', 'B', 'a', { hubRule: null }),
    ], rulesOn));
    expect(rows.find((r) => r.id === 'folder:b')!.hubRule).toMatchObject({ mode: 'device_only', fromFolderId: 'a' });
  });

  it('nestedDiffers_sees_a_child_with_its_own_mode_or_rule', () => {
    const rows = build(mapOf([fold('a', 'A', null), fold('b', 'B', 'a'), fold('c', 'C', 'a')]),
      [{ folderId: 'a', mode: 'full' }, { folderId: 'c', mode: 'none' }]);
    expect(nestedDiffers(rows, rows.find((r) => r.id === 'folder:a')!)).toBe(true);
    expect(nestedDiffers(rows, rows.find((r) => r.id === 'folder:b')!)).toBe(false);
    const same = build(mapOf([fold('a', 'A', null), fold('b', 'B', 'a')]), [{ folderId: 'a', mode: 'full' }]);
    expect(nestedDiffers(same, same[0]!)).toBe(false);
  });
});
