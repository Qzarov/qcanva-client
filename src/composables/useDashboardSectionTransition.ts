import { onBeforeUnmount, ref, watch, type Ref } from 'vue';

import type { DashboardSection } from '../dashboard/navigation';

type FolderEntry = {
  id: string;
  parentId?: string | null;
};

type ReadonlyValue<T> = { readonly value: readonly T[] };

export function useDashboardSectionTransition(options: {
  activeSection: Ref<DashboardSection>;
  folders: ReadonlyValue<FolderEntry>;
  dashboardShell: Ref<HTMLElement | null>;
  galleryLocation: () => (string | null)[];
  /** The section of the bottom tab bar on a phone, -1 elsewhere. */
  tabIndex?: () => number;
}) {
  // Tabs lie side by side: the next one comes from its own side of the bar.
  if (options.tabIndex) {
    watch(options.tabIndex, (next, previous, onCleanup) => {
      const shell = options.dashboardShell.value;
      if (next < 0 || previous < 0 || !shell?.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
      const entrance = shell.animate([
        { opacity: 0, transform: `translateX(${next > previous ? 32 : -32}px)` },
        { opacity: 1, transform: 'none' },
      ], { duration: 320, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' });
      onCleanup(() => entrance.cancel());
    }, { flush: 'post' });
  }
  const navDirection = ref<'none' | 'forward' | 'back'>('none');
  if (import.meta.env.VITE_QSPACE_SECTION_MOTION_ENABLED === '1') {
    // Watch the destination only. Refreshing data or selecting the current page
    // must not restart the entrance, including inside the Media sidebar.
    const destination = () => {
      const section = options.activeSection.value;
      switch (section.kind) {
        case 'gallery': return JSON.stringify([section.kind, ...options.galleryLocation()]);
        case 'space': return JSON.stringify([section.kind, section.spaceId, section.folderId, section.yandexSourceId, section.yandexSubpath]);
        case 'folder': return 'folder:' + section.folderId;
        case 'yandex': return 'yandex:' + section.path;
        default: return section.kind;
      }
    };
    let tab = options.tabIndex?.() ?? -1;
    watch(destination, (_, __, onCleanup) => {
      const before = tab;
      tab = options.tabIndex?.() ?? -1;
      if (tab >= 0 && before >= 0 && tab !== before) return;
      const shell = options.dashboardShell.value;
      if (!shell?.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
      const entrance = shell.animate([
        { opacity: 0.35, transform: 'translateY(6px)' },
        { opacity: 1, transform: 'none' },
      ], { duration: 300, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
      onCleanup(() => entrance.cancel());
    }, { flush: 'post' });
    return { navDirection };
  }

  let navDirectionTimer: ReturnType<typeof setTimeout> | null = null;

  const sectionDepth = (section: DashboardSection) => {
    if (section.kind !== 'folder' || !section.folderId) return -1;
    const byId = new Map(options.folders.value.map((folder) => [folder.id, folder]));
    let depth = 0;
    let parentId = byId.get(section.folderId)?.parentId ?? null;
    const seen = new Set<string>();
    while (parentId && !seen.has(parentId)) {
      seen.add(parentId);
      depth += 1;
      parentId = byId.get(parentId)?.parentId ?? null;
    }
    return depth;
  };

  watch(options.activeSection, (next, previous) => {
    if (!previous || (next.kind !== 'folder' && previous.kind !== 'folder')) return;
    if (next.kind === 'folder' && previous.kind === 'folder' && next.folderId === previous.folderId) return;
    navDirection.value = next.kind === 'folder' && sectionDepth(next) >= sectionDepth(previous) ? 'forward' : 'back';
    if (navDirectionTimer) clearTimeout(navDirectionTimer);
    navDirectionTimer = setTimeout(() => { navDirection.value = 'none'; }, 450);
  });

  onBeforeUnmount(() => {
    if (navDirectionTimer) clearTimeout(navDirectionTimer);
  });

  return { navDirection };
}
