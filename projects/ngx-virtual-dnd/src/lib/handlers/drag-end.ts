import type { DragEndEvent } from '../models/drag-drop.models';
import { placeholderToInsertionIndex } from '../utils/index-semantics';
import { listAround } from '../utils/list-draggables';
import type { DragHost, DragServices } from './drag-context';

/** How a drag ends */
export interface DragEnd {
  /** Whether it was cancelled (Escape, a lost pointer, the draggable destroyed, ...) */
  cancelled: boolean;
  /**
   * Whether the drag ends over a list that takes the drop. Without one (or cancelled) dragEnd
   * reports no destination.
   */
  hasTarget: boolean;
}

/**
 * The `dragEnd` event of the drag in progress, as `host`'s. Read before the drag state ends, which
 * clears it.
 *
 * - The item: while the draggable still renders the item it picked up, its live ID and data (the
 *   consumer can replace the data mid-gesture). When its ID changed since (a recycled row renders
 *   another item), the item the drag picked up, which the drop reports too.
 * - The list: the source list as the drag started from it, as the drop reports it. Not a DOM
 *   lookup first: a draggable destroyed mid-drag (its row removed) is detached from its list here.
 * - The destination: the list and the insertion index the drop reports (see `index-semantics.ts`).
 */
export function createDragEndEvent(
  { dragState, positionCalculator }: DragServices,
  host: DragHost,
  { cancelled, hasTarget }: DragEnd,
): DragEndEvent {
  const live = { draggableId: host.draggableId(), data: host.data() };
  const pickedUp = dragState.draggedItem();
  const item = pickedUp && pickedUp.draggableId !== live.draggableId ? pickedUp : live;
  const sourceIndex = dragState.sourceIndex() ?? 0;
  const destinationIndex =
    cancelled || !hasTarget
      ? null
      : placeholderToInsertionIndex({
          sourceIndex,
          placeholderIndex: dragState.placeholderIndex(),
          sourceDroppableId: dragState.sourceDroppableId(),
          activeDroppableId: dragState.activeDroppableId(),
        });

  let sourceDroppableId = dragState.sourceDroppableId();
  if (!sourceDroppableId) {
    const list = listAround(host.element);
    sourceDroppableId = list && positionCalculator.getDroppableId(list);
  }

  return {
    draggableId: item.draggableId,
    data: item.data,
    cancelled,
    sourceDroppableId: sourceDroppableId ?? '',
    sourceIndex,
    destinationDroppableId: destinationIndex === null ? null : dragState.activeDroppableId(),
    destinationIndex,
  };
}

/**
 * End the drag in progress, as `host`'s: `release` what it runs, emit `dragEnd`, end the drag state,
 * which delivers the drop synchronously, then run `after` (a keyboard drag restores focus there).
 *
 * The last three are one entry into Angular's zone: the gestures' listeners run outside it, and
 * with zone.js a template listener marks its view dirty but schedules no render, while each entry
 * renders when it is left, so separate entries would render the drag end twice.
 */
export function endDrag(
  services: DragServices,
  host: DragHost,
  { release, after, ...end }: DragEnd & { release?: () => void; after?: () => void },
): void {
  const { dragState, ngZone } = services;
  const event = createDragEndEvent(services, host, end);
  release?.();
  // A dragEnd listener can end the drag itself, or start another one, which goes on
  let isOver = false;
  dragState.onDragEnded(() => (isOver = true));
  ngZone.run(() => {
    host.onDragEnd(event);
    if (!isOver) {
      if (end.cancelled) {
        dragState.cancelDrag();
      } else {
        dragState.endDrag();
      }
    }
    after?.();
  });
}
