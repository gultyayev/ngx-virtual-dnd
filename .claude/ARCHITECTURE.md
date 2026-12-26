# Architecture map

Who owns what inside the library, and the vocabulary the drag code uses. The decisions behind it are in `.claude/CLAUDE.md` (Architecture).

## Index and coordinate glossary

A drag moves between index spaces that are all plain numbers. Name the space in variable names, and convert with the helpers in `lib/utils/index-semantics.ts`, not with inline `+ 1` / `- 1`.

| Term               | Meaning                                                                                                         | Where it shows                                                                                      |
| ------------------ | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `ItemIndex`        | An item's position in the consumer's array                                                                      | `sourceIndex` (state, `DragStartEvent`, `DropEvent.source.index`)                                   |
| `PlaceholderIndex` | The placeholder renders before the item at this index of the list as it is, hidden source included (N = at end) | `DragState.placeholderIndex`, strategy offsets during a same-list drag                              |
| `InsertionIndex`   | Where the item lands, counted in the list without it                                                            | `DropEvent.destination.index`, `DragEndEvent.destinationIndex`, `keyboardTargetIndex`, drop helpers |
| Probed index       | The slot under the preview, before the hidden-source adjustment                                                 | `calculatePlaceholderIndex`                                                                         |
| Viewport Y         | `clientY` space (`getBoundingClientRect`, pointer events)                                                       | cursor, preview, droppable rects                                                                    |
| Row offset         | Pixels from the first row, as `VirtualScrollStrategy.getOffsetForIndex` returns                                 | `rowTop - rect.top + scrollTop` (`DroppableScrollGeometry`)                                         |

Example: `[A, B, C, D]`, dragging B (source 1) to the end. Placeholder index 4, insertion index 3.

- `insertionToPlaceholderIndex`: a slot at or after the source in its own list is one further on. Keyboard targets and the probe of a list whose rows close up over the hidden source use it.
- `placeholderToInsertionIndex`: the reverse, for `dragEnd`, `drop` and `placeholderMove`.
- `followInsertionIndex`: where a slot goes when its list's items change, so it stays between the same ones. Only a keyboard drag's slot: a pointer is hit-tested again.
- A strategy with the source excluded (`setExcludedIndex`) maps its offsets back onto the list as it is: its `findIndexAtOffset` returns a placeholder index already. Before the exclusion applies (the first frames of a drag) it doesn't, which `calculatePlaceholderIndex` detects.

## Gestures

`DraggableDirective` is the Angular side of a draggable: inputs, outputs, host bindings, key and touch listeners, eligibility checks and its protected key/pointer hooks. Each modality has its own handler, and what both do goes through shared functions:

| Owner                                         | Responsibility                                                                                                                                                                                                                                                                                     |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `handlers/drag-source.ts`                     | Picking up: measure the item, its list and source index before it's hidden (`measureDragSource`), clone the preview and build the `DraggedItem` and `dragStart` event; then follow the item through plain rows, cancelling once no row renders it (`followSourceIndex`) (both modalities)          |
| `handlers/drag-end.ts`                        | Ending: the `dragEnd` event (live or picked-up item, source list, insertion index) and the order dragEnd → drag-state end (synchronous drop) → focus restore, in one zone entry (both modalities)                                                                                                  |
| `PointerDragHandler`                          | Press, threshold, delay, pointer listeners, pending state                                                                                                                                                                                                                                          |
| `DraggableDirective` (pointer session)        | Grab offset, axis lock, container clamp, hit-testing per frame and again after a scroll moves the lists                                                                                                                                                                                            |
| `KeyboardDragHandler` + `KeyboardDragService` | Document key listener, arrow navigation between slots and lists, keeping the slot between the same items when its list changes (lazy key snapshots for virtual lists), keeping the drag's position on the slot (slot changes, scroll, resize and active placeholder slides), reveal, focus restore |

Keep modality-specific behaviour (thresholds, navigation, focus) in its handler; move a decision into the shared functions only when both modalities make it the same way.

## Placeholder geometry

`DragIndexCalculatorService.calculatePlaceholderIndex` runs every pointer frame. It reads the DOM (the list's rect and scroll offset through cached per-drag metadata, the item count, the uncovered edges), hands the numbers to the pure `probePlaceholderIndex` (`lib/utils/placeholder-probe.ts`), then applies the edge snaps and the clamp to the item count, which need the DOM again. Keep DOM reads out of the probe, and keep its strategy calls lazy (the fixed-height path is O(1)). The algorithm is in `.claude/history/placeholder-algorithm.md`.

## Virtual list strategies

`vdnd-virtual-scroll`, `vdnd-virtual-viewport` and `vdnd-virtual-content` create their strategy with `createHeightStrategy`; `*vdndVirtualFor` uses its viewport's, or creates its own. The two lists keep their strategy in step through `bindListStrategy` (`lib/strategies/strategy-binding.ts`): four effects, created before the ones that render rows, for the items (count only for a fixed-height strategy), the registration under the droppable ID (with a getter for the item keys, which a keyboard drag in the list compares), the dragged item's exclusion, and the drag's source index (`DragStateService.updateSourceIndex`: the list finds the dragged item by key, so items added or removed above it mid-drag move the index the drop reports). Keep the exclusion apart from the items: a drag starting or ending must not enumerate every track key. Hand it a getter (`() => this.droppableId()`), not the signal, for a public member: a subclass can override it with a field, which it initializes only after the base constructor captured the reference.

Which rows render is worked out once for both: `createRowWindow` (`lib/rendering/row-window.ts`) takes getters too, and returns the range, the placeholder's gap, its slot among the rendered rows, the room it adds and the height of the rows. With its slot above the rendered rows the placeholder renders before them all, with its slot below them not at all. Each list creates its own placeholder element; `RowRenderer` puts it in the slot, hands it to the shift animations with the rows, and takes it out. What stays each list's own is what it passes: `vdnd-virtual-scroll` its bottom inset and, with fixed heights, a placeholder of the row height; `*vdndVirtualFor` a placeholder of the dragged item's height. The range is the rows that fill the viewport from the top of the first one, a spare row and the overscan. The dragged item's hidden row takes the place of the spare, so a drag start renders no other row, unless the item is the first one in view or taller than the rows below. The lists don't call `getVisibleCount`, which stays as public API for custom containers: its count has a spare row with measured heights only.

With dynamic heights, `createRowMeasurer` (`lib/rendering/row-measurer.ts`) gives the strategy the height of each rendered row's element, under the key the list hands it: the track key in `*vdndVirtualFor`, the item ID in `vdnd-virtual-scroll`. A list calls `update()` right after each render of its rows, in the scroll event or resize callback it renders in. Only `vdnd-virtual-scroll` calls it once more after Angular's render, for the elements that come with the check of its own view: a row root in a control flow block, and the rows of a subclass with its own template (found by `data-draggable-id`).

`scrollToIndex` of every list goes through the measurer's `scrollToRow`: scroll to the row's offset, measure the rows rendered there at once, and go again until no height changes, as the rows above the target had only their estimates before. A call before the list's first render waits for it (`afterNextRender`): the list has no inputs before.

## Drag state

`DragStateService` holds the drag's state in signals (core state plus separate high-frequency signals) and delivers the drop on `endDrag()`. A pointer drag registers a hook with `onDragEnded`: when the app ends the drag itself (`cancelDrag()`/`endDrag()`), the hook stops the drag's frame loop, autoscroll and hit-testing session before the state resets, so the next drag gets the frame loop. It touches no DOM itself: the grabbing cursor (body classes `vdnd-dragging`/`vdnd-dragging-touch` and the style element) is `bindDragCursor` (`lib/utils/drag-cursor.ts`), which its constructor calls (with getters, so a subclass's own `isDragging` counts) so every app that drags gets it, and which does nothing on the server.
