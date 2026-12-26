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

const ALL_TARGETS: readonly StorageTarget[] = [
  { kind: 'root_files' },
  { kind: 'folder', folderId: 'work' },
  { kind: 'folder', folderId: 'photos' },
  { kind: 'album', targetId: 'trip' },
];

interface FakeFile {
  id: string;
  sizeBytes: number;
  onHub: boolean;
  folderId: string | null;
  nestedFolderId?: string;
  albumId?: string;
  replicas: Set<string>;
  /**
   * True ONLY when an external client's release removed the last remaining `full` holder of this
   * file (so our client could not have prevented it, and the real hub's REQUIRED_OTHER_COPIES
   * guard refuses dropping its last replica). Cleared whenever any device is `full` or our own
   * release drops the last `full` holder (leaving our own releases completely unprotected).
   */
  externalDroppedLastFull: boolean;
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
 * - Devices drop files ASYNCHRONOUSLY on eviction ticks, ONLY while online.
 * - Our own releases have NO hub protection at all (the client model alone must keep the invariant).
 * - External releases from another client may happen on any device at any time. Because another
 *   client's release cannot be prevented by this client (and in production the hub's `evictReplicas`
 *   enforces `REQUIRED_OTHER_COPIES`), the fake hub models that last-copy refusal ONLY for evictions
 *   triggered solely by an external release; evictions from our own releases stay completely unprotected.
 * - Folder `Photos` and Album `Trip` share files; Folder `Work` has nested `work-sub` with its own rule.
 * - Failing (503) and delayed `storage-map` answers, plus failing (503) `getDevicePolicy` reads.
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

  constructor(seed: number) {
    this.seed = seed;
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
            { folderId: 'work-sub', mode: 'none' },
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

    this.addFile({ sizeBytes: 100, onHub: false, folderId: null, replicas: ['pc', 'home'] });
    this.addFile({ sizeBytes: 200, onHub: false, folderId: null, replicas: ['pc'] });
    this.addFile({ sizeBytes: 150, onHub: true, folderId: null, replicas: ['pc'] });

    this.addFile({ sizeBytes: 500, onHub: false, folderId: 'work', replicas: ['pc', 'home'] });
    this.addFile({ sizeBytes: 400, onHub: false, folderId: 'work', nestedFolderId: 'work-sub', replicas: ['pc'] });
    this.addFile({ sizeBytes: 300, onHub: false, folderId: 'work', nestedFolderId: 'work-sub', replicas: ['pc', 'phone'] });

    // Photos + Album Trip sharing files!
    this.addFile({ sizeBytes: 1000, onHub: false, folderId: 'photos', albumId: 'trip', replicas: ['pc', 'home'] });
    this.addFile({ sizeBytes: 800, onHub: false, folderId: 'photos', albumId: 'trip', replicas: ['pc', 'home', 'phone'] });
    this.addFile({ sizeBytes: 600, onHub: false, folderId: 'photos', replicas: ['pc', 'home'] });
    this.addFile({ sizeBytes: 700, onHub: true, folderId: 'photos', albumId: 'trip', replicas: ['pc', 'home'] });
  }

  private addFile(spec: Omit<FakeFile, 'id' | 'replicas' | 'externalDroppedLastFull'> & { replicas: string[] }): void {
    this.files.push({
      id: `file-${++this.nextFileSeq}`,
      sizeBytes: spec.sizeBytes,
      onHub: spec.onHub,
      folderId: spec.folderId,
      nestedFolderId: spec.nestedFolderId,
      albumId: spec.albumId,
      replicas: new Set(spec.replicas),
      externalDroppedLastFull: false,
    });
  }

  rand(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 0x100000000;
  }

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

  private snapshotFullHolders(): Set<string> {
    const out = new Set<string>();
    for (const f of this.files) {
      if (!f.onHub && this.devices.some((d) => f.replicas.has(d.id) && this.effectiveFileMode(d, f) === 'full')) {
        out.add(f.id);
      }
    }
    return out;
  }

  private updateLastFullProvenance(hadFullBefore: ReadonlySet<string>, source: 'own' | 'external'): void {
    for (const f of this.files) {
      if (f.onHub) {
        f.externalDroppedLastFull = false;
        continue;
      }
      const hasFullNow = this.devices.some(
        (d) => f.replicas.has(d.id) && this.effectiveFileMode(d, f) === 'full',
      );
      if (hasFullNow) {
        f.externalDroppedLastFull = false;
      } else if (hadFullBefore.has(f.id)) {
        // This exact policy change removed the last `full` holder: protect ONLY if external.
        f.externalDroppedLastFull = source === 'external';
      }
    }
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

  putDevicePolicy(id: string, body: PutDevicePolicyBody): DriveDevicePolicy {
    const dev = this.devices.find((d) => d.id === id);
    if (!dev) throw new Error(`Unknown device ${id}`);
    const hadFullBefore = this.snapshotFullHolders();
    dev.policy = applyBodyToPolicy(dev.policy, body);
    this.updateLastFullProvenance(hadFullBefore, 'own');
    return this.getDevicePolicy(id);
  }

  stepAsyncDeviceWork(): void {
    const onlineIds = new Set(this.devices.filter((d) => d.online).map((d) => d.id));
    for (const dev of this.devices) {
      if (!dev.online) continue;
      for (const f of this.files) {
        const mode = this.effectiveFileMode(dev, f);
        if (mode === 'full') {
          if (!f.replicas.has(dev.id)) {
            const hasOnlineSource = f.onHub || [...f.replicas].some((h) => onlineIds.has(h));
            if (hasOnlineSource && this.rand() < 0.7) {
              f.replicas.add(dev.id);
              f.externalDroppedLastFull = false;
            }
          }
        } else if (f.replicas.has(dev.id) && this.rand() < 0.2) {
          const copies = (f.onHub ? 1 : 0) + f.replicas.size;
          // Model the real hub's REQUIRED_OTHER_COPIES refusal ONLY when an external client's
          // release dropped the last `full` copy; our own releases keep the hub unprotected.
          if (f.externalDroppedLastFull && copies <= 1) continue;
          f.replicas.delete(dev.id);
        }
      }
    }
  }

  dropRandomReplica(): void {
    const f = this.files[Math.floor(this.rand() * this.files.length)]!;
    const copies = (f.onHub ? 1 : 0) + f.replicas.size;
    if (copies < 2 || f.replicas.size === 0) return;
    const holders = [...f.replicas];
    const lost = holders[Math.floor(this.rand() * holders.length)]!;
    f.replicas.delete(lost);
    // Only a fault after which a `full` holder (or the hub) still keeps the file: a drop that
    // leaves only a releasing device would be refused by the real hub (REQUIRED_OTHER_COPIES).
    const protectedCopy = f.onHub || this.devices.some((d) => f.replicas.has(d.id) && this.effectiveFileMode(d, f) === 'full');
    if (!protectedCopy) f.replicas.add(lost);
  }

  maybeAddFileOnDevice(): void {
    if (this.files.length >= 40) return;
    const onlineDevs = this.devices.filter((d) => d.online);
    if (onlineDevs.length === 0) return;
    const dev = onlineDevs[Math.floor(this.rand() * onlineDevs.length)]!;
    const pickRoot = this.rand() < 0.35;
    const folderId = pickRoot ? null : this.rand() < 0.7 ? 'photos' : 'work';
    const target: StorageTarget = folderId === null ? { kind: 'root_files' } : { kind: 'folder', folderId };
    if (effectiveTargetMode(dev.policy, target) !== 'full') return;
    this.addFile({ sizeBytes: 256, onHub: false, folderId, replicas: [dev.id] });
  }

  /** External client raises or releases a random target on any device. */
  externalChange(): void {
    const dev = this.devices[Math.floor(this.rand() * this.devices.length)]!;
    const target = ALL_TARGETS[Math.floor(this.rand() * ALL_TARGETS.length)]!;
    const cur = effectiveTargetMode(dev.policy, target);
    const modes: DriveStorageMode[] = ['full', 'on_demand', 'none'].filter((m) => m !== cur) as DriveStorageMode[];
    const next = modes[Math.floor(this.rand() * modes.length)]!;
    const hadFullBefore = this.snapshotFullHolders();
    dev.policy = applyBodyToPolicy(dev.policy, applyTargetMode(dev.policy, target, next));
    this.updateLastFullProvenance(hadFullBefore, 'external');
  }

  /** An external client releases exactly this target on this device (the policy of it is stale locally). */
  externalRelease(deviceId: string, target: StorageTarget): void {
    const dev = this.devices.find((d) => d.id === deviceId)!;
    if (effectiveTargetMode(dev.policy, target) === 'none') return;
    const hadFullBefore = this.snapshotFullHolders();
    dev.policy = applyBodyToPolicy(dev.policy, applyTargetMode(dev.policy, target, 'none'));
    this.updateLastFullProvenance(hadFullBefore, 'external');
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

  it.each([0x20261222, 0x1badf00d, 0x2c0ffee1, 0x7e57ab1e])('2,000 random actions without forced refreshes never leave any file without a confirmed copy (seed %i)', async (seed) => {
    const hub = new HonestFakeHub(seed);
    let mapCallSeq = 0;
    let policyCallSeq = 0;

    mocks.listDevices.mockImplementation(async () => hub.listDevices());
    mocks.getDevicePolicy.mockImplementation(async (id: string) => {
      policyCallSeq += 1;
      // Inject occasional failing policy reads (skip initial load of the 3 devices).
      if (policyCallSeq > 4 && hub.rand() < 0.08) {
        throw new ApiError(503, 'Temporary policy failure');
      }
      // Realistic network latency so concurrent releases without a common queue interleave.
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
      return hub.getDevicePolicy(id);
    });
    mocks.setDevicePolicy.mockImplementation(async (id: string, body: PutDevicePolicyBody) =>
      hub.putDevicePolicy(id, body),
    );
    mocks.getStorageMap.mockImplementation(async () => {
      mapCallSeq += 1;
      if (mapCallSeq > 2 && hub.rand() < 0.10) {
        throw new ApiError(503, 'Temporary storage-map failure');
      }
      const snapshot = hub.storageMap();
      if (mapCallSeq > 2 && hub.rand() < 0.2) {
        for (let i = 0; i < 4; i += 1) await Promise.resolve();
      }
      return snapshot;
    });

    scope = effectScope();
    const ctrl = scope.run(() => useStorageControl())!;
    for (let i = 0; i < 25; i += 1) await Promise.resolve();

    const modes: DriveStorageMode[] = ['full', 'on_demand', 'none'];
    const savedUndos: Array<() => Promise<void>> = [];
    let refusalCount = 0;
    let successCount = 0;
    let undoAttempts = 0;
    let concurrentReleasePairs = 0;
    let overlappingReleasePairs = 0;

    const assertExpectedRejection = (err: unknown) => {
      if (err instanceof ApiError && err.status === 503) return;
      const code = (err as { code?: string })?.code;
      expect(['last_copy', 'unknown_copies', 'changed_elsewhere', 'policy_unknown']).toContain(code);
    };

    const pickTwoDevices = (): [FakeDeviceState, FakeDeviceState] => {
      const i = Math.floor(hub.rand() * hub.devices.length);
      let j = Math.floor(hub.rand() * (hub.devices.length - 1));
      if (j >= i) j += 1;
      return [hub.devices[i]!, hub.devices[j]!];
    };

    for (let step = 0; step < 2000; step += 1) {
      // Random time steps 0..35 s (skewed so rapid user actions between 30 s polls happen often).
      const dtMs = Math.floor(hub.rand() * hub.rand() * 35_000);
      if (dtMs > 0) await vi.advanceTimersByTimeAsync(dtMs);

      // Agent sync/eviction cycles run asynchronously (not on every single user click).
      // Between two user clicks a device may run several sync/eviction cycles in a row.
      if (hub.rand() < 0.6) {
        const cycles = 1 + Math.floor(hub.rand() * 8);
        for (let c = 0; c < cycles; c += 1) hub.stepAsyncDeviceWork();
      }
      if (hub.rand() < 0.04) hub.maybeAddFileOnDevice();
      // A replica may vanish for a reason that is not visible in any policy (disk cleanup,
      // failed verification). The hub never lets such a drop remove the last copy of a file.
      if (hub.rand() < 0.08) hub.dropRandomReplica();

      const roll = hub.rand();
      if (roll < 0.14) {
        hub.toggleRandomDevice();
      } else if (roll < 0.30) {
        // External client raises OR releases on any device at random times!
        hub.externalChange();
      } else if (roll < 0.40 && savedUndos.length > 0) {
        const idx = Math.floor(hub.rand() * savedUndos.length);
        const undo = savedUndos.splice(idx, 1)[0]!;
        undoAttempts += 1;
        try {
          await undo();
        } catch (err: unknown) {
          assertExpectedRejection(err);
          refusalCount += 1;
        }
      } else if (roll < 0.44 && ctrl.rows.value.length > 0) {
        // Overlapping rows (folder:photos + album:trip) released in ONE tick on two random devices!
        const [dA, dB] = pickTwoDevices();
        overlappingReleasePairs += 1;
        const results = await Promise.allSettled([
          ctrl.setMode('folder:photos', dA.id, 'none'),
          ctrl.setMode('album:trip', dB.id, 'none'),
        ]);
        for (const r of results) {
          if (r.status === 'fulfilled') successCount += 1;
          else {
            assertExpectedRejection(r.reason);
            refusalCount += 1;
          }
        }
      } else if (roll < 0.50 && ctrl.rows.value.length > 0) {
        // Another client releases a backup place right before we release this one (our policy view is stale).
        const row = ctrl.rows.value[Math.floor(hub.rand() * ctrl.rows.value.length)]!;
        const [dA, dB] = pickTwoDevices();
        const target: StorageTarget = row.id === 'root_files'
          ? { kind: 'root_files' }
          : row.id.startsWith('album:')
            ? { kind: 'album', targetId: row.id.slice(6) }
            : { kind: 'folder', folderId: row.id.slice(7) };
        hub.externalRelease(dB.id, target);
        try {
          await ctrl.setMode(row.id, dA.id, 'none');
          successCount += 1;
        } catch (err: unknown) {
          assertExpectedRejection(err);
          refusalCount += 1;
        }
      } else if (roll < 0.56 && ctrl.rows.value.length > 0) {
        // Same row released in ONE tick on two random devices (covers all devices)!
        const row = ctrl.rows.value[Math.floor(hub.rand() * ctrl.rows.value.length)]!;
        const [dA, dB] = pickTwoDevices();
        concurrentReleasePairs += 1;
        const results = await Promise.allSettled([
          ctrl.setMode(row.id, dA.id, 'none'),
          ctrl.setMode(row.id, dB.id, 'none'),
        ]);
        for (const r of results) {
          if (r.status === 'fulfilled') successCount += 1;
          else {
            assertExpectedRejection(r.reason);
            refusalCount += 1;
          }
        }
      } else if (ctrl.rows.value.length > 0) {
        const row = ctrl.rows.value[Math.floor(hub.rand() * ctrl.rows.value.length)]!;
        const dev = hub.devices[Math.floor(hub.rand() * hub.devices.length)]!;
        const nextMode = modes[Math.floor(hub.rand() * modes.length)]!;
        const curMode = row.places[dev.id]?.mode ?? null;
        void canRelease(row, dev.id);
        try {
          const res = await ctrl.setMode(row.id, dev.id, nextMode);
          successCount += 1;
          if (curMode !== null && MODE_RANK[nextMode] > MODE_RANK[curMode]) {
            savedUndos.push(res.undo);
            if (savedUndos.length > 16) savedUndos.shift();
          }
        } catch (err: unknown) {
          assertExpectedRejection(err);
          refusalCount += 1;
        }
      }

      hub.assertEveryFileHasConfirmedCopy(step);
    }

    // Final drain: bring all devices online and drain 30 eviction cycles to catch any latent loss.
    for (const d of hub.devices) d.online = true;
    for (let i = 0; i < 30; i += 1) {
      hub.stepAsyncDeviceWork();
      hub.assertEveryFileHasConfirmedCopy(2000 + i);
    }

    expect(refusalCount).toBeGreaterThan(50);
    expect(successCount).toBeGreaterThan(50);
    expect(undoAttempts).toBeGreaterThan(20);
    expect(concurrentReleasePairs).toBeGreaterThan(40);
    expect(overlappingReleasePairs).toBeGreaterThan(40);
  });
});
