import { describe, expect, it } from 'vitest';
import { copySelection } from './copyShared';
import { accessTarget } from './accessContext';

describe('sharing targets', () => {
  it('keeps Q resources and provider identities distinct', () => {
    expect(accessTarget({ id: 'f1', kind: 'photo' })).toEqual({ targetType: 'file', targetId: 'f1' });
    expect(accessTarget({ id: 'r1', kind: 'board' })).toEqual({ targetType: 'interactive-template', targetId: 'r1' });
    expect(accessTarget({ id: 'yandex:disk:/Фото/А 1' })).toEqual({ targetType: 'yandex_ref', path: '/Фото/А 1' });
    expect(accessTarget({ id: 'disk:/Фото', kind: 'yandex-dir', sourceId: 's' }))
      .toEqual({ targetType: 'yandex_ref', path: '/Фото', sourceId: 's' });
    expect(accessTarget({ id: 'ref', kind: 'yandex-file', subPath: 'a/b' }))
      .toEqual({ targetType: 'yandex_ref', targetId: 'ref', subPath: 'a/b' });
    expect(accessTarget({ id: 'root' })).toBeUndefined();
    expect(accessTarget({ id: 'yandex:/' })).toBeUndefined();
  });

  it('uses the selected resource of a folder or space without sending unrelated paths', () => {
    const base = { name: 'Notes', id: 'item', kind: 'file', path: '/folder' };
    expect(copySelection('space', { ...base, mountId: 'other-link' })).toBeUndefined();
    expect(copySelection('folder', base)?.select).toEqual({ fileId: 'item' });
    expect(copySelection('space', { ...base, kind: 'board' })?.select)
      .toEqual({ resourceType: 'interactive-template', resourceId: 'item' });
    expect(copySelection('space', { ...base, kind: 'resource', resourceType: 'text-document' })?.select)
      .toEqual({ resourceType: 'text-document', resourceId: 'item' });
    expect(copySelection('space', { ...base, id: 'source:file', origin: 'yandex' })?.select)
      .toEqual({ sourceId: 'source', itemId: 'file' });
    expect(copySelection('yandex_ref', { ...base, subPath: 'album/file' })?.select).toEqual({ subPath: 'album/file' });
    expect(copySelection('folder', { ...base, kind: 'folder' })).toBeUndefined();
    expect(copySelection('space', { ...base, origin: 'yandex' })).toBeUndefined();
  });
});
