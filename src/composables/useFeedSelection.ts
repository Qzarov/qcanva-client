import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import type { FeedTreeNode } from '../dashboard/feed-tree';
import { selectRange, toggleSelection } from '../dashboard/selection';
import { isTouchInteraction, useTileLongPress } from './useTouchDevice';

/** Chips, links and buttons on a card act on their own: they neither select nor open it. */
const INTERACTIVE = '.card-manage, button, a, input, textarea, [data-card-chip], [data-author-contact-trigger]';
/** A click here is not a click on the feed's empty background. */
const KEEPS_SELECTION = `${INTERACTIVE}, [data-select-key], [data-explorer-table], [data-feed-tree], [data-explorer-context-menu], [data-floating-multiselect-bar]`;

export interface FeedSelectionOptions {
  /** The parent's selection; `undefined` = the feed keeps its own. */
  selectedKeys: () => readonly string[] | undefined;
  onChange: (keys: string[]) => void;
  /** Selection keys in on-screen order (duplicates allowed). */
  order: () => readonly string[];
}

export interface FeedMenuState<T> {
  open: boolean;
  x: number;
  y: number;
  target: T | null;
}

/**
 * Selection and the right-click menu of a feed («Spaces», «Доступные мне»),
 * with the same pointer rules as ordinary storage tiles.
 */
export function useFeedSelection<T = unknown>(options: FeedSelectionOptions) {
  const local = ref<string[]>([]);
  const anchor = ref('');
  const pulseToken = ref(0);
  const menu = reactive({ open: false, x: 0, y: 0, target: null }) as FeedMenuState<T>;

  const selection = computed<readonly string[]>(() => options.selectedKeys() ?? local.value);
  const selected = computed(() => new Set(selection.value));

  function set(keys: readonly string[]): void {
    const next = [...new Set(keys)];
    local.value = next;
    options.onChange(next);
  }
  const clear = () => { if (selection.value.length) set([]); };

  const longPress = useTileLongPress<string>({
    onLongPress: (key) => {
      anchor.value = key;
      set(toggleSelection(selection.value, key));
    },
  });

  const fromInteractive = (event: Event) => Boolean((event.target as HTMLElement | null)?.closest?.(INTERACTIVE));

  function onClick(event: MouseEvent, key: string, open: () => void): void {
    if (longPress.consumeSwallowNextClick() || fromInteractive(event)) return;
    if (isTouchInteraction(event)) {
      if (!selection.value.length) open();
      else {
        anchor.value = key;
        set(toggleSelection(selection.value, key));
      }
      return;
    }
    if (event.shiftKey) {
      event.preventDefault();
      const onScreen = [...new Set(options.order())];
      const from = onScreen.includes(anchor.value) ? anchor.value : selection.value.find((k) => onScreen.includes(k)) ?? key;
      anchor.value = from;
      set(selectRange(selection.value, onScreen, from, key));
      return;
    }
    anchor.value = key;
    set(event.ctrlKey || event.metaKey ? toggleSelection(selection.value, key) : [key]);
  }

  function onDblClick(event: MouseEvent, open: () => void): void {
    // A tap already opened it.
    if (fromInteractive(event) || isTouchInteraction(event)) return;
    open();
  }

  /**
   * Right click or `⋯`. On a multi-selection the vertical menu stays closed and the
   * floating bar is pulsed instead.
   */
  function openMenu(event: MouseEvent, key: string | null, target: T): void {
    if (longPress.ownsContextMenu(event)) return;
    if (key) {
      if (selection.value.includes(key) && selection.value.length > 1) {
        menu.open = false;
        pulseToken.value += 1;
        return;
      }
      if (!selection.value.includes(key)) {
        anchor.value = key;
        set([key]);
      }
    }
    let { clientX: x, clientY: y } = event;
    const trigger = (event.target as HTMLElement | null)?.closest?.('.card-manage, [data-menu-trigger]');
    if (trigger) {
      const rect = trigger.getBoundingClientRect();
      if (rect.width || rect.height) { x = Math.round(rect.right); y = Math.round(rect.bottom + 4); }
    }
    Object.assign(menu, { open: true, x, y, target });
  }

  /** The table selects rows; an object may have a row in several groups. */
  function setFromRows(rowKeys: readonly string[], currentRowKeys: readonly string[], keyOfRow: (rowKey: string) => string): void {
    const next = new Set(rowKeys);
    const added = rowKeys.filter((row) => !currentRowKeys.includes(row));
    const removed = currentRowKeys.filter((row) => !next.has(row));
    if (!added.length && removed.length === 1) {
      const gone = keyOfRow(removed[0]!);
      set(selection.value.filter((key) => key !== gone));
      return;
    }
    set(rowKeys.map(keyOfRow));
  }

  function onBackgroundClick(event: MouseEvent): void {
    if ((event.target as HTMLElement | null)?.closest?.(KEEPS_SELECTION)) return;
    clear();
  }

  function onEscape(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || event.defaultPrevented || menu.open) return;
    if (document.documentElement.dataset.topOverlay) return;
    clear();
  }
  onMounted(() => window.addEventListener('keydown', onEscape));
  onBeforeUnmount(() => window.removeEventListener('keydown', onEscape));

  /** Drop what is no longer on screen, so bulk actions never touch hidden objects. */
  function pruneTo(visible: () => ReadonlySet<string> | null): void {
    watch(visible, (keys) => {
      if (!keys) return;
      const next = selection.value.filter((key) => !key.startsWith('feed:') || keys.has(key));
      if (next.length !== selection.value.length) set(next);
    });
  }

  return {
    selection, selected, set, clear, onClick, onDblClick, openMenu, menu, pulseToken,
    longPress, setFromRows, onBackgroundClick, pruneTo,
  };
}

/** Nodes that a tree loaded on demand, by selection key. */
export function useLoadedTreeNodes<T>() {
  const loaded = new Map<string, FeedTreeNode<T>>();
  return {
    loaded,
    remember(nodes: readonly FeedTreeNode<T>[]) {
      for (const node of nodes) if (node.selectKey) loaded.set(node.selectKey, node);
    },
  };
}
