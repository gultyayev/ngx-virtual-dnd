---
name: ngx-virtual-dnd
description: Integrate the ngx-virtual-dnd library — Angular drag-and-drop built for virtual scrolling — into Angular 21 and 22 apps. Covers sortable and virtualized lists, cross-list drag (kanban boards), page-level scroll, dynamic item heights, drag handles, axis lock, auto-scroll, keyboard accessibility, custom previews, animations, testing, migrating from Angular CDK drag-drop, and the drop-handling utilities. Use this skill whenever the user works with ngx-virtual-dnd or any `vdnd`-prefixed selector (`vdndDraggable`, `vdndDroppable`, `vdndGroup`, `vdnd-sortable-list`, `*vdndVirtualFor`), or wants reorderable/draggable lists in Angular that must stay fast with hundreds or thousands of items — even if they only say "sortable list", "kanban", or "drag to reorder" and the project already depends on ngx-virtual-dnd.
metadata:
  author: gultyayev
---

# ngx-virtual-dnd

Angular drag-and-drop optimized for virtual scrolling: only visible items are rendered, so lists with thousands of items stay fast.

```bash
npm install ngx-virtual-dnd
```

- Peer dependencies: `@angular/core` and `@angular/common` `^21 || ^22`. No providers and no global stylesheet to register.
- Everything is imported from `'ngx-virtual-dnd'`; all components and directives are standalone.
- Works in zoneless and zone.js apps (`dragStart`, `dragEnd` and `itemDrop` are emitted inside the zone), and with SSR and hydration (lists render their first rows on the server; dragging starts in the browser).
- Docs: https://gultyayev.github.io/ngx-virtual-dnd/. Every page is also served as Markdown: append `.md` to its path, e.g. `https://gultyayev.github.io/ngx-virtual-dnd/guide/more/limitations.md`. The whole site is in `llms-full.txt`.

## How it fits together

- A **droppable** is a list container with an ID (`vdndDroppable`, or the `droppableId` of `<vdnd-sortable-list>`).
- A **draggable** is an item with an ID (`[vdndDraggable]`).
- A **group** is a name shared by the droppables that exchange items: `vdndGroup="name"` around them, or on each. A list without one keeps its items to itself. An item belongs to the group of the list it is in, wherever its template is declared.
- When a drag starts, the dragged element is hidden (`display: none`), `<vdnd-drag-preview>` renders what follows the pointer, and an empty placeholder (`.vdnd-drag-placeholder`) marks the drop position.
- On release, the dragged item emits `(dragEnd)`, then the **destination** droppable emits `(itemDrop)` with source/destination indexes (both before the next render). The library never mutates your data — you update your arrays, usually with `moveItem()`.

## Rules that fail silently

These mistakes produce no build error, only a list that does not drag or drops wrongly. Check every integration against them.

1. **The `vdndDraggable` ID must equal the item's list ID** — what the list's `itemIdFn(item)` returns. The list uses it to keep the dragged item rendered while it is scrolled out of view, to exclude it from layout math, and to find elements for height measurement. IDs are strings; convert numeric IDs (e.g. `String(item.id)`) the same way in both places.

2. Omit `droppableId` on sortable lists or use a bare `vdndDroppable` to generate an ID for the lifetime of the list. Reserve the `vdnd-auto-` prefix for the library. Give lists explicit names for `moveItem()`. **Draggable IDs must be unique across all lists, and droppable IDs unique on the page.** Drag state is a single app-wide service: every draggable whose ID matches the dragged ID is treated as being dragged and hidden. This includes hidden lists on stacked pages. Duplicate droppable IDs are unsupported. Development builds warn about collisions and the library skips ambiguous drops.

3. **Render `<vdnd-drag-preview />` once** (anywhere — it moves itself to a body-level overlay). Without it, drag works but nothing follows the pointer (dev mode warns at the first drag).

4. **Give every virtual list a CSS height**, on the element that scrolls: `vdnd-sortable-list`, `vdnd-virtual-viewport` or the `vdndScrollable` element. Virtual content is absolutely positioned, so a list without a height collapses to 0 px and renders nothing. For the same reason padding on the first two does not move the rows. Set no `overflow` on them: they scroll, and clip their rows at round corners too.

5. **Put `[vdndDraggable]` on the root element of the item template, and keep that element for the row's life.** The draggable element is what gets hidden during drag; a wrapper around it would stay in the list and leave a gap. Virtual lists also measure (and `*vdndVirtualFor` positions) the element they rendered: put an `@if` inside the root element, not around it, or the element it swaps in isn't measured or positioned until the list renders again.

6. **Bind `(itemDrop)` on every list that can receive items.** It fires only on the destination droppable, so in a multi-list setup each list needs the handler.

7. **Import `VdndGroup` where you write `vdndGroup`.** Angular ignores an attribute whose directive is not imported, and the lists then exchange no items (dev mode warns).

8. **With fixed heights, every row must be exactly `itemHeight` px tall**, borders and padding included (`box-sizing: border-box`). Fixed-height offsets are `index * itemHeight`, so rows of another height drift from the calculated positions and items drop in the wrong place (dev mode warns when a drag picks one up). Use `[dynamicItemHeight]="true"` when rows differ.

9. **Track the lists and rows of an `@for` by their ID** (`track column.id`), not by object. With immutable state, tracking by object re-creates a list or row whenever its object changes, which breaks a drag in progress: the drag cancels when its row is re-created, and a keyboard drag stops responding when its target list is. Replace arrays immutably and keep item keys stable. Keyboard drags reuse the virtual list’s IDs until the array or `itemIdFn` changes.

## Quick start

`VdndSortableList` (`<vdnd-sortable-list>`) is the default choice: it combines the droppable, the virtual scroller and the placeholder.

```typescript
import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import {
  DropEvent,
  moveItem,
  VdndDraggable,
  VdndDragPreview,
  VdndGroup,
  VdndSortableList,
} from 'ngx-virtual-dnd';

interface Task {
  id: string;
  name: string;
}

@Component({
  selector: 'app-board',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    VdndSortableList,
    VdndGroup,
    VdndDraggable,
    VdndDragPreview,
  ],
  template: `
    <div vdndGroup="board">
      <ng-template #itemTpl let-item>
        <div class="item" [vdndDraggable]="item.id" [vdndDraggableData]="item">
          {{ item.name }}
        </div>
      </ng-template>

      <vdnd-sortable-list
        style="height: 400px"
        droppableId="todo"
        [items]="todo()"
        [itemHeight]="50"
        [itemIdFn]="getItemId"
        [itemTemplate]="itemTpl"
        (itemDrop)="onDrop($event)"
      />

      <vdnd-sortable-list
        style="height: 400px"
        droppableId="done"
        [items]="done()"
        [itemHeight]="50"
        [itemIdFn]="getItemId"
        [itemTemplate]="itemTpl"
        (itemDrop)="onDrop($event)"
      />
    </div>

    <vdnd-drag-preview />
  `,
})
export class BoardComponent {
  readonly todo = signal<Task[]>([]);
  readonly done = signal<Task[]>([]);

  readonly getItemId = (item: Task): string => item.id;

  onDrop(event: DropEvent): void {
    moveItem(event, { todo: this.todo, done: this.done });
  }
}
```

- `vdndGroup` lets the two lists exchange items. It can also go on each list: `<vdnd-sortable-list vdndGroup="board">`.
- **Single list:** one `vdnd-sortable-list` without `vdndGroup`, and `reorderItems(event, this.items)` in the handler.
- The item template receives `VirtualForContext`: `let-item` (the item), `let-index="index"` (index in the full list), `let-count="count"`, `let-first="first"`, `let-last="last"`.
- The library styles neither rows nor the placeholder: style `.vdnd-drag-placeholder` globally (see Drag preview and placeholder) and keep rows exactly `itemHeight` tall (rule 8).

## Handling drops

```typescript
interface DropEvent {
  source: { draggableId: string; droppableId: string; index: number; data?: unknown };
  destination: { droppableId: string; index: number; data?: unknown };
}
```

- Use `source.index` at drop even if the source list changed during the drag. Save `DragStartEvent.sourceIndex` if you also need the pickup position.
- `destination.index` is the final insertion index **after** the item is removed from its source, so "remove at `source.index`, insert at `destination.index`" is always correct.
- `source.data` is the draggable's `vdndDraggableData`; `destination.data` is the droppable's `vdndDroppableData` (`droppableData` on `vdnd-sortable-list`).
- With virtual scrolling most items are not in the DOM, so always derive the move from the event indexes — never from DOM order.

| Function | Use when |
|---|---|
| `moveItem(event, lists)` | Lists are `WritableSignal<T[]>`, keyed by droppable ID. Same-list and cross-list moves. A drop whose IDs are missing from `lists` is ignored (dev-mode warning). |
| `reorderItems(event, list)` | One signal-based list. Reorders only — not for cross-list drops. |
| `applyMove(event, lists)` | Immutable state (NgRx, services). Takes `Record<string, T[]>`, returns a new record with new arrays for the changed lists. A destination missing from the record gets a new array; a missing source list or item changes nothing (dev-mode warning). |
| `isNoOpDrop(event)` | `true` when the item was dropped back at its own position. Use it to skip store dispatches or API calls. |
| `insertAt(list, item, index)` | Returns a new array with `item` inserted. |
| `removeAt(list, index)` | Returns a new array without the item at `index`. |

```typescript
// Store-based
onDrop(event: DropEvent): void {
  if (isNoOpDrop(event)) return;
  const lists = applyMove(event, { todo: this.store.todo(), done: this.store.done() });
  this.store.setLists(lists);
}

// Saving to a server: apply the move at once, roll back if the request fails
onDrop(event: DropEvent): void {
  if (isNoOpDrop(event)) return;
  const previous = { todo: this.todo(), done: this.done() };
  moveItem(event, { todo: this.todo, done: this.done });
  this.api
    .moveTask(event.source.draggableId, event.destination.droppableId, event.destination.index)
    .subscribe({ error: () => { this.todo.set(previous.todo); this.done.set(previous.done); } });
}
```

**Lists in different components** form one group when their `vdndGroup` names match. Only the destination list emits `(itemDrop)`, so keep the lists' data in a shared service or store and apply the move there (`applyMove`).

## Choosing a list approach

| Approach | Building blocks | When |
|---|---|---|
| Sortable list | `<vdnd-sortable-list>` | Default. Least code. |
| Page / external scroll | `vdndScrollable` + `<vdnd-virtual-content>` + `*vdndVirtualFor` | The list scrolls with the page or a shared container (e.g. Ionic `ion-content`) together with headers and footers. |
| Virtual viewport | `<vdnd-virtual-viewport>` + `*vdndVirtualFor` + `vdndDroppable` | The parts of the sortable list, for a drop target larger than the list (a board column with its header) or rows that stay rendered out of view (`stickyItemIds`). |

All of them support dynamic heights, auto-scroll, keyboard dragging and cross-list drag.

### Virtual viewport

```typescript
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    VdndVirtualViewport,
    VdndVirtualFor,
    VdndDroppable,
    VdndDraggable,
    VdndDragPreview,
  ],
  template: `
    <!-- The whole column takes the drops, its header too -->
    <section vdndDroppable="todo" (itemDrop)="onDrop($event)">
      <h2>To do</h2>
      <vdnd-virtual-viewport class="viewport" [itemHeight]="50">
        <ng-container
          *vdndVirtualFor="let item of items(); itemIdFn: getItemId; stickyItemIds: editing()"
        >
          <div class="item" [vdndDraggable]="item.id">{{ item.name }}</div>
        </ng-container>
      </vdnd-virtual-viewport>
    </section>

    <vdnd-drag-preview />
  `,
  styles: `.viewport { height: 400px; }`,
})
export class ColumnComponent {
  readonly items = signal<Task[]>([]);
  readonly editing = signal<string[]>([]);
  readonly getItemId = (item: Task): string => item.id;

  onDrop(event: DropEvent): void {
    reorderItems(event, this.items);
  }
}
```

Without a header, put `vdndDroppable` on the viewport itself. One viewport per droppable.

### Scrolling from code

Every virtual list has `scrollToIndex(i)`: on `VdndSortableList` or `VdndVirtualFor` (get it with `viewChild()`). Call it right after changing the items: it goes by the ones the list renders next. The row is there after that render, so focus it in `afterNextRender()`. `VdndSortableList` and `VdndVirtualViewport` also have `scrollTo({ top })` and `scrollBy(delta)`.

### Page-level scroll

```typescript
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    VdndScrollable,
    VdndVirtualContent,
    VdndVirtualFor,
    VdndContentHeader,
    VdndDraggable,
    VdndDroppable,
    VdndDragPreview,
  ],
  template: `
    <!-- Must be scrollable: overflow auto + a height -->
    <div class="page" vdndScrollable>
      <vdnd-virtual-content [itemHeight]="72" vdndDroppable="list-1" (itemDrop)="onDrop($event)">
        <!-- Auto-measured header that scrolls with the list -->
        <h2 vdndContentHeader>Tasks</h2>

        <ng-container *vdndVirtualFor="let item of items(); itemIdFn: getItemId">
          <div class="item" [vdndDraggable]="item.id">{{ item.name }}</div>
        </ng-container>
      </vdnd-virtual-content>

      <footer>Normal content after the list</footer>
    </div>

    <vdnd-drag-preview />
  `,
  styles: `.page { height: 100vh; overflow: auto; }`,
})
export class PageComponent {
  readonly items = signal<Task[]>([]);
  readonly getItemId = (item: Task): string => item.id;

  onDrop(event: DropEvent): void {
    reorderItems(event, this.items);
  }
}
```

- `vdnd-virtual-content` must be inside a `vdndScrollable` element, and that element must be the one that actually scrolls.
- Put `vdndDroppable` on `vdnd-virtual-content` itself, not on an element around it: the drop position is counted from where its rows start, below the header.
- Inside `vdnd-virtual-content` / `vdnd-virtual-viewport`, `*vdndVirtualFor` inherits `itemHeight` and `dynamicItemHeight` from the parent component and `droppableId` from the enclosing `vdndDroppable` — only `itemIdFn` is required. Used directly inside a `vdndScrollable`, it also needs `itemHeight`; it positions its rows absolutely and sets `position: relative` on that element when nothing between it and the rows is positioned.
- `vdndContentHeader` marks a projected header. Where the rows start below it is measured (the header's margins and anything above it in the scroll container, such as padding, count) and used as the list's offset, again when the header or the scroll container resizes. For a header outside the component, pass the space above the rows (from inside the container's border) via `[contentOffset]` instead.
- **Ionic:** `<ion-content>` scrolls an element inside its shadow DOM, so don't put `vdndScrollable` on `ion-content` itself. Disable its scrolling and use a light-DOM scroll host with `height: 100%; overflow-y: auto;`:

  ```html
  <ion-content [scrollY]="false">
    <div class="ion-content-scroll-host" vdndScrollable>
      <!-- vdnd-virtual-content, footer ... -->
    </div>
  </ion-content>
  ```

  With Ionic components in the rows, set `recycleRows: true` on `*vdndVirtualFor`: they draw themselves a moment after Angular creates them, so new rows would first show without them and could then change height.

- **Sticky header or footer inside the scroll container:** pass the heights they cover as `[scrollInsetTop]` / `[scrollInsetBottom]` on `vdndScrollable`. You measure them (e.g. with a `ResizeObserver`); the drag then treats only the uncovered part as the container (constraint, auto-scroll edges, hit-testing, keyboard reveal). `vdnd-sortable-list` and `vdnd-virtual-viewport` take the same inputs for content overlaid on their own rows. Details and a measuring example: [guides](references/guides.md#sticky-headers-and-scroll-insets).

## Dynamic item heights

Set `[dynamicItemHeight]="true"`; `itemHeight` becomes the estimate for unmeasured items. When unsure, estimate low: one well above the real heights can leave blank space for a frame in a fast scroll. Rendered items are measured with `ResizeObserver` (reserve the size of content that shows late, such as images: the rows after it would move), and heights are cached by item ID, so they survive reordering. Changing `dynamicItemHeight` or `itemHeight` at runtime restarts from the estimate and re-measures the rendered items; turning `dynamicItemHeight` off stops measuring.

```html
<vdnd-sortable-list
  style="height: 500px"
  droppableId="notes"
  [items]="notes()"
  [itemHeight]="80"
  [dynamicItemHeight]="true"
  [itemIdFn]="getItemId"
  [itemTemplate]="noteTpl"
  (itemDrop)="onDrop($event)"
/>

<!-- Same input on vdnd-virtual-content, vdnd-virtual-viewport -->
<vdnd-virtual-content [itemHeight]="80" [dynamicItemHeight]="true" vdndDroppable="notes">
  ...
</vdnd-virtual-content>

<!-- *vdndVirtualFor used directly in a vdndScrollable (no parent viewport) -->
<ng-container
  *vdndVirtualFor="let item of items(); itemHeight: 80; dynamicItemHeight: true; itemIdFn: getItemId"
>
  ...
</ng-container>
```

Measurement relies on rule 5: the list measures the root element of the item template. If that is a component, its host needs `display: block`: hosts are inline by default, and an inline element has no height to measure.

## Draggable options

```html
<div
  [vdndDraggable]="item.id"
  [vdndDraggableData]="item"
  dragHandle=".handle"
  [dragThreshold]="5"
  [dragDelay]="0"
  lockAxis="x"
  [disabled]="!item.movable"
  (dragStart)="onDragStart($event)"
  (dragEnd)="onDragEnd($event)"
>
  <span class="handle">⠿</span> {{ item.name }}
</div>
```

- **`dragHandle`** — CSS selector; only presses inside a matching element within the item start a drag (a matching ancestor of the item doesn't count). The handle can be a control such as a `<button>`, or be inside one (a grip in a `<summary>`); controls in its content keep their presses. Keyboard dragging is unaffected.
- **`dragThreshold`** (default `5`) — pixels the pointer must move before the drag starts.
- **`dragDelay`** (default `200`, or `0` on a plain `dragHandle`) — ms a finger must hold the item before it can drag it; the mouse never waits. Moving earlier scrolls the page, and a tap clicks the item. With `0`, a finger drags as soon as it moves: a swipe on the item doesn't scroll, and a tap gives it no `click`. A `dragHandle` that is a link or a control (`<button>`, `<summary>`) waits the 200 ms, so a tap still works it; set `dragDelay` for any other handle with a `(click)` of its own. When the delay has passed the element gets `vdnd-drag-pending` — use a shadow or outline to show the item is ready. Keep the row’s size and position stable through pickup. Apply transforms to an inner element or to the contents of a custom preview. While a finger holds the item, the browser's own long press (text selection, the menu of a link or an image) is off: it needs no CSS.
- **`lockAxis`** — names the axis that is **frozen**: `'x'` → vertical-only movement, `'y'` → horizontal-only. The opposite of Angular CDK's `cdkDragLockAxis`.
- **`disabled`** — the item cannot be dragged and gets `vdnd-draggable-disabled` and `tabindex="-1"` (no `tabindex` when it is itself a button, a link, a field or a component with a shadow DOM: those keep their own place in the tab order).
- **One drag at a time** — while an item is being dragged (pointer or keyboard), presses and `Space` on other items do not start a second drag, so a second finger cannot take over.
- Only the primary mouse button starts a drag.

### Controls inside items

- Pressing a control inside an item never starts a drag, and `Space` there types, clicks or toggles instead of picking the item up (unless that control is the `dragHandle`). Controls are `button`, `input`, `textarea`, `select`, `summary` and `[contenteditable]` elements, elements with `role="button"`, `checkbox`, `combobox`, `radio`, `searchbox`, `slider`, `spinbutton`, `switch` or `textbox`, and any of these in a web component's open shadow DOM. Links, options, tabs and menu items are not. When the draggable itself is a web component, only the fields in its own shadow DOM count, not the buttons.
- Only controls **inside** the item count: a control around the list doesn't block a drag, and neither does `contenteditable="false"`.
- An item dragged by such an element (`mat-expansion-panel-header`, `<summary>`) needs it as its `dragHandle`.
- Add class `no-drag` to anything else that should keep its presses, such as a clickable element without a role — it covers everything inside it. For a web component with a closed shadow root, or one that draws a switch over a hidden `input`, put it on the component element.
- `no-drag` on the draggable element itself stops pointer drags but not `Space` on the item. Use `disabled` to turn dragging off.

### Items that are controls

- A `<button vdndDraggable>` (or an `input` of type `button`, `submit`, `reset` or `image`) drags normally.
- A draggable that is another control (text field, checkbox, `select`, `[contenteditable]`) keeps its own press and `Space`: a press focuses, opens, toggles or places the caret. Only a `dragHandle` inside it starts a pointer drag, and only `Space` on a **focusable** handle picks it up. Without one it can't be moved with the keyboard.
- An `input`, `textarea` or `select` can't hold a handle: make a wrapper row the draggable and put the control inside it.
- An editable block needs a grip like `<span class="grip" contenteditable="false" tabindex="0" role="button" aria-label="Drag block">` with `dragHandle=".grip"`. After a keyboard drop or cancel, focus returns to the block itself (the caret lands in it).
- Rows **inside** a `[contenteditable]` editor drag on press (no caret); give them a `dragHandle` to keep their text editable with the mouse. In Chromium, `Space` on such a row goes to the editor; Firefox and Safari pick the row up.

## Droppable and list options

These inputs exist on `vdndDroppable` and on `vdnd-sortable-list`:

- **`disabled`** — the droppable is skipped as a target: pointer hit-testing falls through to whatever enabled droppable is underneath, and keyboard ArrowLeft/ArrowRight skip it. Releasing over it emits no `(itemDrop)`; `(dragEnd)` fires with `destinationIndex: null`. Its items can still be dragged out (disable the draggables too for a read-only list). It gets `vdnd-droppable-disabled`.
- **Hidden droppables** (`display: none` or `visibility: hidden` on it or an ancestor, or zero size) are skipped the same way, also when hidden or shown mid-drag.
- **Accepting only some items:** there is no enter predicate, and returning early from `(itemDrop)` still lets the list open a placeholder slot during the drag (a drop that then does not happen). Bind `disabled` from the drag state instead; it is read on every hit-test, so a change mid-drag applies from the next frame:

  ```typescript
  readonly #dragState = inject(DragStateService);
  // Draggables set [vdndDraggableData]="task"
  readonly doneRejectsDrag = computed(() => {
    const task = this.#dragState.draggedItem()?.data as Task | undefined;
    return task !== undefined && !task.assignee;
  });
  // <vdnd-sortable-list droppableId="done" [disabled]="doneRejectsDrag()" ... />
  ```

- **`constrainToContainer`** — clamps the preview and the drop position to the container: the nearest `vdndScrollable` ancestor if there is one, otherwise the droppable. Holding the preview at the top or bottom edge drops at the first or last position once the list is scrolled to that end. Sticky content inside a `vdndScrollable` is excluded via its scroll insets.
- **`autoScrollEnabled`** (default `true`) and **`autoScrollConfig`** — edge scrolling while dragging near the edge of a scrollable container, on both axes. Also on `vdnd-virtual-viewport` and `vdndScrollable`. Nested containers scroll innermost first, then the outer one once the inner reaches its end.

| `autoScrollConfig` key | Default | Meaning |
|---|---|---|
| `threshold` | `50` | Distance from the edge (px) that triggers scrolling |
| `maxSpeed` | `15` | Max pixels per 60 fps frame |
| `accelerate` | `true` | Scroll faster the closer the pointer is to the edge |

List rendering options:

- **`overscan`** (default `3`) — extra items rendered above and below the viewport. On `vdnd-sortable-list` and `*vdndVirtualFor` (`overscan: 5` in the microsyntax).
- **`stickyItemIds`** (`*vdndVirtualFor`: `stickyItemIds: ids()` in the microsyntax) — IDs of rows to keep mounted offscreen, for example one with an open editor (its field keeps the focus and unsaved text). They still scroll with the list. The dragged item is kept rendered automatically.
- **`recycleRows`** (default `false`; every virtual list, `recycleRows: true` in the microsyntax of `*vdndVirtualFor`) — rows that scroll in reuse the views of rows that scroll out, so scrolling creates few components and elements. Enable it only for rows that render purely from their item: a recycled row's components are not created again (`ngOnInit` runs once), and state no binding sets (component fields, unbound input values, classes set from code) carries over to the next item. Read item-dependent signal inputs in a row component's template, not its host bindings. `provideVdndRecycleRows(true)` in the providers of the app or a component turns it on for all its lists; a list's own `recycleRows` wins. Details: [guides](references/guides.md#row-recycling).

## Drag preview and placeholder

By default the preview is a styled clone of the dragged element. Supply a template to render your own:

```html
<ng-template #preview let-item let-draggableId="draggableId" let-droppableId="droppableId">
  <div class="preview-card">Moving {{ item.name }}</div>
</ng-template>

<vdnd-drag-preview [previewTemplate]="preview" />
```

- `$implicit` is the draggable's `vdndDraggableData` (`null` if none was set), so pass `[vdndDraggableData]` when using a template. `droppableId` is the list the drag started in.
- The default clone is made when the drag starts, copying computed styles for every element of the row. For rows with many elements (low-end devices), a template preview is cheaper: with a template, drags skip the clone.
- Keyboard previews follow slot changes, scroll, resize and placeholder slides. An unrelated layout shift may leave the preview behind until the next movement.
- The preview box is sized to the dragged element and keeps the point where the user grabbed the item under the pointer. `cursorOffset` (default `{ x: 8, y: 8 }`) is only a fallback for when no grab offset is known; library-started drags always have one.
- The preview element (class `vdnd-drag-preview`) is `inert` and `aria-hidden="true"`: focus and screen readers skip it, so announce drags yourself.
- It is moved into a body-level `div.vdnd-overlay-container` (this escapes ancestor `transform`s that would break `position: fixed`). Your component's styles still apply to elements in the preview template, but selectors that depend on ancestors (e.g. `.board .card`) no longer match — style the preview by its own classes.
- The overlay uses `z-index: 1000`. To show it above native modal dialogs and popovers, add `provideVdndPreviewTopLayer(true)` to the app or source component's providers. The nearest provider to the draggable wins, including a local `false`. Browsers without the Popover API keep the page overlay.
- The default clone uses a video poster when available and empty boxes for other videos and iframes. Use a custom template for media layouts.
- The default clone keeps the item's `id` attributes and Angular's style scoping attributes, so ID-based rules and the item's component styles still apply (selectors through its ancestors, such as `.board .card` or `:host .card` in the list's component, don't: the clone renders under `<body>`). During a drag the document has each of those IDs twice; a custom template avoids that. Style row elements through their own classes, or use a `previewTemplate`.
- Scaling the row or an ancestor can shift or crop the default clone. A `previewTemplate` controls the contents of the preview. Its outer box still uses the row's measured size at pickup. Keep the row's dimensions stable and scale an element inside the template.

The drop-position placeholder rendered inside lists is an empty element, as tall as the dragged item (with fixed heights, as the list's `itemHeight`), with the classes `vdnd-drag-placeholder vdnd-drag-placeholder-visible`. Style it globally:

```css
.vdnd-drag-placeholder {
  border: 2px dashed #7d8696; /* at least 3:1 with the list behind it (WCAG 1.4.11) */
  border-radius: 8px;
  box-sizing: border-box;
}
```

`VdndPlaceholder` (`<vdnd-placeholder [template]>`) is a standalone indicator you can render yourself; the built-in lists do not use it.

## Animations and haptics

Displaced items jump into place and the preview vanishes on drop unless `VDND_ANIMATION_CONFIG` is provided (app config, or a component's `providers` for that subtree):

```typescript
providers: [{ provide: VDND_ANIMATION_CONFIG, useValue: { shiftDuration: 200 } }]
// optional: shiftEasing (default 'cubic-bezier(0.2, 0, 0, 1)'); shiftDuration: 0 disables
// optional: dropDuration (default 200; 0 disables), dropEasing (same default as shiftEasing)
```

The config is read each time an animation starts, so getters can switch it at runtime (e.g. from a user setting). Both animations are skipped under `prefers-reduced-motion: reduce`.

**Shift animation** — rows displaced by the placeholder slide into place:

- Works in `vdnd-sortable-list` and every `*vdndVirtualFor` list, with virtual scrolling and dynamic heights. A new move mid-slide continues from the current spot. When the drag ends, rows slide into the committed order (after a cancel they slide back).
- It animates the separate `translate` property, so it runs on the compositor and keeps a consumer `transform` on rows. A consumer `translate` on rows is kept too, but the slide then becomes additive and runs on the main thread — prefer `transform` for your own row offsets.
- Don't add your own CSS `transition` on row `transform` / `translate` / `top` to get this effect: rows are repositioned by layout (or inline `top` for a bare `*vdndVirtualFor`), and such a transition competes with the slide.

**Drop animation** — with the same config, on drop or cancel the preview stays up (class `vdnd-drag-preview-dropping`) and glides onto the item's final position, while the item stays invisible until it lands:

- Purely visual: `itemDrop` and `dragEnd` still fire immediately, and a new drag cuts it short.
- It lands on the item as rendered after your `(itemDrop)` handler, so commit the move synchronously (`moveItem()` / `reorderItems()`). If you commit later, the preview glides back to the old slot. If the item is not rendered or is scrolled out of view, the preview fades out in place.
- Set `dropDuration: 0` to keep shift animations only.

**Rows with `animate.leave` or `animate.enter` (Angular limitation):** the lists move row views when items change order, and Angular replays a moved view's leave and enter animations; before Angular 21.2.1 it also removes a moved row with `animate.leave`. Turn the animations off from `(dragStart)` until the drop has rendered: see [guides](references/guides.md#rows-with-animateleave-or-animateenter) for the workaround and the version details.

**Haptics:** `(placeholderMove)` on `vdndDroppable` / `vdnd-sortable-list` fires on every placeholder step (`PlaceholderMoveEvent`: `previousIndex` → `currentIndex`, same index convention as `DropEvent.destination.index`; `previousIndex` is `null` when the placeholder entered the list). It is not emitted for the initial pick-up or when the placeholder leaves. Bind it only where you use it and keep the handler cheap: like any template listener, each event marks the component and its ancestors for check.

```typescript
onPlaceholderMove(event: PlaceholderMoveEvent): void {
  navigator.vibrate?.(10); // or Haptics.selectionChanged() from @capacitor/haptics
}
```

## Drag state

Inject `DragStateService` (root singleton) to react to drags anywhere, e.g. to highlight valid targets:

```typescript
protected readonly dragState = inject(DragStateService);
// template: @if (dragState.isDragging()) { <p class="hint">Drop into a list</p> }
```

Useful signals: `isDragging`, `draggedItem`, `draggedItemId`, `sourceDroppableId`, `sourceIndex`, `activeDroppableId`, `placeholderIndex`, `isKeyboardDrag`. The full list is in the API reference. For per-list highlighting, the `vdnd-droppable-active` class is simpler.

## Keyboard and accessibility

| Key | Not dragging | During a keyboard drag |
|---|---|---|
| `Tab` | Moves focus between draggables | Cancels the drag |
| `Space` | Picks up the focused item | Drops |
| `Enter` | — | Drops |
| `ArrowUp` / `ArrowDown` | — | Moves the target position |
| `PageUp` / `PageDown` | — | Moves the target position by a page: as far as the list shows at once |
| `Home` / `End` | — | Moves the target position to the start or the end of the list |
| `ArrowLeft` / `ArrowRight` | — | Switches lists in DOM order, skipping disabled and hidden lists in the group. Right advances in LTR and Left in RTL |
| `Escape` | — | Cancels (also cancels pointer drags) |

- Every key that moves the target scrolls the list, and the scroll containers around it (a board also sideways), to show the target slot, so the keyboard reaches items that are not rendered. The preview moves to that slot, and hides while the user scrolls it out of view.
- `Space` and `Enter` act once per press (auto-repeat is ignored): holding the key that picked an item up doesn't drop it. The keys that move the target repeat while held.
- The keys a drag uses don't reach the page's own listeners: the `Escape` that cancels a drag (pointer or keyboard) leaves a dialog around the list open. While the focus is in a text field, `select`, checkbox or editable content outside the item, keys go there and only `Escape` acts on the drag.
- A list disabled or hidden (`display: none`, `visibility: hidden`) after a keyboard drag moved into it takes no drop: `Space` or `Enter` ends the drag with no destination, and focus returns to the item in its own list.
- Managed automatically: `tabindex` (`0`; when disabled `-1`, or none on a button, a link, a field or a component with a shadow DOM) on draggables, a click or a tap gives the item the focus (so `Space` picks it up; style the ring with `:focus-visible`, not `:focus`; an item inside a `[contenteditable]` editor leaves the focus there, and so does a press that the app cancels with `preventDefault()` on `mousedown`: on an element in the item, or in the capture phase on the item itself or an element around the list, as the item stops the event), and focus returns to the moved item after a keyboard drag (or goes to the first item in view when your app took it out of the list), unless your app focuses something else when the drag ends.

**Role and name.** The library sets no role, and a focusable `<div>` without one has no name for a screen reader. On the draggable, set `role="button"` when the item has no controls in it (its text becomes its name), or `role="group"` with a name (`[attr.aria-label]="task.title"`) when it has. A `<button vdndDraggable>` needs nothing.

**Instructions.** Nothing tells a screen reader user that Space picks an item up. Describe the keys in a hidden element and reference it from every draggable with `aria-describedby`.

**Announcements.** The library does not announce anything (to leave wording and i18n to you). Announce from the events in an `aria-live` region: `(dragStart)` for the pick-up (`sourceIndex`), `(placeholderMove)` for every keyboard step (`currentIndex` is where the item would land; skip pointer drags with `DragStateService.isKeyboardDrag()`), and `(dragEnd)` for the result (`destinationIndex`, `null` for no drop). Complete example: [guides](references/guides.md#screen-reader-announcements).

**Without dragging.** WCAG 2.2 AA (2.5.7) also asks for a way to move items with single taps or clicks; keyboard dragging doesn't count. Add buttons or a menu that make the change a drop makes, `insertAt(removeAt(list, from), item, to)`, then show the item with `scrollToIndex(to)`. Complete example: [guides](references/guides.md#moving-items-without-dragging).

## Events

| Output | Type | Emitted by |
|---|---|---|
| `(dragStart)` | `DragStartEvent<T>` | `vdndDraggable` |
| `(dragEnd)` | `DragEndEvent<T>` | `vdndDraggable` — after every drag, dropped or not |
| `(itemDrop)` | `DropEvent` | `vdndDroppable`, `vdnd-sortable-list` — destination only |
| `(placeholderMove)` | `PlaceholderMoveEvent` | `vdndDroppable`, `vdnd-sortable-list` — each placeholder move within that list |

On release, `(dragEnd)` fires first, then `(itemDrop)` on the destination, both before the next render.

`T` is the type of the item's `vdndDraggableData`, inferred from the binding, so a handler takes a `DragStartEvent<Task>` without a cast. `data` in the list's events is `unknown`: the item can come from any list of the group.

`DragEndEvent.destinationIndex` is `null` when nothing was dropped. Branch on `destinationIndex === null` to detect "no drop"; `cancelled` is `true` only in the first of these cases:

- the drag was **cancelled**: Escape, Tab during a keyboard drag, the window losing focus, the page being hidden or a mouse release the page never saw (over a cross-origin iframe; cancelled on the next mouse move) during a pointer drag, the system cancelling the touch (`touchcancel`), or the dragged item removed from its list mid-drag (or its draggable destroyed);
- the item was released outside every droppable, or over a disabled one;
- a keyboard drag was dropped into a droppable disabled or hidden after the drag moved into it.

## CSS classes

| Class | On | When |
|---|---|---|
| `vdnd-draggable` | `[vdndDraggable]` | Always |
| `vdnd-draggable-dragging` | `[vdndDraggable]` | While dragged (element is `display: none`) |
| `vdnd-draggable-disabled` | `[vdndDraggable]` | `disabled` is true |
| `vdnd-drag-pending` | `[vdndDraggable]` | A finger held it for its `dragDelay`, no drag yet |
| `vdnd-droppable` | `[vdndDroppable]` | Always |
| `vdnd-droppable-active` | `[vdndDroppable]` | Pointer or keyboard target is this droppable |
| `vdnd-droppable-disabled` | `[vdndDroppable]` | `disabled` is true |
| `vdnd-drag-placeholder`, `vdnd-drag-placeholder-visible` | Drop-position placeholder | Rendered only during drag, in the target list |
| `vdnd-drag-preview` | Preview box inside `vdnd-drag-preview` | During drag |
| `vdnd-drag-preview-dropping` | Preview box | While it plays the drop animation (`VDND_ANIMATION_CONFIG`) |
| `vdnd-overlay-container` | Body-level container for the preview | Once `<vdnd-drag-preview>` has rendered |
| `vdnd-dragging` | `<body>` | While any drag is in progress |
| `vdnd-dragging-touch` | `<body>` | While a touch drag is in progress |
| `vdnd-sortable-list`, `vdnd-virtual-viewport`, `vdnd-virtual-content`, `vdnd-scrollable`, `vdnd-placeholder` | Their host elements | Always |

- Put these rules in a global stylesheet: the library renders the preview, the placeholder and the lists' inner elements, so component-scoped styles don't reach them.
- The only built-in style is a `grabbing` cursor on `vdnd-droppable` and `vdnd-draggable` elements during mouse and keyboard drags (not touch drags). Elements inside them that set their own `cursor` (handles, buttons) keep it; `body.vdnd-dragging .vdnd-draggable { pointer-events: none; }` covers those inside items. Its `<style>` element carries the app's CSP nonce (`ngCspNonce` / `CSP_NONCE`), so it works with a `style-src` policy without `'unsafe-inline'`.
- For a page-wide cursor, add `body.vdnd-dragging:not(.vdnd-dragging-touch) { cursor: grabbing; }`. Never `body.vdnd-dragging *`, which restyles every element at drag start and drop.

## Shadow DOM, testing and migrating from CDK

- **Shadow DOM:** lists, items and the preview work inside open shadow roots (closed ones are not supported). Keep each `vdndDraggable` in the same DOM tree as its list (on a shadow-DOM row component, put it on the host element). See [guides](references/guides.md#shadow-dom).
- **Testing:** unit-test the drop handler with a plain `DropEvent` object. Test drags in a real browser with Vitest Browser Mode, Playwright, or Cypress. Find items and lists by `[data-draggable-id]` and `[data-droppable-id]`. Keyboard drags are the simplest to script. See [guides](references/guides.md#testing).
- **Migrating from `@angular/cdk/drag-drop`:** the list renders the rows (no `@for` of `cdkDrag`), lists exchange items by `vdndGroup` name, IDs are strings, `lockAxis` is inverted, there is no enter predicate (bind `disabled`), and `(itemDrop)` fires on the destination list only. Full mapping of inputs, events, helpers and CSS classes: [guides](references/guides.md#migrating-from-angular-cdk-drag-drop).

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| An item does not drag; the console says it is in no list | It is rendered outside every list: render it in one, or put `vdndGroup` on it |
| List area is empty / 0 px tall | No height (rule 4) |
| Dragging works but nothing follows the pointer | Missing `<vdnd-drag-preview />` |
| Drag cancels when the dragged item scrolls out of view, or dynamic heights are wrong | `vdndDraggable` ID ≠ `itemIdFn` value (rule 1) |
| Drops land a row or more off, worse further down | Rows are not exactly `itemHeight` tall (rule 8) |
| Items in other lists disappear while dragging | Duplicate draggable IDs across lists (rule 2) |
| Cannot drop into another list | The lists share no group (`vdndGroup` missing, or its directive not imported: rule 7), or that list has no `(itemDrop)` handler (rule 6) |
| Drop fires but the arrays don't change | `moveItem` keys don't match the `droppableId`s |
| A gap stays where the item was | `vdndDraggable` is nested inside a wrapper element (rule 5) |
| A row shows out of place or at the wrong height after an `@if` in its template switches | The `@if` swaps the template's root element (rule 5) — put it inside the root element |
| A keyboard drag stops responding after reaching another list | The lists are tracked by object and the app replaces the target list's object mid-drag (rule 9) — track them by ID |
| A custom control inside an item starts a drag instead of working | Give it the role of the control it is (`role="switch"`), or class `no-drag` (it covers everything inside it) |
| Preview loses styling | Styles relied on ancestor selectors; the preview lives under `<body>` — target its own classes, or use `previewTemplate` |
| A row fades out after a drop (and disappears, before Angular 21.2.1) | It has `animate.leave`: Angular plays it for rows that move — turn it off for the drag ([guides](references/guides.md#rows-with-animateleave-or-animateenter)) |

## References

- [references/api-reference.md](references/api-reference.md): complete input/output tables, event and context types, services and tokens. Read it when you need an input not covered above, a type signature, or advanced APIs (`VDND_SCROLL_CONTAINER`, `AutoScrollService`).
- [references/guides.md](references/guides.md): sticky headers and scroll insets, row recycling, `animate.leave` on rows, screen reader announcements, moving items without dragging, shadow DOM, testing, and migrating from Angular CDK. Read the section a task touches.
