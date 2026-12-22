// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const tauriMocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  listen: vi.fn(),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: tauriMocks.invoke,
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: tauriMocks.listen,
}));

import { bridge, isDesktop, isStorageControlEnabled, toDesktopError } from './bridge';
import { DesktopError } from './types';

function setTauriDesktop(enabled: boolean) {
  const win = window as unknown as Record<string, unknown>;
  if (enabled) {
    win.__TAURI_INTERNALS__ = {};
  } else {
    delete win.__TAURI_INTERNALS__;
  }
}

describe('desktop bridge', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setTauriDesktop(false);
  });

  afterEach(() => {
    setTauriDesktop(false);
    delete (window as unknown as Record<string, unknown>).Capacitor;
    vi.unstubAllEnvs();
  });

  it('detects desktop only when __TAURI_INTERNALS__ is present on window and stays false on Capacitor', () => {
    expect(isDesktop()).toBe(false);
    (window as unknown as Record<string, unknown>).Capacitor = { isNativePlatform: () => true };
    expect(isDesktop()).toBe(false);
    setTauriDesktop(true);
    expect(isDesktop()).toBe(true);
    setTauriDesktop(false);
    expect(isDesktop()).toBe(false);
  });

  it('reads VITE_QSPACE_STORAGE_CONTROL_ENABLED flag strictly as "1"', () => {
    vi.stubEnv('VITE_QSPACE_STORAGE_CONTROL_ENABLED', '');
    expect(isStorageControlEnabled()).toBe(false);
    vi.stubEnv('VITE_QSPACE_STORAGE_CONTROL_ENABLED', '0');
    expect(isStorageControlEnabled()).toBe(false);
    vi.stubEnv('VITE_QSPACE_STORAGE_CONTROL_ENABLED', '1');
    expect(isStorageControlEnabled()).toBe(true);
  });

  it('never invokes Tauri commands or event listeners outside desktop', async () => {
    await expect(bridge.info()).rejects.toMatchObject({
      code: 'unavailable',
    });
    expect(tauriMocks.invoke).not.toHaveBeenCalled();

    const unlisten = await bridge.onAgentEvent(() => {});
    expect(typeof unlisten).toBe('function');
    unlisten();
    expect(tauriMocks.listen).not.toHaveBeenCalled();
  });

  it('forwards every bridge method to the matching Tauri command', async () => {
    setTauriDesktop(true);
    tauriMocks.invoke.mockResolvedValue({ ok: true });

    await bridge.info();
    expect(tauriMocks.invoke).toHaveBeenLastCalledWith('desktop_info');

    const setupReq = {
      hubUrl: 'https://hub.example',
      userToken: 'secret-jwt-token',
      root: '/home/u/QSpace',
      name: 'Workstation',
      mode: 'full' as const,
      allowExisting: false,
      autostart: true,
    };
    await bridge.setup(setupReq);
    expect(tauriMocks.invoke).toHaveBeenLastCalledWith('desktop_setup', { request: setupReq });

    await bridge.service('start');
    expect(tauriMocks.invoke).toHaveBeenLastCalledWith('desktop_service', { action: 'start' });

    await bridge.request('status');
    expect(tauriMocks.invoke).toHaveBeenLastCalledWith('desktop_request', { cmd: 'status' });

    await bridge.request('set_mode', { path: 'docs', mode: 'on_demand' });
    expect(tauriMocks.invoke).toHaveBeenLastCalledWith('desktop_request', {
      cmd: 'set_mode',
      args: { path: 'docs', mode: 'on_demand' },
    });

    await bridge.setCleanup(60);
    expect(tauriMocks.invoke).toHaveBeenLastCalledWith('desktop_request', {
      cmd: 'set_cleanup',
      args: { minutes: 60 },
    });
    await bridge.setCleanup(0);
    expect(tauriMocks.invoke).toHaveBeenLastCalledWith('desktop_request', {
      cmd: 'set_cleanup',
      args: { minutes: 0 },
    });

    await bridge.pickFolder('/home/u');
    expect(tauriMocks.invoke).toHaveBeenLastCalledWith('desktop_pick_folder', { default: '/home/u' });

    await bridge.pickFolder();
    expect(tauriMocks.invoke).toHaveBeenLastCalledWith('desktop_pick_folder', {});

    await bridge.openFolder('docs');
    expect(tauriMocks.invoke).toHaveBeenLastCalledWith('desktop_open_folder', { path: 'docs' });

    await bridge.openFolder();
    expect(tauriMocks.invoke).toHaveBeenLastCalledWith('desktop_open_folder', {});

    await bridge.autostartGet();
    expect(tauriMocks.invoke).toHaveBeenLastCalledWith('desktop_autostart_get');

    await bridge.autostartSet(true);
    expect(tauriMocks.invoke).toHaveBeenLastCalledWith('desktop_autostart_set', { enabled: true });

    await bridge.disk('/home/u/QSpace');
    expect(tauriMocks.invoke).toHaveBeenLastCalledWith('desktop_disk', { path: '/home/u/QSpace' });

    await bridge.disk();
    expect(tauriMocks.invoke).toHaveBeenLastCalledWith('desktop_disk', {});

    await bridge.resumeConfirmed('pause-42');
    expect(tauriMocks.invoke).toHaveBeenLastCalledWith('desktop_resume_confirmed', { pauseId: 'pause-42' });

    await bridge.restoreMissing('pause-42');
    expect(tauriMocks.invoke).toHaveBeenLastCalledWith('desktop_restore_missing', { pauseId: 'pause-42' });

    await bridge.logout();
    expect(tauriMocks.invoke).toHaveBeenLastCalledWith('desktop_logout');
  });

  it('subscribes to qspace://agent and unsubscribes cleanly on desktop', async () => {
    setTauriDesktop(true);
    const unlistenSpy = vi.fn();
    let capturedCb: ((ev: { payload: unknown }) => void) | null = null;
    tauriMocks.listen.mockImplementation(async (_name: string, cb: (ev: { payload: unknown }) => void) => {
      capturedCb = cb;
      return unlistenSpy;
    });

    const received: unknown[] = [];
    const stop = await bridge.onAgentEvent((payload) => received.push(payload));

    expect(tauriMocks.listen).toHaveBeenCalledWith('qspace://agent', expect.any(Function));
    capturedCb!({ payload: { type: 'disconnected' } });
    expect(received).toEqual([{ type: 'disconnected' }]);

    stop();
    expect(unlistenSpy).toHaveBeenCalledTimes(1);
  });

  it('preserves error code, message and files across object, JSON-string and plain-string rejections', async () => {
    setTauriDesktop(true);

    tauriMocks.invoke.mockRejectedValueOnce({
      code: 'root_not_empty',
      message: 'folder has files',
      files: 12,
    });
    const err1 = await bridge.info().catch((e) => e);
    expect(err1).toBeInstanceOf(DesktopError);
    expect(err1.code).toBe('root_not_empty');
    expect(err1.message).toBe('folder has files');
    expect(err1.files).toBe(12);

    tauriMocks.invoke.mockRejectedValueOnce(JSON.stringify({
      code: 'agent_missing',
      message: 'qspace-agent binary not found',
    }));
    const err2 = await bridge.info().catch((e) => e);
    expect(err2).toBeInstanceOf(DesktopError);
    expect(err2.code).toBe('agent_missing');
    expect(err2.message).toBe('qspace-agent binary not found');

    tauriMocks.invoke.mockRejectedValueOnce('raw string failure');
    const err3 = await bridge.info().catch((e) => e);
    expect(err3).toBeInstanceOf(DesktopError);
    expect(err3.code).toBe('unknown');
    expect(err3.message).toBe('raw string failure');

    expect(toDesktopError(new DesktopError('guard_stop', 'blocked')).code).toBe('guard_stop');
  });

  it('never leaks userToken into DesktopError when setup fails', async () => {
    setTauriDesktop(true);
    const token = 'eyJhbGciOiJIUzI1NiJ9.super-secret-payload.sig';
    tauriMocks.invoke.mockRejectedValueOnce({
      code: 'unauthorized',
      message: `rejected token ${token} by hub`,
    });

    const err = await bridge.setup({
      hubUrl: 'https://hub.example',
      userToken: token,
      root: '/home/u/QSpace',
    }).catch((e) => e);

    expect(err).toBeInstanceOf(DesktopError);
    expect(err.code).toBe('unauthorized');
    expect(err.message).not.toContain(token);
    expect(err.message).toContain('[REDACTED]');
  });
});
