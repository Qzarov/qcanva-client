// @vitest-environment jsdom

import { effectScope, ref, type EffectScope, type Ref } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  DriveDevice,
  DriveDevicePolicy,
  DriveSafetyFolderItem,
  DriveStorageMap,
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
    statusKnown: undefined as Ref<boolean> | undefined,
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
    statusKnown: mocks.localNode.statusKnown,
    refresh: vi.fn(),
  }),
}));

import { ApiError, clearToken, setToken } from '../api/client';
import { canRelease } from './model';
import {
  StorageControlError,
  __resetStorageControlForTests,
  useStorageControl,
} from './useStorageControl';

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushMicrotasks(turns = 16): Promise<void> {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
}

function makeDevice(overrides: Partial<DriveDevice> & { id: string; name: string }): DriveDevice {
  return {
    kind: 'pc',
    keeper: false,
    folderId: null,
    createdAt: '2026-12-01T00:00:00Z',
    lastSeenAt: new Date(Date.now() - 10_000).toISOString(),
    endpointId: null,
    relayUrl: null,
    defaultMode: 'on_demand',
    rootFiles: null,
    folders: [],
    syncStatus: { state: 'synced' },
    syncStatusAt: new Date(Date.now() - 10_000).toISOString(),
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

function makeStorageMap(overrides: Partial<DriveStorageMap> = {}): DriveStorageMap {
  return {
    folders: [
      {
        folderId: null,
        name: null,
        files: 2,
        bytes: 200,
        onHubFiles: 2,
        onHubBytes: 200,
        singleCopyFiles: 0,
        unsafeFiles: 0,
        devices: [{ nodeId: 'd1', files: 2, bytes: 200, onlyHereFiles: 0 }],
      },
      {
        folderId: 'work',
        name: 'Work',
        files: 4,
        bytes: 400,
        onHubFiles: 4,
        onHubBytes: 400,
        singleCopyFiles: 0,
        unsafeFiles: 0,
        devices: [{ nodeId: 'd1', files: 4, bytes: 400, onlyHereFiles: 0 }],
      },
    ],
    albums: [],
    ...overrides,
  };
}

describe('useStorageControl', () => {
  const scopes: EffectScope[] = [];

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-22T05:00:00Z'));
    vi.clearAllMocks();
    localStorage.clear();
    setToken('tok-user-1', 'user', 'user', { id: 'u1', email: 'u1@example.com', name: 'U1' });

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

    mocks.listDevices.mockResolvedValue([makeDevice({ id: 'd1', name: 'Laptop' })]);
    mocks.getStorageMap.mockResolvedValue(makeStorageMap());
    mocks.getSafetyFolders.mockResolvedValue({ folders: [] });
    mocks.getDevicePolicy.mockResolvedValue(
      makePolicy({ rules: [{ folderId: 'work', mode: 'full' }], rootFiles: 'full' }),
    );
    mocks.setDevicePolicy.mockImplementation(async (_id: string, body: PutDevicePolicyBody) => ({
      defaultMode: 'on_demand',
      rootFiles: body.rootFiles ?? null,
      rules: body.rules,
      subscriptions: [],
    }));
    mocks.plansMine.mockResolvedValue({
      plan: {
        id: 'p1',
        name: 'Pro',
        description: '',
        priceCents: 0,
        period: 'month',
        maxResources: null,
        maxStorageBytes: 10_000,
        canCreateSpaces: true,
        isDefault: false,
        archived: false,
        grantId: null,
        endsAt: null,
      },
      usage: { resources: 1, storageBytes: 4_000 },
      history: [],
    });

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });

    __resetStorageControlForTests();
  });

  afterEach(() => {
    while (scopes.length > 0) scopes.pop()!.stop();
    __resetStorageControlForTests();
    vi.useRealTimers();
  });

  function mountControl() {
    const s = effectScope();
    scopes.push(s);
    return { scope: s, ctrl: s.run(() => useStorageControl())! };
  }

  it('passes on that the hub cut the nested folders of the map', async () => {
    mocks.getStorageMap.mockResolvedValue(makeStorageMap({ foldersTruncated: true }));
    const scope = effectScope();
    const api = scope.run(() => useStorageControl())!;
    await flushMicrotasks();
    expect(api.foldersTruncated?.value).toBe(true);
    scope.stop();
  });

  it('signed-out devices are neither places nor counted toward the 7-place limit', async () => {
    const list = [
      ...Array.from({ length: 6 }, (_, i) => makeDevice({ id: `a${i}`, name: `A${i}` })),
      makeDevice({ id: 'gone', name: 'Gone', syncStatus: { state: 'logged_out' } }),
      { ...makeDevice({ id: 'gone2', name: 'Gone2' }), state: 'logged_out' } as unknown as DriveDevice,
    ];
    mocks.listDevices.mockResolvedValue(list);
    const { ctrl } = mountControl();
    await flushMicrotasks();
    expect(ctrl.places.value.map((p) => p.id)).toEqual(['hub', 'a0', 'a1', 'a2', 'a3', 'a4', 'a5']);
    expect(ctrl.places.value).toHaveLength(7);
    expect(ctrl.rows.value.every((r) => !('gone' in r.places) && !('gone2' in r.places))).toBe(true);
  });

  it('quota: hubBytes from usage.storageBytes, totalBytes only when a number, onHub from features.bytesQuota', async () => {
    const mineWith = (usage: Record<string, unknown>) => ({
      plan: { id: 'p1', name: 'Pro', description: '', priceCents: 0, period: 'month', maxResources: null, maxStorageBytes: 10_000, canCreateSpaces: true, isDefault: false, archived: false, grantId: null, endsAt: null },
      usage: { resources: 1, ...usage },
      history: [],
    });
    mocks.plansMine.mockResolvedValue(mineWith({ storageBytes: 4_000, totalBytes: 9_000 }));
    mocks.getStorageMap.mockResolvedValue({ ...makeStorageMap(), features: { bytesQuota: true } });
    const on = mountControl();
    await flushMicrotasks();
    expect(on.ctrl.quota.value).toEqual({ hubBytes: 4_000, limitBytes: 10_000, totalBytes: 9_000, planName: 'Pro', onHub: true });

  });

  it('quota: old hub without totalBytes and features keeps totalBytes null and onHub false', async () => {
    mocks.plansMine.mockResolvedValue({
      plan: { id: 'p1', name: 'Pro', description: '', priceCents: 0, period: 'month', maxResources: null, maxStorageBytes: 10_000, canCreateSpaces: true, isDefault: false, archived: false, grantId: null, endsAt: null },
      usage: { resources: 1, storageBytes: 4_000 },
      history: [],
    });
    mocks.getStorageMap.mockResolvedValue(makeStorageMap());
    const old = mountControl();
    await flushMicrotasks();
    expect(old.ctrl.quota.value).toEqual({ hubBytes: 4_000, limitBytes: 10_000, totalBytes: null, planName: 'Pro', onHub: false });
  });

  it('loads devices, policies, storage-map and quota; hides quota when plan has no limit', async () => {
    const { ctrl } = mountControl();
    await flushMicrotasks();

    expect(ctrl.loading.value).toBe(false);
    expect(ctrl.error.value).toBeNull();
    expect(ctrl.quota.value).toEqual({ hubBytes: 4_000, limitBytes: 10_000, totalBytes: null, planName: 'Pro', onHub: false });
    expect(ctrl.places.value.map((p) => p.id)).toEqual(['hub', 'd1']);
    expect(ctrl.rows.value.map((r) => r.kind)).toEqual(['root_files', 'folder']);

    mocks.plansMine.mockResolvedValueOnce({
      plan: {
        id: 'p2',
        name: 'Unlimited',
        description: '',
        priceCents: 0,
        period: 'month',
        maxResources: null,
        maxStorageBytes: null,
        canCreateSpaces: true,
        isDefault: false,
        archived: false,
        grantId: null,
        endsAt: null,
      },
      usage: { resources: 1, storageBytes: 4_000 },
      history: [],
    });
    await ctrl.refresh();
    expect(ctrl.quota.value).toBeNull();
  });

  it('setMode refuses last_copy always (even if confirmed) and allows raising transitions (none -> on_demand) without copy checks', async () => {
    const onlyHereMap = makeStorageMap({
      folders: [
        {
          folderId: 'work',
          name: 'Work',
          files: 4,
          bytes: 400,
          onHubFiles: 0,
          onHubBytes: 0,
          singleCopyFiles: 4,
          unsafeFiles: 4,
          devices: [{ nodeId: 'd1', files: 4, bytes: 400, onlyHereFiles: 4 }],
        },
      ],
    });
    mocks.getStorageMap.mockResolvedValue(onlyHereMap);

    const { ctrl } = mountControl();
    await flushMicrotasks();
    const workRow = ctrl.rows.value.find((r) => r.name === 'Work')!;

    await expect(ctrl.setMode(workRow.id, 'd1', 'none', { confirmed: true })).rejects.toMatchObject({
      code: 'last_copy',
    });
    expect(mocks.setDevicePolicy).not.toHaveBeenCalled();

    // Raising transition: none -> on_demand must NEVER be refused even when onlyHereFiles > 0.
    mocks.getDevicePolicy.mockResolvedValue(makePolicy({ rules: [{ folderId: 'work', mode: 'none' }] }));
    await ctrl.refresh();
    const updatedRow = ctrl.rows.value.find((r) => r.name === 'Work')!;
    expect(updatedRow.places.d1?.mode).toBe('none');
    await expect(ctrl.setMode(updatedRow.id, 'd1', 'on_demand')).resolves.toHaveProperty('undo');
  });

  it('setMode detects conflict (changed elsewhere): does NOT call PUT, refreshes table, throws English changed_elsewhere', async () => {
    const { ctrl } = mountControl();
    await flushMicrotasks();
    const workRow = ctrl.rows.value.find((r) => r.name === 'Work')!;
    expect(workRow.places.d1?.mode).toBe('full');

    mocks.getDevicePolicy.mockResolvedValueOnce(
      makePolicy({ rules: [{ folderId: 'work', mode: 'on_demand' }], rootFiles: 'full' }),
    );

    await expect(ctrl.setMode(workRow.id, 'd1', 'none')).rejects.toSatisfy(
      (err: unknown) => err instanceof StorageControlError && err.code === 'changed_elsewhere',
    );
    expect(mocks.setDevicePolicy).not.toHaveBeenCalled();
    expect(ctrl.rows.value.find((r) => r.id === workRow.id)?.places.d1?.mode).toBe('on_demand');
  });

  it('optimistic update rolls back to freshPolicy on a clear 4xx rejection of the PUT, preserving remote changes on other folders', async () => {
    const { ctrl } = mountControl();
    await flushMicrotasks();
    const workRow = ctrl.rows.value.find((r) => r.name === 'Work')!;

    const putDeferred = deferred<DriveDevicePolicy>();
    // Another device changed rootFiles to 'none' while 'work' is still 'full'.
    mocks.getDevicePolicy.mockResolvedValueOnce(
      makePolicy({ rules: [{ folderId: 'work', mode: 'full' }], rootFiles: 'none' }),
    );
    mocks.setDevicePolicy.mockReturnValueOnce(putDeferred.promise);

    const pending = ctrl.setMode(workRow.id, 'd1', 'on_demand');
    await flushMicrotasks();
    // Optimistically updated while PUT is in flight.
    expect(ctrl.rows.value.find((r) => r.id === workRow.id)?.places.d1?.mode).toBe('on_demand');

    putDeferred.reject(new ApiError(409, 'Hub refused'));
    await expect(pending).rejects.toThrow('Hub refused');

    // Rolled back to freshPolicy: work is 'full' AND remote rootFiles: 'none' is preserved!
    expect(ctrl.rows.value.find((r) => r.id === workRow.id)?.places.d1?.mode).toBe('full');
    expect(ctrl.rows.value.find((r) => r.kind === 'root_files')?.places.d1?.mode).toBe('none');
  });

  it('undo checks remote changes, refuses unknown_copies when map fails, and allows warn without extra confirmation', async () => {
    mocks.getDevicePolicy.mockResolvedValue(
      makePolicy({ rules: [{ folderId: 'work', mode: 'none' }], rootFiles: 'full' }),
    );
    const { ctrl } = mountControl();
    await flushMicrotasks();
    const workRow = ctrl.rows.value.find((r) => r.name === 'Work')!;

    // Raise none -> full.
    const { undo } = await ctrl.setMode(workRow.id, 'd1', 'full');
    expect(ctrl.rows.value.find((r) => r.id === workRow.id)?.places.d1?.mode).toBe('full');

    // Undo fails with unknown_copies when fresh storage-map fails.
    mocks.getStorageMap.mockRejectedValueOnce(new ApiError(503, 'Down'));
    await expect(undo()).rejects.toMatchObject({ code: 'unknown_copies' });

    // Undo fails with changed_elsewhere if modified remotely.
    mocks.getDevicePolicy.mockResolvedValueOnce(
      makePolicy({ rules: [{ folderId: 'work', mode: 'on_demand' }], rootFiles: 'full' }),
    );
    mocks.setDevicePolicy.mockClear();
    await expect(undo()).rejects.toMatchObject({ code: 'changed_elsewhere' });
    expect(mocks.setDevicePolicy).not.toHaveBeenCalled();
  });

  it('serializes two quick setMode calls on the same device and recovers cleanly if the first fails', async () => {
    let hubPolicy: DriveDevicePolicy = makePolicy({
      rules: [{ folderId: 'work', mode: 'full' }],
      rootFiles: 'full',
    });
    const firstPut = deferred<DriveDevicePolicy>();
    let putCount = 0;

    mocks.getDevicePolicy.mockImplementation(async () => ({
      ...hubPolicy,
      rules: hubPolicy.rules.map((r) => ({ ...r })),
      subscriptions: [...(hubPolicy.subscriptions ?? [])],
    }));
    mocks.setDevicePolicy.mockImplementation(async (_id: string, body: PutDevicePolicyBody) => {
      putCount += 1;
      const saved: DriveDevicePolicy = {
        defaultMode: hubPolicy.defaultMode,
        rootFiles: body.rootFiles ?? null,
        rules: body.rules.map((r) => ({ ...r })),
        subscriptions: hubPolicy.subscriptions ?? [],
      };
      if (putCount === 1) {
        await firstPut.promise;
        hubPolicy = saved;
        return saved;
      }
      hubPolicy = saved;
      return saved;
    });

    const { ctrl } = mountControl();
    await flushMicrotasks();

    const workRow = ctrl.rows.value.find((r) => r.name === 'Work')!;
    const rootRow = ctrl.rows.value.find((r) => r.kind === 'root_files')!;

    const p1 = ctrl.setMode(workRow.id, 'd1', 'on_demand');
    const p2 = ctrl.setMode(rootRow.id, 'd1', 'none');

    await flushMicrotasks();
    expect(putCount).toBe(1);

    firstPut.resolve(hubPolicy);
    await Promise.all([p1, p2]);

    expect(putCount).toBe(2);
    expect(hubPolicy.rules.find((r) => r.folderId === 'work')?.mode).toBe('on_demand');
    expect(hubPolicy.rootFiles).toBe('none');

    // Now test two quick calls on the SAME row where the FIRST fails with 500:
    // the second must NOT fail with false changed_elsewhere!
    const failFirst = deferred<DriveDevicePolicy>();
    mocks.setDevicePolicy.mockReturnValueOnce(failFirst.promise);
    const q1 = ctrl.setMode(workRow.id, 'd1', 'full');
    const q2 = ctrl.setMode(workRow.id, 'd1', 'none');
    await flushMicrotasks();
    failFirst.reject(new ApiError(500, 'Transient error'));

    await expect(q1).rejects.toThrow('Transient error');
    await expect(q2).resolves.toHaveProperty('undo');
    expect(hubPolicy.rules.find((r) => r.folderId === 'work')?.mode).toBe('none');
  });

  it('keeps shared runtime reactive after the first of two consumers unmounts', async () => {
    const first = mountControl();
    const second = mountControl();
    await flushMicrotasks();

    expect(second.ctrl.rows.value).toHaveLength(2);
    // Unmount first consumer; detached runtime scope must stay alive for second!
    first.scope.stop();

    mocks.getDevicePolicy.mockResolvedValue(
      makePolicy({ rules: [{ folderId: 'work', mode: 'none' }], rootFiles: 'full' }),
    );
    await second.ctrl.refresh();
    expect(second.ctrl.rows.value.find((r) => r.name === 'Work')?.places.d1?.mode).toBe('none');
  });

  it('drops late fetchDevicePolicy response that resolves after a newer setMode write', async () => {
    const { ctrl } = mountControl();
    await flushMicrotasks();
    const workRow = ctrl.rows.value.find((r) => r.name === 'Work')!;

    // Trigger slow 30s refresh where getDevicePolicy hangs.
    const slowPolicy = deferred<DriveDevicePolicy>();
    mocks.getDevicePolicy.mockReturnValueOnce(slowPolicy.promise);
    await vi.advanceTimersByTimeAsync(30_000);

    // While slowPolicy is still in flight, setMode succeeds with 'on_demand'.
    mocks.getDevicePolicy.mockResolvedValueOnce(
      makePolicy({ rules: [{ folderId: 'work', mode: 'full' }], rootFiles: 'full' }),
    );
    await ctrl.setMode(workRow.id, 'd1', 'on_demand');
    expect(ctrl.rows.value.find((r) => r.id === workRow.id)?.places.d1?.mode).toBe('on_demand');

    // Now the stale slowPolicy resolves with old 'full' — MUST NOT overwrite 'on_demand'!
    slowPolicy.resolve(makePolicy({ rules: [{ folderId: 'work', mode: 'full' }], rootFiles: 'full' }));
    await flushMicrotasks();
    expect(ctrl.rows.value.find((r) => r.id === workRow.id)?.places.d1?.mode).toBe('on_demand');
  });

  it('marks storage-map outdated after 60 s, after own release, or on failed refresh', async () => {
    const { ctrl } = mountControl();
    await flushMicrotasks();
    const workRow = ctrl.rows.value.find((r) => r.name === 'Work')!;
    expect(canRelease(workRow, 'd1')).toEqual({ ok: true });

    // 1. After own release -> map is outdated immediately until a newer map is read.
    await ctrl.setMode(workRow.id, 'd1', 'on_demand');
    expect(canRelease(ctrl.rows.value.find((r) => r.id === workRow.id)!, 'd1')).toEqual({
      ok: false,
      why: 'unknown',
    });

    // After +2s and +10s post-change refreshes -> fresh again.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(canRelease(ctrl.rows.value.find((r) => r.id === workRow.id)!, 'd1')).toEqual({ ok: true });

    // 2. Failed refresh at t=30s -> outdated (unknown).
    mocks.getStorageMap.mockRejectedValueOnce(new ApiError(502, 'Bad gateway'));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(canRelease(ctrl.rows.value.find((r) => r.id === workRow.id)!, 'd1')).toEqual({
      ok: false,
      why: 'unknown',
    });

    // Recover on manual refresh -> fresh again.
    await ctrl.refresh();
    expect(canRelease(ctrl.rows.value.find((r) => r.id === workRow.id)!, 'd1')).toEqual({ ok: true });

    // 3. Older than 60 s with NO error (tab hidden 65 s, then reopened while slow map is still pending) -> outdated (unknown).
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(65_000);
    const slowMap = deferred<DriveStorageMap>();
    mocks.getStorageMap.mockReturnValueOnce(slowMap.promise);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
    await flushMicrotasks();
    expect(ctrl.error.value).toBeNull();
    expect(canRelease(ctrl.rows.value.find((r) => r.id === workRow.id)!, 'd1')).toEqual({
      ok: false,
      why: 'unknown',
    });
    slowMap.resolve(makeStorageMap());
    await flushMicrotasks();
    expect(canRelease(ctrl.rows.value.find((r) => r.id === workRow.id)!, 'd1')).toEqual({ ok: true });
  });

  it('calls sync_now for own local computer, hides materializedBytes when 0, and filters out foreign local computer by ID', async () => {
    mocks.isDesktop.mockReturnValue(true);
    mocks.localNode.ownership = ref<LocalNodeOwnership>('own');
    mocks.localNode.nodeId = ref<string | null>('d1');
    mocks.localNode.features = ref<string[]>(['subscriptions']);
    mocks.localNode.progress = ref<LocalNodeProgress>({
      doneBytes: 100,
      totalBytes: 500,
      materializedBytes: 12345,
      activePaths: ['Work/a.txt'],
    });
    mocks.bridgeRequest.mockRejectedValueOnce(new Error('agent busy'));

    const { ctrl } = mountControl();
    await flushMicrotasks();

    const d1Place = ctrl.places.value.find((p) => p.id === 'd1')!;
    expect(d1Place.isThisDevice).toBe(true);
    expect(d1Place.materializedBytes).toBe(12345);
    expect(d1Place.progress?.doneBytes).toBe(100);

    const workRow = ctrl.rows.value.find((r) => r.name === 'Work')!;
    await expect(ctrl.setMode(workRow.id, 'd1', 'on_demand')).resolves.toHaveProperty('undo');
    expect(mocks.bridgeRequest).toHaveBeenCalledWith('sync_now');

    // materializedBytes 0 -> null.
    mocks.localNode.progress.value = { doneBytes: 0, totalBytes: 0, materializedBytes: 0, activePaths: [] };
    expect(ctrl.places.value.find((p) => p.id === 'd1')?.materializedBytes).toBeNull();

    // Foreign account matching an ID present in devicesRef ('d1') MUST be filtered out!
    mocks.localNode.ownership.value = 'other';
    mocks.localNode.nodeId.value = 'd1';
    expect(ctrl.places.value.some((p) => p.id === 'd1')).toBe(false);
    expect(ctrl.places.value.some((p) => p.isThisDevice)).toBe(false);
  });

  it('takes the online state of this computer from its own service, not from the hub lastSeen', async () => {
    mocks.isDesktop.mockReturnValue(true);
    mocks.localNode.ownership = ref<LocalNodeOwnership>('own');
    mocks.localNode.nodeId = ref<string | null>('d1');
    mocks.localNode.state = ref<LocalNodeState>('syncing');
    // The hub last heard from this computer an hour ago; the service says it is syncing right now.
    mocks.listDevices.mockResolvedValue([makeDevice({ id: 'd1', name: 'Laptop', lastSeenAt: new Date(Date.now() - 3_600_000).toISOString() })]);
    mocks.getStorageMap.mockResolvedValue(makeStorageMap({
      folders: [
        { folderId: 'work', name: 'Work', files: 4, bytes: 400, onHubFiles: 4, onHubBytes: 400, singleCopyFiles: 0, unsafeFiles: 0, devices: [{ nodeId: 'd1', files: 1, bytes: 100, onlyHereFiles: 0 }] },
      ],
    }));

    const { ctrl } = mountControl();
    await flushMicrotasks();
    expect(ctrl.places.value.find((p) => p.id === 'd1')?.online).toBe(true);
    const work = () => ctrl.rows.value.find((r) => r.name === 'Work')!;
    expect(work().places.d1?.online).toBe(true);
    expect(work().places.d1?.state).toBe('loading');

    mocks.localNode.state.value = 'synced';
    expect(work().places.d1?.state).toBe('loading');
    // The service is stopped: queued, whatever the hub's lastSeen says.
    mocks.localNode.state.value = 'service_stopped';
    expect(ctrl.places.value.find((p) => p.id === 'd1')?.online).toBe(false);
    expect(work().places.d1?.state).toBe('queued');
  });

  it('«syncing» before the first status does not count as online; a paused service is paused, not online', async () => {
    mocks.isDesktop.mockReturnValue(true);
    mocks.localNode.ownership = ref<LocalNodeOwnership>('own');
    mocks.localNode.nodeId = ref<string | null>('d1');
    mocks.localNode.state = ref<LocalNodeState>('syncing');
    mocks.localNode.statusKnown = ref(false);
    mocks.listDevices.mockResolvedValue([makeDevice({ id: 'd1', name: 'Laptop' })]);
    const { ctrl } = mountControl();
    await flushMicrotasks();
    const me = () => ctrl.places.value.find((p) => p.id === 'd1')!;
    expect(me().online).toBe(false);
    mocks.localNode.statusKnown.value = true;
    expect(me().online).toBe(true);
    expect(me().paused).toBeUndefined();
    mocks.localNode.state.value = 'paused';
    expect(me().online).toBe(false);
    expect(me().paused).toBe(true);
    mocks.localNode.statusKnown = undefined;
  });

  it('the local state decides whether this computer is a copy that can be counted on in canRelease', async () => {
    mocks.isDesktop.mockReturnValue(true);
    mocks.localNode.ownership = ref<LocalNodeOwnership>('own');
    mocks.localNode.nodeId = ref<string | null>('d1');
    mocks.localNode.state = ref<LocalNodeState>('synced');
    const old = new Date(Date.now() - 3_600_000).toISOString();
    mocks.listDevices.mockResolvedValue([
      makeDevice({ id: 'd1', name: 'Laptop', lastSeenAt: old }),
      makeDevice({ id: 'd2', name: 'Phone', kind: 'phone' }),
    ]);
    // The hub holds nothing of «Work»: the only other copy is on this computer.
    mocks.getStorageMap.mockResolvedValue(makeStorageMap({
      folders: [
        { folderId: 'work', name: 'Work', files: 4, bytes: 400, onHubFiles: 0, onHubBytes: 0, singleCopyFiles: 0, unsafeFiles: 0,
          devices: [{ nodeId: 'd1', files: 4, bytes: 400, onlyHereFiles: 0 }, { nodeId: 'd2', files: 4, bytes: 400, onlyHereFiles: 0 }] },
      ],
    }));
    const { ctrl } = mountControl();
    await flushMicrotasks();
    const work = () => ctrl.rows.value.find((r) => r.name === 'Work')!;
    // The service runs: this computer is a live full copy, releasing the phone is fine.
    expect(canRelease(work(), 'd2')).toEqual({ ok: true });
    // It stops: the same copy is now on a switched-off device, so the screen asks first.
    mocks.localNode.state.value = 'service_stopped';
    expect(canRelease(work(), 'd2')).toEqual({ ok: 'warn', offline: ['Laptop'] });
    // Paused counts as not online as well.
    mocks.localNode.state.value = 'paused';
    expect(canRelease(work(), 'd2')).toEqual({ ok: 'warn', offline: ['Laptop'] });
  });

  it('other devices keep the hub lastSeen as their online state', async () => {
    mocks.isDesktop.mockReturnValue(true);
    mocks.localNode.ownership = ref<LocalNodeOwnership>('own');
    mocks.localNode.nodeId = ref<string | null>('other-id');
    mocks.localNode.state = ref<LocalNodeState>('synced');
    mocks.listDevices.mockResolvedValue([
      makeDevice({ id: 'd1', name: 'Home', lastSeenAt: new Date(Date.now() - 3_600_000).toISOString() }),
      makeDevice({ id: 'd2', name: 'Phone' }),
    ]);
    const { ctrl } = mountControl();
    await flushMicrotasks();
    expect(ctrl.places.value.find((p) => p.id === 'd1')?.online).toBe(false);
    expect(ctrl.places.value.find((p) => p.id === 'd2')?.online).toBe(true);
  });

  it('falls back to safetyFolders on storage-map 404: setMode requires confirmed: true for release', async () => {
    mocks.getStorageMap.mockRejectedValue(new ApiError(404, 'Not found'));
    const fallbackFolders: DriveSafetyFolderItem[] = [
      { folderId: null, name: null, files: 1, bytes: 100, onHubFiles: 1, onHubBytes: 100 },
      { folderId: 'work', name: 'Work', files: 4, bytes: 400, onHubFiles: 4, onHubBytes: 400 },
    ];
    mocks.getSafetyFolders.mockResolvedValue({ folders: fallbackFolders });

    const { ctrl } = mountControl();
    await flushMicrotasks();

    expect(ctrl.error.value).toBeNull();
    const work = ctrl.rows.value.find((r) => r.name === 'Work')!;
    expect(work.bytes).toBe(400);
    expect(work.unsafe).toBeNull();
    expect(work.places.d1?.onlyHereFiles).toBeNull();
    expect(work.places.d1?.mode).toBe('full');

    // Unconfirmed release on 404 hub -> unknown_copies.
    await expect(ctrl.setMode(work.id, 'd1', 'none')).rejects.toMatchObject({
      code: 'unknown_copies',
    });
    // Confirmed release on 404 hub -> succeeds.
    await expect(ctrl.setMode(work.id, 'd1', 'none', { confirmed: true })).resolves.toHaveProperty('undo');
  });

  it('defers startup and auth-transition loads while page is hidden and loads on visibilitychange', async () => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    mountControl();
    await flushMicrotasks();

    // Nothing called while hidden!
    expect(mocks.listDevices).not.toHaveBeenCalled();
    expect(mocks.getStorageMap).not.toHaveBeenCalled();
    expect(mocks.plansMine).not.toHaveBeenCalled();

    // Auth transition while hidden also stays silent.
    clearToken();
    setToken('tok-user-2', 'user', 'user', { id: 'u2', email: 'u2@example.com', name: 'U2' });
    await flushMicrotasks();
    expect(mocks.listDevices).not.toHaveBeenCalled();

    // Becoming visible triggers full refresh including quota.
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
    await flushMicrotasks();
    expect(mocks.listDevices).toHaveBeenCalledTimes(1);
    expect(mocks.getStorageMap).toHaveBeenCalledTimes(1);
    expect(mocks.plansMine).toHaveBeenCalledTimes(1);
  });

  it('prunes policy errors when a failing device is revoked and disappears from listDevices', async () => {
    mocks.listDevices.mockResolvedValue([
      makeDevice({ id: 'd1', name: 'Laptop' }),
      makeDevice({ id: 'd2', name: 'Old Phone' }),
    ]);
    mocks.getDevicePolicy.mockImplementation(async (id: string) => {
      if (id === 'd2') throw new ApiError(503, 'Device gone');
      return makePolicy({ rules: [{ folderId: 'work', mode: 'full' }] });
    });

    const { ctrl } = mountControl();
    await flushMicrotasks();
    expect(ctrl.error.value).toBe('Device gone');

    // d2 is revoked and disappears from listDevices -> error clears!
    mocks.listDevices.mockResolvedValue([makeDevice({ id: 'd1', name: 'Laptop' })]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(ctrl.error.value).toBeNull();
  });

  it('drops late responses when account changes mid-request', async () => {
    const firstDevices = deferred<DriveDevice[]>();
    const firstMap = deferred<DriveStorageMap>();
    mocks.listDevices.mockReturnValueOnce(firstDevices.promise);
    mocks.getStorageMap.mockReturnValueOnce(firstMap.promise);

    const { ctrl } = mountControl();

    const secondDevices = [makeDevice({ id: 'd2', name: 'Account2 PC' })];
    const secondMap = makeStorageMap({
      folders: [
        {
          folderId: 'u2-folder',
          name: 'User2Folder',
          files: 1,
          bytes: 50,
          onHubFiles: 1,
          onHubBytes: 50,
          singleCopyFiles: 0,
          unsafeFiles: 0,
          devices: [{ nodeId: 'd2', files: 1, bytes: 50, onlyHereFiles: 0 }],
        },
      ],
    });
    mocks.listDevices.mockResolvedValueOnce(secondDevices);
    mocks.getStorageMap.mockResolvedValueOnce(secondMap);
    mocks.getDevicePolicy.mockResolvedValue(makePolicy());

    clearToken();
    setToken('tok-user-2', 'user', 'user', { id: 'u2', email: 'u2@example.com', name: 'U2' });
    await flushMicrotasks();

    expect(ctrl.places.value.map((p) => p.id)).toEqual(['hub', 'd2']);
    expect(ctrl.rows.value.map((r) => r.name)).toEqual(['User2Folder']);

    firstDevices.resolve([makeDevice({ id: 'd1', name: 'Stale PC' })]);
    firstMap.resolve(makeStorageMap());
    await flushMicrotasks();

    expect(ctrl.places.value.map((p) => p.id)).toEqual(['hub', 'd2']);
    expect(ctrl.rows.value.map((r) => r.name)).toEqual(['User2Folder']);
  });

  it('polls devices every 10s, storage-map & policies at most once per 30s, pauses when hidden, and refreshes storage-map at +2s and +10s after setMode', async () => {
    const { ctrl } = mountControl();
    await flushMicrotasks();

    expect(mocks.listDevices).toHaveBeenCalledTimes(1);
    expect(mocks.getStorageMap).toHaveBeenCalledTimes(1);
    expect(mocks.getDevicePolicy).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(mocks.listDevices).toHaveBeenCalledTimes(2);
    expect(mocks.getStorageMap).toHaveBeenCalledTimes(1);
    expect(mocks.getDevicePolicy).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(mocks.listDevices).toHaveBeenCalledTimes(3);
    expect(mocks.getStorageMap).toHaveBeenCalledTimes(1);
    expect(mocks.getDevicePolicy).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(mocks.listDevices).toHaveBeenCalledTimes(4);
    expect(mocks.getStorageMap).toHaveBeenCalledTimes(2);
    expect(mocks.getDevicePolicy).toHaveBeenCalledTimes(2);

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(40_000);
    expect(mocks.listDevices).toHaveBeenCalledTimes(4);
    expect(mocks.getStorageMap).toHaveBeenCalledTimes(2);

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
    await flushMicrotasks();
    expect(mocks.listDevices).toHaveBeenCalledTimes(5);
    expect(mocks.getStorageMap).toHaveBeenCalledTimes(3);

    // Own change triggers fresh storage-map before release (+1), then +2s (+1) and +10s (+1).
    const mapCallsBefore = mocks.getStorageMap.mock.calls.length;
    const workRow = ctrl.rows.value.find((r) => r.name === 'Work')!;
    await ctrl.setMode(workRow.id, 'd1', 'on_demand');
    expect(mocks.getStorageMap.mock.calls.length).toBe(mapCallsBefore + 1);

    await vi.advanceTimersByTimeAsync(2_000);
    expect(mocks.getStorageMap.mock.calls.length).toBe(mapCallsBefore + 2);

    await vi.advanceTimersByTimeAsync(8_000);
    expect(mocks.getStorageMap.mock.calls.length).toBe(mapCallsBefore + 3);
  });

  it('marks album place as known: false when device policy fails to load, and keeps last data on refresh errors', async () => {
    mocks.getStorageMap.mockResolvedValueOnce(
      makeStorageMap({
        albums: [
          {
            albumId: 'alb-1',
            name: 'Vacation',
            ownerName: 'Bob',
            files: 2,
            bytes: 200,
            onHubFiles: 2,
            onHubBytes: 200,
            singleCopyFiles: 0,
            unsafeFiles: 0,
            devices: [],
          },
        ],
      }),
    );
    mocks.getDevicePolicy.mockRejectedValueOnce(new ApiError(503, 'Policy unavailable'));

    const { ctrl } = mountControl();
    await flushMicrotasks();

    const albRow = ctrl.rows.value.find((r) => r.kind === 'album')!;
    expect(albRow.places.d1?.known).toBe(false);
    expect(albRow.places.d1?.mode).toBeNull();
    expect(ctrl.error.value).toBeTruthy();

    mocks.listDevices.mockRejectedValueOnce(new ApiError(502, 'Gateway error'));
    await ctrl.refresh();
    expect(ctrl.rows.value.length).toBeGreaterThan(0);
    expect(ctrl.error.value).toBeTruthy();
  });

  it('re-reads counting backup device policies before release (only when hub lacks all files); failed read makes backup not counting', async () => {
    mocks.listDevices.mockResolvedValue([
      makeDevice({ id: 'd1', name: 'PC' }),
      makeDevice({ id: 'd2', name: 'Home' }),
    ]);
    // Hub has 0/4 files; d1 and d2 both hold 4/4 files.
    mocks.getStorageMap.mockResolvedValue(
      makeStorageMap({
        folders: [
          {
            folderId: 'work',
            name: 'Work',
            files: 4,
            bytes: 400,
            onHubFiles: 0,
            onHubBytes: 0,
            singleCopyFiles: 0,
            unsafeFiles: 0,
            devices: [
              { nodeId: 'd1', files: 4, bytes: 400, onlyHereFiles: 0 },
              { nodeId: 'd2', files: 4, bytes: 400, onlyHereFiles: 0 },
            ],
          },
        ],
      }),
    );
    let d2RemoteMode: 'full' | 'none' = 'full';
    mocks.getDevicePolicy.mockImplementation(async (id: string) =>
      id === 'd2'
        ? makePolicy({ rules: [{ folderId: 'work', mode: d2RemoteMode }] })
        : makePolicy({ rules: [{ folderId: 'work', mode: 'full' }] }),
    );

    const { ctrl } = mountControl();
    await flushMicrotasks();
    const workRow = ctrl.rows.value.find((r) => r.name === 'Work')!;

    // Another client externally released d2 to 'none' (not yet evicted).
    d2RemoteMode = 'none';
    await expect(ctrl.setMode(workRow.id, 'd1', 'none')).rejects.toMatchObject({
      code: 'unknown_copies',
    });
    expect(mocks.setDevicePolicy).not.toHaveBeenCalled();

    // Now d2 is back to 'full', but re-reading d2's policy fails -> d2 becomes not counting -> unknown_copies!
    d2RemoteMode = 'full';
    await ctrl.refresh();
    mocks.getDevicePolicy.mockImplementation(async (id: string) => {
      if (id === 'd2') throw new ApiError(503, 'Policy down');
      return makePolicy({ rules: [{ folderId: 'work', mode: 'full' }] });
    });
    await expect(ctrl.setMode(workRow.id, 'd1', 'none')).rejects.toMatchObject({
      code: 'unknown_copies',
    });
    expect(mocks.setDevicePolicy).not.toHaveBeenCalled();

    // When hub holds all files, backup policy d2 is NOT re-read during release.
    mocks.getStorageMap.mockResolvedValue(
      makeStorageMap({
        folders: [
          {
            folderId: 'work',
            name: 'Work',
            files: 4,
            bytes: 400,
            onHubFiles: 4,
            onHubBytes: 400,
            singleCopyFiles: 0,
            unsafeFiles: 0,
            devices: [
              { nodeId: 'd1', files: 4, bytes: 400, onlyHereFiles: 0 },
              { nodeId: 'd2', files: 4, bytes: 400, onlyHereFiles: 0 },
            ],
          },
        ],
      }),
    );
    mocks.getDevicePolicy.mockImplementation(async () =>
      makePolicy({ rules: [{ folderId: 'work', mode: 'full' }] }),
    );
    await ctrl.refresh();
    mocks.getDevicePolicy.mockClear();
    await ctrl.setMode(workRow.id, 'd1', 'on_demand');
    expect(mocks.getDevicePolicy).toHaveBeenCalledWith('d1');
    expect(mocks.getDevicePolicy).not.toHaveBeenCalledWith('d2');
  });

  it('keeps sync_now outside the queue (fire-and-forget), bypasses hung background poll, and times out hung queue requests at 15 s', async () => {
    mocks.isDesktop.mockReturnValue(true);
    mocks.localNode.ownership = ref<LocalNodeOwnership>('own');
    mocks.localNode.nodeId = ref<string | null>('d1');
    // Hung sync_now that NEVER resolves must not block setMode or wedge the queue!
    mocks.bridgeRequest.mockReturnValue(new Promise(() => {}));

    const { ctrl } = mountControl();
    await flushMicrotasks();
    const workRow = ctrl.rows.value.find((r) => r.name === 'Work')!;

    // Trigger a hung background 30s storage-map poll.
    const hungBgMap = deferred<DriveStorageMap>();
    mocks.getStorageMap.mockReturnValueOnce(hungBgMap.promise);
    await vi.advanceTimersByTimeAsync(30_000);

    // setMode starts its own fresh storage-map (does NOT await hungBgMap) and resolves despite hung sync_now!
    await expect(ctrl.setMode(workRow.id, 'd1', 'on_demand')).resolves.toHaveProperty('undo');
    expect(mocks.bridgeRequest).toHaveBeenCalledWith('sync_now');

    // Keep mock hub policy in sync with the 'on_demand' write above.
    mocks.getDevicePolicy.mockResolvedValue(
      makePolicy({ rules: [{ folderId: 'work', mode: 'on_demand' }], rootFiles: 'full' }),
    );

    // 15 s timeout on fresh storage-map inside queue fails closed with unknown_copies and frees the queue!
    mocks.getStorageMap.mockReturnValueOnce(new Promise(() => {}));
    const mapTimeoutPromise = ctrl.setMode(workRow.id, 'd1', 'none');
    const mapTimeoutExpect = expect(mapTimeoutPromise).rejects.toMatchObject({ code: 'unknown_copies' });
    await vi.advanceTimersByTimeAsync(15_000);
    await mapTimeoutExpect;

    // 15 s timeout on target getDevicePolicy before PUT fails closed with unknown_copies and frees the queue!
    mocks.getDevicePolicy.mockReturnValueOnce(new Promise(() => {}));
    const polTimeoutPromise = ctrl.setMode(workRow.id, 'd1', 'none');
    const polTimeoutExpect = expect(polTimeoutPromise).rejects.toMatchObject({ code: 'unknown_copies' });
    await vi.advanceTimersByTimeAsync(15_000);
    await polTimeoutExpect;

    // 15 s timeout on PUT fails with normal Error, frees the queue and does NOT roll back to `full`/`on_demand`:
    // the outcome is unknown, so the place stays released and non-counting.
    mocks.setDevicePolicy.mockReturnValueOnce(new Promise(() => {}));
    const putTimeoutPromise = ctrl.setMode(workRow.id, 'd1', 'none');
    const putTimeoutExpect = expect(putTimeoutPromise).rejects.toThrow(/timed out/i);
    await vi.advanceTimersByTimeAsync(15_000);
    await putTimeoutExpect;
    expect(ctrl.rows.value.find((r) => r.id === workRow.id)?.places.d1?.mode).toBe('none');
    expect(ctrl.rows.value.find((r) => r.id === workRow.id)?.places.d1?.known).toBe(false);

    // Queue is free: a subsequent raise succeeds immediately (a raise is allowed while the policy is unsettled)!
    mocks.getDevicePolicy.mockResolvedValue(
      makePolicy({ rules: [{ folderId: 'work', mode: 'none' }], rootFiles: 'full' }),
    );
    await expect(ctrl.setMode(workRow.id, 'd1', 'full')).resolves.toHaveProperty('undo');
  });

  describe('release judges only on data it confirmed itself (controllable promises)', () => {
    const fullPolicy = () => makePolicy({ rules: [{ folderId: 'work', mode: 'full' }], rootFiles: 'full' });
    const noneOnD2 = () => makePolicy({ rules: [{ folderId: 'work', mode: 'none' }], rootFiles: 'full' });
    const twoDeviceMap = () =>
      makeStorageMap({
        folders: [
          {
            folderId: 'work',
            name: 'Work',
            files: 4,
            bytes: 400,
            onHubFiles: 0,
            onHubBytes: 0,
            singleCopyFiles: 0,
            unsafeFiles: 0,
            devices: [
              { nodeId: 'd1', files: 4, bytes: 400, onlyHereFiles: 0 },
              { nodeId: 'd2', files: 4, bytes: 400, onlyHereFiles: 0 },
            ],
          },
        ],
      });

    function setupTwoDevices() {
      mocks.listDevices.mockResolvedValue([
        makeDevice({ id: 'd1', name: 'Laptop' }),
        makeDevice({ id: 'd2', name: 'PC' }),
      ]);
      mocks.getStorageMap.mockResolvedValue(twoDeviceMap());
      mocks.getDevicePolicy.mockImplementation(async () => fullPolicy());
    }

    it('a backup policy read that races with a background policy read still decides: the place stops counting', async () => {
      setupTwoDevices();
      const { ctrl } = mountControl();
      await flushMicrotasks();
      const workRow = ctrl.rows.value.find((r) => r.name === 'Work')!;

      // Backup read of d2 inside the release is held; the hub really has d2 on `none` (external release).
      const backupRead = deferred<DriveDevicePolicy>();
      let d2Reads = 0;
      mocks.getDevicePolicy.mockImplementation(async (id: string) => {
        if (id !== 'd2') return fullPolicy();
        d2Reads += 1;
        return d2Reads === 1 ? backupRead.promise : fullPolicy(); // a racing poll gets the stale `full`
      });

      const pending = ctrl.setMode(workRow.id, 'd1', 'none');
      const expectation = expect(pending).rejects.toMatchObject({ code: 'unknown_copies' });
      await flushMicrotasks();
      await ctrl.refresh(); // poll takes a newer policy generation for d2 and applies the stale `full`
      backupRead.resolve(noneOnD2());
      await expectation;
      expect(mocks.setDevicePolicy).not.toHaveBeenCalled();
    });

    it('a failed or hung backup policy read (15 s) makes that backup not count', async () => {
      setupTwoDevices();
      const { ctrl } = mountControl();
      await flushMicrotasks();
      const workRow = ctrl.rows.value.find((r) => r.name === 'Work')!;
      mocks.getDevicePolicy.mockImplementation(async (id: string) =>
        id === 'd2' ? new Promise<DriveDevicePolicy>(() => {}) : fullPolicy(),
      );
      const pending = ctrl.setMode(workRow.id, 'd1', 'none');
      const expectation = expect(pending).rejects.toMatchObject({ code: 'unknown_copies' });
      await vi.advanceTimersByTimeAsync(15_000);
      await expectation;
      expect(mocks.setDevicePolicy).not.toHaveBeenCalled();
    });

    it('a failed fresh map is never replaced by the previous map, even when a background poll superseded it', async () => {
      setupTwoDevices();
      const { ctrl } = mountControl();
      await flushMicrotasks();
      const workRow = ctrl.rows.value.find((r) => r.name === 'Work')!;

      const ownMap = deferred<DriveStorageMap>();
      mocks.getStorageMap.mockReturnValueOnce(ownMap.promise);
      const pending = ctrl.setMode(workRow.id, 'd1', 'none');
      const expectation = expect(pending).rejects.toMatchObject({ code: 'unknown_copies' });
      await flushMicrotasks();
      mocks.getStorageMap.mockResolvedValueOnce(twoDeviceMap());
      await ctrl.refresh(); // background map supersedes the release's request and looks fine
      ownMap.reject(new ApiError(503, 'map down'));
      await expectation;
      expect(mocks.setDevicePolicy).not.toHaveBeenCalled();
    });

    it.each([
      ['timeout', undefined],
      ['5xx', 503],
      ['408', 408],
      ['429', 429],
    ])('after a PUT %s the released place stays non-counting, so the next release of another place is refused', async (_n, status) => {
      setupTwoDevices();
      const { ctrl } = mountControl();
      await flushMicrotasks();
      const workRow = ctrl.rows.value.find((r) => r.name === 'Work')!;

      if (status === undefined) mocks.setDevicePolicy.mockReturnValueOnce(new Promise(() => {}));
      else mocks.setDevicePolicy.mockRejectedValueOnce(new ApiError(status, 'down'));
      const first = ctrl.setMode(workRow.id, 'd1', 'none');
      const firstExpect = expect(first).rejects.toBeDefined();
      await vi.advanceTimersByTimeAsync(15_000);
      await firstExpect;

      // The common queue is free (this settles without advancing any timer).
      // The PUT may still land, the hub still reports d1 as `full`: d1 must not count for d2's release.
      const second = ctrl.setMode(workRow.id, 'd2', 'none');
      await expect(second).rejects.toMatchObject({ code: 'unknown_copies' });
      expect(mocks.setDevicePolicy).toHaveBeenCalledTimes(1);
    });

    it('a clear 4xx rejection of the PUT rolls the place back', async () => {
      setupTwoDevices();
      const { ctrl } = mountControl();
      await flushMicrotasks();
      const workRow = ctrl.rows.value.find((r) => r.name === 'Work')!;
      mocks.setDevicePolicy.mockRejectedValueOnce(new ApiError(409, 'refused'));
      await expect(ctrl.setMode(workRow.id, 'd1', 'none')).rejects.toBeDefined();
      expect(ctrl.rows.value.find((r) => r.id === workRow.id)?.places.d1?.mode).toBe('full');
    });

    it('a raise is allowed while the policy of the place failed to load', async () => {
      mocks.getDevicePolicy.mockResolvedValue(
        makePolicy({ rules: [{ folderId: 'work', mode: 'on_demand' }], rootFiles: 'full' }),
      );
      const { ctrl } = mountControl();
      await flushMicrotasks();
      mocks.getDevicePolicy.mockRejectedValueOnce(new ApiError(503, 'policy down'));
      await vi.advanceTimersByTimeAsync(30_000);
      const workRow = ctrl.rows.value.find((r) => r.name === 'Work')!;
      expect(workRow.places.d1?.known).toBe(false);
      await expect(ctrl.setMode(workRow.id, 'd1', 'full')).resolves.toHaveProperty('undo');
      expect(ctrl.rows.value.find((r) => r.id === workRow.id)?.places.d1?.mode).toBe('full');
    });

    it('a raise is built only on the policy read in its own task: a failed or hung read refuses it with policy_unknown', async () => {
      mocks.getDevicePolicy.mockResolvedValue(
        makePolicy({ rules: [{ folderId: 'work', mode: 'on_demand' }], rootFiles: 'full' }),
      );
      const { ctrl } = mountControl();
      await flushMicrotasks();
      const workRow = ctrl.rows.value.find((r) => r.name === 'Work')!;

      mocks.getDevicePolicy.mockRejectedValueOnce(new ApiError(503, 'policy down'));
      await expect(ctrl.setMode(workRow.id, 'd1', 'full')).rejects.toMatchObject({ code: 'policy_unknown' });

      mocks.getDevicePolicy.mockReturnValueOnce(new Promise(() => {}));
      const hung = ctrl.setMode(workRow.id, 'd1', 'full');
      const hungExpect = expect(hung).rejects.toMatchObject({ code: 'policy_unknown' });
      await vi.advanceTimersByTimeAsync(15_000);
      await hungExpect;
      expect(mocks.setDevicePolicy).not.toHaveBeenCalled();
    });

    it('with `confirmed` and no fresh map a release still refuses last_copy from onlyHereFiles', async () => {
      const lone = makeStorageMap({
        folders: [
          {
            folderId: 'work',
            name: 'Work',
            files: 4,
            bytes: 400,
            onHubFiles: 0,
            onHubBytes: 0,
            singleCopyFiles: 1,
            unsafeFiles: 1,
            devices: [{ nodeId: 'd1', files: 4, bytes: 400, onlyHereFiles: 1 }],
          },
        ],
      });
      mocks.getStorageMap.mockResolvedValue(lone);
      const { ctrl } = mountControl();
      await flushMicrotasks();
      const workRow = ctrl.rows.value.find((r) => r.name === 'Work')!;
      mocks.getStorageMap.mockRejectedValue(new ApiError(503, 'map down'));
      await expect(ctrl.setMode(workRow.id, 'd1', 'none', { confirmed: true })).rejects.toMatchObject({ code: 'last_copy' });
      expect(mocks.setDevicePolicy).not.toHaveBeenCalled();
    });
  });
});
