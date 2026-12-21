// @vitest-environment jsdom

import { effectScope, ref, type EffectScope, type Ref } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  DriveDevice,
  DriveDevicePolicy,
  DriveStorageMap,
  DriveStorageMode,
  PutDevicePolicyBody,
} from '../api/drive';
import type { LocalNodeOwnership, LocalNodeProgress, LocalNodeState } from '../desktop/types';

const mocks = vi.hoisted(() => ({
  listDevices: vi.fn(),
  getStorageMap: vi.fn(),
  getSafetyFolders: vi.fn(),
  getDevicePolicy: vi.fn(),
  setDevicePolicy: vi.fn(),
  plansMine: vi.fn(),
  isDesktop: vi.fn(() => false),
  bridgeRequest: vi.fn(),
  localNode: {
    state: null as Ref<LocalNodeState> | null,
    ownership: null as Ref<LocalNodeOwnership> | null,
    nodeId: null as Ref<string | null> | null,
    features: null as Ref<string[]> | null,
    progress: null as Ref<LocalNodeProgress> | null,
  },
}));

vi.mock('../api/drive', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/drive')>();
  return {
    ...actual,
    driveApi: {
      ...actual.driveApi,
      listDevices: mocks.listDevices,
      getStorageMap: mocks.getStorageMap,
      getSafetyFolders: mocks.getSafetyFolders,
      getDevicePolicy: mocks.getDevicePolicy,
      setDevicePolicy: mocks.setDevicePolicy,
    },
  };
});

vi.mock('../api/plans', () => ({
  plansApi: {
    mine: mocks.plansMine,
  },
}));

vi.mock('../desktop/bridge', () => ({
  isDesktop: mocks.isDesktop,
  bridge: {
    request: mocks.bridgeRequest,
  },
}));

vi.mock('../desktop/useLocalNode', () => ({
  useLocalNode: () => ({
    state: mocks.localNode.state,
    ownership: mocks.localNode.ownership,
    info: ref(null),
    disk: ref(null),
    pause: ref(null),
    nodeId: mocks.localNode.nodeId,
    features: mocks.localNode.features,
    progress: mocks.localNode.progress,
    refresh: vi.fn(),
  }),
}));

import { ApiError, setToken } from '../api/client';
import { canRelease } from './model';
import { applyBodyToPolicy, applyTargetMode, effectiveTargetMode, type StorageTarget } from './policy';
import { __resetStorageControlForTests, useStorageControl } from './useStorageControl';

const MODE_RANK: Record<DriveStorageMode, number> = { none: 0, on_demand: 1, full: 2 };

interface FakeFile {
  id: string;
  sizeBytes: number;
  onHub: boolean;
  /** Top-level folder id, or null for root_files. */
  folderId: string | null;
  /** Optional nested subfolder id inside `folderId`. */
  nestedFolderId?: string;
  /** Optional album id that ALSO includes this file (shared with its folder). */
  albumId?: string;
  /** Devices holding a verified replica right now. */
  replicas: Set<string>;
}

interface FakeDeviceState {
  id: string;
  name: string;
  kind: 'pc' | 'home' | 'phone';
  online: boolean;
  policy: DriveDevicePolicy;
}

/**
 * Honest fake hub with real per-file replicas:
 * - Devices drop files ASYNCHRONOUSLY on eviction ticks, ONLY while online, and WITHOUT
 *   any hub-side protection (the client model alone must preserve every file).
 * - Folder `Photos` and Album `Trip` share files (kept if either rule keeps them).
 * - Folder `Work` has a nested subfolder `work-sub` with its own nested rule on `home`.
 * - New files can appear on online `full` devices; external clients may raise modes.
 * - Occasional failing (503) and delayed storage-map responses.
 */
class HonestFakeHub {
  readonly files: FakeFile[] = [];
  readonly devices: FakeDeviceState[] = [];
  readonly folders: Array<{ folderId: string | null; name: string | null }> = [
    { folderId: null, name: null },
    { folderId: 'work', name: 'Work' },
    { folderId: 'photos', name: 'Photos' },
  ];
  readonly albums: Array<{ albumId: string; name: string; ownerName: string }> = [
    { albumId: 'trip', name: 'Trip', ownerName: 'Alice' },
  ];

  private seed = 0x20261222;
  private nextFileSeq = 0;

  constructor() {
    this.devices = [
      {
        id: 'pc',
        name: 'Work PC',
        kind: 'pc',
        online: true,
        policy: {
          defaultMode: 'full',
          rootFiles: 'full',
          rules: [
            { folderId: 'work', mode: 'full' },
            { folderId: 'photos', mode: 'full' },
          ],
          subscriptions: [
            { available: true, kind: 'album', mode: 'full', name: 'Trip', ownerName: 'Alice', readOnly: true, targetId: 'trip' },
          ],
        },
      },
      {
        id: 'home',
        name: 'Home Server',
        kind: 'home',
        online: true,
        policy: {
          defaultMode: 'on_demand',
          rootFiles: 'on_demand',
          rules: [
            { folderId: 'work', mode: 'full' },
            { folderId: 'work-sub', mode: 'none' }, // nested rule inside Work!
            { folderId: 'photos', mode: 'full' },
          ],
          subscriptions: [
            { available: true, kind: 'album', mode: 'on_demand', name: 'Trip', ownerName: 'Alice', readOnly: true, targetId: 'trip' },
          ],
        },
      },
      {
        id: 'phone',
        name: 'Phone',
        kind: 'phone',
        online: true,
        policy: {
          defaultMode: 'on_demand',
          rootFiles: 'on_demand',
          rules: [
            { folderId: null, mode: 'on_demand' },
            { folderId: 'photos', mode: 'on_demand' },
          ],
          subscriptions: [],
        },
      },
    ];

    // Root files: note home has cached copies even though home.rootFiles === 'on_demand'.
    this.addFile({ sizeBytes: 100, onHub: false, folderId: null, replicas: ['pc', 'home'] });
    this.addFile({ sizeBytes: 200, onHub: false, folderId: null, replicas: ['pc'] });
    this.addFile({ sizeBytes: 150, onHub: true, folderId: null, replicas: ['pc'] });

    // Work: direct files + nested `work-sub` files (excluded on `home`).
    this.addFile({ sizeBytes: 500, onHub: false, folderId: 'work', replicas: ['pc', 'home'] });
    this.addFile({ sizeBytes: 400, onHub: false, folderId: 'work', nestedFolderId: 'work-sub', replicas: ['pc'] });
    this.addFile({ sizeBytes: 300, onHub: false, folderId: 'work', nestedFolderId: 'work-sub', replicas: ['pc', 'phone'] });

    // Photos + Album Trip sharing files p0 & p1!
    this.addFile({ sizeBytes: 1000, onHub: false, folderId: 'photos', albumId: 'trip', replicas: ['pc', 'home'] });
    this.addFile({ sizeBytes: 800, onHub: false, folderId: 'photos', albumId: 'trip', replicas: ['pc', 'home', 'phone'] });
    this.addFile({ sizeBytes: 600, onHub: false, folderId: 'photos', replicas: ['pc', 'home'] });
    this.addFile({ sizeBytes: 700, onHub: true, folderId: 'photos', albumId: 'trip', replicas: ['pc'] });
  }

  private addFile(spec: Omit<FakeFile, 'id' | 'replicas'> & { replicas: string[] }): void {
    this.files.push({
      id: `file-${++this.nextFileSeq}`,
      sizeBytes: spec.sizeBytes,
      onHub: spec.onHub,
      folderId: spec.folderId,
      nestedFolderId: spec.nestedFolderId,
      albumId: spec.albumId,
      replicas: new Set(spec.replicas),
    });
  }

  rand(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 0x100000000;
  }

  /** Effective mode of a specific file on a device, respecting nested rules AND shared album subscriptions. */
  effectiveFileMode(dev: FakeDeviceState, f: FakeFile): DriveStorageMode {
    let folderMode: DriveStorageMode;
    if (f.nestedFolderId) {
      const nested = dev.policy.rules.find((r) => r.folderId === f.nestedFolderId);
      folderMode = nested
        ? nested.mode
        : effectiveTargetMode(dev.policy, { kind: 'folder', folderId: f.folderId! });
    } else if (f.folderId === null) {
      folderMode = effectiveTargetMode(dev.policy, { kind: 'root_files' });
    } else {
      folderMode = effectiveTargetMode(dev.policy, { kind: 'folder', folderId: f.folderId });
    }

    if (!f.albumId) return folderMode;
    const albumMode = effectiveTargetMode(dev.policy, { kind: 'album', targetId: f.albumId });
    return MODE_RANK[albumMode] > MODE_RANK[folderMode] ? albumMode : folderMode;
  }

  listDevices(): DriveDevice[] {
    const now = Date.now();
    return this.devices.map((d) => ({
      id: d.id,
      name: d.name,
      kind: d.kind,
      keeper: false,
      folderId: null,
      createdAt: '2026-12-01T00:00:00Z',
      lastSeenAt: d.online
        ? new Date(now - 5_000).toISOString()
        : new Date(now - 600_000).toISOString(),
      endpointId: null,
      relayUrl: null,
      defaultMode: d.policy.defaultMode,
      rootFiles: d.policy.rootFiles ?? null,
      folders: d.policy.rules.map((r) =>
        r.folderId === 'work-sub'
          ? { folderId: 'work-sub', name: 'Sub', mode: r.mode, topFolderId: 'work', path: ['Work', 'Sub'] }
          : { folderId: r.folderId, name: r.folderId, mode: r.mode },
      ),
      syncStatus: { state: 'synced' },
      syncStatusAt: new Date(now - 5_000).toISOString(),
    }));
  }

  getDevicePolicy(id: string): DriveDevicePolicy {
    const dev = this.devices.find((d) => d.id === id);
    if (!dev) throw new Error(`Unknown device ${id}`);
    return {
      defaultMode: dev.policy.defaultMode,
      rootFiles: dev.policy.rootFiles ?? null,
      rules: dev.policy.rules.map((r) => ({ ...r })),
      subscriptions: (dev.policy.subscriptions ?? []).map((s) => ({ ...s })),
    };
  }

  /** PUT updates policy ONLY; eviction happens asynchronously on online ticks (no sync deletion!). */
  putDevicePolicy(id: string, body: PutDevicePolicyBody): DriveDevicePolicy {
    const dev = this.devices.find((d) => d.id === id);
    if (!dev) throw new Error(`Unknown device ${id}`);
    dev.policy = applyBodyToPolicy(dev.policy, body);
    return this.getDevicePolicy(id);
  }

  /** Async transfers (full) AND async evictions (on_demand / none) — ONLY while device is online, NO hub guard! */
  stepAsyncDeviceWork(): void {
    const onlineIds = new Set(this.devices.filter((d) => d.online).map((d) => d.id));
    for (const dev of this.devices) {
      if (!dev.online) continue;
      for (const f of this.files) {
        const mode = this.effectiveFileMode(dev, f);
        if (mode === 'full') {
          if (!f.replicas.has(dev.id)) {
            const hasOnlineSource = f.onHub || [...f.replicas].some((h) => onlineIds.has(h));
            if (hasOnlineSource && this.rand() < 0.4) {
              f.replicas.add(dev.id);
            }
          }
        } else {
          // Non-full modes (`on_demand` / `none`) drop files asynchronously WITHOUT hub protection!
          if (f.replicas.has(dev.id) && this.rand() < 0.55) {
            f.replicas.delete(dev.id);
          }
        }
      }
    }
  }

  /** Occasionally add a new file on an online `full` device (stale maps must not allow dropping it!). */
  maybeAddFileOnDevice(): void {
    if (this.files.length >= 80) return;
    const onlineDevs = this.devices.filter((d) => d.online);
    if (onlineDevs.length === 0) return;
    const dev = onlineDevs[Math.floor(this.rand() * onlineDevs.length)]!;
    const pickRoot = this.rand() < 0.4;
    const folderId = pickRoot ? null : this.rand() < 0.7 ? 'photos' : 'work';
    const target: StorageTarget =
      folderId === null ? { kind: 'root_files' } : { kind: 'folder', folderId };
    if (effectiveTargetMode(dev.policy, target) !== 'full') return;
    this.addFile({
      sizeBytes: 256,
      onHub: false,
      folderId,
      replicas: [dev.id],
    });
  }

  /** Another client raises a random target's mode (never lowers / releases). */
  externalRaise(): void {
    const dev = this.devices[Math.floor(this.rand() * this.devices.length)]!;
    const targets: StorageTarget[] = [
      { kind: 'root_files' },
      { kind: 'folder', folderId: 'work' },
      { kind: 'folder', folderId: 'photos' },
      { kind: 'album', targetId: 'trip' },
    ];
    const target = targets[Math.floor(this.rand() * targets.length)]!;
    const cur = effectiveTargetMode(dev.policy, target);
    const higher: DriveStorageMode[] = cur === 'none' ? ['on_demand', 'full'] : cur === 'on_demand' ? ['full'] : [];
    if (higher.length === 0) return;
    const next = higher[Math.floor(this.rand() * higher.length)]!;
    dev.policy = applyBodyToPolicy(dev.policy, applyTargetMode(dev.policy, target, next));
  }

  toggleRandomDevice(): void {
    const dev = this.devices[Math.floor(this.rand() * this.devices.length)]!;
    dev.online = !dev.online;
  }

  storageMap(): DriveStorageMap {
    const compute = (subset: FakeFile[]) => {
      let files = 0;
      let bytes = 0;
      let onHubFiles = 0;
      let onHubBytes = 0;
      let singleCopyFiles = 0;
      let unsafeFiles = 0;
      const devStats = new Map<string, { files: number; bytes: number; onlyHereFiles: number }>();
      for (const d of this.devices) devStats.set(d.id, { files: 0, bytes: 0, onlyHereFiles: 0 });

      for (const f of subset) {
        files += 1;
        bytes += f.sizeBytes;
        const copies = (f.onHub ? 1 : 0) + f.replicas.size;
        if (f.onHub) {
          onHubFiles += 1;
          onHubBytes += f.sizeBytes;
        }
        if (copies === 1) singleCopyFiles += 1;
        if (copies === 0 || (copies === 1 && !f.onHub)) unsafeFiles += 1;
        for (const nodeId of f.replicas) {
          const st = devStats.get(nodeId)!;
          st.files += 1;
          st.bytes += f.sizeBytes;
          if (!f.onHub && f.replicas.size === 1) st.onlyHereFiles += 1;
        }
      }

      return {
        files,
        bytes,
        onHubFiles,
        onHubBytes,
        singleCopyFiles,
        unsafeFiles,
        devices: this.devices.map((d) => ({ nodeId: d.id, ...devStats.get(d.id)! })),
      };
    };

    return {
      folders: this.folders.map((folder) => ({
        folderId: folder.folderId,
        name: folder.name,
        ...compute(this.files.filter((f) => f.folderId === folder.folderId)),
      })),
      albums: this.albums.map((alb) => ({
        albumId: alb.albumId,
        name: alb.name,
        ownerName: alb.ownerName,
        ...compute(this.files.filter((f) => f.albumId === alb.albumId)),
      })),
    };
  }

  assertEveryFileHasConfirmedCopy(step: number): void {
    for (const f of this.files) {
      const copies = (f.onHub ? 1 : 0) + f.replicas.size;
      if (copies < 1) {
        throw new Error(`Step ${step}: file ${f.id} (${f.folderId ?? 'root'}) lost all confirmed copies!`);
      }
    }
  }
}

describe('2,000 random actions property test (honest async fake hub)', () => {
  let scope: EffectScope | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-22T05:00:00Z'));
    vi.clearAllMocks();
    localStorage.clear();
    setToken('tok-prop', 'user', 'user', { id: 'u1', email: 'u1@example.com', name: 'U1' });
    mocks.isDesktop.mockReturnValue(false);
    mocks.bridgeRequest.mockResolvedValue({ ok: true });
    mocks.localNode.state = ref<LocalNodeState>('unavailable');
    mocks.localNode.ownership = ref<LocalNodeOwnership>('unknown');
    mocks.localNode.nodeId = ref<string | null>(null);
    mocks.localNode.features = ref<string[]>([]);
    mocks.localNode.progress = ref<LocalNodeProgress>({
      doneBytes: 0,
      totalBytes: 0,
      materializedBytes: 0,
      activePaths: [],
    });
    mocks.plansMine.mockResolvedValue({
      plan: null,
      usage: { resources: 0, storageBytes: 0 },
      history: [],
    });
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    __resetStorageControlForTests();
  });

  afterEach(() => {
    scope?.stop();
    scope = null;
    __resetStorageControlForTests();
    vi.useRealTimers();
  });

  it('2,000 random actions without forced refreshes never leave any file without a confirmed copy', async () => {
    const hub = new HonestFakeHub();
    let mapCallSeq = 0;

    mocks.listDevices.mockImplementation(async () => hub.listDevices());
    mocks.getDevicePolicy.mockImplementation(async (id: string) => {
      // Simulate realistic network latency so concurrent releases without a common queue interleave.
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
      return hub.getDevicePolicy(id);
    });
    mocks.setDevicePolicy.mockImplementation(async (id: string, body: PutDevicePolicyBody) =>
      hub.putDevicePolicy(id, body),
    );
    mocks.getStorageMap.mockImplementation(async () => {
      mapCallSeq += 1;
      // Inject occasional failing storage-map responses (skip very first load).
      if (mapCallSeq > 2 && hub.rand() < 0.12) {
        throw new ApiError(503, 'Temporary storage-map failure');
      }
      // Snapshot now and occasionally delay delivery across extra microtasks (late answer).
      const snapshot = hub.storageMap();
      if (mapCallSeq > 2 && hub.rand() < 0.2) {
        for (let i = 0; i < 4; i += 1) await Promise.resolve();
      }
      return snapshot;
    });

    scope = effectScope();
    const ctrl = scope.run(() => useStorageControl())!;
    for (let i = 0; i < 20; i += 1) await Promise.resolve();

    const modes: DriveStorageMode[] = ['full', 'on_demand', 'none'];
    const savedUndos: Array<() => Promise<void>> = [];
    let refusalCount = 0;
    let successCount = 0;
    let undoAttempts = 0;
    let concurrentReleasePairs = 0;

    for (let step = 0; step < 2000; step += 1) {
      // Advance clock randomly 0..35 s (no forced ctrl.refresh() between steps!).
      const dtMs = Math.floor(hub.rand() * 35_000);
      if (dtMs > 0) await vi.advanceTimersByTimeAsync(dtMs);

      hub.stepAsyncDeviceWork();
      if (hub.rand() < 0.08) hub.maybeAddFileOnDevice();

      const roll = hub.rand();
      if (roll < 0.10) {
        hub.toggleRandomDevice();
      } else if (roll < 0.16) {
        hub.externalRaise();
      } else if (roll < 0.28 && savedUndos.length > 0) {
        // Call undo() on a previously recorded raising transition.
        const idx = Math.floor(hub.rand() * savedUndos.length);
        const undo = savedUndos.splice(idx, 1)[0]!;
        undoAttempts += 1;
        try {
          await undo();
        } catch (err: unknown) {
          const code = (err as { code?: string })?.code;
          expect(['last_copy', 'unknown_copies', 'changed_elsewhere']).toContain(code);
          refusalCount += 1;
        }
      } else if (roll < 0.42 && ctrl.rows.value.length > 0) {
        // Two releases in ONE tick on two different devices for the same row!
        const row = ctrl.rows.value[Math.floor(hub.rand() * ctrl.rows.value.length)]!;
        const dA = hub.devices[0]!;
        const dB = hub.devices[1]!;
        concurrentReleasePairs += 1;
        const results = await Promise.allSettled([
          ctrl.setMode(row.id, dA.id, 'none'),
          ctrl.setMode(row.id, dB.id, 'none'),
        ]);
        for (const r of results) {
          if (r.status === 'fulfilled') successCount += 1;
          else {
            const code = (r.reason as { code?: string })?.code;
            expect(['last_copy', 'unknown_copies', 'changed_elsewhere', 'policy_unknown']).toContain(code);
            refusalCount += 1;
          }
        }
      } else if (ctrl.rows.value.length > 0) {
        const row = ctrl.rows.value[Math.floor(hub.rand() * ctrl.rows.value.length)]!;
        const dev = hub.devices[Math.floor(hub.rand() * hub.devices.length)]!;
        const nextMode = modes[Math.floor(hub.rand() * modes.length)]!;
        const curMode = row.places[dev.id]?.mode ?? null;
        // Exercise canRelease too.
        void canRelease(row, dev.id);
        try {
          const res = await ctrl.setMode(row.id, dev.id, nextMode);
          successCount += 1;
          // Save undo handles especially for raising transitions so undo() tests releasing protection!
          if (curMode !== null && MODE_RANK[nextMode] > MODE_RANK[curMode]) {
            savedUndos.push(res.undo);
            if (savedUndos.length > 16) savedUndos.shift();
          }
        } catch (err: unknown) {
          const code = (err as { code?: string })?.code;
          expect(['last_copy', 'unknown_copies', 'changed_elsewhere', 'policy_unknown']).toContain(code);
          refusalCount += 1;
        }
      }

      // Let async evictions settle on online devices and check the invariant after EVERY step!
      hub.stepAsyncDeviceWork();
      hub.assertEveryFileHasConfirmedCopy(step);
    }

    // Final drain: bring all devices online and run many eviction cycles to prove no latent doomed file exists!
    for (const d of hub.devices) d.online = true;
    for (let i = 0; i < 30; i += 1) {
      hub.stepAsyncDeviceWork();
      hub.assertEveryFileHasConfirmedCopy(2000 + i);
    }

    expect(refusalCount).toBeGreaterThan(50);
    expect(successCount).toBeGreaterThan(50);
    expect(undoAttempts).toBeGreaterThan(20);
    expect(concurrentReleasePairs).toBeGreaterThan(50);
  });
});
