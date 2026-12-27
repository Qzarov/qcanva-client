import { describe, expect, it } from 'vitest';
import { readHeldFolders } from './heldFolders';

const read = (held: unknown) => readHeldFolders({ held } as never);

describe('folders the service holds back', () => {
  it('reads name, path and whose shared folder it is from the code', () => {
    expect(read([
      { name: 'Счета', path: 'Общее/Счета', code: 'rule_foreign_folder' },
      ...['hub_rule_active', 'folder_shared', 'hub_rule_device_only'].map((code) => ({ name: code, path: code, code })),
    ])).toEqual([
      { name: 'Счета', path: 'Общее/Счета', owner: 'other' },
      { name: 'hub_rule_active', path: 'hub_rule_active', owner: 'own' },
      { name: 'folder_shared', path: 'folder_shared', owner: 'own' },
      { name: 'hub_rule_device_only', path: 'hub_rule_device_only', owner: 'own' },
    ]);
  });

  it('keeps an entry with an unknown code or no name, and drops one that names nothing', () => {
    expect(read([{ path: 'a/b/Фото', code: 'new_code' }, { name: 'X' }, {}, null, 'x'])).toEqual([
      { name: 'Фото', path: 'a/b/Фото', owner: null },
      { name: 'X', path: '', owner: null },
    ]);
  });

  it.each([undefined, null, {}, 'no', 3])('is empty without a list (%s)', (held) => {
    expect(read(held)).toEqual([]);
  });

  it('is empty without a status', () => {
    expect(readHeldFolders(null)).toEqual([]);
  });

  it('marks an entry the service calls a folder', () => {
    expect(read([{ name: 'a', kind: 'folder' }, { name: 'b', kind: 'file' }])).toEqual([
      { name: 'a', path: '', owner: null, folder: true }, { name: 'b', path: '', owner: null },
    ]);
  });
});
