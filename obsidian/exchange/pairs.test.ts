import { describe, it, expect } from 'vitest';
import { CanvasPairs, digest, updateState, freeName, sameSnapshot } from './pairs';

function fixture() {
  const store = new Map<string, unknown>();
  const identities = new Map([
    ['Каталог/Тема.canvas', 'first'],
    ['Каталог/Тема.qcanvas', 'second'],
  ]);
  const create = () =>
    new CanvasPairs({
      load: (k) => store.get(k),
      save: (k, v) => store.set(k, v),
      identity: (p) => identities.get(p),
    });
  const a = { path: 'Каталог/Тема.canvas', id: 'first', hash: digest('one') };
  const b = { path: 'Каталог/Тема.qcanvas', id: 'second', hash: digest('two') };
  return { store, identities, create, a, b };
}
describe('local canvas pairs', () => {
  it('never infers pairing from the basename and persists only an explicit pair', () => {
    const { create, a, b, store } = fixture();
    expect(create().find(a.path)).toBeUndefined();
    create().remember(a, b);
    expect(create().find(b.path)).toEqual({ source: b, target: a });
    expect(create().find(a.path)).toEqual({ source: a, target: b });
    expect(JSON.stringify([...store.values()])).not.toContain('one');
  });
  it.each(['source', 'target'])('drops a stale link when the %s was replaced', (side) => {
    const { create, identities, a, b } = fixture();
    create().remember(a, b);
    identities.set(side === 'source' ? a.path : b.path, 'replacement');
    expect(create().find(a.path)).toBeUndefined();
    expect(create().find(b.path)).toBeUndefined();
  });
  it('rejects a stale association if only one side now points to another file', () => {
    const { create, identities, a, b } = fixture();
    const c = { ...a, path: 'Ещё.canvas', id: 'third' };
    identities.set(c.path, c.id);
    create().remember(a, b);
    create().remember(c, b);
    expect(create().find(a.path)).toBeUndefined();
    expect(create().find(b.path)?.target).toEqual(c);
  });
  it('keeps both directions through a rename within the folder', () => {
    const { create, identities, a, b } = fixture();
    create().remember(a, b);
    const path = 'Каталог/План.qcanvas';
    identities.delete(b.path);
    identities.set(path, b.id);
    create().renamed(b.path, path);
    expect(create().find(a.path)?.target).toEqual({ ...b, path });
    expect(create().find(path)?.target).toEqual(a);
    expect(create().find(b.path)).toBeUndefined();
  });
  it('never rebinds to a replacement or across folders', () => {
    const { create, identities, a, b } = fixture();
    create().remember(a, b);
    identities.delete(b.path);
    identities.set('План.qcanvas', b.id);
    identities.set('Каталог/План.qcanvas', 'new-id');
    create().renamed(b.path, 'План.qcanvas');
    create().renamed(b.path, 'Каталог/План.qcanvas');
    expect(create().find(a.path)).toBeUndefined();
  });
  it('rejects damaged profile data', () => {
    const { create, store, a, b } = fixture();
    create().remember(a, b);
    for (const key of store.keys()) store.set(key, { target: b });
    expect(create().find(a.path)).toBeUndefined();
  });
  it('cannot bind the same format twice or a stale identity', () => {
    const { create, a, b } = fixture();
    expect(() => create().remember(a, a)).toThrow();
    expect(() => create().remember(a, { ...b, id: 'changed' })).toThrow();
  });
  it('detects change on either side since conversion without using modification time', () => {
    const { a, b } = fixture();
    const pair = { source: a, target: b };
    const a1 = { ...a, hash: digest('new A') },
      b1 = { ...b, hash: digest('new B') };
    expect(updateState(pair, a, b)).toBe('unchanged');
    expect(updateState(pair, a1, b)).toBe('source');
    expect(updateState(pair, a, b1)).toBe('target');
    expect(updateState(pair, a1, b1)).toBe('conflict');
    expect(() => updateState(pair, { ...a, id: 'other' }, b)).toThrow();
    expect(sameSnapshot(a, a1)).toBe(false);
    expect(sameSnapshot(a, { ...a, path: 'new.canvas' })).toBe(false);
    expect(sameSnapshot(a, { ...a, id: 'new' })).toBe(false);
    expect(sameSnapshot(a, { ...a, hash: digest(new TextEncoder().encode('one')) })).toBe(true);
  });
  it('ignores native JSON cosmetics only when indicating which side changed', () => {
    const { a, b } = fixture();
    const saved = { ...a, revision: digest('same content') };
    const reformatted = { ...saved, hash: digest('native bytes') };
    expect(updateState({ source: saved, target: b }, reformatted, b)).toBe('unchanged');
    expect(
      updateState({ source: b, target: saved }, b, { ...reformatted, revision: digest('new fields') }),
    ).toBe('target');
    expect(sameSnapshot(saved, reformatted)).toBe(false);
  });
  it('keeps the folder, names a collision separately, and relocates managed copies', async () => {
    const taken = async (p: string) => ['x/A.canvas', 'x/A 2.canvas'].includes(p);
    expect(await freeName('x/A.qcanvas', 'pair', taken)).toBe('x/A 3.canvas');
    expect(await freeName('x/A.canvas', 'pair', taken)).toBe('x/A.qcanvas');
    expect(await freeName('qspace/x/A.canvas', 'local', taken)).toBe('A — копия.qcanvas');
    expect(await freeName('x/A.canvas', 'backup', taken)).toBe('x/A — резервная копия.canvas');
    expect(await freeName('x/A.qcanvas', 'export', taken)).toBe('A — экспорт.canvas');
    await expect(freeName('x/A.md', 'pair', taken)).rejects.toThrow();
  });
});
