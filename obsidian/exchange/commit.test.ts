import { describe, expect, it } from 'vitest';
import { replaceVersion } from './commit';
import { digest } from './pairs';

function begin() {
  let target = 'first',
    source = 'current';
  const log: string[] = [];
  const update = async (afterBackup: () => void = () => {}) =>
    replaceVersion({
      source: digest('current'),
      target: digest('first'),
      result: 'second',
      confirmSource: async () => digest(source),
      backup: async () => {
        log.push('backup');
        afterBackup();
      },
      process: async (transform) => {
        target = transform(target);
        log.push('updated');
      },
      confirmTarget: async () => digest(target),
    });
  return {
    log,
    update,
    disk: () => target,
    external: () => {
      target = 'external';
    },
    edit: () => {
      source = 'edit';
    },
  };
}
describe('explicit refresh of a converted version', () => {
  it('requires a durable backup first', async () => {
    const t = begin();
    await t.update();
    expect(t.log).toEqual(['backup', 'updated']);
    expect(t.disk()).toBe('second');
  });
  it('leaves the old version intact on failed draft storage', async () => {
    const t = begin();
    await expect(
      t.update(() => {
        throw Error('disk full');
      }),
    ).rejects.toThrow('disk full');
    expect(t.disk()).toBe('first');
  });
  it('never overwrites a newer target while the confirmation is open', async () => {
    const t = begin();
    t.external();
    await expect(t.update()).rejects.toThrow();
    expect(t.disk()).toBe('external');
    expect(t.log).toEqual([]);
  });
  it('rechecks in process() after a concurrent external write', async () => {
    const t = begin();
    await expect(t.update(t.external)).rejects.toThrow();
    expect(t.disk()).toBe('external');
  });
  it('rechecks the source after persisting a backup', async () => {
    const t = begin();
    await expect(t.update(t.edit)).rejects.toThrow();
    expect(t.disk()).toBe('first');
  });
  it('refuses to acknowledge an unverified write', async () => {
    const t = begin();
    let writes = 0;
    await expect(
      replaceVersion({
        source: digest('current'),
        target: digest('first'),
        result: 'second',
        confirmSource: async () => digest('current'),
        confirmTarget: async () => digest(t.disk()),
        backup: async () => {},
        process: async (fn) => {
          fn(t.disk());
          writes++;
        },
      }),
    ).rejects.toThrow();
    expect(writes).toBe(1);
  });
});
