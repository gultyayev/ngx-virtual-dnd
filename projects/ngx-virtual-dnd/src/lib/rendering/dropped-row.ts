import { afterNextRender, effect, inject, Injector, untracked } from '@angular/core';
import type { VirtualScrollStrategy } from '../models/virtual-scroll-strategy';
import { DragStateService } from '../services/drag-state.service';
import type { VdndOffsetRowsViewport } from '../tokens/virtual-viewport.token';
import { placeholderToInsertionIndex } from '../utils/index-semantics';
import { scrollAtOnce } from '../utils/scroll-at-once';
import { hasLaterScrollCall, numberScrollCall } from '../utils/scroll-calls';
import { readScrollInset, revealDelta } from '../utils/scroll-insets';

/** What a virtual list hands `followDroppedRow`. */
export interface DroppedRowSource {
  /** The list's droppable ID, if it is one */
  readonly droppableId: () => string | undefined;
  readonly strategy: () => VirtualScrollStrategy;
  /** The ID of the item at an index, if there is one */
  readonly itemIdAt: (index: number) => string | undefined;
  /** The viewport that scrolls the rows of this list and nothing else, if it has one */
  readonly viewport: VdndOffsetRowsViewport | null;
}

/**
 * Takes care of a row dropped into a virtual list, where the app inserted it at the drop's index
 * under its draggable ID. Any other drop is the app's own business.
 *
 * - From another list, it counts at the height the item had until it is measured. At the
 *   strategy's estimate the rows would shrink by the difference for a frame, and a scroll container
 *   scrolled near its end (the page) would clamp its scroll position for good.
 * - In a list with a viewport of its own, all of it shows if it renders cut off by an edge of what
 *   is in view, or less than its height outside: after the last row of a list scrolled to its end,
 *   it lands right below that. The list scrolls no further than that takes. It stays where it is
 *   for a row in view, where the placeholder showed it, and for one far outside, whose
 *   placeholder was out of view too: that would lose the user's place. An app that scrolls the
 *   list itself in its drop handler has the last word.
 *
 * Call it in the injection context of the list.
 * @internal
 */
export function followDroppedRow(source: DroppedRowSource): void {
  const dragState = inject(DragStateService);
  const injector = inject(Injector);
  // A list shown again after a drop (a page the user comes back to) has nothing to show of it
  const endedBefore = untracked(dragState.endedDragState);
  /** Any scroll call of the app with a higher number is from its drop handler or after it */
  let dropCall = 0;

  /** Show all of the row at `index`, once it is rendered, if it is in view in part or nearly. */
  const reveal = (viewport: VdndOffsetRowsViewport, index: number): void => {
    // In the write phase: before the drop animation and the shift animations measure the rows
    const write = (): void => {
      const element = viewport.nativeElement;
      if (hasLaterScrollCall(element, dropCall)) return;

      const coveredTop = readScrollInset(element, 'top');
      const coveredBottom = readScrollInset(element, 'bottom');
      const shownHeight = Math.max(0, viewport.containerHeight() - coveredTop - coveredBottom);
      const strategy = source.strategy();
      const height = strategy.getItemHeight(index);
      // Below the top of what shows of the list
      const top =
        viewport.rowsOffset() + strategy.getOffsetForIndex(index) - element.scrollTop - coveredTop;
      const nearby = Math.min(height, shownHeight);
      if (top > shownHeight + nearby || top + height < -nearby) return;

      const delta = revealDelta(top, top + height - shownHeight);
      if (delta !== 0) scrollAtOnce(element, { top: element.scrollTop + delta });
    };
    afterNextRender({ write }, { injector });
  };

  effect(() => {
    const ended = dragState.endedDragState();
    if (dragState.isDragging()) {
      dragState.onDragEnded(() => (dropCall = numberScrollCall()));
      return;
    }
    untracked(() => {
      const droppableId = source.droppableId();
      const item = ended?.draggedItem;
      const slot = ended?.placeholderIndex;
      if (
        !item ||
        !droppableId ||
        slot === null ||
        slot === undefined ||
        dragState.wasCancelled() ||
        ended?.activeDroppableId !== droppableId
      ) {
        return;
      }
      const { sourceDroppableId, sourceIndex, activeDroppableId } = ended;
      const index = placeholderToInsertionIndex({
        placeholderIndex: slot,
        sourceIndex: sourceIndex ?? slot,
        sourceDroppableId,
        activeDroppableId,
      });
      if (source.itemIdAt(index) !== item.draggableId) return;

      if (sourceDroppableId !== droppableId)
        source.strategy().setMeasuredHeight(item.draggableId, item.height);
      if (source.viewport && ended !== endedBefore) reveal(source.viewport, index);
    });
  });
}
