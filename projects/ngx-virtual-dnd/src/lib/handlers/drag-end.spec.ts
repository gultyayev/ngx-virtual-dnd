import 'zone.js';
import { NgZone } from '@angular/core';
import type { DraggedItem } from '../models/drag-drop.models';
import type { DragHost, DragServices } from './drag-context';
import { createDragEndEvent, endDrag } from './drag-end';

describe('drag end', () => {
  const pickedUp = { draggableId: 'b', data: { name: 'B' } } as DraggedItem;

  // [A, B, C, D] in 'list', B (source 1) dragged; the placeholder is at the end of 'list'
  const services = (sourceDroppableId = 'list') =>
    ({
      dragState: {
        draggedItem: () => pickedUp,
        sourceIndex: () => 1,
        sourceDroppableId: () => sourceDroppableId,
        activeDroppableId: () => 'list',
        placeholderIndex: () => 4,
        onDragEnded: vi.fn(),
        endDrag: vi.fn(),
        cancelDrag: vi.fn(),
      },
      positionCalculator: {
        getDroppableParent: (element: HTMLElement) => element.parentElement,
        getDroppableId: (element: HTMLElement) => element.id,
      },
      ngZone: { run: (fn: () => unknown) => fn() },
    }) as unknown as DragServices;

  /** The draggable in the DOM list 'list-in-dom', rendering `draggableId` now */
  const host = (draggableId = 'b', data: unknown = { name: 'B, renamed' }) => {
    const list = document.createElement('div');
    list.id = 'list-in-dom';
    return {
      element: list.appendChild(document.createElement('div')),
      draggableId: () => draggableId,
      data: () => data,
      groupName: () => 'group',
      onDragEnd: vi.fn(),
    } as unknown as DragHost;
  };

  const drop = { cancelled: false, hasTarget: true };

  describe('createDragEndEvent', () => {
    it("reports a drop's insertion index and the draggable's live data", () => {
      expect(createDragEndEvent(services(), host(), drop)).toEqual({
        draggableId: 'b',
        droppableId: 'list',
        cancelled: false,
        data: { name: 'B, renamed' },
        sourceIndex: 1,
        destinationIndex: 3,
      });
    });

    it('reports the item it picked up once the draggable renders another one', () => {
      const event = createDragEndEvent(services(), host('x', { name: 'X' }), drop);

      expect(event.draggableId).toBe('b');
      expect(event.data).toBe(pickedUp.data);
    });

    it('reports no destination for a cancelled drag', () => {
      const event = createDragEndEvent(services(), host(), { ...drop, cancelled: true });

      expect(event.cancelled).toBe(true);
      expect(event.destinationIndex).toBeNull();
    });

    it('reports no destination without a target that takes the drop', () => {
      const event = createDragEndEvent(services(), host(), { ...drop, hasTarget: false });

      expect(event.cancelled).toBe(false);
      expect(event.destinationIndex).toBeNull();
    });

    it('reports the list from the DOM only when the drag state has none', () => {
      expect(createDragEndEvent(services(), host(), drop).droppableId).toBe('list');
      expect(createDragEndEvent(services(''), host(), drop).droppableId).toBe('list-in-dom');
    });
  });

  describe('endDrag', () => {
    it('stops the drag, then emits dragEnd, ends the drag state and runs the rest in one zone entry', () => {
      const calls: string[] = [];
      const ngZone = new NgZone({});
      ngZone.onUnstable.subscribe(() => calls.push('enter'));
      ngZone.onStable.subscribe(() => calls.push('leave'));
      const zoned = { ...services(), ngZone };
      vi.mocked(zoned.dragState.endDrag).mockImplementation(() => calls.push('end state'));
      const draggable = host();
      vi.mocked(draggable.onDragEnd).mockImplementation(() => calls.push('dragEnd'));

      endDrag(zoned, draggable, {
        ...drop,
        release: () => calls.push('release'),
        after: () => calls.push('after'),
      });

      expect(calls).toEqual(['release', 'enter', 'dragEnd', 'end state', 'after', 'leave']);
      expect(draggable.onDragEnd).toHaveBeenCalledWith(
        expect.objectContaining({ cancelled: false, destinationIndex: 3 }),
      );
    });

    it('cancels the drag state of a cancelled drag', () => {
      const { dragState, ...rest } = services();

      endDrag({ dragState, ...rest }, host(), { cancelled: true, hasTarget: false });

      expect(dragState.cancelDrag).toHaveBeenCalledTimes(1);
      expect(dragState.endDrag).not.toHaveBeenCalled();
    });
  });
});
