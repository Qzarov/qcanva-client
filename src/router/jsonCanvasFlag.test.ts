// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isMarkdownFile } from '../dashboard/thumb-kinds';
import { buildResourcePath } from '../navigation/resourceUrls';

describe('Drive .canvas preview flag', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it.each([undefined, '0', '1'])('registers the authenticated route only for explicit opt-in (%s)', async flag => {
    vi.stubEnv('VITE_JSON_CANVAS_PREVIEW_ENABLED', flag);
    const { default: router } = await import('./index');
    const enabled = flag === '1';
    expect(router.hasRoute('canvas-file')).toBe(enabled);
    expect(buildResourcePath('canvas-file', 'abc')).toBe(enabled ? '/preview/canvas/abc' : '');
    expect(isMarkdownFile({ name: 'Plan.canvas', mime: 'text/markdown' })).toBe(!enabled);
    if (enabled) expect(router.resolve('/preview/canvas/abc').meta.requiresAuth).toBe(true);
  });
});
