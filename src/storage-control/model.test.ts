import { describe, expect, it } from 'vitest';
import type {
  DriveDevice,
  DriveDevicePolicy,
  DriveSafetyFolderItem,
  DriveStorageMap,
} from '../api/drive';
import {
  HUB_PLACE_ID,
  buildMatrix,
  canRelease,
  type StorageRow,
} from './model';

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
    // 0 files with mode full => stored; 0 bytes => percent null.
    expect(rootRow.places.d1?.state).toBe('stored');
    expect(rootRow.places.d1?.percent).toBeNull();
    expect(rootRow.places.d2?.state).toBe('hidden');
    expect(rootRow.places[HUB_PLACE_ID]?.state).toBe('stored');
    expect(rootRow.places[HUB_PLACE_ID]?.mode).toBeNull();
    expect(rootRow.places[HUB_PLACE_ID]?.online).toBe(true);

    const workRow = rows.find((r) => r.name === 'Work')!;
    expect(workRow.unsafe).toBe(false);
    // Hub has all 10 files => stored, 100%.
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
    // d1 has mode full, online, 9/10 files (1000/1000 bytes) => loading, percent NEVER 100 while a file is missing (99).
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
    // d2 has mode full, offline, 4/10 files (450/1000 bytes) => queued, 45%.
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

    const policies: Record<string, DriveDevicePolicy> = {
      pc: makePolicy({ rules: [{ folderId: 'f1', mode: 'full' }] }),
      backup: makePolicy({ rules: [{ folderId: 'f1', mode: 'full' }] }),
    };

    const [row] = buildMatrix({
      storageMap,
      devices: [pc, backup],
      policies,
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

  it('warns with offline place names when other confirmed copies are offline or split cannot be proven online', () => {
    const pc = makeDevice({ id: 'pc', name: 'Work PC', lastSeenAt: ONLINE_AT });
    const nas = makeDevice({ id: 'nas', name: 'Home NAS', lastSeenAt: OFFLINE_AT, kind: 'home' });

    // Case 1: every other confirmed copy is on offline NAS (hub has 0).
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
    const [row1] = buildMatrix({ storageMap: map1, devices: [pc, nas], policies: {}, now: NOW });
    expect(canRelease(row1!, 'pc')).toEqual({ ok: 'warn', offline: ['Home NAS'] });

    // Case 2: split between online hub (5/10) and offline NAS (5/10) — cannot prove every file on PC is on hub!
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
    const [row2] = buildMatrix({ storageMap: map2, devices: [pc, nas], policies: {}, now: NOW });
    expect(canRelease(row2!, 'pc')).toEqual({ ok: 'warn', offline: ['Home NAS'] });

    // Case 3: hub (online) has ALL 10/10 files — provably safe even though NAS is offline!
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
    const [row3] = buildMatrix({ storageMap: map3, devices: [pc, nas], policies: {}, now: NOW });
    expect(canRelease(row3!, 'pc')).toEqual({ ok: true });

    // Case 4: logged_out device counts as offline even with a fresh lastSeenAt.
    const loggedOut = makeDevice({
      id: 'nas',
      name: 'Signed-out NAS',
      lastSeenAt: ONLINE_AT,
      syncStatus: { state: 'logged_out' },
    });
    const [row4] = buildMatrix({ storageMap: map1, devices: [pc, loggedOut], policies: {}, now: NOW });
    expect(row4!.places.nas?.online).toBe(false);
    expect(canRelease(row4!, 'pc')).toEqual({ ok: 'warn', offline: ['Signed-out NAS'] });
  });

  it('shows nested rules as partial', () => {
    const pc = makeDevice({
      id: 'pc',
      name: 'PC',
      folders: [
        { folderId: null, name: null, mode: 'none' },
        { folderId: 'sub', name: 'Sub', mode: 'full', topFolderId: 'work', path: ['Work', 'Sub'] },
      ],
    });
    const storageMap: DriveStorageMap = {
      folders: [
        {
          folderId: 'work',
          name: 'Work',
          files: 10,
          bytes: 1000,
          onHubFiles: 10,
          onHubBytes: 1000,
          singleCopyFiles: 0,
          unsafeFiles: 0,
          devices: [{ nodeId: 'pc', files: 0, bytes: 0, onlyHereFiles: 0 }],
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
    };

    const [row] = buildMatrix({ storageMap, devices: [pc], policies, now: NOW });
    expect(row!.places.pc?.mode).toBe('none');
    expect(row!.places.pc?.state).toBe('partial');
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
        phone: null, // failed to load!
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

    // Warm up JIT once.
    const initial: StorageRow[] = buildMatrix({ storageMap, devices, policies, now: NOW });
    expect(initial).toHaveLength(500);
    expect(Object.keys(initial[0]!.places)).toHaveLength(7); // hub + 6 devices

    // Mutate one folder out of 500.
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
