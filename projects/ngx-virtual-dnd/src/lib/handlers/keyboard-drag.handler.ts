import { afterNextRender, EnvironmentInjector, NgZone } from '@angular/core';
import { DragStateService } from '../services/drag-state.service';
import { KeyboardDragService } from '../services/keyboard-drag.service';
import { DragEndEvent, DraggedItem, DragStartEvent } from '../models/drag-drop.models';
import { queryByAttribute } from '../utils/attribute-selectors';
import { isTypedElsewhere } from '../utils/interactive-elements';
import { createDragEndEvent, endDragInZone } from './drag-end';
import {
  type DragSourceDeps,
  createDraggedItem,
  createDragStartEvent,
  followSourceIndex,
  measureDragSource,
} from './drag-source';

/**
 * Context from the directive needed for keyboard drag operations.
 */
export interface KeyboardDragContext {
  element: HTMLElement;
  draggableId: string;
  groupName: string | null;
  data: unknown;
}

/**
 * Callbacks from the handler back into the directive for events.
 */
export interface KeyboardDragCallbacks {
  onDragStart: (event: DragStartEvent) => void;
  onDragEnd: (event: DragEndEvent) => void;
  getParentDroppableId: () => string | null;
}

/**
 * Dependencies injected from the directive (non-injectable handler).
 */
export interface KeyboardDragDeps extends DragSourceDeps {
  dragState: DragStateService;
  keyboardDrag: KeyboardDragService;
  ngZone: NgZone;
  envInjector: EnvironmentInjector;
  callbacks: KeyboardDragCallbacks;
  getContext: () => KeyboardDragContext;
}

/**
 * Handles keyboard-initiated drag operations (Space to start, arrows to move, Space/Enter to drop).
 *
 * Extracted from DraggableDirective to encapsulate:
 * - Starting/completing/cancelling keyboard drags
 * - Document-level keyboard listener during active drag
 * - Focus restoration after drag ends
 * - Cross-list movement via arrow keys
 *
 * Provides a unified `handleKey()` method that eliminates the duplicated
 * key→action dispatch that previously existed in both host bindings and
 * a document-level listener.
 */
export class KeyboardDragHandler {
  readonly #deps: KeyboardDragDeps;
  /**
   * The drag this handler started. Keyboard drag state is shared by every draggable, so a key
   * that reaches another item (one focused by a click during the drag, for example) must not
   * move, drop or cancel this drag in that item's name.
   */
  #ownDrag: DraggedItem | null = null;

  constructor(deps: KeyboardDragDeps) {
    this.#deps = deps;
  }

  /**
   * Whether a keyboard drag this handler started is active.
   */
  isActive(): boolean {
    return (
      this.#ownDrag !== null &&
      this.#deps.keyboardDrag.isActive() &&
      this.#deps.dragState.draggedItem() === this.#ownDrag
    );
  }

  /**
   * Start a keyboard drag operation.
   */
  activate(): void {
    const ctx = this.#deps.getContext();
    if (!ctx.groupName) {
      return;
    }

    // A keyboard drag moves between lists by arrow keys, so it starts only from one
    const source = measureDragSource(this.#deps, ctx.element, ctx.groupName);
    const { droppableElement, droppableId, rect, sourceIndex } = source;
    if (!droppableElement || !droppableId) {
      return;
    }

    const totalItemCount = this.#deps.dragIndexCalculator.getTotalItemCount({
      droppableElement,
      isSameList: false,
      draggedItemHeight: rect.height,
    });

    const item = createDraggedItem(this.#deps, ctx, source);
    this.#deps.keyboardDrag.startKeyboardDrag(item, sourceIndex, totalItemCount, droppableId);
    this.#ownDrag = this.#deps.dragState.draggedItem();
    followSourceIndex(
      this.#deps,
      this.#deps.dragState,
      source,
      ctx.element,
      this.#deps.envInjector,
      () => this.cancel(),
    );

    // Add document-level keyboard listener (since element is hidden with display:none)
    this.#deps.ngZone.runOutsideAngular(() => {
      // In the capture phase: the page's own listeners don't get the drag's keys, such as the
      // Escape that would close a dialog around the list
      document.addEventListener('keydown', this.#onDocumentKeyDown, { capture: true });
    });

    this.#deps.callbacks.onDragStart(
      createDragStartEvent(item, sourceIndex, { x: rect.left, y: rect.top }),
    );
  }

  /**
   * Unified key dispatch. Returns true if the key was handled.
   * Used by both host bindings and the document-level listener.
   *
   * Handled keys are consumed entirely (preventDefault + stopPropagation): right after pickup
   * the source element can still be focused because Angular has not applied display:none yet,
   * and without stopping propagation the same keydown would be processed by both the element's
   * host binding and the document-level listener — moving the item two positions per press.
   */
  handleKey(event: KeyboardEvent): boolean {
    if (!this.isActive()) {
      return false;
    }

    const handled = this.#dispatchKey(event.key, event.repeat);

    if (handled) {
      event.preventDefault();
      event.stopPropagation();
    }

    return handled;
  }

  /**
   * Execute the drag action for a key. Returns true if the key maps to an action.
   */
  #dispatchKey(key: string, repeat: boolean): boolean {
    switch (key) {
      case ' ': // Space
      case 'Enter':
        // A held key repeats its keydown: only the first one drops, so holding the Space that
        // picked the item up doesn't drop it. The repeats are still consumed.
        if (!repeat) {
          this.complete();
        }
        return true;
      case 'Escape':
      case 'Tab':
        this.cancel();
        return true;
      case 'ArrowUp':
        this.#deps.keyboardDrag.moveUp();
        return true;
      case 'ArrowDown':
        this.#deps.keyboardDrag.moveDown();
        return true;
      case 'PageUp':
        this.#deps.keyboardDrag.movePageUp();
        return true;
      case 'PageDown':
        this.#deps.keyboardDrag.movePageDown();
        return true;
      case 'Home':
        this.#deps.keyboardDrag.moveToStart();
        return true;
      case 'End':
        this.#deps.keyboardDrag.moveToEnd();
        return true;
      case 'ArrowLeft':
        this.#moveToAdjacentDroppable('left');
        return true;
      case 'ArrowRight':
        this.#moveToAdjacentDroppable('right');
        return true;
      default:
        return false;
    }
  }

  /**
   * Complete a keyboard drag operation (drop the item).
   */
  complete(): void {
    // The list's data may have changed since the last move: drop inside the items it has now.
    // Settled once, here: dragEnd and drop both report this target.
    this.#deps.keyboardDrag.clampTargetIndex();
    const activeDroppableId = this.#deps.dragState.activeDroppableId();

    // Revalidate the active target: it may have been disabled or hidden after the drag
    // navigated into it. Such a (or a missing) target is not a valid drop — report no
    // destination, and end the drag over no list: the drag state delivers the drop to its active
    // list, so dragEnd and drop stay consistent (non-cancelled dragEnd with destinationIndex:
    // null, no drop).
    const hasTarget =
      activeDroppableId !== null &&
      this.#deps.positionCalculator.canDropIntoById(activeDroppableId);
    if (activeDroppableId !== null && !hasTarget) {
      this.#deps.dragState.setActiveDroppable(null);
    }

    // The item stays in its source list when there is no valid target
    const focusDroppableId = hasTarget
      ? activeDroppableId
      : this.#deps.dragState.sourceDroppableId();

    this.#end({ cancelled: false, hasTarget, focusDroppableId }, () =>
      // Ends the drag state, which delivers the drop. Not clamped again: a dragEnd listener
      // may have changed the list, and drop must report the destination dragEnd did.
      this.#deps.keyboardDrag.endKeyboardDrag(),
    );
  }

  /**
   * Cancel a keyboard drag operation.
   */
  cancel(): void {
    // A cancelled item goes back to its source list
    const focusDroppableId = this.#deps.dragState.sourceDroppableId();
    this.#end({ cancelled: true, hasTarget: false, focusDroppableId }, () =>
      this.#deps.keyboardDrag.cancelKeyboardDrag(),
    );
  }

  /**
   * End the drag: emit dragEnd, end the drag state with `endDragState` (which delivers the drop),
   * then restore focus to the item (by the ID it renders now) or a row of `focusDroppableId`.
   */
  #end(
    {
      cancelled,
      hasTarget,
      focusDroppableId,
    }: { cancelled: boolean; hasTarget: boolean; focusDroppableId: string | null },
    endDragState: () => void,
  ): void {
    const ctx = this.#deps.getContext();
    // Read before the document listener is removed, which forgets the drag
    const event = createDragEndEvent(this.#deps.dragState, {
      pickedUp: this.#ownDrag,
      live: ctx,
      parentDroppableId: this.#deps.callbacks.getParentDroppableId,
      cancelled,
      hasTarget,
    });

    this.#cleanupDocumentListener();
    // Clear droppable metadata cache from this drag session
    this.#deps.dragIndexCalculator.clearCache();

    endDragInZone(
      this.#deps.ngZone,
      () => this.#deps.callbacks.onDragEnd(event),
      endDragState,
      () => this.#restoreFocus(ctx.draggableId, focusDroppableId),
    );
  }

  /**
   * Teardown — remove any active document listener.
   */
  destroy(): void {
    this.#cleanupDocumentListener();
  }

  /**
   * Restore focus to the dragged element after keyboard drag ends.
   * Uses afterNextRender to ensure Angular has finished updating the DOM
   * (element is no longer hidden after isDragging() becomes false).
   *
   * Uses EnvironmentInjector to ensure callback runs even if the directive
   * is destroyed during cross-list moves.
   *
   * `droppableId` is the list the item ended up in. Callers read it before ending the drag, which
   * clears the drag state. A virtual list may not render the item: it scrolls there first. An item
   * the list doesn't have (the app took it elsewhere) leaves the focus to the first one rendered.
   */
  #restoreFocus(draggableId: string, droppableId: string | null): void {
    afterNextRender(
      () => {
        // The list comes from the droppable registry, so the item is found inside a shadow root
        // too; a document query covers an item rendered outside its list
        const list = droppableId
          ? this.#deps.positionCalculator.getDroppableById(droppableId)
          : null;
        const focusItem = (): boolean => {
          const element =
            (list && queryByAttribute<HTMLElement>(list, 'data-draggable-id', draggableId)) ??
            queryByAttribute<HTMLElement>(document, 'data-draggable-id', draggableId);
          element?.focus();
          return element !== null;
        };
        const focusFirst = (): void =>
          list?.querySelector<HTMLElement>('[data-draggable-id]')?.focus();

        if (focusItem()) {
          return;
        }
        if (!list || !this.#deps.dragIndexCalculator.revealItem(list, draggableId)) {
          focusFirst();
          return;
        }
        // The list renders the item on the scroll event: before the callbacks of the next frame
        this.#deps.ngZone.runOutsideAngular(() =>
          requestAnimationFrame(() => {
            if (!focusItem()) focusFirst();
          }),
        );
      },
      { injector: this.#deps.envInjector },
    );
  }

  /**
   * Move to an adjacent droppable in the specified direction.
   */
  #moveToAdjacentDroppable(direction: 'left' | 'right'): void {
    const currentDroppableId = this.#deps.dragState.activeDroppableId();
    if (!currentDroppableId) {
      return;
    }

    const groupName = this.#deps.getContext().groupName;
    if (!groupName) {
      return;
    }
    const adjacent = this.#deps.positionCalculator.findAdjacentDroppable(
      currentDroppableId,
      direction,
      groupName,
    );

    if (!adjacent) {
      return;
    }

    // Derive the destination list's item count from DragIndexCalculatorService — the single
    // source of truth that correctly handles registered strategies, dynamic-height lists, and
    // vdnd-virtual-content (page-scroll) lists. Arrowing back to the origin lands on the source
    // list, so compute isSameList rather than assuming a distinct target.
    const itemCount = this.#deps.dragIndexCalculator.getTotalItemCount({
      droppableElement: adjacent.element,
      isSameList: adjacent.id === this.#deps.dragState.sourceDroppableId(),
      draggedItemHeight: this.#deps.dragState.draggedItem()?.height ?? 0,
    });

    // Maintain the current target index (clamped to the new list's size)
    const currentTargetIndex = this.#deps.keyboardDrag.targetIndex() ?? 0;
    const targetIndex = Math.min(currentTargetIndex, itemCount);

    this.#deps.keyboardDrag.moveToDroppable(adjacent.id, targetIndex, itemCount);
  }

  /**
   * Document-level keydown listener active during keyboard drag. An arrow function: added and
   * removed as is.
   */
  readonly #onDocumentKeyDown = (event: KeyboardEvent): void => {
    // The drag ended without this handler (its state was reset elsewhere): stop listening, or
    // this listener would also take the keys of the next keyboard drag
    if (!this.isActive()) {
      this.#cleanupDocumentListener();
      return;
    }
    // The user went on to a field outside the item: what they type there is not the drag's
    if (event.key !== 'Escape' && isTypedElsewhere(event, this.#deps.getContext().element)) {
      return;
    }
    this.handleKey(event);
  };

  /**
   * Remove the document-level keyboard listener.
   */
  #cleanupDocumentListener(): void {
    this.#ownDrag = null;
    // Server rendering destroys the directive without a global document, and never added it
    if (typeof document !== 'undefined') {
      document.removeEventListener('keydown', this.#onDocumentKeyDown, { capture: true });
    }
  }
}
