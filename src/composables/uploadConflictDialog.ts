import { computed, shallowRef } from 'vue';
import { driveApi, type UploadConflictInfo, type UploadConflictMode } from '../api/drive';

export type UploadConflictChoice = UploadConflictMode | 'cancel';

export interface UploadConflictDialogEntry {
  id: number;
  conflicts: UploadConflictInfo[];
  settle: (choice: UploadConflictChoice) => void;
}

export interface UploadPlanEntry {
  file: File;
  onConflict?: UploadConflictMode;
  replacedDoc?: boolean;
}

export interface ResolveUploadConflictsResult {
  cancelled: boolean;
  plan: UploadPlanEntry[];
}

const CHECK_CONFLICTS_MAX_NAMES = 500;

const queue = shallowRef<UploadConflictDialogEntry[]>([]);
let nextId = 0;

/** The active upload conflict prompt on screen, if any. */
export const currentUploadConflictDialog = computed<UploadConflictDialogEntry | null>(() => queue.value[0] ?? null);

/** Opens the upload conflict modal and resolves with the user's choice. */
export function promptUploadConflict(conflicts: UploadConflictInfo[]): Promise<UploadConflictChoice> {
  return new Promise<UploadConflictChoice>((resolve) => {
    const id = (nextId += 1);
    const entry: UploadConflictDialogEntry = {
      id,
      conflicts,
      settle: (choice) => {
        if (!queue.value.some((item) => item.id === id)) return;
        queue.value = queue.value.filter((item) => item.id !== id);
        resolve(choice);
      },
    };
    queue.value = [...queue.value, entry];
  });
}

/** Closes the active upload conflict modal as cancelled (Esc, backdrop, system Back). */
export function dismissUploadConflictDialog(): boolean {
  const entry = currentUploadConflictDialog.value;
  if (!entry) return false;
  entry.settle('cancel');
  return true;
}

/** Tests only: drops every queued upload conflict modal as cancelled. */
export function resetUploadConflictDialogs(): void {
  while (dismissUploadConflictDialog());
}

function defaultPlan(files: File[]): ResolveUploadConflictsResult {
  const seenLowers = new Set<string>();
  const plan: UploadPlanEntry[] = files.map((file) => {
    const lower = file.name.toLowerCase();
    if (lower && seenLowers.has(lower)) {
      return { file, onConflict: 'keep-both' };
    }
    if (lower) seenLowers.add(lower);
    return { file };
  });
  return { cancelled: false, plan };
}

/**
 * Checks whether any candidate upload filenames collide with active items in `folderId`,
 * prompts the user when collisions exist, and returns a per-file upload plan.
 */
export async function resolveUploadConflicts(
  folderId: string,
  files: File[],
): Promise<ResolveUploadConflictsResult> {
  if (files.length === 0) return { cancelled: false, plan: [] };
  if (typeof driveApi.checkUploadConflicts !== 'function') {
    return defaultPlan(files);
  }

  const seenNames = new Set<string>();
  const uniqueNames: string[] = [];
  for (const file of files) {
    const name = file.name;
    if (!name) continue;
    const lower = name.toLowerCase();
    if (seenNames.has(lower)) continue;
    seenNames.add(lower);
    uniqueNames.push(name);
  }
  if (uniqueNames.length === 0) return defaultPlan(files);

  const conflicts: UploadConflictInfo[] = [];
  try {
    for (let offset = 0; offset < uniqueNames.length; offset += CHECK_CONFLICTS_MAX_NAMES) {
      const chunk = uniqueNames.slice(offset, offset + CHECK_CONFLICTS_MAX_NAMES);
      const res = await driveApi.checkUploadConflicts(folderId, chunk);
      if (Array.isArray(res?.conflicts)) {
        conflicts.push(...res.conflicts);
      }
    }
  } catch {
    // Graceful fallback when running against an older hub or transient check error.
    return defaultPlan(files);
  }

  if (conflicts.length === 0) return defaultPlan(files);

  const choice = await promptUploadConflict(conflicts);
  if (choice === 'cancel') {
    return { cancelled: true, plan: [] };
  }

  const conflictByLower = new Map<string, UploadConflictInfo>();
  for (const conflict of conflicts) {
    if (conflict.name) conflictByLower.set(conflict.name.toLowerCase(), conflict);
    if (conflict.existingName) conflictByLower.set(conflict.existingName.toLowerCase(), conflict);
  }

  const replacedLowers = new Set<string>();
  const seenLowers = new Set<string>();

  const plan: UploadPlanEntry[] = files.map((file) => {
    const lower = file.name.toLowerCase();
    const alreadySeen = Boolean(lower && seenLowers.has(lower));
    if (lower) seenLowers.add(lower);

    const match = lower ? conflictByLower.get(lower) : undefined;
    if (!match) {
      return alreadySeen ? { file, onConflict: 'keep-both' } : { file };
    }
    if (choice === 'keep-both' || match.kind === 'read-only-doc') {
      return { file, onConflict: 'keep-both' };
    }
    if (lower && replacedLowers.has(lower)) {
      return { file, onConflict: 'keep-both' };
    }
    if (lower) replacedLowers.add(lower);
    return {
      file,
      onConflict: 'replace',
      replacedDoc: match.kind === 'text-document',
    };
  });

  return { cancelled: false, plan };
}
