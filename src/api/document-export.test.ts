// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { API_BASE, textDocuments } from './client';

describe('document export transport', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.removeItem('token');
    history.replaceState(null, '', '/');
  });

  it('uses the same authorization and share context for PDF as for text document reads', async () => {
    localStorage.setItem('token', 'owner');
    history.replaceState(null, '', '/docs/example?st=shared');
    const fetchMock = vi.fn().mockResolvedValue(new Response('%PDF-', {
      headers: { 'Content-Type': 'application/pdf', 'X-Document-Revision': '42' },
    }));
    vi.stubGlobal('fetch', fetchMock);
    const { revision, blob } = await textDocuments.exportDocument('a/b', 'pdf');
    expect(revision).toBe(42);
    expect(blob.size).toBe(5);
    expect(fetchMock).toHaveBeenCalledWith(API_BASE + '/text-documents/a%2Fb/export/pdf', expect.objectContaining({
      headers: expect.objectContaining({ Authorization: 'Bearer owner', 'X-Share-Token': 'shared' }),
      credentials: 'include',
      cache: 'no-store',
    }));
  });

  it('rejects login pages with no revision and empty exports', async () => {
    const headers = { 'Content-Type': 'text/html; charset=utf-8' };
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response('login', { headers }))
      .mockResolvedValueOnce(new Response('', { headers: { ...headers, 'X-Document-Revision': '2' } })));
    await expect(textDocuments.exportDocument('a', 'html')).rejects.toThrow('Invalid document export');
    await expect(textDocuments.exportDocument('a', 'html')).rejects.toThrow('Empty document export');
  });
});
