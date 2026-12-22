/**
 * Custom filter facets for the Explorer search bar. A feed view («Доступные мне», `Spaces`)
 * hands its own groups to `ExplorerInlineSearch` instead of the Drive scope/type/tag filters,
 * so the topbar keeps ONE filter button for every screen.
 */
export interface SearchCustomFacetOption {
  key: string;
  label: string;
  count?: number;
  active: boolean;
}

export interface SearchCustomFacetGroup {
  key: string;
  label: string;
  /** Selecting an option clears the rest of the group (radio-like). Default: multi-toggle chips. */
  singleSelect?: boolean;
  options: SearchCustomFacetOption[];
}

/** What a feed view publishes to the topbar (`@facets` event; `null` when it unmounts). */
export interface FeedFacetsBinding {
  groups: SearchCustomFacetGroup[];
  toggle: (groupKey: string, optionKey: string) => void;
  reset: () => void;
  /** Objects left under the current search and filters. */
  results?: number;
}

export function countActiveFacetOptions(groups: readonly SearchCustomFacetGroup[]): number {
  return groups.reduce((sum, group) => sum + group.options.filter((option) => option.active).length, 0);
}
