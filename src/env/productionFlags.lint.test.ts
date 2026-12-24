import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../..');

function flagsOf(file: string): Map<string, string> {
  const flags = new Map<string, string>();
  for (const line of readFileSync(join(ROOT, file), 'utf8').split('\n')) {
    const match = /^(VITE_[A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match) flags.set(match[1]!, match[2]!);
  }
  return flags;
}

function flagsInCode(dir: string, found = new Set<string>()): Set<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) flagsInCode(path, found);
    else if (/\.(ts|vue)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)) {
      for (const [flag] of readFileSync(path, 'utf8').matchAll(/VITE_[A-Z0-9_]+_ENABLED/g)) found.add(flag);
    }
  }
  return found;
}

// A flag missing from .env.production is off on the live site, whatever the previous release had.
describe('.env.production', () => {
  const production = flagsOf('.env.production');

  it('says on or off for every flag the code reads', () => {
    // Only `build:desktop` turns this one on, in the command itself.
    const known = [...flagsInCode(join(ROOT, 'src'))].filter((flag) => flag !== 'VITE_QSPACE_STORAGE_CONTROL_ENABLED');
    expect(known.length).toBeGreaterThan(10);
    expect(known.filter((flag) => !['0', '1'].includes(production.get(flag) ?? ''))).toEqual([]);
  });

  it('keeps no flag the code has forgotten', () => {
    const known = flagsInCode(join(ROOT, 'src'));
    expect([...production.keys()].filter((flag) => flag.endsWith('_ENABLED') && !known.has(flag))).toEqual([]);
  });
});
