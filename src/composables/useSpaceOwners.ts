import { reactive } from 'vue';
import { isAuthenticated } from '../api/client';
import { sharedMountsApi } from '../api/sharedMounts';
import type { useI18n } from './useI18n';

/**
 * Who owns the Spaces that are not the user's own. The Space list carries only `ownerId`, so the
 * names come from one request for everything shared with the user (never one per Space) and from
 * whatever Space details are already loaded.
 */
const names = reactive(new Map<string, string>());
let asked = false;

type Owner = { id?: string | null; name?: string | null } | null | undefined;
export type OwnedSpace = { role?: string; ownerId?: string; owner?: Owner };

function learn(owner: Owner): void {
  if (owner?.id && owner.name) names.set(owner.id, owner.name);
}

async function ask(): Promise<void> {
  asked = true;
  try {
    const result = await sharedMountsApi.incoming();
    for (const item of [...(result?.items ?? []), ...(result?.pendingItems ?? [])]) learn(item.owner);
  } catch {
    asked = false; // asked again with the next list
  }
}

/** «Вы владелец» / «Владелец: Аня»; the hint of the mark, and part of the row's name. */
export function spaceOwnerLabel(mine: boolean, name: string | null | undefined, t: ReturnType<typeof useI18n>['t']): string {
  if (mine) return t('spaceOwnerYou');
  return t('spaceOwnerIs').replace('{name}', name || t('spaceOwnerUnknown'));
}
export function spaceOwnerInitials(name: string | null | undefined, max: number): string {
  return (name ?? '').trim().split(/\s+/).filter(Boolean).slice(0, max).map((word) => [...word][0]!.toLocaleUpperCase()).join('');
}

export function useSpaceOwners() {
  return {
    learn,
    /** Looks the names up once, and only when some Space has an owner nothing here can name. */
    ensure(spaces: readonly OwnedSpace[] | null | undefined): void {
      if (asked || !spaces || !isAuthenticated()) return;
      if (spaces.some((space) => space.role && space.role !== 'owner' && !space.owner?.name && !names.has(space.ownerId ?? ''))) void ask();
    },
    ownerNameOf: (space: OwnedSpace): string | null => space.owner?.name || names.get(space.ownerId ?? '') || null,
  };
}

/** Tests only. */
export function resetSpaceOwners(): void {
  names.clear();
  asked = false;
}
