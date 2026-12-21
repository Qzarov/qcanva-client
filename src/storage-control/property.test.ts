// @vitest-environment jsdom

import { effectScope, ref, type EffectScope } from 'vue';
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
    state: null as unknown,
    ownership: null as unknown,
    nodeId: null as unknown,
    features: null as unknown,
    progress: null as unknown,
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

import { setToken } from '../api/client';
import { canRelease } from './model';
import { applyBodyToPolicy, effectiveTargetMode, type StorageTarget } from './policy';
import { __resetStorageControlForTests, useStorageControl } from './useStorageControl';

interface FakeFile {
  id: string;
  sizeBytes: number;
  onHub: boolean;
  /** Devices holding a verified replica right now. */
  replicas: Set<string>;
}

interface FakeContainer {
  target: StorageTarget;
  name: string;
  ownerName: string | null;
  files: FakeFile[];
}

interface FakeDeviceState {
  id: string;
  name: string;
  kind: 'pc' | 'home' | 'phone';
  online: boolean;
  policy: DriveDevicePolicy;
}

/**
 * Small fake hub with real per-file replicas, devices going on/off, and delayed transfers.
 * Notice: PUT /policy intentionally evicts replicas without a server-side `evictReplicas`
 * guard so that removing the client-side `last_copy` check in `setMode` breaks the invariant
 * and fails this test.
 */
class FakeHub {
  readonly containers: FakeContainer[] = [];
  readonly devices: FakeDeviceState[] = [];
  nowMs = Date.parse('2026-12-22T05:00:00Z');
  private seed = 0x20261222;

  constructor() {
    this.devices = [
      {
        id: 'pc',
        name: 'Work PC',
        kind: 'pc',
        online: true,
        policy: { defaultMode: 'full', rootFiles: 'full', rules: [], subscriptions: [] },
      },
      {
        id: 'home',
        name: 'Home Server',
        kind: 'home',
        online: true,
        policy: {
          defaultMode: 'on_demand',
          rootFiles: 'full',
          rules: [
            { folderId: 'work', mode: 'full' },
            { folderId: 'photos', mode: 'full' },
          ],
          subscriptions: [],
        },
      },
      {
        id: 'phone',
        name: 'Phone',
        kind: 'phone',
        online: false,
        policy: {
          defaultMode: 'on_demand',
          rootFiles: 'none',
          rules: [
            { folderId: null, mode: 'none' },
            { folderId: 'work', mode: 'full' },
            { folderId: 'photos', mode: 'full' },
          ],
          subscriptions: [],
        },
      },
    ];

    // Mix of hub-backed and device-only files so single-copy scenarios happen constantly.
    this.containers = [
      this.makeContainer({ kind: 'root_files' }, '', null, [
        { sizeBytes: 100, onHub: false, replicas: ['pc'] },
        { sizeBytes: 200, onHub: false, replicas: ['pc', 'home'] },
        { sizeBytes: 150, onHub: true, replicas: ['pc'] },
      ]),
      this.makeContainer({ kind: 'folder', folderId: 'work' }, 'Work', null, [
        { sizeBytes: 500, onHub: false, replicas: ['pc'] },
        { sizeBytes: 400, onHub: false, replicas: ['home'] },
        { sizeBytes: 300, onHub: false, replicas: ['pc', 'home'] },
        { sizeBytes: 250, onHub: false, replicas: ['phone'] },
      ]),
      this.makeContainer({ kind: 'folder', folderId: 'photos' }, 'Photos', null, [
        { sizeBytes: 1000, onHub: false, replicas: ['pc', 'phone'] },
        { sizeBytes: 800, onHub: false, replicas: ['home'] },
        { sizeBytes: 600, onHub: true, replicas: [] },
      ]),
      this.makeContainer({ kind: 'album', targetId: 'alb-1' }, 'Trip', 'Alice', [
        { sizeBytes: 700, onHub: false, replicas: ['pc'] },
        { sizeBytes: 900, onHub: true, replicas: ['pc'] },
      ]),
    ];

    this.devices[0]!.policy.subscriptions = [
      { available: true, kind: 'album', mode: 'full', name: 'Trip', ownerName: 'Alice', readOnly: true, targetId: 'alb-1' },
    ];
  }

  private makeContainer(
    target: StorageTarget,
    name: string,
    ownerName: string | null,
    specs: Array<{ sizeBytes: number; onHub: boolean; replicas: string[] }>,
  ): FakeContainer {
    return {
      target,
      name,
      ownerName,
      files: specs.map((s, idx) => ({
        id: `${target.kind}-${idx}`,
        sizeBytes: s.sizeBytes,
        onHub: s.onHub,
        replicas: new Set(s.replicas),
      })),
    };
  }

  rand(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 0x100000000;
  }

  listDevices(): DriveDevice[] {
    return this.devices.map((d) => ({
      id: d.id,
      name: d.name,
      kind: d.kind,
      keeper: false,
      folderId: null,
      createdAt: '2026-12-01T00:00:00Z',
      lastSeenAt: d.online
        ? new Date(this.nowMs - 5_000).toISOString()
        : new Date(this.nowMs - 600_000).toISOString(),
      endpointId: null,
      relayUrl: null,
      defaultMode: d.policy.defaultMode,
      rootFiles: d.policy.rootFiles ?? null,
      folders: d.policy.rules.map((r) => ({ folderId: r.folderId, name: r.folderId, mode: r.mode })),
      syncStatus: { state: 'synced' },
      syncStatusAt: new Date(this.nowMs - 5_000).toISOString(),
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
    const prevPolicy = dev.policy;
    dev.policy = applyBodyToPolicy(dev.policy, body);

    // Release takes effect on the device for any container switched to a non-full mode
    // (intentionally without a hub-side evictReplicas guard so removing the client-side
    // `last_copy` check in `setMode` immediately drops the sole replica and fails the test).
    for (const c of this.containers) {
      const beforeMode = effectiveTargetMode(prevPolicy, c.target);
      const afterMode = effectiveTargetMode(dev.policy, c.target);
      if (afterMode !== 'full' && afterMode !== beforeMode) {
        for (const f of c.files) {
          f.replicas.delete(dev.id);
        }
      }
    }
    return this.getDevicePolicy(id);
  }

  /** Simulates delayed transfers: online devices with mode 'full' gradually copy verified files from online holders. */
  stepTransfers(): void {
    const onlineIds = new Set(this.devices.filter((d) => d.online).map((d) => d.id));
    for (const dev of this.devices) {
      if (!dev.online) continue;
      for (const c of this.containers) {
        if (effectiveTargetMode(dev.policy, c.target) !== 'full') continue;
        for (const f of c.files) {
          if (f.replicas.has(dev.id)) continue;
          const hasOnlineSource = f.onHub || [...f.replicas].some((holder) => onlineIds.has(holder));
          // Delayed transfer: only ~35% chance per tick so partial/in-flight states persist.
          if (hasOnlineSource && this.rand() < 0.35) {
            f.replicas.add(dev.id);
          }
        }
      }
    }
  }

  toggleRandomDevice(): void {
    const dev = this.devices[Math.floor(this.rand() * this.devices.length)]!;
    dev.online = !dev.online;
  }

  storageMap(): DriveStorageMap {
    const buildEntry = (c: FakeContainer) => {
      let files = 0;
      let bytes = 0;
      let onHubFiles = 0;
      let onHubBytes = 0;
      let singleCopyFiles = 0;
      let unsafeFiles = 0;
      const devStats = new Map<string, { files: number; bytes: number; onlyHereFiles: number }>();
      for (const d of this.devices) {
        devStats.set(d.id, { files: 0, bytes: 0, onlyHereFiles: 0 });
      }

      for (const f of c.files) {
        files += 1;
        bytes += f.sizeBytes;
        const copyCount = (f.onHub ? 1 : 0) + f.replicas.size;
        if (f.onHub) {
          onHubFiles += 1;
          onHubBytes += f.sizeBytes;
        }
        if (copyCount === 1) singleCopyFiles += 1;
        if (copyCount <= 1 && !f.onHub) unsafeFiles += 1;
        if (copyCount === 0) unsafeFiles += 1;
        for (const nodeId of f.replicas) {
          const st = devStats.get(nodeId)!;
          st.files += 1;
          st.bytes += f.sizeBytes;
          if (!f.onHub && f.replicas.size === 1) {
            st.onlyHereFiles += 1;
          }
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

    const folders: DriveStorageMap['folders'] = [];
    const albums: NonNullable<DriveStorageMap['albums']> = [];
    for (const c of this.containers) {
      const stats = buildEntry(c);
      if (c.target.kind === 'album') {
        albums.push({
          albumId: c.target.targetId,
          name: c.name,
          ownerName: c.ownerName,
          ...stats,
        });
      } else {
        folders.push({
          folderId: c.target.kind === 'root_files' ? null : c.target.folderId,
          name: c.target.kind === 'root_files' ? null : c.name,
          ...stats,
        });
      }
    }
    return { folders, albums };
  }

  assertEveryFileHasConfirmedCopy(step: number): void {
    for (const c of this.containers) {
      for (const f of c.files) {
        const copies = (f.onHub ? 1 : 0) + f.replicas.size;
        if (copies < 1) {
          throw new Error(`Step ${step}: file ${c.name || 'root'}/${f.id} lost all confirmed copies!`);
        }
      }
    }
  }
}

describe('2,000 random actions property test (fake hub with per-file replicas)', () => {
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

  it('2,000 random actions through canRelease + setMode never leave any file without a confirmed copy', async () => {
    const hub = new FakeHub();
    mocks.listDevices.mockImplementation(async () => hub.listDevices());
    mocks.getStorageMap.mockImplementation(async () => hub.storageMap());
    mocks.getDevicePolicy.mockImplementation(async (id: string) => hub.getDevicePolicy(id));
    mocks.setDevicePolicy.mockImplementation(async (id: string, body: PutDevicePolicyBody) =>
      hub.putDevicePolicy(id, body),
    );

    scope = effectScope();
    const ctrl = scope.run(() => useStorageControl())!;
    await ctrl.refresh();

    const modes: DriveStorageMode[] = ['full', 'on_demand', 'none'];
    let lastCopyRefusals = 0;
    let successfulSetModes = 0;

    for (let step = 0; step < 2000; step += 1) {
      const roll = hub.rand();
      if (roll < 0.12) {
        hub.toggleRandomDevice();
        await ctrl.refresh();
      } else if (roll < 0.30) {
        hub.stepTransfers();
        await ctrl.refresh();
      } else {
        const rows = ctrl.rows.value;
        const row = rows[Math.floor(hub.rand() * rows.length)]!;
        const dev = hub.devices[Math.floor(hub.rand() * hub.devices.length)]!;
        const nextMode = modes[Math.floor(hub.rand() * modes.length)]!;
        const releaseCheck = canRelease(row, dev.id);

        // Half the time exercise direct setMode (even on last_copy!) to ensure setMode enforces last_copy by itself.
        const bypassCanRelease = hub.rand() < 0.5;
        if (nextMode !== 'full' && !bypassCanRelease && releaseCheck.ok === false) {
          lastCopyRefusals += 1;
        } else {
          try {
            await ctrl.setMode(row.id, dev.id, nextMode);
            successfulSetModes += 1;
            // After a successful release, advance 2s so the post-change storage-map refresh updates the client.
            await vi.advanceTimersByTimeAsync(2_000);
          } catch (err: unknown) {
            const code = (err as { code?: string })?.code;
            expect(code).toBe('last_copy');
            lastCopyRefusals += 1;
          }
        }
      }

      hub.assertEveryFileHasConfirmedCopy(step);
    }

    expect(lastCopyRefusals).toBeGreaterThan(50);
    expect(successfulSetModes).toBeGreaterThan(50);
  });
});
