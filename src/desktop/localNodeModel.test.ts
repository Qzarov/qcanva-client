import { describe, expect, it } from 'vitest';
import {
  createInitialLocalNodeModel,
  deriveFeatures,
  deriveNodeId,
  deriveOwnership,
  derivePause,
  deriveProgress,
  deriveState,
  normalizeHubUrl,
  reduce,
  type LocalNodeEffect,
  type LocalNodeModel,
} from './localNodeModel';
import type { AgentStatusPayload, DesktopInfo } from './types';

const PAGE_HUB = 'https://hub-a.example';
const OTHER_HUB = 'https://hub-b.example';

function makeInfo(overrides: Partial<DesktopInfo> = {}): DesktopInfo {
  return {
    version: '0.6.0',
    shell_version: '2.2.0',
    configured: true,
    signed_in: true,
    autostart: true,
    running: true,
    socket: '/run/user/1000/qspace-agent/control-node-1.sock',
    root: '/home/u/QSpace',
    node_id: 'node-1',
    name: 'Laptop',
    hub_url: PAGE_HUB,
    email: 'u@example.com',
    default_root: '/home/u/QSpace',
    ...overrides,
  };
}

function makeStatus(overrides: Partial<AgentStatusPayload> = {}): AgentStatusPayload {
  return {
    ok: true,
    protocol: 1,
    agent_version: '0.6.0',
    features: ['subscriptions', 'snapshot', 'pause'],
    paused: false,
    reason: null,
    pause: null,
    running_cycle: false,
    last_error: null,
    last_cycle: { failed: false, offline: false },
    pending_download_files: 0,
    pending_upload_files: 0,
    materialized_bytes: 1024,
    root: '/home/u/QSpace',
    node_id: 'node-1',
    ...overrides,
  };
}

function createRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe('localNodeModel', () => {
  it('normalizes hub URLs without browser globals', () => {
    expect(normalizeHubUrl('https://QCanva.Qzarov.Pro/api/')).toBe('https://qcanva.qzarov.pro');
    expect(normalizeHubUrl('https://qcanva.qzarov.pro/')).toBe('https://qcanva.qzarov.pro');
    expect(normalizeHubUrl('https://qcanva.qzarov.pro:443/api')).toBe('https://qcanva.qzarov.pro');
    expect(normalizeHubUrl('')).toBe('');
  });

  it('reports syncing with zero progress before first real status and never fabricates status on incremental events', () => {
    let m = createInitialLocalNodeModel({ desktopAvailable: true, currentHubUrl: PAGE_HUB, signedIn: true });
    m = reduce(m, { type: 'start', desktopAvailable: true, signedIn: true }).model;
    m = reduce(m, { type: 'infoOk', gen: m.infoGen, info: makeInfo({ running: true }) }).model;

    expect(deriveState(m)).toBe('syncing');
    expect(deriveProgress(m)).toEqual({
      doneBytes: 0,
      totalBytes: 0,
      materializedBytes: 0,
      activePaths: [],
    });

    for (const ev of [
      { event: 'resumed' },
      { event: 'cycle_finished', offline: false, failed: false },
      { event: 'error', message: 'transient' },
      { event: 'policy_changed' },
    ]) {
      m = reduce(m, { type: 'agentEvent', session: m.session, message: { type: 'event', event: ev } }).model;
      expect(m.status).toBeNull();
      expect(deriveState(m)).toBe('syncing');
    }

    // A guard stop paused event while status === null must immediately take effect
    m = reduce(m, {
      type: 'agentEvent',
      session: m.session,
      message: {
        type: 'event',
        event: {
          event: 'paused',
          pause: { id: 'p-guard', code: 'hub_deletes_many', restorable: true, files: 10 },
        },
      },
    }).model;
    expect(m.status).toBeNull();
    expect(deriveState(m)).toBe('guard_stop');
    expect(derivePause(m)?.code).toBe('hub_deletes_many');
  });

  it('connected always emits fetchInfo alongside its bumped infoGen so an in-flight refresh is never dropped without replacement', () => {
    let m = createInitialLocalNodeModel({ desktopAvailable: true, currentHubUrl: PAGE_HUB, signedIn: true });
    m = reduce(m, { type: 'start', desktopAvailable: true, signedIn: true }).model;
    m = reduce(m, { type: 'infoOk', gen: m.infoGen, info: makeInfo({ running: false }) }).model;
    m = reduce(m, { type: 'devicesErr', gen: m.devicesGen }).model;
    expect(deriveOwnership(m)).toBe('unknown');

    // Start a refresh; infoGen bumps and fetchInfo is in flight
    const rRefresh = reduce(m, { type: 'refresh', desktopAvailable: true, signedIn: true });
    m = rRefresh.model;
    const refreshInfoGen = m.infoGen;
    expect(rRefresh.effects).toContainEqual({ type: 'fetchInfo', session: m.session, gen: refreshInfoGen });

    // `connected` arrives for the SAME node before refresh's info resolves
    const rConn = reduce(m, {
      type: 'agentEvent',
      session: m.session,
      message: { type: 'connected', status: makeStatus({ node_id: 'node-1' }) },
    });
    m = rConn.model;
    expect(m.infoGen).toBe(refreshInfoGen + 1);
    expect(rConn.effects).toContainEqual({ type: 'fetchInfo', session: m.session, gen: m.infoGen });

    // Dropped old refresh reply does not hurt; replacement infoOk triggers fetchDevices
    m = reduce(m, { type: 'infoOk', gen: refreshInfoGen, info: makeInfo({ running: false }) }).model;
    expect(m.info?.running).toBe(true);

    const rNewInfo = reduce(m, { type: 'infoOk', gen: m.infoGen, info: makeInfo({ running: true }) });
    m = rNewInfo.model;
    expect(rNewInfo.effects).toContainEqual({ type: 'fetchDevices', session: m.session, gen: m.devicesGen });
  });

  it('proves wrong_account immediately on hub mismatch even when devices failed or signed out', () => {
    let m = createInitialLocalNodeModel({ desktopAvailable: true, currentHubUrl: PAGE_HUB, signedIn: false });
    m = reduce(m, { type: 'start', desktopAvailable: true, signedIn: false }).model;
    m = reduce(m, {
      type: 'infoOk',
      gen: m.infoGen,
      info: makeInfo({ hub_url: OTHER_HUB, node_id: 'node-1', running: true }),
    }).model;

    expect(deriveOwnership(m)).toBe('other');
    expect(deriveState(m)).toBe('wrong_account');

    // Missing hub_url is unknown, never other/own
    let m2 = createInitialLocalNodeModel({ desktopAvailable: true, currentHubUrl: PAGE_HUB, signedIn: true });
    m2 = reduce(m2, { type: 'start', desktopAvailable: true, signedIn: true }).model;
    m2 = reduce(m2, {
      type: 'infoOk',
      gen: m2.infoGen,
      info: makeInfo({ hub_url: null, node_id: 'node-1', running: true }),
    }).model;
    m2 = reduce(m2, { type: 'devicesOk', gen: m2.devicesGen, deviceIds: ['node-1'] }).model;
    expect(deriveOwnership(m2)).toBe('unknown');
    expect(deriveState(m2)).not.toBe('wrong_account');
  });

  it('drops stale status replies requested before paused or disconnected events', () => {
    let m = createInitialLocalNodeModel({ desktopAvailable: true, currentHubUrl: PAGE_HUB, signedIn: true });
    m = reduce(m, { type: 'start', desktopAvailable: true, signedIn: true }).model;
    m = reduce(m, { type: 'infoOk', gen: m.infoGen, info: makeInfo() }).model;
    const prePauseStatusGen = m.statusGen;

    m = reduce(m, {
      type: 'agentEvent',
      session: m.session,
      message: {
        type: 'event',
        event: {
          event: 'paused',
          pause: { id: 'p-1', code: 'root_empty', restorable: true },
        },
      },
    }).model;
    expect(deriveState(m)).toBe('guard_stop');

    m = reduce(m, {
      type: 'statusOk',
      gen: prePauseStatusGen,
      payload: makeStatus({ paused: false, running_cycle: false }),
    }).model;
    expect(deriveState(m)).toBe('guard_stop');

    m = reduce(m, { type: 'debouncedStatusDue' }).model;
    const preDisconnectGen = m.statusGen;

    m = reduce(m, {
      type: 'agentEvent',
      session: m.session,
      message: { type: 'disconnected' },
    }).model;
    expect(deriveState(m)).toBe('service_stopped');

    m = reduce(m, {
      type: 'statusOk',
      gen: preDisconnectGen,
      payload: makeStatus({ paused: false, running_cycle: false }),
    }).model;
    expect(deriveState(m)).toBe('service_stopped');
  });

  it('matches transfer progress and finished events consistently by hash, path, or direction', () => {
    let m = createInitialLocalNodeModel({ desktopAvailable: true, currentHubUrl: PAGE_HUB, signedIn: true });
    m = reduce(m, { type: 'start', desktopAvailable: true, signedIn: true }).model;
    m = reduce(m, { type: 'infoOk', gen: m.infoGen, info: makeInfo() }).model;
    m = reduce(m, { type: 'statusOk', gen: m.statusGen, payload: makeStatus() }).model;

    m = reduce(m, {
      type: 'agentEvent',
      session: m.session,
      message: {
        type: 'event',
        event: { event: 'download_progress', hash: 'h-1', path: 'docs/a.pdf', done_bytes: 50, total_bytes: 100 },
      },
    }).model;
    expect(deriveProgress(m)).toEqual({
      doneBytes: 50,
      totalBytes: 100,
      materializedBytes: 1024,
      activePaths: ['docs/a.pdf'],
    });
    expect(deriveState(m)).toBe('syncing');

    m = reduce(m, {
      type: 'agentEvent',
      session: m.session,
      message: { type: 'event', event: { event: 'download_finished', hash: 'h-1' } },
    }).model;
    expect(deriveProgress(m).activePaths).toEqual([]);
    expect(deriveState(m)).toBe('synced');

    m = reduce(m, {
      type: 'agentEvent',
      session: m.session,
      message: { type: 'event', event: { event: 'upload_progress', done_bytes: 10, total_bytes: 20 } },
    }).model;
    expect(deriveState(m)).toBe('syncing');

    m = reduce(m, {
      type: 'agentEvent',
      session: m.session,
      message: { type: 'event', event: { event: 'upload_finished' } },
    }).model;
    expect(deriveState(m)).toBe('synced');
  });

  it('handles real Rust error codes from statusErr properly', () => {
    const setupRunning = () => {
      let m = createInitialLocalNodeModel({ desktopAvailable: true, currentHubUrl: PAGE_HUB, signedIn: true });
      m = reduce(m, { type: 'start', desktopAvailable: true, signedIn: true }).model;
      m = reduce(m, { type: 'infoOk', gen: m.infoGen, info: makeInfo() }).model;
      return m;
    };

    let m = setupRunning();
    m = reduce(m, { type: 'statusErr', gen: m.statusGen, code: 'agent_missing' }).model;
    expect(deriveState(m)).toBe('agent_missing');

    m = setupRunning();
    m = reduce(m, { type: 'statusErr', gen: m.statusGen, code: 'agent_too_old' }).model;
    expect(deriveState(m)).toBe('agent_too_old');

    m = setupRunning();
    const resNotRunning = reduce(m, { type: 'statusErr', gen: m.statusGen, code: 'not_running' });
    expect(deriveState(resNotRunning.model)).toBe('service_stopped');
    expect(resNotRunning.effects.some((e) => e.type === 'fetchInfo')).toBe(true);

    for (const code of ['io_error', 'timeout', 'bad_reply', 'service_error']) {
      m = setupRunning();
      m = reduce(m, { type: 'statusErr', gen: m.statusGen, code }).model;
      expect(deriveState(m)).toBe('service_stopped');
    }

    m = setupRunning();
    m = reduce(m, { type: 'statusOk', gen: m.statusGen, payload: makeStatus() }).model;
    expect(deriveFeatures(m)).toEqual(['subscriptions', 'snapshot', 'pause']);
    expect(deriveNodeId(m)).toBe('node-1');
  });

  it('maintains ownership, guard-stop, disconnect, and generation-liveness invariants across 2,000 dynamic random sequences', () => {
    const rng = createRng(0x20261222);
    const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rng() * arr.length)]!;

    type Account = 'acc-a' | 'acc-b' | null;

    interface PendingReply {
      kind: 'info' | 'status' | 'devices';
      gen: number;
      hubUrl?: string;
      nodeId?: string;
      running?: boolean;
      configured?: boolean;
      signedInPc?: boolean;
      statusPayload?: AgentStatusPayload;
      deviceIds?: string[];
      failCode?: string;
    }

    for (let seq = 0; seq < 2000; seq += 1) {
      // Dynamic world that mutates mid-sequence:
      // - same-account device lists (add/revoke devices)
      // - computer hub, node_id, service start/stop, logout
      // - signed-in account on page
      const accountDevices: Record<Exclude<Account, null>, string[]> = {
        'acc-a': rng() < 0.7 ? ['node-1'] : [],
        'acc-b': rng() < 0.7 ? ['node-2'] : [],
      };
      let truePcHub: string = pick([PAGE_HUB, OTHER_HUB] as const);
      let truePcNodeId: string = pick(['node-1', 'node-2', 'node-3'] as const);
      let trueRunning = rng() > 0.2;
      let trueConfigured = rng() > 0.1;
      let trueSignedInPc = rng() > 0.1;
      let currentAccount: Account = pick(['acc-a', 'acc-b', null] as const);

      const patchInfo = (cur: DesktopInfo | null, patch: Partial<DesktopInfo>): DesktopInfo | null =>
        cur ? { ...cur, ...patch } : null;

      // Authoritative accepted-fact trackers for behavioral invariants
      let lastKnownGuardStop = false;
      let lastKnownDisconnected = false;
      let lastAcceptedInfo: DesktopInfo | null = null;
      let lastAcceptedLiveStatus = false; // true after an accepted non-error status/connected
      let lastAcceptedDevicesLoaded = false;
      let lastAcceptedDeviceIds = new Set<string>();
      let oldSession: number | null = null;

      // Generation-liveness trackers (Rule 1: no orphaned generation)
      let inFlightInfoGen: number | null = null;
      let answeredInfoGen = 0;
      let inFlightStatusGen: number | null = null;
      let answeredStatusGen = 0;
      let statusDebouncePending = false;
      let inFlightDevicesGen: number | null = null;
      let answeredDevicesGen = 0;

      let model: LocalNodeModel = createInitialLocalNodeModel({
        desktopAvailable: true,
        currentHubUrl: PAGE_HUB,
        signedIn: currentAccount !== null,
      });

      const pending: PendingReply[] = [];

      const recordEffects = (effects: readonly LocalNodeEffect[]) => {
        for (const eff of effects) {
          if (eff.type === 'fetchInfo') {
            inFlightInfoGen = eff.gen;
            const failRoll = rng();
            pending.push({
              kind: 'info',
              gen: eff.gen,
              hubUrl: truePcHub,
              nodeId: truePcNodeId,
              running: trueRunning,
              configured: trueConfigured,
              signedInPc: trueSignedInPc,
              failCode: failRoll < 0.08 ? 'agent_missing' : failRoll < 0.14 ? 'io_error' : undefined,
            });
          } else if (eff.type === 'fetchStatus') {
            inFlightStatusGen = eff.gen;
            const r = rng();
            const isGuard = r < 0.22;
            const isUserPause = !isGuard && r < 0.36;
            const isOffline = !isGuard && !isUserPause && r < 0.48;
            const isSyncing = !isGuard && !isUserPause && !isOffline && r < 0.62;
            pending.push({
              kind: 'status',
              gen: eff.gen,
              failCode: (!trueRunning || r > 0.86)
                ? pick(['not_running', 'io_error', 'timeout'] as const)
                : undefined,
              statusPayload: makeStatus({
                node_id: truePcNodeId,
                paused: isGuard || isUserPause,
                reason: isGuard ? 'mass deletion guard' : isUserPause ? 'paused by user' : null,
                pause: isGuard
                  ? { id: `g-${seq}`, code: pick(['root_empty', 'hub_deletes_many', 'local_files_missing'] as const), restorable: true }
                  : isUserPause
                    ? { id: `u-${seq}`, code: 'user', restorable: false }
                    : null,
                last_cycle: { failed: false, offline: isOffline },
                running_cycle: isSyncing,
              }),
            });
          } else if (eff.type === 'scheduleStatusRefresh') {
            statusDebouncePending = true;
          } else if (eff.type === 'cancelStatusDebounce') {
            statusDebouncePending = false;
          } else if (eff.type === 'fetchDevices') {
            inFlightDevicesGen = eff.gen;
            const ids = currentAccount ? [...accountDevices[currentAccount]] : [];
            pending.push({
              kind: 'devices',
              gen: eff.gen,
              deviceIds: ids,
              failCode: rng() < 0.18 ? 'network' : undefined,
            });
          }
        }
        if (pending.length > 32) {
          pending.splice(0, pending.length - 32);
        }
      };

      const startRes = reduce(model, { type: 'start', desktopAvailable: true, signedIn: currentAccount !== null });
      model = startRes.model;
      recordEffects(startRes.effects);

      for (let step = 0; step < 30; step += 1) {
        const roll = rng();

        if (roll < 0.12) {
          // Account change on page
          currentAccount = pick(['acc-a', 'acc-b', null] as const);
          const res = reduce(model, { type: 'authChanged', signedIn: currentAccount !== null });
          model = res.model;
          lastAcceptedDevicesLoaded = false;
          lastAcceptedDeviceIds = new Set();
          recordEffects(res.effects);
        } else if (roll < 0.22) {
          // Mid-sequence world change: mutate same-account devices, or PC hub/node/running/logout!
          const worldKind = pick(['mutateDevices', 'rebindPc', 'toggleService', 'logoutPc'] as const);
          if (worldKind === 'mutateDevices' && currentAccount !== null) {
            // Add or revoke node-1/node-2 on the SAME account, then refresh
            accountDevices[currentAccount] = pick([[], ['node-1'], ['node-2'], ['node-1', 'node-2']] as const).slice();
            const res = reduce(model, { type: 'refresh', desktopAvailable: true, signedIn: true });
            model = res.model;
            recordEffects(res.effects);
          } else if (worldKind === 'rebindPc') {
            truePcHub = pick([PAGE_HUB, OTHER_HUB] as const);
            truePcNodeId = pick(['node-1', 'node-2', 'node-3'] as const);
            trueConfigured = true;
            trueSignedInPc = true;
            trueRunning = true;
            const res = reduce(model, { type: 'refresh', desktopAvailable: true, signedIn: currentAccount !== null });
            model = res.model;
            recordEffects(res.effects);
          } else if (worldKind === 'toggleService') {
            trueRunning = !trueRunning;
            const res = reduce(model, { type: 'refresh', desktopAvailable: true, signedIn: currentAccount !== null });
            model = res.model;
            recordEffects(res.effects);
          } else {
            // Logout on PC
            trueSignedInPc = false;
            trueRunning = false;
            const res = reduce(model, { type: 'refresh', desktopAvailable: true, signedIn: currentAccount !== null });
            model = res.model;
            recordEffects(res.effects);
          }
        } else if (roll < 0.56 && pending.length > 0) {
          // Deliver a random pending reply (may be current or stale!)
          const idx = Math.floor(rng() * pending.length);
          const reply = pending[idx]!;
          if (rng() > 0.25) pending.splice(idx, 1);

          if (reply.kind === 'info') {
            const accepted = reply.gen === model.infoGen;
            const infoObj = makeInfo({
              hub_url: reply.hubUrl!,
              node_id: reply.nodeId!,
              running: reply.running!,
              configured: reply.configured!,
              signed_in: reply.signedInPc!,
            });
            const prevNode = lastAcceptedInfo?.node_id ?? model.status?.node_id ?? null;
            const res = reply.failCode
              ? reduce(model, { type: 'infoErr', gen: reply.gen, code: reply.failCode })
              : reduce(model, { type: 'infoOk', gen: reply.gen, info: infoObj });
            model = res.model;
            recordEffects(res.effects);
            if (accepted) {
              inFlightInfoGen = null;
              answeredInfoGen = reply.gen;
              if (reply.failCode === 'agent_missing' || reply.failCode === 'agent_too_old') {
                lastAcceptedInfo = null;
                lastKnownGuardStop = false;
                lastKnownDisconnected = false;
                lastAcceptedLiveStatus = false;
              } else if (!reply.failCode) {
                lastAcceptedInfo = infoObj;
                if (!infoObj.configured || !infoObj.signed_in || !infoObj.running) {
                  lastKnownGuardStop = false;
                  lastKnownDisconnected = false;
                  lastAcceptedLiveStatus = false;
                } else if (prevNode && infoObj.node_id && prevNode !== infoObj.node_id) {
                  lastKnownGuardStop = false;
                  lastKnownDisconnected = false;
                  lastAcceptedLiveStatus = false;
                } else {
                  lastKnownDisconnected = false;
                }
              }
            }
          } else if (reply.kind === 'status') {
            const accepted = reply.gen === model.statusGen;
            const res = reply.failCode
              ? reduce(model, { type: 'statusErr', gen: reply.gen, code: reply.failCode })
              : reduce(model, { type: 'statusOk', gen: reply.gen, payload: reply.statusPayload! });
            model = res.model;
            recordEffects(res.effects);
            if (accepted) {
              inFlightStatusGen = null;
              answeredStatusGen = reply.gen;
              if (reply.failCode) {
                lastKnownGuardStop = false;
                lastAcceptedLiveStatus = false;
                if (reply.failCode === 'agent_missing' || reply.failCode === 'agent_too_old') {
                  lastAcceptedInfo = null;
                  lastKnownDisconnected = false;
                } else if (reply.failCode === 'not_configured') {
                  lastAcceptedInfo = patchInfo(lastAcceptedInfo, { signed_in: false, running: false });
                } else if (reply.failCode === 'not_running') {
                  lastAcceptedInfo = patchInfo(lastAcceptedInfo, { running: false });
                }
              } else {
                const snap = reply.statusPayload!;
                if (snap.node_id && lastAcceptedInfo && snap.node_id !== lastAcceptedInfo.node_id) {
                  lastAcceptedInfo = patchInfo(lastAcceptedInfo, { running: true, node_id: snap.node_id, hub_url: null });
                }
                lastKnownDisconnected = false;
                lastAcceptedLiveStatus = true;
                const p = derivePause(model);
                lastKnownGuardStop = Boolean(p && p.code !== 'user');
              }
            }
          } else {
            const accepted = reply.gen === model.devicesGen;
            const res = reply.failCode
              ? reduce(model, { type: 'devicesErr', gen: reply.gen })
              : reduce(model, { type: 'devicesOk', gen: reply.gen, deviceIds: reply.deviceIds! });
            model = res.model;
            recordEffects(res.effects);
            if (accepted) {
              inFlightDevicesGen = null;
              answeredDevicesGen = reply.gen;
              if (reply.failCode) {
                lastAcceptedDevicesLoaded = false;
                lastAcceptedDeviceIds = new Set();
              } else {
                lastAcceptedDevicesLoaded = true;
                lastAcceptedDeviceIds = new Set(reply.deviceIds!);
              }
            }
          }
        } else if (roll < 0.72) {
          // Deliberately inject late replies of EVERY kind AND stale-session agentEvent
          const staleKind = pick([
            'staleStatusOk',
            'staleStatusErr',
            'staleInfoOkOwn',
            'staleInfoErr',
            'staleDevicesOkOwn',
            'staleDevicesErr',
            'staleSessionEvent',
          ] as const);

          if (staleKind === 'staleStatusOk' && model.statusGen > 0) {
            model = reduce(model, {
              type: 'statusOk',
              gen: model.statusGen - 1,
              payload: makeStatus({ node_id: truePcNodeId, paused: false, pause: null, running_cycle: false }),
            }).model;
          } else if (staleKind === 'staleStatusErr' && model.statusGen > 0) {
            model = reduce(model, {
              type: 'statusErr',
              gen: model.statusGen - 1,
              code: 'not_running',
            }).model;
          } else if (staleKind === 'staleInfoOkOwn' && model.infoGen > 0) {
            model = reduce(model, {
              type: 'infoOk',
              gen: model.infoGen - 1,
              info: makeInfo({ hub_url: PAGE_HUB, node_id: 'node-1', running: true, configured: true, signed_in: true }),
            }).model;
          } else if (staleKind === 'staleInfoErr' && model.infoGen > 0) {
            model = reduce(model, {
              type: 'infoErr',
              gen: model.infoGen - 1,
              code: 'agent_missing',
            }).model;
          } else if (staleKind === 'staleDevicesOkOwn' && model.devicesGen > 0) {
            model = reduce(model, {
              type: 'devicesOk',
              gen: model.devicesGen - 1,
              deviceIds: [lastAcceptedInfo?.node_id ?? truePcNodeId],
            }).model;
          } else if (staleKind === 'staleDevicesErr' && model.devicesGen > 0) {
            model = reduce(model, {
              type: 'devicesErr',
              gen: model.devicesGen - 1,
            }).model;
          } else if (staleKind === 'staleSessionEvent' && oldSession !== null && oldSession !== model.session) {
            model = reduce(model, {
              type: 'agentEvent',
              session: oldSession,
              message: pick([
                { type: 'connected', status: makeStatus({ node_id: truePcNodeId, paused: false, running_cycle: false }) },
                { type: 'event', event: { event: 'resumed' } },
              ] as const),
            }).model;
          }
        } else if (roll < 0.90) {
          // Live stream events on the current session
          const evKind = pick([
            'connected',
            'disconnected',
            'paused_guard',
            'paused_user',
            'resumed',
            'cycle_started',
            'cycle_finished',
            'download_progress',
            'download_finished',
            'error',
          ] as const);

          let res;
          switch (evKind) {
            case 'connected': {
              const isGuard = rng() < 0.25;
              const snap = makeStatus({
                node_id: truePcNodeId,
                paused: isGuard,
                pause: isGuard ? { id: 'g-conn', code: 'root_changed', restorable: false } : null,
                running_cycle: false,
              });
              res = reduce(model, { type: 'agentEvent', session: model.session, message: { type: 'connected', status: snap } });
              if (model.active) {
                inFlightStatusGen = null;
                answeredStatusGen = res.model.statusGen;
                lastKnownGuardStop = isGuard;
                lastKnownDisconnected = false;
                lastAcceptedLiveStatus = true;
                if (lastAcceptedInfo) {
                  if (lastAcceptedInfo.node_id && lastAcceptedInfo.node_id !== truePcNodeId) {
                    lastAcceptedInfo = patchInfo(lastAcceptedInfo, { running: true, node_id: truePcNodeId, hub_url: null });
                  } else {
                    lastAcceptedInfo = patchInfo(lastAcceptedInfo, { running: true });
                  }
                }
              }
              break;
            }
            case 'disconnected':
              res = reduce(model, { type: 'agentEvent', session: model.session, message: { type: 'disconnected' } });
              if (model.active) {
                lastKnownGuardStop = false;
                lastKnownDisconnected = true;
                lastAcceptedLiveStatus = false;
              }
              break;
            case 'paused_guard':
              res = reduce(model, {
                type: 'agentEvent',
                session: model.session,
                message: {
                  type: 'event',
                  event: { event: 'paused', pause: { id: 'g-ev', code: 'hub_deletes_many', restorable: true } },
                },
              });
              if (model.active) lastKnownGuardStop = true;
              break;
            case 'paused_user':
              res = reduce(model, {
                type: 'agentEvent',
                session: model.session,
                message: {
                  type: 'event',
                  event: { event: 'paused', reason: 'paused by user', pause: { id: 'u-ev', code: 'user', restorable: false } },
                },
              });
              if (model.active) lastKnownGuardStop = false;
              break;
            case 'resumed':
              res = reduce(model, {
                type: 'agentEvent',
                session: model.session,
                message: { type: 'event', event: { event: 'resumed' } },
              });
              if (model.active) lastKnownGuardStop = false;
              break;
            case 'cycle_started':
              res = reduce(model, {
                type: 'agentEvent',
                session: model.session,
                message: { type: 'event', event: { event: 'cycle_started' } },
              });
              break;
            case 'cycle_finished':
              res = reduce(model, {
                type: 'agentEvent',
                session: model.session,
                message: { type: 'event', event: { event: 'cycle_finished', offline: false } },
              });
              break;
            case 'download_progress':
              res = reduce(model, {
                type: 'agentEvent',
                session: model.session,
                message: {
                  type: 'event',
                  event: { event: 'download_progress', hash: 'h1', path: 'a.bin', done_bytes: 10, total_bytes: 100 },
                },
              });
              break;
            case 'download_finished':
              res = reduce(model, {
                type: 'agentEvent',
                session: model.session,
                message: { type: 'event', event: { event: 'download_finished', hash: 'h1' } },
              });
              break;
            case 'error':
              res = reduce(model, {
                type: 'agentEvent',
                session: model.session,
                message: { type: 'event', event: { event: 'error', message: 'boom' } },
              });
              break;
          }
          model = res.model;
          recordEffects(res.effects);
        } else if (roll < 0.95) {
          statusDebouncePending = false;
          const res = reduce(model, { type: 'debouncedStatusDue' });
          model = res.model;
          recordEffects(res.effects);
        } else {
          // Stop & restart mid-sequence (preserving oldSession for stale-session event tests)
          oldSession = model.session;
          const stopRes = reduce(model, { type: 'stop' });
          model = stopRes.model;
          recordEffects(stopRes.effects);
          inFlightInfoGen = null;
          inFlightStatusGen = null;
          inFlightDevicesGen = null;
          lastAcceptedInfo = null;
          lastAcceptedDevicesLoaded = false;
          lastAcceptedDeviceIds = new Set();
          lastKnownGuardStop = false;
          lastKnownDisconnected = false;
          lastAcceptedLiveStatus = false;

          const restartRes = reduce(model, {
            type: 'start',
            desktopAvailable: true,
            signedIn: currentAccount !== null,
          });
          model = restartRes.model;
          recordEffects(restartRes.effects);
        }

        // --- INVARIANTS CHECKED AFTER EVERY SINGLE INPUT ---
        const state = deriveState(model);
        const ownership = deriveOwnership(model);
        const ctx = `seq=${seq} step=${step} state=${state} ownership=${ownership}`;

        // 1. Foreign hub / foreign account / revoked device never gets `own` with `synced` or `paused`
        const acceptedHubOwn = Boolean(
          lastAcceptedInfo?.configured
          && lastAcceptedInfo?.signed_in
          && lastAcceptedInfo.hub_url
          && normalizeHubUrl(lastAcceptedInfo.hub_url) === PAGE_HUB,
        );
        const acceptedNodeOwn = Boolean(
          currentAccount !== null
          && lastAcceptedDevicesLoaded
          && lastAcceptedInfo?.node_id
          && lastAcceptedDeviceIds.has(lastAcceptedInfo.node_id),
        );
        if (!acceptedHubOwn || !acceptedNodeOwn) {
          expect(
            (state === 'synced' || state === 'paused') && ownership === 'own',
            `foreign own violation: ${ctx}`,
          ).toBe(false);
        }

        // 2. Never `synced` while last known fact is a guard stop
        if (lastKnownGuardStop) {
          expect(state, `guard stop violation: ${ctx}`).not.toBe('synced');
        }

        // 3. A late status never turns `disconnected` into `synced`
        if (lastKnownDisconnected) {
          expect(state, `disconnected violation: ${ctx}`).not.toBe('synced');
        }

        // 4. Never `synced` without a real status snapshot
        if (model.status === null) {
          expect(state, `no-status synced violation: ${ctx}`).not.toBe('synced');
        }

        // 5. Stale errors never regress an accepted live info/status/devices state
        if (lastAcceptedInfo !== null) {
          expect(model.infoErrorCode, `stale infoErr violation: ${ctx}`).not.toBe('agent_missing');
          expect(model.infoErrorCode, `stale infoErr violation: ${ctx}`).not.toBe('agent_too_old');
        }
        if (lastAcceptedLiveStatus) {
          expect(model.statusFailed, `stale statusErr violation: ${ctx}`).toBe(false);
          expect(model.status, `stale statusErr wiped live status: ${ctx}`).not.toBeNull();
        }
        if (lastAcceptedDevicesLoaded) {
          expect(model.devicesLoaded, `stale devicesErr violation: ${ctx}`).toBe(true);
        }

        // 6. Generation-liveness rule: no orphaned generation while active
        if (model.active && model.desktopAvailable) {
          expect(
            inFlightInfoGen === model.infoGen || answeredInfoGen === model.infoGen,
            `orphaned infoGen=${model.infoGen} (inFlight=${inFlightInfoGen}, answered=${answeredInfoGen}) ${ctx}`,
          ).toBe(true);

          if (model.info?.configured && model.info?.signed_in && model.info?.running) {
            expect(
              inFlightStatusGen === model.statusGen
              || answeredStatusGen === model.statusGen
              || statusDebouncePending
              || inFlightInfoGen === model.infoGen,
              `orphaned statusGen=${model.statusGen} (inFlight=${inFlightStatusGen}, answered=${answeredStatusGen}, debounce=${statusDebouncePending}) ${ctx}`,
            ).toBe(true);
          }

          if (model.signedIn && model.info?.configured && model.info?.signed_in) {
            expect(
              inFlightDevicesGen === model.devicesGen
              || answeredDevicesGen === model.devicesGen
              || inFlightInfoGen === model.infoGen,
              `orphaned devicesGen=${model.devicesGen} (inFlight=${inFlightDevicesGen}, answered=${answeredDevicesGen}) ${ctx}`,
            ).toBe(true);
          }
        }
      }
    }
  });
});
