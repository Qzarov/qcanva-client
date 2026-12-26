// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { driveApi } from './drive';
import { request } from './client';

vi.mock('./client', async (importOriginal) => ({ ...(await importOriginal<typeof import('./client')>()), request: vi.fn() }));

const req = vi.mocked(request);

describe('hub rule, move and free-up API layer', () => {
  beforeEach(() => { vi.clearAllMocks(); req.mockResolvedValue({} as never); });

  it('hub rule: get, put, delete and preview use the spec routes', async () => {
    await driveApi.getHubRule('f 1');
    expect(req).toHaveBeenLastCalledWith('/drive/folders/f%201/hub-rule');
    await driveApi.putHubRule('f1', { mode: 'device_only', allowSingleCopy: true });
    expect(req).toHaveBeenLastCalledWith('/drive/folders/f1/hub-rule', { method: 'PUT', body: JSON.stringify({ mode: 'device_only', allowSingleCopy: true }) });
    await driveApi.deleteHubRule('f1');
    expect(req).toHaveBeenLastCalledWith('/drive/folders/f1/hub-rule', { method: 'DELETE' });
    await driveApi.previewHubRule('f1', { mode: 'device_only', allowSingleCopy: false });
    expect(req).toHaveBeenLastCalledWith('/drive/folders/f1/hub-rule/preview?mode=device_only&allowSingleCopy=false');
  });

  it('logout impact, free-up preview and moves use the spec routes', async () => {
    await driveApi.getLogoutImpact('n1');
    expect(req).toHaveBeenLastCalledWith('/drive/devices/n1/logout-impact');
    await driveApi.getFreeUpPreview('n1', 'f1');
    expect(req).toHaveBeenLastCalledWith('/drive/devices/n1/free-up/preview?folderId=f1');
    await driveApi.createMove({ folderId: 'f1', from: { kind: 'hub' }, to: { kind: 'device', nodeId: 'n1' } });
    expect(req).toHaveBeenLastCalledWith('/drive/moves', { method: 'POST', body: JSON.stringify({ folderId: 'f1', from: { kind: 'hub' }, to: { kind: 'device', nodeId: 'n1' } }) });
    await driveApi.getMove('m1');
    expect(req).toHaveBeenLastCalledWith('/drive/moves/m1');
    await driveApi.cancelMove('m1');
    expect(req).toHaveBeenLastCalledWith('/drive/moves/m1/cancel', { method: 'POST' });
  });

  it('listRecentMoves asks ?recent=1', async () => {
    req.mockResolvedValue({ moves: [{ id: 'r' }] } as never);
    expect(await driveApi.listRecentMoves()).toEqual([{ id: 'r' }]);
    expect(req).toHaveBeenLastCalledWith('/drive/moves?recent=1');
  });

  it('listActiveMoves accepts a bare array and a {moves} object', async () => {
    req.mockResolvedValueOnce([{ id: 'a' }] as never);
    expect(await driveApi.listActiveMoves()).toEqual([{ id: 'a' }]);
    expect(req).toHaveBeenLastCalledWith('/drive/moves?active=1');
    req.mockResolvedValueOnce({ moves: [{ id: 'b' }] } as never);
    expect(await driveApi.listActiveMoves()).toEqual([{ id: 'b' }]);
  });
});
