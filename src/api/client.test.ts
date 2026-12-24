// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { canvas, clearToken, getCurrentUser, htmlDocuments, interactiveTemplates, isAdmin, onAuthChanged, onAuthCleared, recentResources, refreshCurrentUserRole, request, resourceFolders, setToken, textDocuments, wishlistHeaders, wishlists } from './client';

function jsonBody(call: [RequestInfo | URL, RequestInit?]) {
  return JSON.parse((call[1] as RequestInit).body as string);
}

describe('resourceFolders API client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('creates a unified resource folder', async () => {
    localStorage.setItem('token', 'token-1');
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: 'folder-1', name: 'Work' }),
    } as Response);

    await resourceFolders.create('Work');

    expect(fetchMock).toHaveBeenCalledWith('http://localhost:3001/api/resource-folders', {
      method: 'POST',
      body: JSON.stringify({ name: 'Work', parentId: null }),
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-1',
      },
    });
  });

  it('moves a resource into a unified folder', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: 'canvas-1', folderId: 'folder-1' }),
    } as Response);

    await resourceFolders.move('folder-1', 'canvas', 'canvas-1');

    expect(fetchMock).toHaveBeenCalledWith('http://localhost:3001/api/resource-folders/folder-1/resources', {
      method: 'PUT',
      body: JSON.stringify({ resourceType: 'canvas', resourceId: 'canvas-1' }),
      headers: {
        'Content-Type': 'application/json',
      },
    });
  });
});

describe('request transport', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('treats a 204 response as a successful empty result', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, status: 204 } as Response);
    await expect(request<void>('/admin/example', { method: 'DELETE' })).resolves.toBeUndefined();
  });

  it('propagates 409 conflict fields (hash_mismatch, file_bytes_unavailable) on ApiError.body and tolerates null error JSON', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 409,
      json: async () => ({ code: 'hash_mismatch', currentHash: 'abc123', message: 'Hash mismatch' }),
    } as Response);
    await expect(request('/drive/files/f-1/text', { method: 'PUT', body: '{}' })).rejects.toMatchObject({
      status: 409,
      body: { code: 'hash_mismatch', currentHash: 'abc123' },
    });

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 409,
      json: async () => ({ code: 'file_bytes_unavailable', message: 'Bytes unavailable' }),
    } as Response);
    await expect(request('/drive/files/f-1/bind-text-document', { method: 'POST' })).rejects.toMatchObject({
      status: 409,
      body: { code: 'file_bytes_unavailable' },
    });

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => null,
    } as Response);
    await expect(request('/drive/files/f-1/text')).rejects.toMatchObject({
      status: 500,
      message: 'HTTP 500',
      body: {},
    });
  });
});

describe('session helpers', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('stores current user display data with token', () => {
    setToken('token-1', 'admin', 'user', { id: 'u1', email: 'admin@example.com', name: 'Admin' });

    expect(getCurrentUser()).toEqual({
      id: 'u1',
      email: 'admin@example.com',
      name: 'Admin',
      role: 'admin',
      accessMode: 'user',
    });
  });
});

describe('refreshCurrentUserRole', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });
  const answer = (body: unknown, ok = true) => vi.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok, status: ok ? 200 : 500, json: async () => body,
  } as Response);

  it('takes a role given since sign-in: a user made an admin, or a superadmin', async () => {
    for (const role of ['admin', 'superadmin']) {
      setToken('token-1', 'user', 'user', { id: 'u1', email: 'me@example.com', name: 'Me' });
      const fetchMock = answer({ id: 'u1', email: 'me@example.com', name: 'Me', role });
      expect(isAdmin()).toBe(false);
      await expect(refreshCurrentUserRole()).resolves.toBe(true);
      expect(fetchMock).toHaveBeenCalledWith('http://localhost:3001/api/auth/me', expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer token-1' }) }));
      expect(isAdmin()).toBe(true);
      expect(getCurrentUser()).toMatchObject({ id: 'u1', role });
      vi.restoreAllMocks();
    }
  });

  it('drops a role taken away since sign-in', async () => {
    setToken('token-1', 'admin', 'user', { id: 'u1', email: 'me@example.com', name: 'Me' });
    answer({ id: 'u1', role: 'user' });
    await expect(refreshCurrentUserRole()).resolves.toBe(true);
    expect(isAdmin()).toBe(false);
  });

  it('changes nothing when the role is the same, the request fails, or there is no account', async () => {
    setToken('token-1', 'admin', 'user', { id: 'u1' });
    answer({ id: 'u1', role: 'admin' });
    await expect(refreshCurrentUserRole()).resolves.toBe(false);
    vi.restoreAllMocks();

    answer({ message: 'down' }, false);
    await expect(refreshCurrentUserRole()).resolves.toBe(false);
    expect(isAdmin()).toBe(true);
    vi.restoreAllMocks();

    // A password-access session has no account to ask about.
    setToken('token-2', 'user', 'resource-password');
    const fetchMock = answer({ role: 'admin' });
    await expect(refreshCurrentUserRole()).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    localStorage.clear();
    await expect(refreshCurrentUserRole()).resolves.toBe(false);
  });
});

describe('htmlDocuments API client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('deletes an HTML document with DELETE', async () => {
    localStorage.setItem('token', 'token-1');
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ deleted: true, id: 'doc-1' }),
    } as Response);

    await expect(htmlDocuments.delete('doc-1')).resolves.toEqual({ deleted: true, id: 'doc-1' });
    expect(fetchMock).toHaveBeenCalledWith('http://localhost:3001/api/html-documents/doc-1', {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-1',
      },
    });
  });

  it('requests HTML document history list', async () => {
    localStorage.setItem('token', 'token-1');
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ items: [] }),
    } as Response);

    await htmlDocuments.history('doc-1', { limit: 25, offset: 5 });

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3001/api/html-documents/doc-1/history?limit=25&offset=5',
      {
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-1',
        },
      },
    );
  });

  it('requests one HTML document history entry', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: 'hist-1', html: '<main></main>' }),
    } as Response);

    await htmlDocuments.historyEntry('doc-1', 'hist-1');

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3001/api/html-documents/doc-1/history/hist-1',
      {
        headers: {
          'Content-Type': 'application/json',
        },
      },
    );
  });

  it('restores one HTML document history entry', async () => {
    localStorage.setItem('token', 'token-1');
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: 'doc-1', revision: 3 }),
    } as Response);

    await htmlDocuments.restoreHistoryEntry('doc-1', 'hist-1');

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3001/api/html-documents/doc-1/history/hist-1/restore',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-1',
        },
      },
    );
  });

  it('creates an HTML document with folderId', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: 'doc-1' }),
    } as Response);

    await htmlDocuments.create({ title: 'Doc', html: '<main></main>', folderId: 'folder-1' });

    expect(jsonBody(fetchMock.mock.calls[0]!)).toEqual({
      title: 'Doc',
      html: '<main></main>',
      folderId: 'folder-1',
    });
  });

  it('delegates HTML document moves to unified folder endpoint', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: 'doc-1', folderId: 'folder-1' }),
    } as Response);

    await htmlDocuments.move('doc-1', 'folder-1');

    expect(fetchMock).toHaveBeenCalledWith('http://localhost:3001/api/resource-folders/folder-1/resources', {
      method: 'PUT',
      body: JSON.stringify({ resourceType: 'html-document', resourceId: 'doc-1' }),
      headers: {
        'Content-Type': 'application/json',
      },
    });
  });
});

describe('interactiveTemplates board API client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('requests a board snapshot and shares board access', async () => {
    localStorage.setItem('token', 'token-1');
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ template: {}, role: 'edit', revision: 2 }),
    } as Response);

    await interactiveTemplates.snapshot('board-1');
    await interactiveTemplates.share('board-1', 'reader@example.com', 'read');

    expect(fetchMock).toHaveBeenNthCalledWith(1, 'http://localhost:3001/api/interactive-templates/board-1/snapshot', {
      skipAuthRedirect: true,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer token-1' },
    });
    expect(fetchMock).toHaveBeenNthCalledWith(2, 'http://localhost:3001/api/interactive-templates/board-1/share', {
      method: 'POST',
      body: JSON.stringify({ email: 'reader@example.com', role: 'read' }),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer token-1' },
    });
  });
});

describe('textDocuments API client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('creates a text document', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: 'doc-1', title: 'Doc' }),
    } as Response);

    await textDocuments.create({ title: 'Doc' });

    expect(fetchMock).toHaveBeenCalledWith('http://localhost:3001/api/text-documents', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ title: 'Doc' }),
    }));
  });

  it('gets one text document', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ document: { id: 'doc-1' }, role: 'owner' }),
    } as Response);

    await textDocuments.get('doc-1');

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3001/api/text-documents/doc-1',
      expect.objectContaining({
        headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
      }),
    );
  });

  it('puts the full Markdown into the newly created document', async () => {
    const markdown = '# Title\n\n<!-- QSPACE-META\n{"version":1,"blocks":[]}\n-->';
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true, status: 200, json: async () => ({ changed: true, revision: 1, metaRevision: 1 }),
    } as Response);
    await textDocuments.putMarkdown('new/doc', { markdown });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3001/api/text-documents/new%2Fdoc/markdown',
      expect.objectContaining({ method: 'PUT', body: JSON.stringify({ markdown }) }),
    );
  });

  it('gets markdown source without auth redirect on 401', async () => {
    const payload = {
      markdown: '---\nqspace_id: doc-1\n---\n\n# Title\n',
      revision: 3,
      metaRevision: 1,
      title: 'Title',
      frontmatterYaml: 'qspace_id: doc-1\n',
    };
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => payload,
    } as Response);

    await expect(textDocuments.getMarkdown('doc/1')).resolves.toEqual(payload);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3001/api/text-documents/doc%2F1/markdown',
      expect.objectContaining({
        skipAuthRedirect: true,
        headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
      }),
    );

    const original = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { href: '/docs/doc-1' } });
    try {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: async () => ({ message: 'Unauthorized' }),
      } as Response);
      await expect(textDocuments.getMarkdown('doc-1')).rejects.toMatchObject({ status: 401 });
      expect(window.location.href).toBe('/docs/doc-1');
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: original });
    }
  });
});

describe('canvas API client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('requests one canvas history revision snapshot', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ revision: 7, canvas: { data: '{"nodes":[],"edges":[]}' } }),
    } as Response);

    await canvas.historySnapshot('canvas-1', 7);

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3001/api/canvas/canvas-1/history/7/snapshot',
      {
        headers: {
          'Content-Type': 'application/json',
        },
      },
    );
  });

  it('restores one canvas history revision snapshot', async () => {
    localStorage.setItem('token', 'token-1');
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ revision: 8, canvas: { id: 'canvas-1', revision: 8 } }),
    } as Response);

    await canvas.restoreHistorySnapshot('canvas-1', 7);

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3001/api/canvas/canvas-1/history/7/restore',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-1',
        },
      },
    );
  });

  it('creates a canvas with folderId', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: 'canvas-1' }),
    } as Response);

    await canvas.create('Canvas', '{"nodes":[],"edges":[]}', 'folder-1');

    expect(jsonBody(fetchMock.mock.calls[0]!)).toEqual({
      title: 'Canvas',
      data: '{"nodes":[],"edges":[]}',
      folderId: 'folder-1',
    });
  });
});

describe('request() without a body', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('returns undefined for 204 instead of failing on empty JSON', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }));
    await expect(request<void>('/photos/albums/a-1', { method: 'DELETE' })).resolves.toBeUndefined();
  });

  it('returns undefined for an empty 200 body', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('', { status: 200, headers: { 'content-length': '0' } }),
    );
    await expect(request<void>('/x')).resolves.toBeUndefined();
  });

  it.each([canvas.list, resourceFolders.list])('reads the actual dashboard list even with Content-Length: 0 (%#)', async list => {
    const data = { own: [{ id: 'first' }], shared: [], public: [] };
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(data), { headers: { 'content-length': '0' } }),
    );
    await expect(list()).resolves.toEqual(data);
  });

  it.each([canvas.list, resourceFolders.list])('rejects an absent dashboard list instead of losing cached data (%#)', async list => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    for (const response of [
      new Response('', { headers: { 'content-length': '0' } }),
      new Response(null, { status: 204 }),
      new Response(null, { status: 205 }),
      new Response('null'),
      new Response(''),
      new Response('{}'),
    ]) {
      fetchMock.mockResolvedValueOnce(response);
      await expect(list()).rejects.toThrow('Не удалось получить список');
    }
  });

  it('still rejects invalid JSON with Content-Length: 0', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{', { headers: { 'content-length': '0' } }));
    await expect(request('/x')).rejects.toThrow(SyntaxError);
  });

  it('still parses JSON bodies', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: 1 }), { status: 200, headers: { 'content-type': 'application/json' } }),
    );
    await expect(request<{ ok: number }>('/x')).resolves.toEqual({ ok: 1 });
  });

  it('forwards keepalive: true for recentResources.markOpened across native navigations', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } }),
    );
    await recentResources.markOpened('text-document', 'doc-1');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3001/api/recent-resources',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ resourceType: 'text-document', resourceId: 'doc-1' }),
        keepalive: true,
      }),
    );
  });
});

describe('wishlists API client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  const okFetch = () =>
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, status: 200, json: async () => ({}) } as Response);
  const headersOf = (call: [RequestInfo | URL, RequestInit?]) => (call[1] as RequestInit).headers as Record<string, string>;

  it('joins claims with commas and omits the header when there are none', () => {
    expect(wishlistHeaders(['a', ' b ', ''])).toEqual({ 'X-Wishlist-Claims': 'a,b' });
    expect(wishlistHeaders([])).toEqual({});
    expect(wishlistHeaders(undefined, '  ')).toEqual({});
    expect(wishlistHeaders(undefined, 'tok')).toEqual({ 'X-Wishlist-Claim-Token': 'tok' });
  });

  it('sends claims on the public read without bouncing guests to /login', async () => {
    const fetchMock = okFetch();
    await wishlists.getPublic('tok/en', ['c1', 'c2']);
    const call = fetchMock.mock.calls[0] as [RequestInfo | URL, RequestInit?];
    expect(call[0]).toBe('http://localhost:3001/api/wishlists/public/tok%2Fen');
    expect(headersOf(call)['X-Wishlist-Claims']).toBe('c1,c2');
  });

  it('does not redirect a guest on 401 from public routes', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false, status: 401, json: async () => ({}) } as Response);
    await expect(wishlists.getPublic('t')).rejects.toMatchObject({ status: 401 });
    await expect(wishlists.reservePublic('t', 'i', { guestName: 'x' })).rejects.toMatchObject({ status: 401 });
    await expect(wishlists.cancelPublic('t', 'r', 'ct')).rejects.toMatchObject({ status: 401 });
    await expect(wishlists.refreshPublicImageToken('t')).rejects.toMatchObject({ status: 401 });
  });

  it('puts the cancel token in X-Wishlist-Claim-Token and omits it when absent', async () => {
    const fetchMock = okFetch();
    await wishlists.cancelPublic('t', 'r1', 'claim-1');
    await wishlists.cancelInternal('w1', 'r2');
    const first = fetchMock.mock.calls[0] as [RequestInfo | URL, RequestInit?];
    const second = fetchMock.mock.calls[1] as [RequestInfo | URL, RequestInit?];
    expect(first[0]).toBe('http://localhost:3001/api/wishlists/public/t/reservations/r1');
    expect(headersOf(first)['X-Wishlist-Claim-Token']).toBe('claim-1');
    expect(headersOf(second)).not.toHaveProperty('X-Wishlist-Claim-Token');
    expect((second[1] as RequestInit).method).toBe('DELETE');
  });

  it('omits X-Wishlist-Claims on the owner read when no claims are given', async () => {
    const fetchMock = okFetch();
    await wishlists.get('w1');
    expect(headersOf(fetchMock.mock.calls[0] as [RequestInfo | URL, RequestInit?])).not.toHaveProperty('X-Wishlist-Claims');
  });

  it('redirects to /login on 401 for the authenticated owner read', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false, status: 401, json: async () => ({}) } as Response);
    const original = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { href: '/w' } });
    try {
      await expect(wishlists.get('w1')).rejects.toMatchObject({ status: 401 });
      expect(window.location.href).toBe('/login');
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: original });
    }
  });

  it('uses the hub verbs for item edits', async () => {
    const fetchMock = okFetch();
    await wishlists.updateItem('w1', 'i1', { fulfilled: true });
    await wishlists.reorder('w1', ['a', 'b']);
    await wishlists.reveal('w1', 'i1', 'who');
    const calls = fetchMock.mock.calls as Array<[RequestInfo | URL, RequestInit?]>;
    expect(calls.map((c) => (c[1] as RequestInit).method)).toEqual(['PATCH', 'PUT', 'POST']);
    expect(jsonBody(calls[1]!)).toEqual({ itemIds: ['a', 'b'] });
    expect(jsonBody(calls[2]!)).toEqual({ scope: 'who' });
  });
});

describe('onAuthChanged', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('notifies listeners on setToken and clearToken and stops after unsubscribe', () => {
    const spy = vi.fn();
    const stop = onAuthChanged(spy);

    setToken('tok-a', 'user', 'user', { id: 'u1', email: 'a@example.com' });
    setToken('tok-b', 'user', 'user', { id: 'u2', email: 'b@example.com' });
    clearToken();
    expect(spy).toHaveBeenCalledTimes(3);

    stop();
    setToken('tok-c');
    clearToken();
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it('iterates over a snapshot of listeners so hooks added mid-notification do not run immediately', () => {
    const lateSpy = vi.fn();
    let registeredLate = false;
    let stopLate: () => void = () => {};
    const stopFirst = onAuthChanged(() => {
      if (!registeredLate) {
        registeredLate = true;
        stopLate = onAuthChanged(lateSpy);
      }
    });

    setToken('tok-a');
    expect(lateSpy).not.toHaveBeenCalled();

    setToken('tok-b');
    expect(lateSpy).toHaveBeenCalledTimes(1);

    stopFirst();
    stopLate();
  });

  it('does not double-fire onAuthChanged when an onAuthCleared listener sets a new token', () => {
    const changeSpy = vi.fn();
    const stopChange = onAuthChanged(changeSpy);
    const stopClear = onAuthCleared(() => {
      setToken('tok-replacement');
    });

    setToken('tok-initial');
    changeSpy.mockClear();

    clearToken();
    expect(changeSpy).toHaveBeenCalledTimes(1);

    stopClear();
    stopChange();
  });
});
