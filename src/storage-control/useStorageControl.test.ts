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

import { ApiError, clearToken, setToken } from '../api/client';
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
  let scope: EffectScope | null = null;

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
    scope?.stop();
    scope = null;
    __resetStorageControlForTests();
    vi.useRealTimers();
  });

  function mountControl() {
    scope = effectScope();
    return scope.run(() => useStorageControl())!;
  }

  it('loads devices, policies, storage-map and quota; hides quota when plan has no limit', async () => {
    const ctrl = mountControl();
    await flushMicrotasks();

    expect(ctrl.loading.value).toBe(false);
    expect(ctrl.error.value).toBeNull();
    expect(ctrl.quota.value).toEqual({ usedBytes: 4_000, limitBytes: 10_000, planName: 'Pro' });
    expect(ctrl.places.value.map((p) => p.id)).toEqual(['hub', 'd1']);
    expect(ctrl.rows.value.map((r) => r.kind)).toEqual(['root_files', 'folder']);

    // Unlimited plan -> quota is null.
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

  it('setMode refuses last_copy by itself without calling PUT', async () => {
    mocks.getStorageMap.mockResolvedValueOnce(
      makeStorageMap({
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
      }),
    );

    const ctrl = mountControl();
    await flushMicrotasks();
    const workRow = ctrl.rows.value.find((r) => r.name === 'Work')!;

    await expect(ctrl.setMode(workRow.id, 'd1', 'none')).rejects.toMatchObject({
      code: 'last_copy',
    });
    expect(mocks.setDevicePolicy).not.toHaveBeenCalled();
  });

  it('setMode detects conflict (changed elsewhere): does NOT call PUT, refreshes table, throws changed_elsewhere', async () => {
    const ctrl = mountControl();
    await flushMicrotasks();
    const workRow = ctrl.rows.value.find((r) => r.name === 'Work')!;
    expect(workRow.places.d1?.mode).toBe('full');

    // Another device already changed 'work' to 'on_demand'.
    mocks.getDevicePolicy.mockResolvedValueOnce(
      makePolicy({ rules: [{ folderId: 'work', mode: 'on_demand' }], rootFiles: 'full' }),
    );

    await expect(ctrl.setMode(workRow.id, 'd1', 'none')).rejects.toSatisfy(
      (err: unknown) => err instanceof StorageControlError && err.code === 'changed_elsewhere',
    );
    expect(mocks.setDevicePolicy).not.toHaveBeenCalled();
    // Table is updated to reflect the remote value.
    expect(ctrl.rows.value.find((r) => r.id === workRow.id)?.places.d1?.mode).toBe('on_demand');
  });

  it('setMode performs optimistic update and rolls back on PUT failure', async () => {
    const ctrl = mountControl();
    await flushMicrotasks();
    const workRow = ctrl.rows.value.find((r) => r.name === 'Work')!;

    const putDeferred = deferred<DriveDevicePolicy>();
    mocks.getDevicePolicy.mockResolvedValueOnce(
      makePolicy({ rules: [{ folderId: 'work', mode: 'full' }], rootFiles: 'full' }),
    );
    mocks.setDevicePolicy.mockReturnValueOnce(putDeferred.promise);

    const pending = ctrl.setMode(workRow.id, 'd1', 'on_demand');
    // Optimistically updated right away.
    expect(ctrl.rows.value.find((r) => r.id === workRow.id)?.places.d1?.mode).toBe('on_demand');

    putDeferred.reject(new ApiError(500, 'Hub failure'));
    await expect(pending).rejects.toThrow('Hub failure');

    // Rolled back to previous mode.
    expect(ctrl.rows.value.find((r) => r.id === workRow.id)?.places.d1?.mode).toBe('full');
  });

  it('undo re-checks policy and fails with changed_elsewhere if modified remotely', async () => {
    const ctrl = mountControl();
    await flushMicrotasks();
    const workRow = ctrl.rows.value.find((r) => r.name === 'Work')!;

    mocks.getDevicePolicy.mockResolvedValueOnce(
      makePolicy({ rules: [{ folderId: 'work', mode: 'full' }], rootFiles: 'full' }),
    );
    const { undo } = await ctrl.setMode(workRow.id, 'd1', 'on_demand');
    expect(ctrl.rows.value.find((r) => r.id === workRow.id)?.places.d1?.mode).toBe('on_demand');

    // Someone else changed it to 'none' before undo.
    mocks.getDevicePolicy.mockResolvedValueOnce(
      makePolicy({ rules: [{ folderId: 'work', mode: 'none' }], rootFiles: 'full' }),
    );
    mocks.setDevicePolicy.mockClear();

    await expect(undo()).rejects.toMatchObject({ code: 'changed_elsewhere' });
    expect(mocks.setDevicePolicy).not.toHaveBeenCalled();
    expect(ctrl.rows.value.find((r) => r.id === workRow.id)?.places.d1?.mode).toBe('none');
  });

  it('serializes two quick setMode calls for the same device so the second builds on the first', async () => {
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

    const ctrl = mountControl();
    await flushMicrotasks();

    const workRow = ctrl.rows.value.find((r) => r.name === 'Work')!;
    const rootRow = ctrl.rows.value.find((r) => r.kind === 'root_files')!;

    const p1 = ctrl.setMode(workRow.id, 'd1', 'on_demand');
    const p2 = ctrl.setMode(rootRow.id, 'd1', 'none');

    await flushMicrotasks();
    // Second PUT must not have started while first PUT is still in flight.
    expect(putCount).toBe(1);

    firstPut.resolve(hubPolicy);
    await Promise.all([p1, p2]);

    expect(putCount).toBe(2);
    // Both changes survived on hub!
    expect(hubPolicy.rules.find((r) => r.folderId === 'work')?.mode).toBe('on_demand');
    expect(hubPolicy.rootFiles).toBe('none');
  });

  it('calls sync_now for this computer when ownership is own and ignores sync_now failure; excludes foreign computer', async () => {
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

    const ctrl = mountControl();
    await flushMicrotasks();

    const d1Place = ctrl.places.value.find((p) => p.id === 'd1')!;
    expect(d1Place.isThisDevice).toBe(true);
    expect(d1Place.materializedBytes).toBe(12345);
    expect(d1Place.progress?.doneBytes).toBe(100);

    const workRow = ctrl.rows.value.find((r) => r.name === 'Work')!;
    // sync_now fails, yet setMode MUST succeed.
    await expect(ctrl.setMode(workRow.id, 'd1', 'on_demand')).resolves.toHaveProperty('undo');
    expect(mocks.bridgeRequest).toHaveBeenCalledWith('sync_now');

    // Foreign account (sameAccount === false => ownership === 'other') must not appear as this device or in places.
    mocks.localNode.ownership!.value = 'other';
    mocks.localNode.nodeId!.value = 'foreign-node';
    expect(ctrl.places.value.some((p) => p.id === 'foreign-node')).toBe(false);
    expect(ctrl.places.value.some((p) => p.isThisDevice)).toBe(false);
  });

  it('falls back to safetyFolders on storage-map 404 without setting error', async () => {
    mocks.getStorageMap.mockRejectedValue(new ApiError(404, 'Not found'));
    const fallbackFolders: DriveSafetyFolderItem[] = [
      { folderId: null, name: null, files: 1, bytes: 100, onHubFiles: 1, onHubBytes: 100 },
      { folderId: 'work', name: 'Work', files: 4, bytes: 400, onHubFiles: 4, onHubBytes: 400 },
    ];
    mocks.getSafetyFolders.mockResolvedValue({ folders: fallbackFolders });

    const ctrl = mountControl();
    await flushMicrotasks();

    expect(ctrl.error.value).toBeNull();
    const work = ctrl.rows.value.find((r) => r.name === 'Work')!;
    expect(work.bytes).toBe(400);
    expect(work.unsafe).toBeNull();
    expect(work.places.d1?.onlyHereFiles).toBeNull();
    expect(work.places.d1?.mode).toBe('full');
    // Confirmed setMode still succeeds on a 404 hub (where onlyHereFiles is null / unknown).
    await expect(ctrl.setMode(work.id, 'd1', 'none')).resolves.toHaveProperty('undo');
  });

  it('chains two quick setMode calls on the same row and hides materializedBytes when 0', async () => {
    let hubPolicy: DriveDevicePolicy = makePolicy({
      rules: [{ folderId: 'work', mode: 'full' }],
      rootFiles: 'full',
    });
    mocks.getDevicePolicy.mockImplementation(async () => ({
      ...hubPolicy,
      rules: hubPolicy.rules.map((r) => ({ ...r })),
      subscriptions: [],
    }));
    mocks.setDevicePolicy.mockImplementation(async (_id: string, body: PutDevicePolicyBody) => {
      hubPolicy = {
        defaultMode: hubPolicy.defaultMode,
        rootFiles: body.rootFiles ?? null,
        rules: body.rules.map((r) => ({ ...r })),
        subscriptions: [],
      };
      return hubPolicy;
    });

    mocks.isDesktop.mockReturnValue(true);
    mocks.localNode.ownership = ref<LocalNodeOwnership>('own');
    mocks.localNode.nodeId = ref<string | null>('d1');
    mocks.localNode.progress = ref<LocalNodeProgress>({
      doneBytes: 0,
      totalBytes: 0,
      materializedBytes: 0,
      activePaths: [],
    });

    const ctrl = mountControl();
    await flushMicrotasks();

    expect(ctrl.places.value.find((p) => p.id === 'd1')?.materializedBytes).toBeNull();

    const workRow = ctrl.rows.value.find((r) => r.name === 'Work')!;
    const p1 = ctrl.setMode(workRow.id, 'd1', 'on_demand');
    const p2 = ctrl.setMode(workRow.id, 'd1', 'none');
    await Promise.all([p1, p2]);

    expect(hubPolicy.rules.find((r) => r.folderId === 'work')?.mode).toBe('none');
    expect(ctrl.rows.value.find((r) => r.id === workRow.id)?.places.d1?.mode).toBe('none');
  });

  it('drops late responses when account changes mid-request', async () => {
    const firstDevices = deferred<DriveDevice[]>();
    const firstMap = deferred<DriveStorageMap>();
    mocks.listDevices.mockReturnValueOnce(firstDevices.promise);
    mocks.getStorageMap.mockReturnValueOnce(firstMap.promise);

    const ctrl = mountControl();

    // Switch account while first requests are still in flight.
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

    // Now late responses from account 1 arrive — they MUST be ignored!
    firstDevices.resolve([makeDevice({ id: 'd1', name: 'Stale PC' })]);
    firstMap.resolve(makeStorageMap());
    await flushMicrotasks();

    expect(ctrl.places.value.map((p) => p.id)).toEqual(['hub', 'd2']);
    expect(ctrl.rows.value.map((r) => r.name)).toEqual(['User2Folder']);
  });

  it('polls devices every 10s, storage-map & policies at most once per 30s, pauses when hidden, and refreshes storage-map at +2s and +10s after setMode', async () => {
    const ctrl = mountControl();
    await flushMicrotasks();

    expect(mocks.listDevices).toHaveBeenCalledTimes(1);
    expect(mocks.getStorageMap).toHaveBeenCalledTimes(1);
    expect(mocks.getDevicePolicy).toHaveBeenCalledTimes(1);

    // After 10s: only devices polled, NOT storage-map and NOT policies!
    await vi.advanceTimersByTimeAsync(10_000);
    expect(mocks.listDevices).toHaveBeenCalledTimes(2);
    expect(mocks.getStorageMap).toHaveBeenCalledTimes(1);
    expect(mocks.getDevicePolicy).toHaveBeenCalledTimes(1);

    // After 20s total: still only devices.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(mocks.listDevices).toHaveBeenCalledTimes(3);
    expect(mocks.getStorageMap).toHaveBeenCalledTimes(1);
    expect(mocks.getDevicePolicy).toHaveBeenCalledTimes(1);

    // After 30s total: devices + slow refresh (storage-map + policies).
    await vi.advanceTimersByTimeAsync(10_000);
    expect(mocks.listDevices).toHaveBeenCalledTimes(4);
    expect(mocks.getStorageMap).toHaveBeenCalledTimes(2);
    expect(mocks.getDevicePolicy).toHaveBeenCalledTimes(2);

    // Hide page -> nothing polled while hidden.
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(40_000);
    expect(mocks.listDevices).toHaveBeenCalledTimes(4);
    expect(mocks.getStorageMap).toHaveBeenCalledTimes(2);

    // Become visible again -> resumes.
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
    await flushMicrotasks();
    expect(mocks.listDevices).toHaveBeenCalledTimes(5);
    expect(mocks.getStorageMap).toHaveBeenCalledTimes(3);

    // Own change via setMode triggers storage-map refresh at +2s and +10s.
    const mapCallsBefore = mocks.getStorageMap.mock.calls.length;
    const workRow = ctrl.rows.value.find((r) => r.name === 'Work')!;
    await ctrl.setMode(workRow.id, 'd1', 'on_demand');
    expect(mocks.getStorageMap.mock.calls.length).toBe(mapCallsBefore);

    await vi.advanceTimersByTimeAsync(2_000);
    expect(mocks.getStorageMap.mock.calls.length).toBe(mapCallsBefore + 1);

    await vi.advanceTimersByTimeAsync(8_000);
    expect(mocks.getStorageMap.mock.calls.length).toBe(mapCallsBefore + 2);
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

    const ctrl = mountControl();
    await flushMicrotasks();

    const albRow = ctrl.rows.value.find((r) => r.kind === 'album')!;
    expect(albRow.places.d1?.known).toBe(false);
    expect(albRow.places.d1?.mode).toBeNull();
    expect(ctrl.error.value).toBeTruthy();

    // Now a subsequent refresh fails on devices — previous rows stay intact!
    mocks.listDevices.mockRejectedValueOnce(new ApiError(502, 'Gateway error'));
    await ctrl.refresh();
    expect(ctrl.rows.value.length).toBeGreaterThan(0);
    expect(ctrl.error.value).toBeTruthy();
  });
});
