# Placeholder Index Algorithm — Detailed Design

This document covers the internals of `DragIndexCalculatorService`'s placeholder index calculation. Read this before modifying placeholder behavior. The service measures the list (rect, scroll offset, item count, edges); the probe itself (capped center, midpoint refinement, same-list adjustment) is the pure `probePlaceholderIndex` in `lib/utils/placeholder-probe.ts`, unit-tested without a DOM.

## Capped Center Probe + Midpoint Refinement

The placeholder index probe uses two complementary mechanisms for dynamic heights:

### Capped Center Probe

`min(center, top + itemHeight/2)` limits how deep the probe reaches. Prevents a tall preview (e.g. 120px among 60px items) from overshooting multiple positions — the center would land 2+ items away, but the cap keeps it within one item of the top edge.

### Midpoint Refinement (Strategy Path Only)

After `findIndexAtOffset` returns an index, checks whether the preview's top edge has passed the target item's midpoint. Only then advances the probed index by 1. Prevents a short preview (e.g. 60px entering a 150px item) from triggering displacement at ~20% overlap — displacement now requires 50% of the target item's actual height.

### Why Both Are Needed

These solve opposite directions of the height mismatch:

- The cap pulls the probe **up** (tall preview → short items)
- Midpoint pushes the index **down** (short preview → tall items)
- Removing either breaks the other's scenario

### Fixed-Height Path

Uses `Math.floor(relativeY / itemHeight)` directly (no refinement needed since all items are the same height).

### Constrained Mode

`constrainToContainer` uses the same capped center probe and midpoint refinement as unconstrained mode. Edge snapping overrides the index to 0 or totalItems when the preview bounds are within 2px of the droppable container edges (needed because clamping prevents the probe from reaching the first/last slot for tall items) — but only when the scroll container can't scroll further that way (`scrollTop` within 1px of 0 for the top, of `scrollHeight - clientHeight` for the bottom). The preview is pinned at an edge whenever the pointer goes past it, which is how a constrained drag autoscrolls, and the 2px tolerance also catches a card grabbed far from its top outside the autoscroll band. Snapping there regardless of scroll dropped the item at the start/end of a list scrolled far from it (#112); instead the probe's index (the visible edge row) stays until the list reaches that end. Page-scroll content (`vdnd-virtual-content`) skips the scroll check: its droppable rect spans all of its rows. Nor does it snap to the end where the list opens a slot lower than the preview (a tall card over a list of fixed heights): the slide below reaches the end there, and a snap would skip the slots next to it.

### Tall Previews at the End of a List

A fixed-height `vdnd-virtual-scroll` makes room for a placeholder of one row, however tall the preview is. A preview several rows tall, held near its bottom, then has its probe rows above the last one even with the pointer at the bottom edge of the list scrolled to its end. When that is so (the preview, moved down until the pointer is half a row above the list's end, is not at the end slot), the probe slides down to the pointer near the end: it is no further above the pointer than the end is below it. It moves twice as fast as the pointer there, so each slot gets half a row of travel and none is skipped. A snap to the end within a row of the edge is no substitute: it took the slots next to the end from previews no taller than a row, such as the last item of a plain list, which shrinks by the hidden row and is then one row short. The slide goes by the pointer itself (`pointerY`), not by the position that `constrainToContainer` holds back: a card held near its top stops at the edge while the pointer goes on. Only up to that edge, though (the session clamps it): by a pointer far below the list, the slide would go on to slots that are out of view.

The list's end is where the pointer's way down ends once the list is scrolled to its end: its uncovered bottom edge, or the end of its rows plus the room it makes for the placeholder while that is lower (`#listEnd`). The room is the placeholder's height that the list registers with its strategy (`placeholderHeight`; none for a drag within the list, where the placeholder takes the dragged item's slot). It is known before the placeholder renders: going by the scroll range instead (scrolled to its end or not) switched the slide off when the placeholder made the range longer, so a card entering a list jumped back a few slots a frame later and could drop where it no longer showed. The slide grows as autoscroll takes the list to its end, rather than switching on there. A pointer below the end, over a footer inside the droppable, keeps the probe at the pointer. Page-scroll content (`vdnd-virtual-content`) ends with its rows and the room, the bottom of its droppable: its rows' box is in the page's flow and grows by the placeholder's gap (see decision #3 in `.claude/CLAUDE.md`). Its uncovered rect is the page's, which goes on below the list, so the edge plays no part there. With its probe at the last row, the preview takes the end slot within a row of that end, or within the slot's own height when that is less: rows can be much lower than their estimate.

## Same-List Adjustment

When dragging within the same list, apply +1 adjustment when the probed index is `>= sourceIndex` to compensate for the hidden item (`insertionToPlaceholderIndex`).

## Virtual Scroll Integration

During same-list drag, the strategy's excluded index (`setExcludedIndex`) closes up the offsets after the dragged item, which is why `isSourceIndexExcluded` (in `placeholder-probe.ts`) skips the +1 adjustment once exclusion is applied. The total height keeps all N items, and `getTotalItemCount()` returns the logical N (strategy item count or `data-total-items`).

## Reading State After the Drag Ends

The live drag state is reset the moment the drag ends. `DragStateService.endDrag()` / `cancelDrag()` capture `endedDragState()` immediately before the reset, so code that runs after the end (the drop animation, for example) reads that instead of caching snapshots in effects. The drop itself needs no read: `endDrag()` passes the ended state to the target droppable's registered handler:

```typescript
#handleDrop(state: DragState): boolean {
  // state is endedDragState(): the final placeholderIndex, activeDroppableId, ...
}
```
