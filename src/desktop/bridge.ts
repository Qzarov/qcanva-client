import {
  DesktopError,
  type AgentEventMessage,
  type DesktopDiskInfo,
  type DesktopInfo,
  type DesktopServiceAction,
  type DesktopServiceResult,
  type DesktopSetupRequest,
  type DesktopSetupResult,
} from './types';

export const AGENT_EVENT_NAME = 'qspace://agent';

export function isDesktop(): boolean {
  return (
    typeof window !== 'undefined'
    && '__TAURI_INTERNALS__' in window
    && (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ != null
  );
}

export function isStorageControlEnabled(): boolean {
  return import.meta.env.VITE_QSPACE_STORAGE_CONTROL_ENABLED === '1';
}

function scrubSecret(text: string, secret?: string): string {
  if (!secret) return text;
  return text.split(secret).join('[REDACTED]');
}

function extractFromRecord(obj: Record<string, unknown>, secret?: string): DesktopError {
  const code = typeof obj.code === 'string' && obj.code.trim() ? obj.code.trim() : 'unknown';
  const rawMessage = typeof obj.message === 'string'
    ? obj.message
    : typeof obj.error === 'string'
      ? obj.error
      : 'Desktop command failed';
  const files = typeof obj.files === 'number' && Number.isFinite(obj.files) ? obj.files : undefined;
  return new DesktopError(code, scrubSecret(rawMessage, secret), files);
}

export function toDesktopError(err: unknown, secret?: string): DesktopError {
  if (err instanceof DesktopError) {
    if (!secret || !err.message.includes(secret)) return err;
    return new DesktopError(err.code, scrubSecret(err.message, secret), err.files);
  }

  if (typeof err === 'string') {
    const trimmed = err.trim();
    if (trimmed.startsWith('{')) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object') {
          return extractFromRecord(parsed as Record<string, unknown>, secret);
        }
      } catch {
        // Fall through to plain string error.
      }
    }
    return new DesktopError('unknown', scrubSecret(err || 'Desktop command failed', secret));
  }

  if (err instanceof Error) {
    const rec = err as Error & { code?: unknown; files?: unknown };
    const code = typeof rec.code === 'string' && rec.code.trim() ? rec.code.trim() : 'unknown';
    const files = typeof rec.files === 'number' && Number.isFinite(rec.files) ? rec.files : undefined;
    return new DesktopError(code, scrubSecret(err.message || 'Desktop command failed', secret), files);
  }

  if (err && typeof err === 'object') {
    return extractFromRecord(err as Record<string, unknown>, secret);
  }

  return new DesktopError('unknown', 'Desktop command failed');
}

async function invokeDesktop<T>(
  command: string,
  args?: Record<string, unknown>,
  secret?: string,
): Promise<T> {
  if (!isDesktop()) {
    throw new DesktopError('unavailable', 'Desktop shell is not available');
  }
  const { invoke } = await import('@tauri-apps/api/core');
  try {
    return args === undefined ? await invoke<T>(command) : await invoke<T>(command, args);
  } catch (err) {
    throw toDesktopError(err, secret);
  }
}

export const bridge = {
  info(): Promise<DesktopInfo> {
    return invokeDesktop<DesktopInfo>('desktop_info');
  },

  setup(request: DesktopSetupRequest): Promise<DesktopSetupResult> {
    return invokeDesktop<DesktopSetupResult>('desktop_setup', { request }, request.userToken);
  },

  service(action: DesktopServiceAction): Promise<DesktopServiceResult> {
    return invokeDesktop<DesktopServiceResult>('desktop_service', { action });
  },

  request<T = Record<string, unknown>>(cmd: string, args?: Record<string, unknown>): Promise<T> {
    return invokeDesktop<T>('desktop_request', args !== undefined ? { cmd, args } : { cmd });
  },

  pickFolder(defaultPath?: string): Promise<string | null> {
    return invokeDesktop<string | null>(
      'desktop_pick_folder',
      defaultPath !== undefined ? { default: defaultPath } : {},
    );
  },

  openFolder(path?: string): Promise<void> {
    return invokeDesktop<void>(
      'desktop_open_folder',
      path !== undefined ? { path } : {},
    );
  },

  autostartGet(): Promise<boolean> {
    return invokeDesktop<boolean>('desktop_autostart_get');
  },

  autostartSet(enabled: boolean): Promise<boolean> {
    return invokeDesktop<boolean>('desktop_autostart_set', { enabled });
  },

  disk(path?: string): Promise<DesktopDiskInfo> {
    return invokeDesktop<DesktopDiskInfo>(
      'desktop_disk',
      path !== undefined ? { path } : {},
    );
  },

  resumeConfirmed(pauseId: string): Promise<Record<string, unknown>> {
    return invokeDesktop<Record<string, unknown>>('desktop_resume_confirmed', { pauseId });
  },

  restoreMissing(pauseId: string): Promise<Record<string, unknown>> {
    return invokeDesktop<Record<string, unknown>>('desktop_restore_missing', { pauseId });
  },

  logout(): Promise<Record<string, unknown>> {
    return invokeDesktop<Record<string, unknown>>('desktop_logout');
  },

  /** Cleanup mode ("red button"): `minutes` 1..=120 turns it on, 0 turns it off. The service validates the range. */
  setCleanup(minutes: number): Promise<Record<string, unknown>> {
    return invokeDesktop<Record<string, unknown>>('desktop_request', {
      cmd: 'set_cleanup',
      args: { minutes },
    });
  },

  async onAgentEvent(handler: (payload: AgentEventMessage) => void): Promise<() => void> {
    if (!isDesktop()) {
      return () => {};
    }
    const { listen } = await import('@tauri-apps/api/event');
    try {
      return await listen<AgentEventMessage>(AGENT_EVENT_NAME, (event) => {
        if (event && event.payload && typeof event.payload === 'object') {
          handler(event.payload);
        }
      });
    } catch (err) {
      throw toDesktopError(err);
    }
  },
};
