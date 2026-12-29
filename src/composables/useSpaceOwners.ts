import type { useI18n } from './useI18n';

/** «Вы владелец» / «Владелец: Аня»; the hint of the mark, and part of the row's name. */
export function spaceOwnerLabel(mine: boolean, name: string | null | undefined, t: ReturnType<typeof useI18n>['t']): string {
  if (mine) return t('spaceOwnerYou');
  return t('spaceOwnerIs').replace('{name}', name || t('spaceOwnerUnknown'));
}
export function spaceOwnerInitials(name: string | null | undefined, max: number): string {
  return (name ?? '').trim().split(/\s+/).filter(Boolean).slice(0, max).map((word) => [...word][0]!.toLocaleUpperCase()).join('');
}
