# API Reference

All exports are from `'ngx-virtual-dnd'`. Setup rules, recipes, CSS classes, and keyboard behavior are in [SKILL.md](../SKILL.md); specialized topics (scroll insets, row recycling, testing, CDK migration) in [guides.md](guides.md).

## Contents

- [Components](#components): VdndSortableList, VirtualScrollContainerComponent, VdndVirtualViewport, VdndVirtualContent, VdndDragPreview, VdndPlaceholder, DragPlaceholderComponent
- [Directives](#directives): VdndDraggable, VdndDroppable, VdndGroup, VdndScrollable, VdndVirtualFor, VdndContentHeader
- [Events](#events): DragStartEvent, DropEvent, DragEndEvent, PlaceholderMoveEvent
- [Utilities](#utilities)
- [Services](#services): DragStateService, AutoScrollService, PositionCalculatorService, ElementCloneService, KeyboardDragService, OverlayContainerService
- [Configuration Types](#configuration-types)
- [Strategies](#strategies)
- [Tokens](#tokens)
- [Constants](#constants)

## Components

### VdndSortableList

**Selector:** `vdnd-sortable-list`

High-level component combining droppable, virtual scroll, and placeholder in one element. Default choice for most use cases. The element scrolls its rows: give it a CSS height, and no `overflow`. It is a `vdnd-virtual-viewport` too and also takes its `contentOffset` and `scrollContainerId`.

**Inputs:**

| Input | Type | Default | Required | Description |
|-------|------|---------|----------|-------------|
| `droppableId` | `string` | generated | No | Unique ID for this list |
| `items` | `T[]` | - | Yes | Array of items to render |
| `itemHeight` | `number` | - | Yes | Item height in pixels (exact for fixed, estimate for dynamic) |
| `itemIdFn` | `(item: T) => string` | - | Yes | Returns each item's ID. Must equal the `vdndDraggable` value rendered for that item |
| `itemTemplate` | `TemplateRef<VirtualForContext<T>>` | - | Yes | Template for rendering each item; its root element should carry `[vdndDraggable]` |
| `dynamicItemHeight` | `boolean` | `false` | No | Enable auto-measured variable heights |
| `droppableData` | `unknown` | `undefined` | No | Custom data attached to this droppable (available in `DropDestination.data`) |
| `disabled` | `boolean` | `false` | No | Disable dropping into this list (forwarded to its droppable). Items can still be dragged out; disable the draggables too for a read-only list |
| `overscan` | `number` | `3` | No | Number of items to render beyond visible viewport |
| `recycleRows` | `boolean` | `false` | No | Render rows that scroll in with the views of rows that scroll out. Their components are not re-created (`ngOnInit` runs once) and unbound state carries over, so rows must render only from their item |
| `autoScrollEnabled` | `boolean` | `true` | No | Enable edge auto-scrolling during drag |
| `autoScrollConfig` | `Partial<AutoScrollConfig>` | `{}` | No | Auto-scroll configuration |
| `scrollInsetTop` | `number` | `0` | No | Height (px) of content pinned over the top of the rows (e.g. an overlaid header); the rows start below it. See VdndScrollable |
| `scrollInsetBottom` | `number` | `0` | No | Height (px) of content pinned over the bottom of the rows; the last row scrolls clear of it |
| `constrainToContainer` | `boolean` | `false` | No | Clamp drag preview and drop position to container boundaries |

**Outputs:**

| Output | Type | Description |
|--------|------|-------------|
| `itemDrop` | `DropEvent` | Item dropped into this list (fires on the destination list only) |
| `placeholderMove` | `PlaceholderMoveEvent` | Placeholder moved within this list during a drag (every item displacement) |

**Public Methods** (access via `viewChild(VdndSortableList)`):

| Method | Signature | Description |
|--------|-----------|-------------|
| `scrollToIndex` | `(index: number) => void` | Scroll an item to the top of the list, at once even where the CSS scrolls smoothly. Goes by the items the list renders next, so call it right after changing them. The row is there after that render: focus it in `afterNextRender()` |
| `scrollTo` | `(options: ScrollToOptions) => void` | Scroll to a position in px |
| `scrollBy` | `(delta: number) => void` | Scroll by a distance in px |

---

### VirtualScrollContainerComponent

**Selector:** `vdnd-virtual-scroll`

Low-level virtual scroll container. Use with `VdndDroppable` for custom layouts.

**Inputs:**

| Input | Type | Default | Required | Description |
|-------|------|---------|----------|-------------|
| `items` | `T[]` | - | Yes | Array of items to render |
| `itemHeight` | `number` | - | Yes | Item height in pixels |
| `itemIdFn` | `(item: T) => string` | - | Yes | Returns each item's ID. Must equal the `vdndDraggable` value rendered for that item |
| `itemTemplate` | `TemplateRef<VirtualScrollItemContext<T>>` | - | Yes | Template for rendering each item |
| `droppableId` | `string` | inherited | No | Defaults to the enclosing `vdndDroppable` ID |
| `scrollContainerId` | `string` | `undefined` | No | ID for auto-scroll registration |
| `autoScrollEnabled` | `boolean` | `true` | No | Enable edge auto-scrolling |
| `autoScrollConfig` | `Partial<AutoScrollConfig>` | `{}` | No | Auto-scroll configuration |
| `scrollInsetTop` | `number` | `0` | No | Height (px) of content pinned over the top of the rows (e.g. an overlaid header); the rows start below it. See VdndScrollable |
| `scrollInsetBottom` | `number` | `0` | No | Height (px) of content pinned over the bottom of the rows; the last row scrolls clear of it |
| `dynamicItemHeight` | `boolean` | `false` | No | Enable auto-measured variable heights |
| `containerHeight` | `number` | `undefined` | No | Container height in pixels. Without it, give the element a CSS height (measured via ResizeObserver) |
| `overscan` | `number` | `3` | No | Items to render beyond visible viewport |
| `recycleRows` | `boolean` | `false` | No | Render rows that scroll in with the views of rows that scroll out (see `vdnd-sortable-list`) |
| `stickyItemIds` | `string[]` | `[]` | No | IDs of rows to keep mounted offscreen, for example a focused editor |
| `autoStickyDraggedItem` | `boolean` | `true` | No | Auto-stick dragged item during drag |

**Outputs:** None

**Public Methods** (access via `viewChild(VirtualScrollContainerComponent)`):

| Method | Signature | Description |
|--------|-----------|-------------|
| `scrollTo` | `(position: number) => void` | Scroll to absolute position |
| `scrollToIndex` | `(index: number) => void` | Scroll an item to the top of the list, at once even where the CSS scrolls smoothly. Goes by the items the list renders next, so call it right after changing them. The row is there after that render: focus it in `afterNextRender()` |
| `scrollBy` | `(delta: number) => void` | Scroll by relative delta |
| `getScrollTop` | `() => number` | Get current scroll position. Not a signal: to show it in a template, listen for `scroll` |
| `getScrollHeight` | `() => number` | Get total scroll height |

---

### VdndVirtualViewport

**Selector:** `vdnd-virtual-viewport`

Self-scrolling viewport for `*vdndVirtualFor` content, positioned with a single GPU-accelerated transform. Needs a height (CSS). Children using `*vdndVirtualFor` inherit its `itemHeight` and `dynamicItemHeight`. Provides `VDND_VIRTUAL_VIEWPORT` and `VDND_SCROLL_CONTAINER` tokens. For drag and drop, put `vdndDroppable` on the viewport element, or on an element around it to make all of that the drop target (one viewport per droppable).

```html
<vdnd-virtual-viewport [itemHeight]="50" style="height: 400px">
  <ng-container *vdndVirtualFor="let item of items(); itemIdFn: getItemId">
    <div class="item">{{ item.name }}</div>
  </ng-container>
</vdnd-virtual-viewport>
```

**Inputs:**

| Input | Type | Default | Required | Description |
|-------|------|---------|----------|-------------|
| `itemHeight` | `number` | - | Yes | Item height in pixels |
| `dynamicItemHeight` | `boolean` | `false` | No | Enable dynamic heights |
| `contentOffset` | `number` | `0` | No | Space (px) reserved above the items, e.g. for a header |
| `scrollContainerId` | `string` | `undefined` | No | ID for auto-scroll registration |
| `autoScrollEnabled` | `boolean` | `true` | No | Enable edge auto-scrolling |
| `autoScrollConfig` | `Partial<AutoScrollConfig>` | `{}` | No | Auto-scroll configuration |
| `scrollInsetTop` | `number` | `0` | No | Height (px) of content pinned over the top of the rows (e.g. an overlaid header); the rows start below it, or `contentOffset` down when that is more. See VdndScrollable |
| `scrollInsetBottom` | `number` | `0` | No | Height (px) of content pinned over the bottom of the rows; the last row scrolls clear of it |

**Outputs:** None

---

### VdndVirtualContent

**Selector:** `vdnd-virtual-content`

Virtual content for external scroll containers (page-level scroll). Must be placed inside a `vdndScrollable` element. Projects an optional `[vdndContentHeader]` above the items. Provides `VDND_VIRTUAL_VIEWPORT` and `VDND_SCROLL_CONTAINER` tokens.

**Inputs:**

| Input | Type | Default | Required | Description |
|-------|------|---------|----------|-------------|
| `itemHeight` | `number` | - | Yes | Item height in pixels |
| `contentOffset` | `number` | `0` | No | Manual content offset (with a `vdndContentHeader`, where the rows start is measured instead) |
| `dynamicItemHeight` | `boolean` | `false` | No | Enable dynamic heights |

**Outputs:** None

---

### VdndDragPreview

**Selector:** `vdnd-drag-preview`

Renders the dragged item preview, at the pointer or on the target slot of a keyboard drag. Teleports its host into a body-level `div.vdnd-overlay-container` to escape ancestor CSS transforms (ancestor-dependent selectors stop matching). Use `provideVdndPreviewTopLayer(true)` at the drag source to enable the browser's top layer. Without `previewTemplate` it shows a styled clone of the dragged element. The preview box is sized to the dragged element, and is `inert` and `aria-hidden="true"` (default and custom previews alike: no focus, nothing for screen readers). With `VDND_ANIMATION_CONFIG` it stays up after a drop or cancel to play the drop animation (class `vdnd-drag-preview-dropping`).

**Required** — place once in your template.

**Inputs:**

| Input | Type | Default | Required | Description |
|-------|------|---------|----------|-------------|
| `previewTemplate` | `TemplateRef<DragPreviewContext<T>>` | `undefined` | No | Custom preview template (skips the element clone) |
| `cursorOffset` | `{ x: number; y: number }` | `{ x: 8, y: 8 }` | No | Fallback offset used only when no grab offset is known. Pointer and keyboard drags always set one, so the preview normally keeps the grab point under the pointer |

**Outputs:** None

---

### VdndPlaceholder

**Selector:** `vdnd-placeholder`

Standalone drop-position indicator you can render yourself (host class `vdnd-placeholder`). **Not** used by the built-in lists — they render `DragPlaceholderComponent`; style that via `.vdnd-drag-placeholder`.

**Inputs:**

| Input | Type | Default | Required | Description |
|-------|------|---------|----------|-------------|
| `height` | `number` | `50` | No | Placeholder height in pixels |
| `template` | `TemplateRef<PlaceholderContext>` | `undefined` | No | Custom placeholder template |

**Outputs:** None

---

### DragPlaceholderComponent

**Selector:** `vdnd-drag-placeholder`

Empty placeholder rendered at the drop position in the target list during drag, sized to the dragged item. Rendered automatically by `vdnd-virtual-scroll` (hence `vdnd-sortable-list`); `*vdndVirtualFor` inserts an equivalent `div` with the same classes. Host classes: `vdnd-drag-placeholder vdnd-drag-placeholder-visible`.

**Inputs:**

| Input | Type | Default | Required | Description |
|-------|------|---------|----------|-------------|
| `itemHeight` | `number` | - | Yes | Height of the placeholder in pixels |

**Outputs:** None

---

## Directives

### VdndDraggable

**Selector:** `[vdndDraggable]`

Makes an element draggable via mouse, touch, or keyboard.

**Inputs:**

| Input | Type | Default | Required | Description |
|-------|------|---------|----------|-------------|
| `vdndDraggable` | `string` | - | Yes | Draggable ID. Unique across all lists; must equal the list's `itemIdFn` value for the item |
| `vdndDraggableData` | `T` | `undefined` | No | Custom data (in `DragStartEvent`/`DragEndEvent`/`DropSource` `data` and as the preview template's `$implicit`) |
| `disabled` | `boolean` | `false` | No | Disable dragging |
| `dragHandle` | `string` | `undefined` | No | CSS selector; only presses inside a matching element within the item start a drag (a matching ancestor doesn't count). Controls inside the item never start a drag; see SKILL.md, Controls inside items |
| `dragThreshold` | `number` | `5` | No | Minimum distance (px) before drag starts |
| `dragDelay` | `number` | `0` | No | Hold time (ms) before a drag can start. Moving past `dragThreshold` earlier aborts the attempt. Keep the row's size and position stable when styling `vdnd-drag-pending`. |
| `lockAxis` | `'x' \| 'y' \| null` | `null` | No | Freeze one axis: `'x'` = X frozen (vertical-only), `'y'` = Y frozen (horizontal-only). Opposite of CDK's `cdkDragLockAxis`. |

**Outputs:**

| Output | Type | Description |
|--------|------|-------------|
| `dragStart` | `DragStartEvent<T>` | Drag operation started |
| `dragEnd` | `DragEndEvent<T>` | Drag operation ended, dropped or not (see `destinationIndex`) |

---

### VdndDroppable

**Selector:** `[vdndDroppable]`

Marks an element as a drop target.

**Inputs:**

| Input | Type | Default | Required | Description |
|-------|------|---------|----------|-------------|
| `vdndDroppable` | `string` | generated | No | Bare attribute or a unique list ID |
| `vdndDroppableData` | `unknown` | `undefined` | No | Custom data (available in `DropDestination.data`) |
| `disabled` | `boolean` | `false` | No | Disable dropping. Excluded from pointer hit-testing and keyboard cross-list navigation; releasing over it fires no `itemDrop` and yields `dragEnd` with `destinationIndex: null` |
| `autoScrollEnabled` | `boolean` | `true` | No | Enable edge auto-scrolling |
| `autoScrollConfig` | `Partial<AutoScrollConfig>` | `{}` | No | Auto-scroll configuration |
| `constrainToContainer` | `boolean` | `false` | No | Clamp drag preview and drop position to the nearest `vdndScrollable` ancestor (or this element) |

**Outputs:**

| Output | Type | Description |
|--------|------|-------------|
| `itemDrop` | `DropEvent` | Item dropped into this droppable (destination only; at release, right after the item's `dragEnd`) |
| `placeholderMove` | `PlaceholderMoveEvent` | Placeholder moved within this droppable during a drag (every item displacement) |

**Public Methods** (for a droppable that is its own scroll container; access via `viewChild(VdndDroppable)`):

| Method | Signature | Description |
|--------|-----------|-------------|
| `scrollBy` | `(delta: number) => void` | Scroll the element by `delta` px |
| `getScrollTop` | `() => number` | The element's `scrollTop` |
| `getScrollHeight` | `() => number` | The element's `scrollHeight` |
| `getElement` | `() => HTMLElement` | The droppable's element |

---

### VdndGroup

**Selector:** `[vdndGroup]`

Names the group (`VDND_GROUP_TOKEN`) of the lists inside it, or of the list it is on. Lists of the same group exchange items, also across components. A list with no `vdndGroup` on it or around it keeps its items to itself.

An item belongs to the group of the list it is in, wherever its template is declared. An item in no list goes by the `vdndGroup` on it or around its template. On an item that is a list too, `vdndGroup` names the group of that list, and the item goes by the one around it.

**Inputs:**

| Input | Type | Default | Required | Description |
|-------|------|---------|----------|-------------|
| `vdndGroup` | `string` | - | Yes | Group name |

**Outputs:** None

---

### VdndScrollable

**Selector:** `[vdndScrollable]`

Marks a scrollable element (it must have `overflow: auto`/`scroll` and a height) as the scroll container for `vdnd-virtual-content` or `*vdndVirtualFor`, and registers it for auto-scroll. Adds class `vdnd-scrollable` and `overflow-anchor: none`. Provides `VDND_SCROLL_CONTAINER` token. A `*vdndVirtualFor` used directly inside it sets `position: relative` on it when it is not positioned.

**Inputs:**

| Input | Type | Default | Required | Description |
|-------|------|---------|----------|-------------|
| `scrollContainerId` | `string` | `undefined` | No | ID for auto-scroll registration |
| `autoScrollEnabled` | `boolean` | `true` | No | Enable edge auto-scrolling |
| `autoScrollConfig` | `Partial<AutoScrollConfig>` | `{}` | No | Auto-scroll configuration |
| `scrollInsetTop` | `number` | `0` | No | Height (px) of content pinned over the top edge (e.g. a sticky header inside it) |
| `scrollInsetBottom` | `number` | `0` | No | Height (px) of content pinned over the bottom edge (e.g. a sticky footer inside it) |

The consumer measures the insets, from the element's border box; they are re-read mid-drag when they change. During a drag, the element counts as the part between them (constraint, auto-scroll edges, hit-testing, keyboard reveal; lists in nested scroll containers too). Adds `data-scroll-inset-top` / `data-scroll-inset-bottom` while non-zero. `vdnd-sortable-list`, `vdnd-virtual-scroll` and `vdnd-virtual-viewport` take the same two inputs for content overlaid on their own rows. Details: [guides.md](guides.md#sticky-headers-and-scroll-insets).

**Outputs:** None

---

### VdndVirtualFor

**Selector:** `[vdndVirtualFor][vdndVirtualForOf]` (used as `*vdndVirtualFor`)

Structural directive that renders only the visible items. Must be inside `vdnd-virtual-viewport`, `vdnd-virtual-content`, or a `vdndScrollable` element.

- Inside a viewport component it inherits `itemHeight` / `dynamicItemHeight`; directly inside `vdndScrollable` it needs `itemHeight` (falls back to 50 with a dev-mode warning).
- `droppableId` is inherited from an enclosing `vdndDroppable`. `itemIdFn` must return the item's `vdndDraggable` ID.
- Directly inside `vdndScrollable` it positions each row and the drag placeholder absolutely (the rows after the placeholder move down by its height), and sets `position: relative` on the `vdndScrollable` element when neither it nor an element between it and the rows is positioned, so the rows scroll with it.

**Microsyntax:**

```html
*vdndVirtualFor="let item of items(); itemIdFn: getItemId; itemHeight: 50; overscan: 3"
```

**Inputs:**

| Input | Microsyntax Key | Type | Default | Required | Description |
|-------|----------------|------|---------|----------|-------------|
| `vdndVirtualForOf` | `of` | `T[]` | - | Yes | Array of items |
| `vdndVirtualForItemIdFn` | `itemIdFn` | `(item: T) => string` | - | Yes | Returns each item's ID. Must equal the `vdndDraggable` value rendered for that item |
| `vdndVirtualForItemHeight` | `itemHeight` | `number` | inherited | No* | Item height. *Required when not inside a viewport component |
| `vdndVirtualForOverscan` | `overscan` | `number` | `3` | No | Overscan buffer |
| `vdndVirtualForRecycleRows` | `recycleRows` | `boolean` | `false` | No | Render rows that scroll in with the views of rows that scroll out (see `vdnd-sortable-list`) |
| `vdndVirtualForStickyItemIds` | `stickyItemIds` | `readonly string[]` | `[]` | No | IDs of items whose rows to keep mounted offscreen, for example one with an open editor |
| `vdndVirtualForDroppableId` | `droppableId` | `string` | inherited | No | Droppable ID (inherited from parent) |
| `vdndVirtualForDynamicItemHeight` | `dynamicItemHeight` | `boolean` | `false` | No | Enable dynamic heights (inherited from parent viewport) |

**Template Context (`VirtualForContext<T>`):**

| Variable | Type | Description |
|----------|------|-------------|
| `$implicit` | `T` | Current item |
| `index` | `number` | Item index in the full list |
| `first` | `boolean` | Whether it is the first item of the list |
| `last` | `boolean` | Whether it is the last item of the list |
| `count` | `number` | Total item count |

**Public Methods** (access via `viewChild(VdndVirtualFor)`):

| Method | Signature | Description |
|--------|-----------|-------------|
| `scrollToIndex` | `(index: number) => void` | Scroll an item to the top of the scroll container (below its `scrollInsetTop`), at once even where the CSS scrolls smoothly. Goes by the items the list renders next, so call it right after changing them. The row is there after that render: focus it in `afterNextRender()` |

---

### VdndContentHeader

**Selector:** `[vdndContentHeader]`

Marks a projected header inside `VdndVirtualContent`. Where the rows start below it is measured (the header's margins and anything above it in the scroll container, such as padding, count) and used as the content offset; re-measured when the header or the scroll container resizes.

**Inputs:** None
**Outputs:** None

---

## Events

`DragStartEvent.sourceIndex` records the zero-based index at pickup. `DragEndEvent.sourceIndex` and `DropEvent.source.index` report the item's last tracked index in the source list, which can change during the drag.

`data` in an item's own events has the type of its `vdndDraggableData`: with `[vdndDraggableData]="task"`, `(dragStart)` emits a `DragStartEvent<Task>`. In the events of a list it is `unknown`, because the item can come from any list of the group. `DropEvent` takes no type argument.

### DragStartEvent

```typescript
interface DragStartEvent<T = unknown> {
  draggableId: string;
  sourceDroppableId: string;
  sourceIndex: number;
  data: T;
  position: CursorPosition;
}
```

### DropEvent

```typescript
interface DropEvent {
  source: DropSource;
  destination: DropDestination;
}

interface DropSource {
  draggableId: string;
  droppableId: string;
  index: number;
  data?: unknown;
}

interface DropDestination {
  droppableId: string;
  index: number;         // final insertion index, after removal from the source
  data?: unknown;        // the droppable's vdndDroppableData / droppableData
}
```

### DragEndEvent

```typescript
interface DragEndEvent<T = unknown> {
  draggableId: string;
  data: T;
  cancelled: boolean;
  sourceDroppableId: string;
  sourceIndex: number;
  destinationDroppableId: string | null;
  destinationIndex: number | null;
}
```

`destinationDroppableId` and `destinationIndex` are `null` when nothing was dropped:

- a **cancelled** drag: Escape, Tab during a keyboard drag, the window losing focus, the page being hidden, a mouse release the page never saw (over a cross-origin iframe; cancelled on the next mouse move) or a system `touchcancel` during a pointer drag, or the dragged item removed from its list mid-drag (or its draggable destroyed);
- a release outside every droppable, or over a disabled one;
- a keyboard drop into a droppable disabled or hidden (`display: none`, `visibility: hidden`) after the drag moved into it.

A non-`null` value pairs with an `itemDrop` event on the destination. `cancelled` is `true` only in the first case, so branch on `destinationIndex === null` to detect "no drop".

### PlaceholderMoveEvent

```typescript
interface PlaceholderMoveEvent {
  draggableId: string;
  sourceDroppableId: string;
  droppableId: string;           // the droppable the placeholder moved within
  previousIndex: number | null;  // null when the placeholder just entered this droppable
  currentIndex: number;
  data?: unknown;                // the dragged item's vdndDraggableData
}
```

Indexes use the `DropEvent.destination.index` convention (where the item would land if dropped now). Emitted on every placeholder move inside the droppable, including entering it; not emitted for the initial pick-up (placeholder in the item's own slot) or when the placeholder leaves. For the first move in the source list, `previousIndex` is the item's source index. Typical use: haptic feedback.

---

## Utilities

```typescript
function moveItem<T>(
  event: DropEvent,
  lists: Record<string, WritableSignal<T[]>>,
): void;

function reorderItems<T>(
  event: DropEvent,
  list: WritableSignal<T[]>,
): void;

function applyMove<T>(
  event: DropEvent,
  lists: Record<string, T[]>,
): Record<string, T[]>;

function isNoOpDrop(event: DropEvent): boolean;

function insertAt<T>(list: T[], item: T, index: number): T[];

function removeAt<T>(list: T[], index: number): T[];
```

- `moveItem` does nothing (dev-mode warning) if either droppable ID is missing from `lists` or the source item doesn't exist. Same-list drops delegate to `reorderItems`.
- `reorderItems` handles same-list drops only; it does nothing (dev-mode warning) if the source item doesn't exist.
- `applyMove` returns a shallow copy of `lists` with new arrays for the source/destination entries; a destination missing from `lists` gets a new array (a `groupBy` record has no key for an empty list). If the source list or item doesn't exist, a shallow copy with the original arrays (dev-mode warning).
- `isNoOpDrop` is `true` when source and destination droppable and index are equal.

---

## Services

### DragStateService

**Injectable:** `providedIn: 'root'` (singleton)

**Readonly Signals:**

| Signal | Type |
|--------|------|
| `isDragging` | `Signal<boolean>` |
| `draggedItem` | `Signal<DraggedItem \| null>` |
| `draggedItemId` | `Signal<string \| null>` |
| `sourceDroppableId` | `Signal<string \| null>` |
| `sourceIndex` | `Signal<number \| null>` |
| `activeDroppableId` | `Signal<string \| null>` |
| `placeholderIndex` | `Signal<number \| null>` |
| `cursorPosition` | `Signal<CursorPosition \| null>` — pointer position; in a keyboard drag the item's top-left corner in the target slot, `null` while that is scrolled out of view |
| `grabOffset` | `Signal<GrabOffset \| null>` |
| `initialPosition` | `Signal<CursorPosition \| null>` |
| `lockAxis` | `Signal<'x' \| 'y' \| null>` |
| `isKeyboardDrag` | `Signal<boolean>` |
| `keyboardTargetIndex` | `Signal<number \| null>` |
| `wasCancelled` | `Signal<boolean>` — whether the last drag was cancelled |
| `endedDragState` | `Signal<DragState \| null>` — snapshot taken just before the last drag's state was reset |

### AutoScrollService

**Injectable:** `providedIn: 'root'` (singleton)

Controls edge auto-scrolling during drag operations. Usually configured via component inputs rather than used directly.

**Key Methods:**

| Method | Signature | Description |
|--------|-----------|-------------|
| `registerContainer` | `(id, element, config?) => void` | Register a scroll container for auto-scroll |
| `unregisterContainer` | `(id, element?) => void` | Unregister the scroll containers with this ID, or only `element` |
| `startMonitoring` | `(onScroll?) => void` | Start monitoring cursor position for auto-scroll |
| `stopMonitoring` | `() => void` | Stop monitoring |
| `isScrolling` | `() => boolean` | Whether auto-scroll is currently active |
| `getScrollDirection` | `() => { x: number; y: number }` | Current scroll direction |

### PositionCalculatorService

**Injectable:** `providedIn: 'root'` (singleton)

Internal service for DOM hit-testing and drop position calculation. Exported for advanced customization. Its droppable lookups (`findDroppableAtPoint`, `getDroppableById`, `findAdjacentDroppable`) only see droppables rendered with `vdndDroppable`, which register themselves; an element that merely carries `data-droppable-*` attributes is ignored. Droppables and draggables inside open shadow roots are found too: the lookups that walk up from an element continue from a shadow root to its host.

**Key Methods:**

| Method | Signature | Description |
|--------|-----------|-------------|
| `findDroppableAtPoint` | `(x, y, groupName) => HTMLElement \| null` | Find droppable element at cursor position |
| `findDraggableAtPoint` | `(x, y, draggedElement) => HTMLElement \| null` | Find draggable element at cursor position, including one inside an open shadow root |
| `getDroppableId` | `(element) => string \| null` | Get droppable ID from element's data attribute |
| `calculateDropIndex` | `(scrollTop, cursorY, containerTop, itemHeight, totalItems) => number` | Fixed-height index math: `floor((cursorY - containerTop + scrollTop) / itemHeight)`, clamped to `[0, totalItems]` |
| `refreshCandidates` | `() => void` | Re-read the active drag's candidate droppables (picks up droppables added/removed mid-drag). Runs automatically when a droppable registers or unregisters; exposed as a manual escape hatch |

### ElementCloneService

**Injectable:** `providedIn: 'root'` (singleton)

Internal service for cloning DOM elements for drag previews. Exported for advanced customization.

**Key Methods:**

| Method | Signature | Description |
|--------|-----------|-------------|
| `cloneElement` | `(source: HTMLElement) => HTMLElement` | Deep-clone an element with its computed styles inlined, for use as drag preview. The clone root drops its own placement (margin, `top`/`right`/`bottom`/`left`, translation; `absolute`/`fixed`/`sticky` becomes `relative`) so it fills the preview box from its origin. The clone is presentation only: `tabindex` becomes `-1`, interactive elements (the root too) get `pointer-events: none` but stay enabled (no `:disabled` look), `form` attributes are removed, and the root gets `inert` and `aria-hidden="true"`. `id` attributes and Angular's style scoping attributes (`_nghost-*`, `_ngcontent-*`) are kept, so the item's component styles apply to the clone (not rules through its ancestors, such as `:host .card` in the list's component), and the document has duplicate IDs while it is shown |

### KeyboardDragService

**Injectable:** `providedIn: 'root'` (singleton)

Internal service for keyboard drag state management. Exported for advanced customization.

### OverlayContainerService

**Injectable:** `providedIn: 'root'` (singleton)

Internal service for managing the body-level overlay container used by `VdndDragPreview`. Exported for advanced customization.

---

## Configuration Types

### AutoScrollConfig

```typescript
interface AutoScrollConfig {
  threshold: number;   // Distance from edge to start scrolling (px). Default: 50
  maxSpeed: number;    // Maximum scroll speed in pixels per 60fps frame. Default: 15
  accelerate: boolean; // Accelerate based on distance from edge. Default: true
}
```

### DragPreviewContext

```typescript
interface DragPreviewContext<T = unknown> {
  $implicit: T;
  draggableId: string;
  droppableId: string;
}
```

### PlaceholderContext

```typescript
interface PlaceholderContext {
  $implicit: number; // height in pixels
  height: number;    // height in pixels
}
```

### VirtualScrollItemContext

```typescript
interface VirtualScrollItemContext<T> {
  $implicit: T;
  index: number;
  isSticky: boolean;
}
```

### VirtualForContext

```typescript
interface VirtualForContext<T> {
  $implicit: T;
  index: number;
  first: boolean;
  last: boolean;
  count: number;
}
```

### DraggedItem

```typescript
interface DraggedItem {
  draggableId: string;
  droppableId: string;
  element: HTMLElement;
  clonedElement?: HTMLElement;
  previewTopLayer?: boolean;
  height: number;
  width: number;
  data?: unknown;
}
```

### CursorPosition

```typescript
interface CursorPosition {
  x: number;
  y: number;
}
```

### GrabOffset

```typescript
interface GrabOffset {
  x: number;
  y: number;
}
```

### DragState

```typescript
interface DragState {
  isDragging: boolean;
  draggedItem: DraggedItem | null;
  sourceDroppableId: string | null;
  sourceIndex: number | null;
  activeDroppableId: string | null;
  placeholderIndex: number | null;
  cursorPosition: CursorPosition | null;
  grabOffset: GrabOffset | null;
  initialPosition: CursorPosition | null;
  lockAxis: 'x' | 'y' | null;
  isKeyboardDrag: boolean;
  keyboardTargetIndex: number | null;
}
```

---

## Strategies

### VirtualScrollStrategy (Interface)

```typescript
interface VirtualScrollStrategy {
  readonly version: Signal<number>;
  getTotalHeight(itemCount: number): number;
  getFirstVisibleIndex(scrollTop: number): number;
  getVisibleCount(startIndex: number, containerHeight: number): number;
  getOffsetForIndex(index: number): number;
  getItemHeight(index: number): number;
  setMeasuredHeight(key: unknown, height: number): void;
  setItemKeys(keys: unknown[]): void;
  setExcludedIndex(index: number | null): void;
  findIndexAtOffset(offset: number): number;
  getItemCount(): number;
}
```

### FixedHeightStrategy

```typescript
class FixedHeightStrategy implements VirtualScrollStrategy {
  constructor(itemHeight: number);
}
```

Used by default when `dynamicItemHeight` is not set. Zero overhead — pure `index * itemHeight` math.

### DynamicHeightStrategy

```typescript
class DynamicHeightStrategy implements VirtualScrollStrategy {
  constructor(estimatedHeight: number);
}
```

Used when `dynamicItemHeight` is `true`. Auto-measures items via ResizeObserver. Uses prefix sums and binary search for O(log N) lookups.

---

## Tokens

### VDND_SCROLL_CONTAINER

```typescript
const VDND_SCROLL_CONTAINER: InjectionToken<VdndScrollContainer>;

interface VdndScrollContainer {
  readonly nativeElement: HTMLElement;
  scrollTop(): number;
  containerHeight(): number;
  scrollTo(options: ScrollToOptions): void;
}
```

Provided by: `VdndVirtualViewport`, `VdndVirtualContent`, `VdndScrollable`

In a scroll container of your own, `scrollTo()` must update `scrollTop()` before it returns (`el.scrollTo(options); this.scrollTop.set(el.scrollTop)`): then `scrollToIndex()` has the row there for the next `afterNextRender()`. When `scrollTop()` only follows the `scroll` event, the row comes a frame later.

`scrollTop()` is the rendered scroll position (reactive): the built-in containers commit it in the scroll event, after a move of 5px or more, so it can lag the scrolling element. Read that element's `scrollTop` for a position to compute from: `nativeElement` for `VdndVirtualViewport` and `VdndScrollable`. `VdndVirtualContent`'s host does not scroll and its `scrollTop()` is relative to where its list starts: use the parent scroll container's element `scrollTop` minus the content offset, clamped at 0. The same holds for `VdndVirtualViewportContext.scrollTop()`.

### VDND_VIRTUAL_VIEWPORT

```typescript
const VDND_VIRTUAL_VIEWPORT: InjectionToken<VdndVirtualViewportContext>;

interface VdndVirtualViewportContext {
  scrollTop(): number;
  containerHeight(): number;
  itemHeight(): number;
  contentOffset(): number;
  readonly nativeElement: HTMLElement;
  setRenderStartIndex(index: number): void;
  getOffsetForIndex(index: number): number;
  readonly strategy: VirtualScrollStrategy | null;
}
```

Provided by: `VdndVirtualViewport`, `VdndVirtualContent`

### VDND_GROUP_TOKEN

```typescript
const VDND_GROUP_TOKEN: InjectionToken<VdndGroupContext>;

interface VdndGroupContext {
  readonly group: Signal<string>;
}
```

Provided by: `VdndGroup`

### provideVdndPreviewTopLayer

```typescript
function provideVdndPreviewTopLayer(enabled: boolean): ValueProvider;
```

Defaults to `false`. Provide `true` globally or on the component declaring the draggable to show its preview above native dialogs and popovers. The nearest provider wins. The source setting also applies during the drop animation. Without Popover API support the preview stays in the page overlay.

### provideVdndRecycleRows

```typescript
function provideVdndRecycleRows(enabled: boolean): ValueProvider;
```

Sets the default of `recycleRows` (else `false`) for the lists of the app, or of the component that provides it. The nearest provider wins, and a list's own `recycleRows` over it. See [guides.md](guides.md#row-recycling).

### VDND_ANIMATION_CONFIG

```typescript
const VDND_ANIMATION_CONFIG: InjectionToken<VdndAnimationConfig>;

interface VdndAnimationConfig {
  shiftDuration?: number; // ms, default 200; 0 disables
  shiftEasing?: string;   // default 'cubic-bezier(0.2, 0, 0, 1)'
  dropDuration?: number;  // ms, default 200; 0 disables
  dropEasing?: string;    // default 'cubic-bezier(0.2, 0, 0, 1)'
}
```

Provided by: the consumer (opt-in), app-wide or per component subtree (it is resolved through the element injector). Values are read each time an animation starts, so getters can toggle it at runtime. Skipped under `prefers-reduced-motion: reduce`. When present:

- items displaced by the placeholder slide via a `translate` animation in `vdnd-virtual-scroll` / `vdnd-sortable-list` and `*vdndVirtualFor` lists, including into the committed order when the drag ends (item `transform`s are preserved; an item's own `translate` makes the effect additive and main-thread);
- on drop or cancel, `VdndDragPreview` keeps the preview up (class `vdnd-drag-preview-dropping`) and glides it onto the item's rendered position after the `itemDrop` handler ran (fading out in place if the item is not visible), hiding the real item until it lands. Events are not delayed, and a new drag cancels it.

---

## Constants

```typescript
const INITIAL_DRAG_STATE: DragState;
// All fields null/false — represents idle state
```

