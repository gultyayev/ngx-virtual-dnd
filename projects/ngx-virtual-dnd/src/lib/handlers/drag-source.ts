import { afterEveryRender, type Injector } from '@angular/core';
import type { DraggedItem, DragStartEvent, CursorPosition } from '../models/drag-drop.models';
import type { DragIndexCalculatorService } from '../services/drag-index-calculator.service';
import type { DragStateService } from '../services/drag-state.service';
import type { ElementCloneService } from '../services/element-clone.service';
import type { OverlayContainerService } from '../services/overlay-container.service';
import type { PositionCalculatorService } from '../services/position-calculator.service';
import { revealDropTargetIn } from '../utils/drop-animator';
import { listItems, PLACEHOLDER_DRAGGABLE_ID } from '../utils/list-draggables';
import type { ItemIndex } from '../utils/index-semantics';
import { shiftOffsetY } from '../utils/shift-animator';

/**
 * Picking an item up, shared by the pointer and keyboard drags: where the item is (measured before
 * the drag state hides it with `display: none`, which zeroes its rect), the preview clone, and the
 * item and event the drag starts with. What differs between the two (pointer thresholds, the grab
 * offset, hit-testing, keyboard navigation) stays in their handlers.
 */

export interface DragSourceDeps {
  positionCalculator: PositionCalculatorService;
  dragIndexCalculator: DragIndexCalculatorService;
  elementClone: ElementCloneService;
  overlayContainer: OverlayContainerService;
  previewTopLayer?: boolean;
}

/** The item a drag picks up, as the draggable renders it when the drag starts */
export interface DragSourceContext {
  element: HTMLElement;
  draggableId: string;
  data: unknown;
}

/** Where the picked-up item is, read before it is hidden */
export interface DragSource {
  /** The item's rect */
  rect: DOMRect;
  /** The list the item is in (of its group), if any */
  droppableElement: HTMLElement | null;
  /** That list's ID, if any */
  droppableId: string | null;
  /** The item's index in that list (0 without a list) */
  sourceIndex: ItemIndex;
}

/** Measure where `element` is: its rect, its list and its index in it. Call before hiding it. */
export function measureDragSource(
  deps: DragSourceDeps,
  element: HTMLElement,
  groupName: string,
): DragSource {
  const rect = element.getBoundingClientRect();
  const droppableElement = deps.positionCalculator.getDroppableParent(element, groupName);
  const droppableId = droppableElement
    ? deps.positionCalculator.getDroppableId(droppableElement)
    : null;
  return {
    rect,
    droppableElement,
    droppableId,
    sourceIndex: measureSourceIndex(deps, element, rect, droppableElement),
  };
}

/**
 * The item the drag state records: the source, its preview clone and the draggable's data. Call
 * before the drag state hides the element. Template-first: no clone (a costly computed-style walk)
 * when a template preview is mounted, as that clone would never render.
 */
export function createDraggedItem(
  deps: DragSourceDeps,
  context: DragSourceContext,
  source: DragSource,
): DraggedItem {
  // In dev mode, the setup mistakes a drag shows and nothing else reports
  deps.overlayContainer.warnIfNoPreview();
  deps.dragIndexCalculator.warnIfNotItemHeight(source.droppableId, context.element);

  let clonedElement: HTMLElement | undefined;
  if (!deps.overlayContainer.hasTemplatePreview()) {
    // A row picked up again while a drop animation hides it (until the last drop's preview
    // lands on it) would be cloned invisible
    revealDropTargetIn([context.element]);
    clonedElement = deps.elementClone.cloneElement(context.element);
  }
  return {
    draggableId: context.draggableId,
    droppableId: source.droppableId ?? '',
    element: context.element,
    clonedElement,
    previewTopLayer: deps.previewTopLayer,
    height: source.rect.height,
    width: source.rect.width,
    data: context.data,
  };
}

/** The `dragStart` event of a drag that picked up `item` at `position` */
export function createDragStartEvent(
  item: DraggedItem,
  sourceIndex: ItemIndex,
  position: CursorPosition,
): DragStartEvent {
  return {
    draggableId: item.draggableId,
    droppableId: item.droppableId,
    data: item.data,
    position,
    sourceIndex,
  };
}

/**
 * Keep the source index of the drag `element` just started on its item, in a list of plain rows (an
 * `@for` of draggables): items added or removed above it during the drag (a live update) move it in
 * page order. Read after each render while the drag lasts. A virtual list, which may not render the
 * item, finds it by its key instead (see `bindListStrategy`). When the item leaves the list, the drag
 * ends with `cancel`, as it does when the item's row goes with it: rows tracked by index stay, and
 * the dragged one renders another item then.
 */
export function followSourceIndex(
  deps: DragSourceDeps,
  dragState: DragStateService,
  { droppableElement: list, droppableId }: DragSource,
  element: HTMLElement,
  injector: Injector,
  cancel: () => void,
): void {
  const item = dragState.draggedItem();
  if (
    !item ||
    !list ||
    !droppableId ||
    deps.dragIndexCalculator.getStrategyForDroppable(droppableId) ||
    deps.dragIndexCalculator.getScrollGeometry(list).isVirtual
  ) {
    return;
  }

  const rendersItem = (row: HTMLElement): boolean =>
    row.getAttribute('data-draggable-id') === item.draggableId;
  const follower = afterEveryRender(
    {
      // Before KeyboardDragService's read hook, which takes the item out of the list by this index
      earlyRead: () => {
        if (dragState.draggedItem() !== item) {
          follower.destroy();
          return;
        }
        // Rows tracked by index stay in place: another one renders the item now
        const row = rendersItem(element) ? element : listItems(list).find(rendersItem);
        if (row) {
          dragState.updateSourceIndex(pageOrderIndex(list, row));
          return;
        }
        follower.destroy();
        cancel();
      },
    },
    { injector },
  );
}

/**
 * The index of `element` (measured at `rect`) in `droppableElement` (0 without a list). Uses the list's strategy when it
 * registered one, for exact lookups with variable heights.
 */
function measureSourceIndex(
  deps: DragSourceDeps,
  element: HTMLElement,
  rect: DOMRect,
  droppableElement: HTMLElement | null,
): ItemIndex {
  if (!droppableElement) {
    return 0;
  }

  // The same measurement that places the placeholder: it knows each container's scroll
  // element and subtracts space reserved above the rows (contentOffset, page headers).
  const geometry = deps.dragIndexCalculator.getScrollGeometry(droppableElement);
  // A row still sliding into its slot (shift animation) is drawn away from it: measure the slot
  const relativeY =
    rect.top - slideOffsetY(element, droppableElement) - geometry.rect.top + geometry.scrollTop;

  // Try to use registered strategy for accurate offset-based lookup
  const droppableId = deps.positionCalculator.getDroppableId(droppableElement);
  if (droppableId) {
    const strategy = deps.dragIndexCalculator.getStrategyForDroppable(droppableId);
    if (strategy) {
      // At the row's measured top edge. That it isn't above the row's slot is an observation, not a
      // guarantee: it never was in over 100,000 measurements in Chromium, WebKit and Firefox, at
      // device pixel ratios from 1 to 2.2 and under fractional transforms.
      return strategy.findIndexAtOffset(relativeY);
    }
  }

  // Preserve the geometry fallback for a virtual container whose strategy is unavailable.
  if (geometry.isVirtual) {
    const itemHeight = rect.height || 50;
    return Math.round(relativeY / itemHeight);
  }

  // Plain rows. Geometry-based division is incorrect when the list has padding, gaps, margins,
  // or variable-height items.
  return pageOrderIndex(droppableElement, element);
}

/** The index of the item `element` renders in a list of plain rows: its place in page order */
function pageOrderIndex(list: HTMLElement, element: HTMLElement): ItemIndex {
  const index = listItems(list).indexOf(element);
  if (index !== -1) {
    return index;
  }

  // An item in a shadow tree inside the list is not among them: count its preceding siblings
  let sourceIndex = 0;
  let sibling = element.previousElementSibling;
  while (sibling) {
    if (
      sibling.matches('[data-draggable-id]') &&
      sibling.getAttribute('data-draggable-id') !== PLACEHOLDER_DRAGGABLE_ID
    ) {
      sourceIndex++;
    }
    sibling = sibling.previousElementSibling;
  }
  return sourceIndex;
}

/** How far running slides draw `element` (or the row around it) from its slot in `list` */
function slideOffsetY(element: HTMLElement, list: HTMLElement): number {
  let offset = 0;
  for (let node: HTMLElement | null = element; node && node !== list; node = node.parentElement) {
    offset += shiftOffsetY(node);
  }
  return offset;
}
