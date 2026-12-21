import { describe, expect, it } from 'vitest';
import type { DriveDevicePolicy, DriveStorageMode } from '../api/drive';
import {
  applyBodyToPolicy,
  applyTargetMode,
  effectiveTargetMode,
  type StorageTarget,
} from './policy';

function makePolicy(overrides: Partial<DriveDevicePolicy> = {}): DriveDevicePolicy {
  return {
    defaultMode: 'full',
    rootFiles: null,
    rules: [],
    subscriptions: [],
    ...overrides,
  };
}

describe('applyTargetMode', () => {
  it('changes only the target folder rule, preserving nested rules, root rule, unknown rules and rootFiles', () => {
    const policy = makePolicy({
      defaultMode: 'on_demand',
      rootFiles: 'full',
      rules: [
        { folderId: null, mode: 'none' },
        { folderId: 'work', mode: 'full' },
        { folderId: 'work-nested', mode: 'on_demand' },
        { folderId: 'deleted-unknown-folder', mode: 'full' },
        { folderId: 'photos', mode: 'on_demand' },
      ],
      subscriptions: [
        {
          available: true,
          kind: 'album',
          mode: 'full',
          name: 'Trip',
          ownerName: 'Alice',
          readOnly: true,
          targetId: 'alb-1',
        },
      ],
    });

    const body = applyTargetMode(policy, { kind: 'folder', folderId: 'work' }, 'none');

    expect('subscriptions' in body).toBe(false);
    expect(body.rootFiles).toBe('full');
    expect(body.rules).toEqual([
      { folderId: null, mode: 'none' },
      { folderId: 'work', mode: 'none' },
      { folderId: 'work-nested', mode: 'on_demand' },
      { folderId: 'deleted-unknown-folder', mode: 'full' },
      { folderId: 'photos', mode: 'on_demand' },
    ]);
    // Input policy is never mutated.
    expect(policy.rules.find((r) => r.folderId === 'work')?.mode).toBe('full');
  });

  it('adds a folder rule when none existed without touching the whole-drive rule', () => {
    const policy = makePolicy({
      defaultMode: 'full',
      rootFiles: null,
      rules: [{ folderId: null, mode: 'on_demand' }],
    });

    const body = applyTargetMode(policy, { kind: 'folder', folderId: 'f1' }, 'full');

    expect('subscriptions' in body).toBe(false);
    expect(body.rootFiles).toBeNull();
    expect(body.rules).toEqual([
      { folderId: null, mode: 'on_demand' },
      { folderId: 'f1', mode: 'full' },
    ]);
  });

  it('root_files changes rootFiles and NEVER writes or alters { folderId: null }', () => {
    const withoutRootRule = makePolicy({
      defaultMode: 'full',
      rootFiles: null,
      rules: [
        { folderId: 'f1', mode: 'on_demand' },
        { folderId: 'unknown-99', mode: 'full' },
      ],
    });

    const body1 = applyTargetMode(withoutRootRule, { kind: 'root_files' }, 'none');
    expect('subscriptions' in body1).toBe(false);
    expect(body1.rootFiles).toBe('none');
    expect(body1.rules.some((r) => r.folderId === null)).toBe(false);
    expect(body1.rules).toEqual(withoutRootRule.rules);

    const withRootRule = makePolicy({
      defaultMode: 'full',
      rootFiles: 'on_demand',
      rules: [
        { folderId: null, mode: 'full' },
        { folderId: 'f1', mode: 'none' },
      ],
    });

    const body2 = applyTargetMode(withRootRule, { kind: 'root_files' }, 'none');
    expect('subscriptions' in body2).toBe(false);
    expect(body2.rootFiles).toBe('none');
    // Whole-drive rule { folderId: null } survives untouched.
    expect(body2.rules).toEqual([
      { folderId: null, mode: 'full' },
      { folderId: 'f1', mode: 'none' },
    ]);
  });

  it('rootFiles survives a folder change and the whole-drive rule survives a rootFiles change', () => {
    const policy = makePolicy({
      defaultMode: 'on_demand',
      rootFiles: 'none',
      rules: [
        { folderId: null, mode: 'full' },
        { folderId: 'nested-1', mode: 'on_demand' },
      ],
    });

    const afterFolder = applyBodyToPolicy(
      policy,
      applyTargetMode(policy, { kind: 'folder', folderId: 'docs' }, 'on_demand'),
    );
    expect(afterFolder.rootFiles).toBe('none');
    expect(afterFolder.rules.find((r) => r.folderId === null)?.mode).toBe('full');
    expect(afterFolder.rules.find((r) => r.folderId === 'nested-1')?.mode).toBe('on_demand');

    const afterRoot = applyBodyToPolicy(
      afterFolder,
      applyTargetMode(afterFolder, { kind: 'root_files' }, 'full'),
    );
    expect(afterRoot.rootFiles).toBe('full');
    expect(afterRoot.rules.find((r) => r.folderId === null)?.mode).toBe('full');
    expect(afterRoot.rules.find((r) => r.folderId === 'docs')?.mode).toBe('on_demand');
    expect(afterRoot.rules.find((r) => r.folderId === 'nested-1')?.mode).toBe('on_demand');
  });

  it('includes subscriptions ONLY when editing an album, pointwise for that single album', () => {
    const policy = makePolicy({
      defaultMode: 'full',
      rootFiles: 'on_demand',
      rules: [
        { folderId: null, mode: 'on_demand' },
        { folderId: 'f1', mode: 'full' },
        { folderId: 'unknown-x', mode: 'none' },
      ],
      subscriptions: [
        {
          available: true,
          kind: 'album',
          mode: 'full',
          name: 'A1',
          ownerName: 'Bob',
          readOnly: true,
          targetId: 'a1',
        },
        {
          available: true,
          kind: 'album',
          mode: 'on_demand',
          name: 'A2',
          ownerName: 'Bob',
          readOnly: true,
          targetId: 'a2',
        },
      ],
    });

    const body = applyTargetMode(policy, { kind: 'album', targetId: 'a1' }, 'none');
    expect(body.rules).toEqual(policy.rules);
    expect(body.rootFiles).toBe('on_demand');
    expect(body.subscriptions).toEqual([
      { kind: 'album', targetId: 'a1', mode: 'none' },
    ]);

    const updated = applyBodyToPolicy(policy, body);
    expect(effectiveTargetMode(updated, { kind: 'album', targetId: 'a1' })).toBe('none');
    expect(effectiveTargetMode(updated, { kind: 'album', targetId: 'a2' })).toBe('on_demand');
    expect(effectiveTargetMode(updated, { kind: 'folder', folderId: 'f1' })).toBe('full');
    expect(effectiveTargetMode(updated, { kind: 'root_files' })).toBe('on_demand');
  });

  it('property: for any randomized policy and target, at most one target changes effective mode (and exactly one when mode differs)', () => {
    const modes: DriveStorageMode[] = ['full', 'on_demand', 'none'];
    const folders = ['f1', 'f2', 'f3', 'f1-nested', 'unknown-7'];
    const albums = ['a1', 'a2', 'a3'];
    const allTargets: StorageTarget[] = [
      { kind: 'root_files' },
      ...folders.map((folderId): StorageTarget => ({ kind: 'folder', folderId })),
      ...albums.map((targetId): StorageTarget => ({ kind: 'album', targetId })),
    ];

    let seed = 0x51a7c3;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)]!;

    for (let trial = 0; trial < 300; trial += 1) {
      const rules: DriveDevicePolicy['rules'] = [];
      if (rand() < 0.6) rules.push({ folderId: null, mode: pick(modes) });
      for (const f of folders) {
        if (rand() < 0.5) rules.push({ folderId: f, mode: pick(modes) });
      }
      const subscriptions: NonNullable<DriveDevicePolicy['subscriptions']> = [];
      for (const a of albums) {
        if (rand() < 0.5) {
          subscriptions.push({
            available: true,
            kind: 'album',
            mode: rand() < 0.5 ? 'full' : 'on_demand',
            name: a,
            ownerName: null,
            readOnly: true,
            targetId: a,
          });
        }
      }
      const policy: DriveDevicePolicy = {
        defaultMode: rand() < 0.5 ? 'full' : 'on_demand',
        rootFiles: rand() < 0.4 ? null : pick(modes),
        rules,
        subscriptions,
      };

      const target = pick(allTargets);
      const nextMode = pick(modes);
      const before = allTargets.map((t) => effectiveTargetMode(policy, t));
      const body = applyTargetMode(policy, target, nextMode);

      if (target.kind === 'album') {
        expect(body.subscriptions).toEqual([{ kind: 'album', targetId: target.targetId, mode: nextMode }]);
      } else {
        expect('subscriptions' in body).toBe(false);
      }
      if (target.kind === 'root_files') {
        expect(body.rules).toEqual(policy.rules);
      }

      const afterPolicy = applyBodyToPolicy(policy, body);
      const after = allTargets.map((t) => effectiveTargetMode(afterPolicy, t));

      let changedCount = 0;
      for (let i = 0; i < allTargets.length; i += 1) {
        if (before[i] !== after[i]) {
          changedCount += 1;
          expect(allTargets[i]).toEqual(target);
        }
      }

      const targetIndex = allTargets.indexOf(target);
      if (before[targetIndex] !== nextMode) {
        expect(changedCount).toBe(1);
      } else {
        expect(changedCount).toBe(0);
      }
      expect(after[targetIndex]).toBe(nextMode);
    }
  });
});
