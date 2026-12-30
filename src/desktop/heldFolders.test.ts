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

  it('keeps the kind the service gives: folder or file', () => {
    expect(read([{ name: 'a', kind: 'folder' }, { name: 'b', kind: 'file' }, { name: 'c', kind: 'x' }])).toEqual([
      { name: 'a', path: '', owner: null, kind: 'folder' }, { name: 'b', path: '', owner: null, kind: 'file' },
      { name: 'c', path: '', owner: null },
    ]);
  });

  it('takes the folder that is the reason, by its name or path, when the service sends one', () => {
    const got = read([
      { name: 'a', code: 'rule_moved_content', source: 'Фото' },
      { name: 'b', code: 'rule_moved_content', source: 'Архив/Фото' },
      { name: 'c', code: 'rule_moved_content', source: 7 },
    ]);
    expect(got.map((f) => f.source)).toEqual(['Фото', 'Фото', undefined]);
    expect('source' in got[2]!).toBe(false);
  });

  it('retains optional diagnostics only with the expected types', () => {
    const [item, old] = read([
      { name: 'a', code: 'rule_moved_content', found_at: 'shared/a', rules_unavailable: true },
      { name: 'b', found_at: 1, rules_unavailable: 'true' },
    ]);
    expect(item).toMatchObject({ foundAt: 'shared/a', rulesUnavailable: true });
    expect(old).toEqual({ name: 'b', path: '', owner: null });
  });

  it('knows content that left a «не на Q Hub» folder', () => {
    expect(read([{ name: 'a', code: 'rule_moved_content' }])[0]!.owner).toBe('moved');
  });
});
