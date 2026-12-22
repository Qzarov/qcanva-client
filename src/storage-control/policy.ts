import type {
  DriveDeviceFolder,
  DriveDevicePolicy,
  DriveDeviceSubscription,
  DriveStorageMode,
  PutDevicePolicyBody,
} from '../api/drive';
import { effectiveFolderMode, rootFilesStatus } from '../utils/deviceStatus';

export type StorageTarget =
  | { kind: 'folder'; folderId: string }
  | { kind: 'root_files' }
  | { kind: 'album'; targetId: string };

export type PolicyLike = Pick<
  DriveDevicePolicy,
  'defaultMode' | 'rootFiles' | 'rules' | 'subscriptions'
>;

function rulesAsDeviceFolders(rules: PolicyLike['rules']): DriveDeviceFolder[] {
  return rules.map((r) => ({ folderId: r.folderId, name: null, mode: r.mode }));
}

/**
 * Effective mode of a target under a device policy, reusing the drive fallback
 * rules (`effectiveFolderMode` and `rootFilesStatus`) so folder/root inheritance
 * stays identical across the app.
 */
export function effectiveTargetMode(policy: PolicyLike, target: StorageTarget): DriveStorageMode {
  if (target.kind === 'folder') {
    return effectiveFolderMode(
      { defaultMode: policy.defaultMode, folders: rulesAsDeviceFolders(policy.rules) },
      target.folderId,
    ).mode;
  }
  if (target.kind === 'root_files') {
    return rootFilesStatus({
      defaultMode: policy.defaultMode,
      rootFiles: policy.rootFiles ?? null,
      folders: rulesAsDeviceFolders(policy.rules),
    }).mode;
  }
  const sub = (policy.subscriptions ?? []).find(
    (s) => s.kind === 'album' && s.targetId === target.targetId,
  );
  return sub ? sub.mode : 'none';
}

/**
 * Builds a `PUT /api/drive/devices/{id}/policy` body that changes ONLY `target` to `mode`.
 *
 * - Folder: updates/adds only its own `{ folderId, mode }` rule, keeping nested rules,
 *   the whole-drive `{ folderId: null }` rule, unknown rules, and `rootFiles` intact.
 * - `root_files`: changes `rootFiles` and NEVER writes or modifies `{ folderId: null }`.
 * - `album`: preserves `rules` and `rootFiles` and includes pointwise `subscriptions`
 *   ONLY for that album (`subscriptions` is omitted for non-album targets).
 */
export function applyTargetMode(
  policy: PolicyLike,
  target: StorageTarget,
  mode: DriveStorageMode,
): PutDevicePolicyBody {
  const copiedRules = policy.rules.map((r) => ({ folderId: r.folderId, mode: r.mode }));
  const preservedRootFiles: DriveStorageMode | null = policy.rootFiles ?? null;

  if (target.kind === 'root_files') {
    return {
      rules: copiedRules,
      rootFiles: mode,
    };
  }

  if (target.kind === 'album') {
    return {
      rules: copiedRules,
      rootFiles: preservedRootFiles,
      subscriptions: [{ kind: 'album', targetId: target.targetId, mode }],
    };
  }

  // target.kind === 'folder': update only this folder's own rule; deduplicate defensively
  // for this folderId while preserving order and all other rules (root, nested, unknown).
  const nextRules: PutDevicePolicyBody['rules'] = [];
  let replaced = false;
  for (const r of copiedRules) {
    if (r.folderId === target.folderId) {
      if (!replaced) {
        nextRules.push({ folderId: target.folderId, mode });
        replaced = true;
      }
    } else {
      nextRules.push(r);
    }
  }
  if (!replaced) {
    nextRules.push({ folderId: target.folderId, mode });
  }

  return {
    rules: nextRules,
    rootFiles: preservedRootFiles,
  };
}

/**
 * Applies a PUT policy body to a local policy snapshot using the hub's exact PUT semantics:
 * `rules` and `rootFiles` are replaced as a whole; `subscriptions` is applied pointwise
 * (absent -> unchanged, mode `'none'` -> delete that subscription).
 */
export function applyBodyToPolicy(
  policy: DriveDevicePolicy,
  body: PutDevicePolicyBody,
): DriveDevicePolicy {
  const nextRootFiles: DriveStorageMode | null =
    body.rootFiles !== undefined ? body.rootFiles : (policy.rootFiles ?? null);
  const nextRules = body.rules.map((r) => ({ folderId: r.folderId, mode: r.mode }));

  let nextSubscriptions = policy.subscriptions;
  if (body.subscriptions !== undefined) {
    const existing: DriveDeviceSubscription[] = (policy.subscriptions ?? []).map((s) => ({ ...s }));
    for (const change of body.subscriptions) {
      const idx = existing.findIndex(
        (s) => s.kind === change.kind && s.targetId === change.targetId,
      );
      if (change.mode === 'none') {
        if (idx >= 0) existing.splice(idx, 1);
      } else if (idx >= 0) {
        existing[idx] = { ...existing[idx]!, mode: change.mode };
      } else {
        existing.push({
          available: true,
          kind: change.kind,
          mode: change.mode,
          name: '',
          ownerName: null,
          readOnly: true,
          targetId: change.targetId,
        });
      }
    }
    nextSubscriptions = existing;
  }

  return nextSubscriptions !== undefined
    ? {
        defaultMode: policy.defaultMode,
        rootFiles: nextRootFiles,
        rules: nextRules,
        subscriptions: nextSubscriptions,
      }
    : {
        defaultMode: policy.defaultMode,
        rootFiles: nextRootFiles,
        rules: nextRules,
      };
}
