# Переработка вкладки Spaces: контракты и границы файлов

## Требования владельца
1. В выбранном Space под верхней строкой и перед контентом — строка сведений о Space и действий над ним целиком, и в файлах, и в медиа. Из верхней строки убраны «участники» и имя Space с кнопкой назад.
2. Общая лента Spaces: прокрутка-шкала как в Галерее с метками групп текущей сортировки.
3. Плитки ленты — как обычные карточки Q хранилища: выделение, ПКМ, свой набор действий; отдельной строки с «Поделиться» нет.
4. Превью в Spaces и «Доступные мне» работают.
5. В Spaces, конкретном Space и «Доступные мне» — переключатель «лента / многоуровневое дерево папок».
6. «Доступные мне» — на верхнем уровне сайдбара рядом со Spaces; вкладка Spaces называется «Опубликованные».
7. «+» у Spaces в проводнике убран.
8. Теги фильтруют выбранный Space; фасеты разделов пересмотрены.

## Готовый фундамент
- `useExplorerLayoutPrefs()`: `spacesLayout` (`'feed' | 'tree'`), `setSpacesLayout(mode)`.
- `src/dashboard/feed-tree.ts`: `FeedTreeNode`.
- `src/composables/useCardPreviews.ts`: `{ load(sources), previewOf(key), onError(source) }`.
- `useI18n.ts`: якоря-комментарии по разделам; `spacesTab`, `feedLayout*`.

## Компоненты
| Файл | Props | Emits / expose |
|---|---|---|
| `dashboard/FeedLayoutToggle.vue` | `mode` | `update:mode` |
| `dashboard/FeedTreeView.vue` | `nodes: FeedTreeNode[]`, `selectedKeys: readonly string[]`, `previewOf?: (node) => string \| null`, `emptyText?: string` | `open(node)`, `update:selectedKeys(keys)`, `node-contextmenu(node, event)`, `children-loaded(nodes)`; expose `collapseAll()` |
| `composables/useFeedTree.ts` | `spaceChildren(spaceId)`, `qspaceFolderChildren(folderId)`, `yandexSourceChildren(spaceId, sourceId, subpath?)` → `Promise<FeedTreeNode<FeedTreeRaw>[]>`; `FeedTreeRaw = { item?: SpaceFeedItem; folderId?: string; yandexSourceId?: string; yandexSubpath?: string; spaceId?: string }` | |
| `dashboard/FeedScrubber.vue` | `groups: { key; label; count }[]`, `kind?: 'date' \| 'other'`, `root: HTMLElement \| null` (внутри него секции с `data-feed-group="<key>"`) | сам находит скролл-контейнер, сам прокручивает |
| `dashboard/SpaceInfoBar.vue` | `spaceId`, `mode: 'files' \| 'media'`, `refreshToken?: number` | `share(spaceId)`, `close`, `renamed`, `removed`, `add(event)`, `feedback(kind, msg)` |
| `DashboardSpacesOverview`, `DashboardShared` | `query`, `selectedKeys` | `update:selectedKeys`, `facets`, `feedback`; у Overview ещё `open-space`, `create-space`, `share` |
| `DashboardSpace` | + `layout: 'feed' \| 'tree'`, `resourceTags: ReadonlyMap<string, readonly string[]>` (ключ `<kind>:<id>`) | + `facets` |

Ключ выделения в Overview/Shared: `feed:<item.key>`, корень компонента несёт `data-feed-view`; клики внутри него компонент обрабатывает сам.
