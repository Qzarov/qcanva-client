// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

vi.mock('../api/public-origin', () => ({
  getPublicOrigin: () => 'https://qcanva.qzarov.pro',
}));

import { buildDirectResourceUrl, formatCompactShareUrl } from './directUrl';

describe('buildDirectResourceUrl', () => {
  it('maps every ShareTargetType to its canonical private direct URL', () => {
    expect(buildDirectResourceUrl('canvas', 'cv-1')).toBe('https://qcanva.qzarov.pro/canvas/cv-1');
    expect(buildDirectResourceUrl('text-document', 'doc-1')).toBe('https://qcanva.qzarov.pro/docs/doc-1');
    expect(buildDirectResourceUrl('html-document', 'html-1')).toBe('https://qcanva.qzarov.pro/edit/html/html-1');
    expect(buildDirectResourceUrl('interactive-template', 'tpl-1')).toBe('https://qcanva.qzarov.pro/templates/tpl-1');
    expect(buildDirectResourceUrl('folder', 'fld-1')).toBe('https://qcanva.qzarov.pro/dashboard?folder=fld-1');
    expect(buildDirectResourceUrl('file', 'file-1')).toBe('https://qcanva.qzarov.pro/dashboard?file=file-1');
    expect(buildDirectResourceUrl('space', 'sp-1')).toBe('https://qcanva.qzarov.pro/dashboard?album=sp-1');
    expect(buildDirectResourceUrl('yandex_ref', 'yref-1')).toBe('https://qcanva.qzarov.pro/dashboard?section=shared');
  });

  it('supports custom origin and trims trailing slashes', () => {
    expect(buildDirectResourceUrl('canvas', 'cv-2', 'https://example.test///')).toBe('https://example.test/canvas/cv-2');
    expect(buildDirectResourceUrl('yandex_ref', '', 'https://example.test/')).toBe('https://example.test/dashboard?section=shared');
  });

  it('URL-encodes special characters in targetId', () => {
    expect(buildDirectResourceUrl('folder', 'a b&c=1', 'https://example.test')).toBe(
      'https://example.test/dashboard?folder=a%20b%26c%3D1',
    );
    expect(buildDirectResourceUrl('file', 'f/1?x=2', 'https://example.test')).toBe(
      'https://example.test/dashboard?file=f%2F1%3Fx%3D2',
    );
  });

  it('returns empty string when targetId is missing for id-based resource types', () => {
    expect(buildDirectResourceUrl('canvas', '')).toBe('');
    expect(buildDirectResourceUrl('file', '   ')).toBe('');
    expect(buildDirectResourceUrl('folder', null)).toBe('');
    expect(buildDirectResourceUrl('space', undefined)).toBe('');
  });
});

describe('formatCompactShareUrl', () => {
  it('returns pathname + query for absolute URLs and falls back cleanly', () => {
    expect(formatCompactShareUrl('https://qcanva.qzarov.pro/s/tok-abc')).toBe('/s/tok-abc');
    expect(formatCompactShareUrl('https://qcanva.qzarov.pro/dashboard?file=f-1')).toBe('/dashboard?file=f-1');
    expect(formatCompactShareUrl('/s/tok-abc')).toBe('/s/tok-abc');
    expect(formatCompactShareUrl('')).toBe('');
  });
});
