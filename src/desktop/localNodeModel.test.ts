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
    let r = reduce(m, { type: 'start', signedIn: true });
    m = r.model;

    r = reduce(m, { type: 'infoOk', session: m.session, gen: m.infoGen, info: makeInfo({ running: true }) });
    m = r.model;
    expect(deriveState(m)).toBe('syncing');
    expect(deriveProgress(m)).toEqual({
      doneBytes: 0,
      totalBytes: 0,
      materializedBytes: 0,
      activePaths: [],
    });

    // Incremental non-snapshot events while status === null must not fabricate {} -> synced
    for (const ev of [
      { event: 'resumed' },
      { event: 'cycle_finished', offline: false, failed: false },
      { event: 'error', message: 'transient' },
      { event: 'policy_changed' },
    ]) {
      r = reduce(m, { type: 'agentEvent', session: m.session, message: { type: 'event', event: ev } });
      m = r.model;
      expect(m.status).toBeNull();
      expect(deriveState(m)).toBe('syncing');
    }

    // A guard stop paused event while status === null must immediately take effect
    r = reduce(m, {
      type: 'agentEvent',
      session: m.session,
      message: {
        type: 'event',
        event: {
          event: 'paused',
          pause: { id: 'p-guard', code: 'hub_deletes_many', restorable: true, files: 10 },
        },
      },
    });
    m = r.model;
    expect(m.status).toBeNull();
    expect(deriveState(m)).toBe('guard_stop');
    expect(derivePause(m)?.code).toBe('hub_deletes_many');
  });

  it('proves wrong_account immediately on hub mismatch even when devices failed or signed out', () => {
    let m = createInitialLocalNodeModel({ desktopAvailable: true, currentHubUrl: PAGE_HUB, signedIn: false });
    m = reduce(m, { type: 'start', signedIn: false }).model;
    m = reduce(m, {
      type: 'infoOk',
      session: m.session,
      gen: m.infoGen,
      info: makeInfo({ hub_url: OTHER_HUB, node_id: 'node-1', running: true }),
    }).model;

    expect(deriveOwnership(m)).toBe('other');
    expect(deriveState(m)).toBe('wrong_account');

    // Missing hub_url or missing node_id is unknown, never other/own
    let m2 = createInitialLocalNodeModel({ desktopAvailable: true, currentHubUrl: PAGE_HUB, signedIn: true });
    m2 = reduce(m2, { type: 'start', signedIn: true }).model;
    m2 = reduce(m2, {
      type: 'infoOk',
      session: m2.session,
      gen: m2.infoGen,
      info: makeInfo({ hub_url: null, node_id: 'node-1', running: true }),
    }).model;
    m2 = reduce(m2, {
      type: 'devicesOk',
      session: m2.session,
      gen: m2.devicesGen,
      accountSeq: m2.accountSeq,
      deviceIds: ['node-1'],
    }).model;
    expect(deriveOwnership(m2)).toBe('unknown');
    expect(deriveState(m2)).not.toBe('wrong_account');
  });

  it('drops stale status replies requested before paused or disconnected events', () => {
    let m = createInitialLocalNodeModel({ desktopAvailable: true, currentHubUrl: PAGE_HUB, signedIn: true });
    m = reduce(m, { type: 'start', signedIn: true }).model;
    m = reduce(m, { type: 'infoOk', session: m.session, gen: m.infoGen, info: makeInfo() }).model;
    const prePauseStatusGen = m.statusGen;

    // Guard stop event arrives while status request is still in flight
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

    // Late statusOk from before the pause arrives saying paused: false -> must be dropped
    m = reduce(m, {
      type: 'statusOk',
      session: m.session,
      gen: prePauseStatusGen,
      payload: makeStatus({ paused: false, running_cycle: false }),
    }).model;
    expect(deriveState(m)).toBe('guard_stop');

    // Now test disconnected dropping an in-flight statusOk
    const nextGen = reduce(m, { type: 'debouncedStatusDue' });
    m = nextGen.model;
    const preDisconnectGen = m.statusGen;

    m = reduce(m, {
      type: 'agentEvent',
      session: m.session,
      message: { type: 'disconnected' },
    }).model;
    expect(deriveState(m)).toBe('service_stopped');

    m = reduce(m, {
      type: 'statusOk',
      session: m.session,
      gen: preDisconnectGen,
      payload: makeStatus({ paused: false, running_cycle: false }),
    }).model;
    expect(deriveState(m)).toBe('service_stopped');
  });

  it('matches transfer progress and finished events consistently by hash, path, or direction', () => {
    let m = createInitialLocalNodeModel({ desktopAvailable: true, currentHubUrl: PAGE_HUB, signedIn: true });
    m = reduce(m, { type: 'start', signedIn: true }).model;
    m = reduce(m, { type: 'infoOk', session: m.session, gen: m.infoGen, info: makeInfo() }).model;
    m = reduce(m, { type: 'statusOk', session: m.session, gen: m.statusGen, payload: makeStatus() }).model;

    // Progress carries both hash + path, finished carries only hash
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

    // Progress with neither hash nor path, finished with neither hash nor path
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
      m = reduce(m, { type: 'start', signedIn: true }).model;
      m = reduce(m, { type: 'infoOk', session: m.session, gen: m.infoGen, info: makeInfo() }).model;
      return m;
    };

    // agent_missing from statusErr
    let m = setupRunning();
    m = reduce(m, { type: 'statusErr', session: m.session, gen: m.statusGen, code: 'agent_missing' }).model;
    expect(deriveState(m)).toBe('agent_missing');

    // agent_too_old from statusErr
    m = setupRunning();
    m = reduce(m, { type: 'statusErr', session: m.session, gen: m.statusGen, code: 'agent_too_old' }).model;
    expect(deriveState(m)).toBe('agent_too_old');

    // not_running from statusErr sets service_stopped AND requests fresh info (for logout detection)
    m = setupRunning();
    const resNotRunning = reduce(m, { type: 'statusErr', session: m.session, gen: m.statusGen, code: 'not_running' });
    expect(deriveState(resNotRunning.model)).toBe('service_stopped');
    expect(resNotRunning.effects.some((e) => e.type === 'fetchInfo')).toBe(true);

    // io_error / timeout -> service_stopped
    for (const code of ['io_error', 'timeout', 'bad_reply', 'service_error']) {
      m = setupRunning();
      m = reduce(m, { type: 'statusErr', session: m.session, gen: m.statusGen, code }).model;
      expect(deriveState(m)).toBe('service_stopped');
    }

    // deriveFeatures / deriveNodeId
    m = setupRunning();
    m = reduce(m, { type: 'statusOk', session: m.session, gen: m.statusGen, payload: makeStatus() }).model;
    expect(deriveFeatures(m)).toEqual(['subscriptions', 'snapshot', 'pause']);
    expect(deriveNodeId(m)).toBe('node-1');
  });

  it('maintains safety invariants across 2,000 random sequences of events, late replies, and account changes', () => {
    const rng = createRng(0x5eed2026);
    const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rng() * arr.length)]!;

    type Account = 'acc-a' | 'acc-b' | null;
    const accountDevices: Record<Exclude<Account, null>, string[]> = {
      'acc-a': ['node-1'],
      'acc-b': ['node-2'],
    };

    interface PendingReply {
      kind: 'info' | 'status' | 'devices' | 'disk';
      session: number;
      gen: number;
      accountSeq?: number;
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
      // Ground truth for this sequence's computer
      const truePcHub = pick([PAGE_HUB, OTHER_HUB] as const);
      const truePcNodeId = pick(['node-1', 'node-2', 'node-3'] as const);
      let currentAccount: Account = pick(['acc-a', 'acc-b', null] as const);
      let lastKnownGuardStop = false;

      let model: LocalNodeModel = createInitialLocalNodeModel({
        desktopAvailable: true,
        currentHubUrl: PAGE_HUB,
        signedIn: currentAccount !== null,
      });

      const pending: PendingReply[] = [];

      const enqueueFromEffects = (effects: readonly LocalNodeEffect[]) => {
        for (const eff of effects) {
          if (eff.type === 'fetchInfo') {
            const failRoll = rng();
            pending.push({
              kind: 'info',
              session: eff.session,
              gen: eff.gen,
              hubUrl: truePcHub,
              nodeId: truePcNodeId,
              running: rng() > 0.15,
              configured: rng() > 0.1,
              signedInPc: rng() > 0.1,
              failCode: failRoll < 0.05 ? 'agent_missing' : failRoll < 0.1 ? 'io_error' : undefined,
            });
          } else if (eff.type === 'fetchStatus') {
            const r = rng();
            const isGuard = r < 0.25;
            const isUserPause = !isGuard && r < 0.4;
            const isOffline = !isGuard && !isUserPause && r < 0.55;
            const isSyncing = !isGuard && !isUserPause && !isOffline && r < 0.7;
            pending.push({
              kind: 'status',
              session: eff.session,
              gen: eff.gen,
              failCode: r > 0.92 ? pick(['not_running', 'io_error', 'timeout'] as const) : undefined,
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
          } else if (eff.type === 'fetchDevices') {
            const ids = currentAccount ? accountDevices[currentAccount] : [];
            pending.push({
              kind: 'devices',
              session: eff.session,
              gen: eff.gen,
              accountSeq: eff.accountSeq,
              deviceIds: ids,
              failCode: rng() < 0.15 ? 'network' : undefined,
            });
          } else if (eff.type === 'fetchDisk') {
            pending.push({ kind: 'disk', session: eff.session, gen: eff.gen });
          }
        }
        // Keep queue bounded while retaining older entries to act as late replies
        if (pending.length > 24) {
          pending.splice(0, pending.length - 24);
        }
      };

      const startRes = reduce(model, { type: 'start', signedIn: currentAccount !== null });
      model = startRes.model;
      enqueueFromEffects(startRes.effects);

      const steps = 25;
      for (let step = 0; step < steps; step += 1) {
        const roll = rng();

        if (roll < 0.14) {
          // Account change (sign out, sign in, or switch account)
          currentAccount = pick(['acc-a', 'acc-b', null] as const);
          const res = reduce(model, { type: 'authChanged', signedIn: currentAccount !== null });
          model = res.model;
          enqueueFromEffects(res.effects);
        } else if (roll < 0.42 && pending.length > 0) {
          // Deliver a random pending reply (possibly out-of-order / stale!)
          const idx = Math.floor(rng() * pending.length);
          const reply = pending[idx]!;
          // Sometimes keep the reply to simulate duplicate/late delivery, otherwise remove
          if (rng() > 0.2) pending.splice(idx, 1);

          if (reply.kind === 'info') {
            const accepted = reply.session === model.session && reply.gen === model.infoGen;
            const res = reply.failCode
              ? reduce(model, { type: 'infoErr', session: reply.session, gen: reply.gen, code: reply.failCode })
              : reduce(model, {
                  type: 'infoOk',
                  session: reply.session,
                  gen: reply.gen,
                  info: makeInfo({
                    hub_url: reply.hubUrl!,
                    node_id: reply.nodeId!,
                    running: reply.running!,
                    configured: reply.configured!,
                    signed_in: reply.signedInPc!,
                  }),
                });
            model = res.model;
            enqueueFromEffects(res.effects);
            if (accepted && (reply.failCode === 'agent_missing' || !reply.running || !reply.configured || !reply.signedInPc)) {
              lastKnownGuardStop = false;
            }
          } else if (reply.kind === 'status') {
            const accepted = reply.session === model.session && reply.gen === model.statusGen;
            const res = reply.failCode
              ? reduce(model, { type: 'statusErr', session: reply.session, gen: reply.gen, code: reply.failCode })
              : reduce(model, { type: 'statusOk', session: reply.session, gen: reply.gen, payload: reply.statusPayload! });
            model = res.model;
            enqueueFromEffects(res.effects);
            if (accepted) {
              if (reply.failCode) {
                lastKnownGuardStop = false;
              } else {
                const p = derivePause(model);
                lastKnownGuardStop = Boolean(p && p.code !== 'user');
              }
            }
          } else if (reply.kind === 'devices') {
            const res = reply.failCode
              ? reduce(model, {
                  type: 'devicesErr',
                  session: reply.session,
                  gen: reply.gen,
                  accountSeq: reply.accountSeq!,
                })
              : reduce(model, {
                  type: 'devicesOk',
                  session: reply.session,
                  gen: reply.gen,
                  accountSeq: reply.accountSeq!,
                  deviceIds: reply.deviceIds!,
                });
            model = res.model;
            enqueueFromEffects(res.effects);
          } else {
            const res = reduce(model, {
              type: 'diskOk',
              session: reply.session,
              gen: reply.gen,
              disk: { total: 1000, free: 500 },
            });
            model = res.model;
          }
        } else if (roll < 0.56) {
          // Deliberately inject a stale/poisoned reply from an older gen or older account
          const staleKind = pick(['staleStatus', 'staleDevices', 'staleInfo'] as const);
          if (staleKind === 'staleStatus') {
            const staleGen = Math.max(0, model.statusGen - 1 - Math.floor(rng() * 3));
            if (staleGen < model.statusGen) {
              model = reduce(model, {
                type: 'statusOk',
                session: model.session,
                gen: staleGen,
                payload: makeStatus({ node_id: truePcNodeId, paused: false, pause: null, running_cycle: false }),
              }).model;
            }
          } else if (staleKind === 'staleDevices') {
            const staleAccountSeq = Math.max(0, model.accountSeq - 1);
            if (staleAccountSeq < model.accountSeq) {
              model = reduce(model, {
                type: 'devicesOk',
                session: model.session,
                gen: model.devicesGen,
                accountSeq: staleAccountSeq,
                deviceIds: [truePcNodeId],
              }).model;
            }
          } else {
            const staleInfoGen = Math.max(0, model.infoGen - 1);
            if (staleInfoGen < model.infoGen) {
              model = reduce(model, {
                type: 'infoOk',
                session: model.session,
                gen: staleInfoGen,
                info: makeInfo({ hub_url: PAGE_HUB, node_id: truePcNodeId, running: false }),
              }).model;
            }
          }
        } else if (roll < 0.88) {
          // Stream events
          const evKind = pick([
            'connected',
            'disconnected',
            'paused_guard',
            'paused_guard_old',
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
              if (model.active) lastKnownGuardStop = isGuard;
              break;
            }
            case 'disconnected':
              res = reduce(model, { type: 'agentEvent', session: model.session, message: { type: 'disconnected' } });
              if (model.active) lastKnownGuardStop = false;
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
            case 'paused_guard_old':
              res = reduce(model, {
                type: 'agentEvent',
                session: model.session,
                message: {
                  type: 'event',
                  event: { event: 'paused', reason: 'mass deletion guard' },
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
                message: { type: 'event', event: { event: 'cycle_finished', offline: false, failed: false } },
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
          enqueueFromEffects(res.effects);
        } else if (roll < 0.92) {
          const res = reduce(model, { type: 'debouncedStatusDue' });
          model = res.model;
          enqueueFromEffects(res.effects);
        } else if (roll < 0.96) {
          // Stop & restart mid-sequence so pending replies from the previous session can arrive late
          const stopRes = reduce(model, { type: 'stop' });
          model = stopRes.model;
          const restartRes = reduce(model, { type: 'start', signedIn: currentAccount !== null });
          model = restartRes.model;
          enqueueFromEffects(restartRes.effects);
        } else {
          const res = reduce(model, { type: 'refresh', signedIn: currentAccount !== null });
          model = res.model;
          enqueueFromEffects(res.effects);
        }

        // --- CHECK INVARIANTS AFTER EVERY SINGLE TRANSITION ---
        const state = deriveState(model);
        const ownership = deriveOwnership(model);
        const isTrulyOwnComputer =
          truePcHub === PAGE_HUB
          && currentAccount !== null
          && accountDevices[currentAccount].includes(truePcNodeId);

        // Invariant 1: Never `synced` or `paused` with ownership `own` for another hub or another account.
        if (!isTrulyOwnComputer) {
          expect(
            (state === 'synced' || state === 'paused') && ownership === 'own',
            `seq=${seq} step=${step} hub=${truePcHub} node=${truePcNodeId} acc=${String(currentAccount)} state=${state} ownership=${ownership}`,
          ).toBe(false);
        }

        // Invariant 2: Never `synced` while the last known fact is a guard stop.
        if (lastKnownGuardStop) {
          expect(
            state,
            `seq=${seq} step=${step} guard stop violated: state=${state}`,
          ).not.toBe('synced');
        }

        // Invariant 3: Never `synced` before a real status snapshot exists.
        if (model.status === null) {
          expect(state, `seq=${seq} step=${step} synced without status`).not.toBe('synced');
        }
      }
    }
  });
});
