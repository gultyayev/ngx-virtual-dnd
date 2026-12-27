import { afterNextRender } from '@angular/core';
import { queryByAttribute } from '../utils/attribute-selectors';
import type { DragEnd } from './drag-end';
import { DragSession } from './drag-session';
import { createDraggedItem, measureDragSource } from './drag-source';

/**
 * A drag by keyboard: Space picks the item up, the arrow, page, Home and End keys move it within
 * its list, left and right to other lists, Space or Enter drops it, Escape or Tab cancels. It maps
 * the keys; `KeyboardDragService` moves the slot and keeps it in view. When it ends, the focus goes
 * back to the item.
 */
export class KeyboardDragSession extends DragSession {
  override start(): boolean {
    const { services, host } = this;
    const { dragIndexCalculator, keyboardDrag } = services;
    const groupName = host.groupName();
    if (!groupName) {
      return false;
    }

    // It moves from slot to slot, so it starts only in a list
    const source = measureDragSource(services, host.element, groupName);
    const { droppableElement, droppableId, rect, sourceIndex } = source;
    if (!droppableElement || !droppableId) {
      return false;
    }

    const totalItemCount = dragIndexCalculator.getTotalItemCount({
      droppableElement,
      isSameList: false,
      draggedItemHeight: rect.height,
    });

    const item = createDraggedItem(services, host, source);
    keyboardDrag.startKeyboardDrag(item, sourceIndex, totalItemCount, droppableId);
    this.begin(source);
    this.emitStart(item, sourceIndex, { x: rect.left, y: rect.top });
    return true;
  }

  override drop(): void {
    if (!this.isActive()) {
      return;
    }
    const { dragState, keyboardDrag, positionCalculator } = this.services;
    // The list's data may have changed since the last move: drop inside the items it has now.
    // Settled once, here: dragEnd and drop both report this target, also when a dragEnd listener
    // changes the list.
    keyboardDrag.clampTargetIndex();

    // The list may have been disabled or hidden since the drag moved into it. That is no drop: end
    // the drag over no list, as the drag state delivers the drop to its active one, and report no
    // destination.
    const activeDroppableId = dragState.activeDroppableId();
    const hasTarget =
      activeDroppableId !== null && positionCalculator.canDropIntoById(activeDroppableId);
    if (!hasTarget) {
      dragState.setActiveDroppable(null);
    }

    // The item stays in its source list without a target
    this.#endIn(hasTarget ? activeDroppableId : dragState.sourceDroppableId(), {
      cancelled: false,
      hasTarget,
    });
  }

  override cancel(): void {
    // The item goes back to its source list
    this.#endIn(this.services.dragState.sourceDroppableId(), {
      cancelled: true,
      hasTarget: false,
    });
  }

  protected override actionFor({ key, repeat }: KeyboardEvent): (() => void) | null {
    const { keyboardDrag } = this.services;
    switch (key) {
      case ' ':
      case 'Enter':
        // A held key repeats its keydown: only the first one drops, or holding the Space that
        // picked the item up would drop it. The repeats are the drag's all the same.
        return () => {
          if (!repeat) this.drop();
        };
      case 'Escape':
      case 'Tab':
        return () => this.cancel();
      case 'ArrowUp':
        return () => keyboardDrag.moveUp();
      case 'ArrowDown':
        return () => keyboardDrag.moveDown();
      case 'PageUp':
        return () => keyboardDrag.movePageUp();
      case 'PageDown':
        return () => keyboardDrag.movePageDown();
      case 'Home':
        return () => keyboardDrag.moveToStart();
      case 'End':
        return () => keyboardDrag.moveToEnd();
      case 'ArrowLeft':
        return () => this.#moveToAdjacentDroppable('left');
      case 'ArrowRight':
        return () => this.#moveToAdjacentDroppable('right');
      default:
        return null;
    }
  }

  #moveToAdjacentDroppable(direction: 'left' | 'right'): void {
    const { dragIndexCalculator, dragState, keyboardDrag, positionCalculator } = this.services;
    const activeDroppableId = dragState.activeDroppableId();
    const groupName = this.host.groupName();
    if (!activeDroppableId || !groupName) {
      return;
    }
    const adjacent = positionCalculator.findAdjacentDroppable(
      activeDroppableId,
      direction,
      groupName,
    );
    if (!adjacent) {
      return;
    }

    const itemCount = dragIndexCalculator.getTotalItemCount({
      droppableElement: adjacent.element,
      // The way back leads to the source list again
      isSameList: adjacent.id === dragState.sourceDroppableId(),
      draggedItemHeight: dragState.draggedItem()?.height ?? 0,
    });
    // At the same index, as far as the list goes
    const targetIndex = Math.min(keyboardDrag.targetIndex() ?? 0, itemCount);
    keyboardDrag.moveToDroppable(adjacent.id, targetIndex, itemCount);
  }

  /** End the drag, then focus the item (by the ID it renders now) in `droppableId`, where it is */
  #endIn(droppableId: string | null, end: DragEnd): void {
    const draggableId = this.host.draggableId();
    this.end(end, () => this.#restoreFocus(draggableId, droppableId));
  }

  /**
   * Focus the item once it is rendered: the drag hid it, and the drop can move it to another list.
   * With the environment injector, as that move can destroy the draggable. Its list brings it into
   * view first (see `revealItem`): `focus()` can't in a virtual list that doesn't render it, and in
   * Firefox leaves it cut off by an edge. An item its list doesn't have (the app took it elsewhere)
   * leaves the focus to the first one rendered.
   */
  #restoreFocus(draggableId: string, droppableId: string | null): void {
    const { dragIndexCalculator, envInjector, ngZone, positionCalculator } = this.services;
    afterNextRender(
      () => {
        // The list comes from the droppable registry, so the item is found inside a shadow root
        // too; a document query covers an item rendered outside its list
        const list = droppableId ? positionCalculator.getDroppableById(droppableId) : null;
        const focusItem = (): boolean => {
          const element =
            (list && queryByAttribute<HTMLElement>(list, 'data-draggable-id', draggableId)) ??
            queryByAttribute<HTMLElement>(document, 'data-draggable-id', draggableId);
          element?.focus();
          return element !== null;
        };
        const focusFirst = (): void =>
          list?.querySelector<HTMLElement>('[data-draggable-id]')?.focus();

        const isRevealed = list !== null && dragIndexCalculator.revealItem(list, draggableId);
        if (focusItem()) {
          return;
        }
        if (!isRevealed) {
          focusFirst();
          return;
        }
        // In a scroll container of the app's own, the list renders the item on the scroll event:
        // before the callbacks of the next frame
        ngZone.runOutsideAngular(() =>
          requestAnimationFrame(() => {
            if (!focusItem()) focusFirst();
          }),
        );
      },
      { injector: envInjector },
    );
  }
}
