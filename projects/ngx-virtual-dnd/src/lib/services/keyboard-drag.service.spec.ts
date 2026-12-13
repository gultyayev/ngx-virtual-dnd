import type { Mock } from 'vitest';
import { Component, computed, inject, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PlaceholderComponent } from '../components/placeholder.component';
import { VirtualSortableListComponent } from '../components/virtual-sortable-list.component';
import { DraggableDirective } from '../directives/draggable.directive';
import { DroppableDirective } from '../directives/droppable.directive';
import { moveItem, reorderItems } from '../utils/drop-helpers';
import { KeyboardDragService } from './keyboard-drag.service';
import { DragStateService } from './drag-state.service';
import { DraggedItem, DropEvent, END_OF_LIST } from '../models/drag-drop.models';
import type { PlaceholderMoveEvent } from '../models/drag-drop.models';
import { DroppableRegistryService } from './droppable-registry.service';
import { DragIndexCalculatorService } from './drag-index-calculator.service';
import { DragSchedulerService } from './drag-scheduler.service';
import { FixedHeightStrategy } from '../strategies/fixed-height.strategy';

/** Two lists of one-letter items, which a test changes during a drag */
class LiveLists {
  readonly ids = signal<string[]>([]);
  readonly otherIds = signal<string[]>([]);
  /** Called on each placeholderMove of the first list */
  onMove: (event: PlaceholderMoveEvent) => void = () => undefined;

  onDrop(event: DropEvent): void {
    if (event.source.droppableId === event.destination.droppableId) {
      reorderItems(event, this.ids);
    } else {
      moveItem(event, { list: this.ids, other: this.otherIds });
    }
  }
}

@Component({
  template: `
    <div
      vdndDroppable="list"
      vdndDroppableGroup="g"
      (placeholderMove)="onMove($event)"
      (drop)="onDrop($event)"
    >
      @for (id of ids(); track id) {
        <div [vdndDraggable]="id" vdndDraggableGroup="g"></div>
      }
    </div>
    <div vdndDroppable="other" vdndDroppableGroup="g" (drop)="onDrop($event)">
      @for (id of otherIds(); track id) {
        <div [vdndDraggable]="id" vdndDraggableGroup="g"></div>
      }
    </div>
  `,
  imports: [DraggableDirective, DroppableDirective],
})
class PlainLiveLists extends LiveLists {}

@Component({
  template: `
    <vdnd-sortable-list
      droppableId="list"
      group="g"
      [items]="ids()"
      [itemHeight]="50"
      [containerHeight]="600"
      [itemIdFn]="idOf"
      [itemTemplate]="row"
      (placeholderMove)="onMove($event)"
      (drop)="onDrop($event)"
    />
    <vdnd-sortable-list
      droppableId="other"
      group="g"
      [items]="otherIds()"
      [itemHeight]="50"
      [containerHeight]="600"
      [itemIdFn]="idOf"
      [itemTemplate]="row"
      (drop)="onDrop($event)"
    />
    <ng-template #row let-id>
      <div [vdndDraggable]="id" vdndDraggableGroup="g"></div>
    </ng-template>
  `,
  imports: [DraggableDirective, VirtualSortableListComponent],
})
class VirtualLiveLists extends LiveLists {
  readonly idOf = (id: string): string => id;
}

/** Two lists of plain rows, which render a placeholder unless a test turns it off */
@Component({
  template: `
    @for (list of lists; track list.id) {
      <div [vdndDroppable]="list.id" vdndDroppableGroup="g">
        @for (id of list.ids(); track id) {
          @if (list.placeholderIndex() === $index) {
            <vdnd-placeholder />
          }
          <div [vdndDraggable]="id" vdndDraggableGroup="g"></div>
        }
        @if (list.placeholderIndex() === list.ids().length) {
          <vdnd-placeholder />
        }
      </div>
    }
  `,
  imports: [DraggableDirective, DroppableDirective, PlaceholderComponent],
})
class SlotLists {
  readonly #dragState = inject(DragStateService);
  readonly rendersPlaceholder = signal(true);
  readonly lists = [this.#list('list', ['a', 'b', 'c', 'd']), this.#list('other', [])];

  #list(id: string, items: string[]) {
    return {
      id,
      ids: signal(items),
      placeholderIndex: computed(() =>
        this.rendersPlaceholder() && this.#dragState.activeDroppableId() === id
          ? this.#dragState.placeholderIndex()
          : null,
      ),
    };
  }
}

describe('KeyboardDragService', () => {
  let service: KeyboardDragService;
  let dragState: DragStateService;

  const createMockElement = (): HTMLElement => {
    const el = document.createElement('div');
    // Mock getBoundingClientRect for startKeyboardDrag
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      top: 200,
      right: 300,
      bottom: 250,
      width: 200,
      height: 50,
      x: 100,
      y: 200,
      toJSON: () => ({}),
    });
    return el;
  };

  const createMockItem = (overrides?: Partial<DraggedItem>): DraggedItem => ({
    draggableId: 'item-1',
    droppableId: 'list-1',
    element: createMockElement(),
    height: 50,
    width: 200,
    data: { name: 'Test Item' },
    ...overrides,
  });

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(KeyboardDragService);
    dragState = TestBed.inject(DragStateService);
  });

  afterEach(() => {
    dragState.endDrag();
  });

  /** A pointer (non-keyboard) drag, which keyboard-only operations must leave alone. */
  const startPointerDrag = (): void => {
    dragState.startDrag(
      createMockItem(),
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      null,
      'list-1',
      null,
      3,
      2,
    );
  };

  describe('computed signals (initial state)', () => {
    it('should have isActive as false initially', () => {
      expect(service.isActive()).toBe(false);
    });

    it('should have targetIndex as null initially', () => {
      expect(service.targetIndex()).toBeNull();
    });

    it('should have sourceIndex as null initially', () => {
      expect(service.sourceIndex()).toBeNull();
    });

    it('should have activeDroppableId as null initially', () => {
      expect(service.activeDroppableId()).toBeNull();
    });
  });

  describe('startKeyboardDrag', () => {
    it('should activate keyboard drag', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 2, 10, 'list-1');

      expect(service.isActive()).toBe(true);
    });

    it('should set sourceIndex', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 3, 10, 'list-1');

      expect(service.sourceIndex()).toBe(3);
    });

    it('should set activeDroppableId', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 0, 10, 'my-list');

      expect(service.activeDroppableId()).toBe('my-list');
    });

    it('should set targetIndex to sourceIndex', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 5, 10, 'list-1');

      expect(service.targetIndex()).toBe(5);
    });

    it('should set isKeyboardDrag on DragStateService', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 2, 10, 'list-1');

      expect(dragState.isKeyboardDrag()).toBe(true);
    });

    it('should set isDragging on DragStateService', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 2, 10, 'list-1');

      expect(dragState.isDragging()).toBe(true);
    });

    it('should set placeholderId to END_OF_LIST', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 2, 10, 'list-1');

      expect(dragState.placeholderId()).toBe(END_OF_LIST);
    });

    it('should set placeholderIndex with same-list +1 adjustment', () => {
      const item = createMockItem();
      // sourceIndex=2, same list => initialPlaceholderIndex = 2 + 1 = 3
      service.startKeyboardDrag(item, 2, 10, 'list-1');

      expect(dragState.placeholderIndex()).toBe(3);
    });

    it('should set cursor position from element bounding rect', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 0, 10, 'list-1');

      expect(dragState.cursorPosition()).toEqual({ x: 100, y: 200 });
    });

    it('should set grab offset to 0,0', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 0, 10, 'list-1');

      expect(dragState.grabOffset()).toEqual({ x: 0, y: 0 });
    });
  });

  describe('moveToIndex', () => {
    it('should return the target index unchanged and not touch a pointer drag', () => {
      startPointerDrag();

      expect(service.moveToIndex(5)).toBe(5);
      expect(dragState.placeholderIndex()).toBe(3);
      expect(dragState.keyboardTargetIndex()).toBeNull();
    });

    it('should update targetIndex when active', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 0, 10, 'list-1');

      service.moveToIndex(3);

      expect(service.targetIndex()).toBe(3);
    });

    it('should clamp to 0 when target is negative', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 0, 10, 'list-1');

      const result = service.moveToIndex(-5);

      expect(result).toBe(0);
      expect(service.targetIndex()).toBe(0);
    });

    it('should clamp to the last slot of the source list when target exceeds it', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 0, 5, 'list-1');

      const result = service.moveToIndex(10);

      expect(result).toBe(4);
      expect(service.targetIndex()).toBe(4);
    });

    it('should end the source list at totalItemCount - 1 (the dragged item leaves its slot)', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 0, 5, 'list-1');

      // Target indexes use the drop convention: the final index after removal from the source
      expect(service.moveToIndex(5)).toBe(4);
      expect(service.moveToIndex(4)).toBe(4);
    });

    it('should allow moving to totalItemCount (append) in another list', () => {
      const item = createMockItem({ droppableId: 'list-1' });
      service.startKeyboardDrag(item, 0, 5, 'list-1');
      service.moveToDroppable('list-2', 0, 3);

      expect(service.moveToIndex(10)).toBe(3);
    });

    it('should apply same-list +1 adjustment to placeholderIndex when target >= sourceIndex', () => {
      const item = createMockItem();
      // sourceIndex=2 in list-1 (same list), totalItems=10
      service.startKeyboardDrag(item, 2, 10, 'list-1');

      // Move to index 3 (>= sourceIndex 2), placeholder should be 3+1=4
      service.moveToIndex(3);
      expect(dragState.placeholderIndex()).toBe(4);

      // Move to index 2 (== sourceIndex 2), placeholder should be 2+1=3
      service.moveToIndex(2);
      expect(dragState.placeholderIndex()).toBe(3);
    });

    it('should not apply same-list adjustment when target < sourceIndex', () => {
      const item = createMockItem();
      // sourceIndex=2 in list-1 (same list)
      service.startKeyboardDrag(item, 2, 10, 'list-1');

      // Move to index 1 (< sourceIndex 2), placeholder should be 1 (no adjustment)
      service.moveToIndex(1);
      expect(dragState.placeholderIndex()).toBe(1);
    });
  });

  describe('moveUp', () => {
    it('should decrement target index by 1', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 5, 10, 'list-1');

      service.moveUp();

      expect(service.targetIndex()).toBe(4);
    });

    it('should clamp at 0', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 0, 10, 'list-1');

      const result = service.moveUp();

      expect(result).toBe(0);
      expect(service.targetIndex()).toBe(0);
    });

    it('should return the new target index', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 3, 10, 'list-1');

      expect(service.moveUp()).toBe(2);
    });

    it('should decrement consecutively', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 5, 10, 'list-1');

      service.moveUp(); // 4
      service.moveUp(); // 3
      const result = service.moveUp(); // 2

      expect(result).toBe(2);
      expect(service.targetIndex()).toBe(2);
    });
  });

  describe('moveDown', () => {
    it('should increment target index by 1', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 0, 10, 'list-1');

      service.moveDown();

      expect(service.targetIndex()).toBe(1);
    });

    it('should clamp at the last slot of the source list', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 3, 5, 'list-1');

      // Move to end
      service.moveDown(); // 4
      const result = service.moveDown(); // clamped at 4 (5 items, one of them dragged)

      expect(result).toBe(4);
      expect(service.targetIndex()).toBe(4);
    });

    it('should return the new target index', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 2, 10, 'list-1');

      expect(service.moveDown()).toBe(3);
    });

    it('should increment consecutively', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 0, 10, 'list-1');

      service.moveDown(); // 1
      service.moveDown(); // 2
      const result = service.moveDown(); // 3

      expect(result).toBe(3);
      expect(service.targetIndex()).toBe(3);
    });
  });

  describe('moveToDroppable', () => {
    it('should not move a pointer drag to another droppable', () => {
      startPointerDrag();

      service.moveToDroppable('list-2', 0, 5);

      expect(service.activeDroppableId()).toBe('list-1');
      expect(dragState.placeholderIndex()).toBe(3);
    });

    it('should update activeDroppableId', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 2, 10, 'list-1');

      service.moveToDroppable('list-2', 0, 5);

      expect(service.activeDroppableId()).toBe('list-2');
    });

    it('should update targetIndex', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 2, 10, 'list-1');

      service.moveToDroppable('list-2', 3, 8);

      expect(service.targetIndex()).toBe(3);
    });

    it('should clamp targetIndex to totalItemCount', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 2, 10, 'list-1');

      service.moveToDroppable('list-2', 20, 5);

      expect(service.targetIndex()).toBe(5);
    });

    it('should clamp targetIndex to 0 when negative', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 2, 10, 'list-1');

      service.moveToDroppable('list-2', -3, 5);

      expect(service.targetIndex()).toBe(0);
    });

    it('should update totalItemCount for subsequent moves', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 2, 10, 'list-1');

      // Move to list-2 with totalItemCount=3
      service.moveToDroppable('list-2', 0, 3);

      // Now moveDown should clamp to new totalItemCount
      service.moveDown(); // 1
      service.moveDown(); // 2
      service.moveDown(); // 3
      const result = service.moveDown(); // clamped at 3

      expect(result).toBe(3);
    });

    it('should not apply same-list adjustment when in different list', () => {
      const item = createMockItem({ droppableId: 'list-1' });
      service.startKeyboardDrag(item, 2, 10, 'list-1');

      // Move to different list
      service.moveToDroppable('list-2', 2, 8);

      // Placeholder should equal targetIndex (no +1 adjustment for cross-list)
      expect(dragState.placeholderIndex()).toBe(2);
    });

    it('should clamp to the last slot when moving back to the source list', () => {
      const item = createMockItem({ droppableId: 'list-1' });
      service.startKeyboardDrag(item, 2, 10, 'list-1');

      service.moveToDroppable('list-2', 1, 8);
      service.moveToDroppable('list-1', 20, 10);

      expect(service.targetIndex()).toBe(9);
    });

    it('should apply same-list adjustment when moving back to source list', () => {
      const item = createMockItem({ droppableId: 'list-1' });
      service.startKeyboardDrag(item, 2, 10, 'list-1');

      // Move to different list
      service.moveToDroppable('list-2', 1, 8);
      expect(dragState.placeholderIndex()).toBe(1);

      // Move back to source list at index >= sourceIndex
      service.moveToDroppable('list-1', 3, 10);
      // targetIndex=3 >= sourceIndex=2 => placeholder = 3 + 1 = 4
      expect(dragState.placeholderIndex()).toBe(4);
    });
  });

  describe('completeKeyboardDrag', () => {
    it('should not end a pointer drag', () => {
      startPointerDrag();

      service.completeKeyboardDrag();

      expect(dragState.isDragging()).toBe(true);
    });

    it('should end the drag', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 2, 10, 'list-1');

      service.completeKeyboardDrag();

      expect(service.isActive()).toBe(false);
      expect(dragState.isDragging()).toBe(false);
    });

    it('should not set wasCancelled', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 2, 10, 'list-1');

      service.completeKeyboardDrag();

      expect(dragState.wasCancelled()).toBe(false);
    });
  });

  describe('cancelKeyboardDrag', () => {
    it('should not cancel a pointer drag', () => {
      startPointerDrag();

      service.cancelKeyboardDrag();

      expect(dragState.isDragging()).toBe(true);
      expect(dragState.wasCancelled()).toBe(false);
    });

    it('should cancel the drag', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 2, 10, 'list-1');

      service.cancelKeyboardDrag();

      expect(service.isActive()).toBe(false);
      expect(dragState.isDragging()).toBe(false);
    });

    it('should set wasCancelled to true', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 2, 10, 'list-1');

      service.cancelKeyboardDrag();

      expect(dragState.wasCancelled()).toBe(true);
    });
  });

  describe('setTotalItemCount', () => {
    it('should update the clamping upper bound', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 0, 10, 'list-1');

      // Reduce total item count
      service.setTotalItemCount(3);

      // moveToIndex should now clamp to the source list's last slot (3 - 1)
      const result = service.moveToIndex(10);
      expect(result).toBe(2);
    });

    it('should allow increasing the upper bound', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 0, 3, 'list-1');

      service.setTotalItemCount(20);

      const result = service.moveToIndex(15);
      expect(result).toBe(15);
    });
  });

  describe('isActive computed signal', () => {
    it('should be false when isDragging is true but not keyboard drag', () => {
      const item = createMockItem();
      // Start a regular (non-keyboard) drag
      dragState.startDrag(item, { x: 0, y: 0 }, { x: 0, y: 0 }, null, 'list-1');

      expect(dragState.isDragging()).toBe(true);
      expect(dragState.isKeyboardDrag()).toBe(false);
      expect(service.isActive()).toBe(false);
    });

    it('should be true only when both isDragging and isKeyboardDrag', () => {
      const item = createMockItem();
      service.startKeyboardDrag(item, 0, 10, 'list-1');

      expect(dragState.isDragging()).toBe(true);
      expect(dragState.isKeyboardDrag()).toBe(true);
      expect(service.isActive()).toBe(true);
    });
  });

  describe('placeholder revealers', () => {
    it('should reveal the active droppable on every keyboard move', () => {
      const reveal = vi.fn();
      service.registerRevealer('list-1', reveal);
      service.startKeyboardDrag(createMockItem(), 2, 10, 'list-1');

      service.moveDown();
      service.moveToIndex(5);

      expect(reveal).toHaveBeenCalledTimes(2);
    });

    it('should reveal only the droppable the drag moves into', () => {
      const revealSource = vi.fn();
      const revealTarget = vi.fn();
      service.registerRevealer('list-1', revealSource);
      service.registerRevealer('list-2', revealTarget);
      service.startKeyboardDrag(createMockItem(), 2, 10, 'list-1');

      service.moveToDroppable('list-2', 0, 5);

      expect(revealTarget).toHaveBeenCalledTimes(1);
      expect(revealSource).not.toHaveBeenCalled();
    });

    it('should not reveal during a pointer drag', () => {
      const reveal = vi.fn();
      service.registerRevealer('list-1', reveal);
      startPointerDrag();

      service.moveDown();

      expect(reveal).not.toHaveBeenCalled();
    });

    it('should stop revealing after unregistering', () => {
      const reveal = vi.fn();
      service.registerRevealer('list-1', reveal);
      service.unregisterRevealer('list-1', reveal);
      service.startKeyboardDrag(createMockItem(), 2, 10, 'list-1');

      service.moveDown();

      expect(reveal).not.toHaveBeenCalled();
    });

    it('should keep a newer revealer when an older one unregisters', () => {
      const older = vi.fn();
      const newer = vi.fn();
      service.registerRevealer('list-1', older);
      service.registerRevealer('list-1', newer);
      service.unregisterRevealer('list-1', older);
      service.startKeyboardDrag(createMockItem(), 2, 10, 'list-1');

      service.moveDown();

      expect(newer).toHaveBeenCalledTimes(1);
      expect(older).not.toHaveBeenCalled();
    });
  });

  describe('cross-list drag scenario', () => {
    it('should handle a full cross-list drag workflow', () => {
      const item = createMockItem({ droppableId: 'list-1' });

      // Start drag in list-1 at index 2
      service.startKeyboardDrag(item, 2, 10, 'list-1');
      expect(service.isActive()).toBe(true);
      expect(service.targetIndex()).toBe(2);
      expect(service.activeDroppableId()).toBe('list-1');

      // Move down in same list
      service.moveDown(); // 3
      expect(service.targetIndex()).toBe(3);

      // Cross to list-2
      service.moveToDroppable('list-2', 0, 5);
      expect(service.activeDroppableId()).toBe('list-2');
      expect(service.targetIndex()).toBe(0);

      // Move down in list-2
      service.moveDown(); // 1
      service.moveDown(); // 2
      expect(service.targetIndex()).toBe(2);

      // Complete the drag
      service.completeKeyboardDrag();
      expect(service.isActive()).toBe(false);
    });

    it('should handle cancel during cross-list drag', () => {
      const item = createMockItem({ droppableId: 'list-1' });

      service.startKeyboardDrag(item, 2, 10, 'list-1');
      service.moveToDroppable('list-2', 1, 5);

      service.cancelKeyboardDrag();

      expect(service.isActive()).toBe(false);
      expect(dragState.wasCancelled()).toBe(true);
    });
  });

  describe('placeholder reveal for a list without its own', () => {
    // A 300px scroll container whose sticky header covers its top 40px and footer its bottom 30px,
    // holding 100 rows of 50px (an element that is its own list, as *vdndVirtualFor in one)
    let list: HTMLElement;
    let unregister: () => void;
    let unregisterStrategy: () => void;

    beforeEach(() => {
      list = document.createElement('div');
      list.className = 'vdnd-scrollable';
      list.setAttribute('data-droppable-id', 'list');
      list.setAttribute('data-droppable-group', 'g');
      list.setAttribute('data-scroll-inset-top', '40');
      list.setAttribute('data-scroll-inset-bottom', '30');
      list.getBoundingClientRect = () => new DOMRect(0, 0, 200, 300);
      let scrollTop = 0;
      Object.defineProperty(list, 'scrollHeight', { value: 5000 });
      Object.defineProperty(list, 'clientHeight', { value: 300 });
      Object.defineProperty(list, 'scrollTop', {
        get: () => scrollTop,
        set: (value: number) => (scrollTop = Math.max(0, Math.min(value, 4700))),
      });
      document.body.appendChild(list);
      unregister = TestBed.inject(DroppableRegistryService).register(list, 'list', 'g');
      const strategy = new FixedHeightStrategy(50);
      strategy.setItemCount(100);
      unregisterStrategy = TestBed.inject(DragIndexCalculatorService).registerStrategy(
        'list',
        strategy,
      );
    });

    afterEach(() => {
      unregisterStrategy();
      unregister();
      list.remove();
    });

    const start = (sourceIndex: number): void =>
      service.startKeyboardDrag(
        createMockItem({ droppableId: 'list', element: createMockElement() }),
        sourceIndex,
        100,
        'list',
      );

    it('should scroll the placeholder above the space covered at the bottom', () => {
      start(0);

      // Target 10: the placeholder before row 11 at [550, 600); 230px show above the footer
      service.moveToIndex(10);

      expect(list.scrollTop).toBe(600 - 270);
    });

    it('should scroll the placeholder below the space covered at the top', () => {
      list.scrollTop = 2000;
      start(50);

      // Target 10 (above the source): the placeholder before row 10 at [500, 550)
      service.moveToIndex(10);

      expect(list.scrollTop).toBe(500 - 40);
    });

    describe('when the list shrinks during the drag', () => {
      const strategy = (): FixedHeightStrategy =>
        TestBed.inject(DragIndexCalculatorService).getStrategyForDroppable(
          'list',
        ) as FixedHeightStrategy;

      it('should clamp a move to the items the list has now', () => {
        strategy().setItemCount(5);
        start(0);
        strategy().setItemCount(2);

        expect(service.moveToIndex(4)).toBe(1);
        expect(dragState.placeholderIndex()).toBe(2);
      });

      it('should clamp the target to the items the list has now when dropped', () => {
        strategy().setItemCount(5);
        start(0);
        service.moveToIndex(4);
        strategy().setItemCount(2);

        service.completeKeyboardDrag();

        expect(dragState.endedDragState()?.placeholderIndex).toBe(2);
      });

      it('should end at the target it settled before the list shrank', () => {
        strategy().setItemCount(5);
        start(0);
        service.moveToIndex(4);
        service.clampTargetIndex();
        // Like a dragEnd listener that removes items before the drop is delivered
        strategy().setItemCount(2);

        service.endKeyboardDrag();

        expect(dragState.endedDragState()?.placeholderIndex).toBe(5);
      });
    });

    it('should have no position while a virtual list does not render the slot', () => {
      start(0);
      TestBed.tick();

      expect(dragState.cursorPosition()).toBeNull();
    });

    it('should leave a list with its own reveal to it', () => {
      const reveal = vi.fn();
      service.registerRevealer('list', reveal);
      start(0);

      service.moveToIndex(10);

      expect(reveal).toHaveBeenCalled();
      expect(list.scrollTop).toBe(0);
      service.unregisterRevealer('list', reveal);
    });

    it.each([{ ownReveal: false }, { ownReveal: true }])(
      'should scroll a board sideways to the list (own reveal: $ownReveal)',
      ({ ownReveal }) => {
        // Shows 150px of the 200px wide list
        const board = document.createElement('div');
        board.style.cssText = 'width:150px; height:300px; overflow-x:auto';
        list.style.cssText = 'margin-left:400px; width:200px; height:300px';
        board.getBoundingClientRect = () => new DOMRect(0, 0, 150, 300);
        list.replaceWith(board);
        board.append(list);
        list.getBoundingClientRect = () => new DOMRect(400 - board.scrollLeft, 0, 200, 300);
        const reveal = vi.fn();
        if (ownReveal) {
          service.registerRevealer('list', reveal);
        }
        start(0);

        service.moveDown();

        expect(board.scrollLeft).toBe(400);
        service.unregisterRevealer('list', reveal);
        board.remove();
      },
    );
  });

  describe('position of the drag', () => {
    let fixture: ComponentFixture<SlotLists>;
    /** Where the lists and their rows start, and the margins above and left of each row */
    let layout: { top: number; rowsTop: number; marginLeft: number; marginTop: number };

    const nextFrame = (): Promise<void> =>
      new Promise((resolve) => requestAnimationFrame(() => resolve()));

    const listElement = (id: string): HTMLElement =>
      fixture.nativeElement.querySelector(`[data-droppable-id="${id}"]`);

    /** The lists side by side, 300px wide, with their 50px rows below each other */
    const measure = (element: Element): DOMRect => {
      const list = element.closest('[data-droppable-id]');
      if (!list) {
        return new DOMRect(0, 0, 800, 600);
      }
      const left = list === listElement('list') ? 20 : 420;
      if (element === list) {
        return new DOMRect(left, layout.top, 300, 200);
      }
      let top = layout.top + layout.rowsTop - list.scrollTop;
      for (const child of Array.from(list.children) as HTMLElement[]) {
        const isRow = child.tagName !== 'VDND-PLACEHOLDER';
        const isHidden = child.style.display === 'none';
        const [marginLeft, marginTop] = isRow ? [layout.marginLeft, layout.marginTop] : [0, 0];
        if (child === element) {
          return isHidden
            ? new DOMRect(0, 0, 0, 0)
            : new DOMRect(left + marginLeft, top + marginTop, 300 - marginLeft, 50);
        }
        top += isHidden ? 0 : marginTop + 50;
      }
      return new DOMRect(0, 0, 0, 0);
    };

    const press = (key: string, target: EventTarget = document): void => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    };

    const pickUp = (id: string): void =>
      press(' ', fixture.nativeElement.querySelector(`[data-draggable-id="${id}"]`));

    beforeEach(() => {
      layout = { top: 100, rowsTop: 0, marginLeft: 0, marginTop: 0 };
      fixture = TestBed.createComponent(SlotLists);
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: Element,
      ) {
        return measure(this);
      });
      fixture.detectChanges();
    });

    afterEach(() => {
      dragState.cancelDrag();
      fixture.destroy();
      vi.restoreAllMocks();
    });

    // The browser reports the list's initial size after layout. The slot follower
    // measures that change in the frame that follows the observer delivery.
    const initialMeasurement = async (): Promise<void> => {
      await new Promise<void>((resolve) => {
        const observer = new ResizeObserver(() => {
          observer.disconnect();
          resolve();
        });
        observer.observe(listElement('list'));
      });
      await nextFrame();
    };

    it('does not remeasure a stationary slot on idle frames or unrelated renders', async () => {
      pickUp('b');
      fixture.detectChanges();
      await initialMeasurement();
      const measure = vi.spyOn(TestBed.inject(DragIndexCalculatorService), 'getShownSlot');
      fixture.detectChanges();
      fixture.detectChanges();
      await nextFrame();
      await nextFrame();
      expect(measure).not.toHaveBeenCalled();
    });

    it('should move to the placeholder after each render', () => {
      pickUp('b');
      fixture.detectChanges();
      expect(dragState.cursorPosition()).toEqual({ x: 20, y: 150 });

      press('ArrowDown');
      press('ArrowDown');
      expect(dragState.cursorPosition()).toEqual({ x: 20, y: 150 });
      fixture.detectChanges();
      expect(dragState.cursorPosition()).toEqual({ x: 20, y: 250 });

      service.moveToDroppable('other', 0, 0);
      fixture.detectChanges();
      expect(dragState.cursorPosition()).toEqual({ x: 420, y: 100 });
    });

    it('should keep the place the item has inside its slot', () => {
      layout = { top: 100, rowsTop: 0, marginLeft: 8, marginTop: 4 };
      pickUp('b');
      // What the app shows when a drag starts moves the list in the same render
      layout.top = 160;
      fixture.detectChanges();
      expect(dragState.cursorPosition()).toEqual({ x: 28, y: 160 + 54 + 4 });

      press('ArrowUp');
      fixture.detectChanges();
      expect(dragState.cursorPosition()).toEqual({ x: 28, y: 160 + 4 });
    });

    it('should not count what an app shows above the rows when the drag starts', () => {
      pickUp('b');
      layout.rowsTop = 30;
      fixture.detectChanges();

      expect(dragState.cursorPosition()).toEqual({ x: 20, y: 180 });
    });

    it('should stay on the slot the page shows until it renders the next', () => {
      pickUp('b');
      fixture.detectChanges();

      const frame = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(0);
      listElement('list').dispatchEvent(new Event('scroll'));
      const [[paint]] = frame.mock.calls;
      service.moveToDroppable('other', 0, 0);
      paint(0);
      expect(dragState.cursorPosition()).toEqual({ x: 20, y: 150 });
    });

    it('should move the preview in the render that moves the slot', () => {
      const scheduler = TestBed.inject(DragSchedulerService);
      let written: unknown = null;
      const writer = (): void => {
        written = dragState.cursorPosition();
      };
      scheduler.addFrameWriter(writer);
      pickUp('b');
      fixture.detectChanges();

      press('ArrowDown');
      fixture.detectChanges();

      expect(written).toEqual({ x: 20, y: 200 });
      scheduler.removeFrameWriter(writer);
    });

    it('should go by the placeholder alone when it first renders in another slot', () => {
      layout = { top: 100, rowsTop: 0, marginLeft: 8, marginTop: 4 };
      pickUp('b');
      press('ArrowUp');
      fixture.detectChanges();

      expect(dragState.cursorPosition()).toEqual({ x: 20, y: 100 });
    });

    it('should follow a scroll in the next frame, with no position while out of view', async () => {
      const list = listElement('list');
      list.style.cssText = 'height:200px; overflow:auto';
      const spacer = document.createElement('div');
      spacer.style.height = '1000px';
      list.append(spacer);
      pickUp('b');
      fixture.detectChanges();

      list.scrollTop = 30;
      list.dispatchEvent(new Event('scroll'));
      await nextFrame();
      expect(dragState.cursorPosition()).toEqual({ x: 20, y: 120 });

      list.scrollTop = 100;
      list.dispatchEvent(new Event('scroll'));
      await nextFrame();
      expect(dragState.cursorPosition()).toBeNull();

      list.scrollTop = 0;
      list.dispatchEvent(new Event('scroll'));
      await nextFrame();
      expect(dragState.cursorPosition()).toEqual({ x: 20, y: 150 });
    });

    it('coalesces viewport changes and drops pending work on external cancellation', async () => {
      pickUp('b');
      fixture.detectChanges();
      await initialMeasurement();
      const measure = vi.spyOn(TestBed.inject(DragIndexCalculatorService), 'getShownSlot');
      const scroll = (): void => {
        listElement('list').dispatchEvent(new Event('scroll'));
      };
      scroll();
      scroll();
      window.dispatchEvent(new Event('resize'));
      await nextFrame();
      expect(measure).toHaveBeenCalledTimes(1);

      scroll();
      dragState.cancelDrag();
      scroll();
      window.dispatchEvent(new Event('resize'));
      await nextFrame();
      expect(measure).toHaveBeenCalledTimes(1);
    });

    it('should stop with the drag', async () => {
      pickUp('b');
      fixture.detectChanges();
      press('Escape');
      fixture.detectChanges();
      const requestFrame = vi.spyOn(window, 'requestAnimationFrame');

      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(requestFrame).not.toHaveBeenCalled();
      expect(dragState.cursorPosition()).toBeNull();
    });

    describe('in a list without a placeholder', () => {
      beforeEach(() => {
        fixture.componentInstance.rendersPlaceholder.set(false);
        layout = { top: 100, rowsTop: 0, marginLeft: 8, marginTop: 4 };
      });

      it('should take the place of the row a drop moves down', () => {
        pickUp('b');
        fixture.detectChanges();
        expect(dragState.cursorPosition()).toEqual({ x: 28, y: 158 });

        // Before row d, now the second one shown below a
        press('ArrowDown');
        fixture.detectChanges();
        expect(dragState.cursorPosition()).toEqual(
          (({ x, y }) => ({ x, y }))(
            fixture.nativeElement.querySelector('[data-draggable-id="d"]').getBoundingClientRect(),
          ),
        );
      });

      it('should follow the last row at the end, as far apart as the rows are', () => {
        pickUp('d');
        fixture.detectChanges();

        expect(dragState.cursorPosition()).toEqual({ x: 28, y: 100 + 3 * 54 + 4 });
      });

      it('should start an empty list inside its padding', () => {
        listElement('other').style.padding = '12px 6px';
        pickUp('a');
        fixture.detectChanges();
        service.moveToDroppable('other', 0, 0);
        fixture.detectChanges();

        expect(dragState.cursorPosition()).toEqual({ x: 426, y: 112 });
      });
    });
  });

  it('only reads rendered IDs on pickup and navigation in a large fixed list', () => {
    const fixture = TestBed.createComponent(VirtualLiveLists);
    const idOf = vi.spyOn(fixture.componentInstance, 'idOf');
    fixture.componentInstance.ids.set(Array.from({ length: 100_000 }, (_, i) => String(i)));
    fixture.detectChanges();
    const item = fixture.nativeElement.querySelector('[data-draggable-id="1"]');
    item.getBoundingClientRect = () => new DOMRect(0, 50, 300, 50);
    idOf.mockClear();
    item.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    fixture.detectChanges();
    service.moveDown();
    fixture.detectChanges();
    expect(service.targetIndex()).toBe(2);
    expect(idOf.mock.calls.length).toBeLessThan(100);
    dragState.cancelDrag();
    fixture.destroy();
  });

  describe.each([
    { kind: 'a plain list', host: PlainLiveLists },
    { kind: 'a virtual list', host: VirtualLiveLists },
  ])('when $kind changes during the drag', ({ host }) => {
    let fixture: ComponentFixture<LiveLists>;

    /** Pick `id` up from a list of `items` */
    const pickUp = (id: string, items: string): void => {
      fixture = TestBed.createComponent<LiveLists>(host);
      // Rows are 50px tall, from the top of the page
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: Element,
      ) {
        const index = fixture.componentInstance
          .ids()
          .indexOf(this.getAttribute('data-draggable-id') ?? '');
        return index >= 0 ? new DOMRect(0, index * 50, 300, 50) : new DOMRect(0, 0, 300, 600);
      });
      change(items);
      press(' ', fixture.nativeElement.querySelector(`[data-draggable-id="${id}"]`));
    };

    const press = (key: string, target: EventTarget = document): void => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      fixture.detectChanges();
    };

    const change = (items: string, list: 'ids' | 'otherIds' = 'ids'): void => {
      fixture.componentInstance[list].set(items.split(' '));
      fixture.detectChanges();
    };

    const items = (list: 'ids' | 'otherIds' = 'ids'): string =>
      fixture.componentInstance[list]().join(' ');

    afterEach(() => {
      dragState.cancelDrag();
      fixture.destroy();
      vi.restoreAllMocks();
    });

    it.each([
      { drag: 'b', to: 'below', keys: ['ArrowDown'], added: 'x a b c d', dropped: 'x a c b d' },
      { drag: 'd', to: 'above', keys: ['ArrowUp'], added: 'x a b c d', dropped: 'x a b d c' },
      { drag: 'd', to: 'above', keys: ['ArrowUp'], added: 'b c d', dropped: 'b d c' },
      {
        drag: 'a',
        to: 'below',
        keys: ['ArrowDown', 'ArrowDown'],
        added: 'a b x c d',
        dropped: 'b x c a d',
      },
    ])(
      'should keep a slot $to the item between the same items ($added)',
      ({ drag, keys, added, dropped }) => {
        pickUp(drag, 'a b c d');
        keys.forEach((key) => press(key));

        change(added);
        press(' ');

        expect(items()).toBe(dropped);
      },
    );

    it.each(['x a b c d', 'a x b c d', 'a b x c d', 'b c d', 'x'])(
      'should leave an item that has not moved where it is (%s)',
      (changed) => {
        pickUp('b', 'a b c d');

        change(changed);
        press(' ');

        expect(items()).toBe(changed);
      },
    );

    it('should keep the end slot when the dragged item is sorted to the top', () => {
      pickUp('d', 'a b c d e');
      press('ArrowDown');

      change('d a b c e');
      press(' ');

      expect(items()).toBe('a b c e d');
    });

    it('should keep the end slot when the last item is sorted to the top', () => {
      pickUp('a', 'a b c d');
      press('ArrowDown');
      press('ArrowDown');
      press('ArrowDown');

      change('d a b c');
      expect(service.targetIndex()).toBe(3);
      press('ArrowUp');
      press(' ');

      expect(items()).toBe('d b a c');
    });

    it('should keep the slot in another list between the same items', () => {
      pickUp('a', 'a b');
      change('p q r', 'otherIds');
      service.moveToDroppable('other', 2, 3);
      fixture.detectChanges();

      change('x p q r', 'otherIds');
      press(' ');

      expect(items('otherIds')).toBe('x p q a r');
      expect(items()).toBe('b');
    });

    it('should move one slot per key when the app moves the item along', () => {
      const moves: number[] = [];
      pickUp('a', 'a b c d e f');
      fixture.componentInstance.onMove = ({ draggableId, currentIndex }) => {
        moves.push(currentIndex);
        fixture.componentInstance.ids.update((ids) => {
          const next = ids.filter((id) => id !== draggableId);
          next.splice(currentIndex, 0, draggableId);
          return next;
        });
      };

      press('ArrowDown');
      expect({ items: items(), target: service.targetIndex() }).toEqual({
        items: 'b a c d e f',
        target: 1,
      });
      press('ArrowDown');
      press(' ');

      expect(items()).toBe('b c a d e f');
      expect(moves).toEqual([1, 2]);
    });
  });

  // A list without a reveal of its own scrolls the slot a live update moves into view, as it does
  // for a key (vdnd-virtual-scroll reveals its placeholder itself)
  describe('when the items of a plain list move the slot', () => {
    let fixture: ComponentFixture<PlainLiveLists>;
    let revealSlot: Mock;

    const press = (key: string, target: EventTarget = document): void => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      fixture.detectChanges();
    };

    const change = (items: string): void => {
      fixture.componentInstance.ids.set(items.split(' '));
      fixture.detectChanges();
    };

    beforeEach(() => {
      fixture = TestBed.createComponent(PlainLiveLists);
      // Rows are 50px tall, from the top of the page
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: Element,
      ) {
        const index = fixture.componentInstance
          .ids()
          .indexOf(this.getAttribute('data-draggable-id') ?? '');
        return index >= 0 ? new DOMRect(0, index * 50, 300, 50) : new DOMRect(0, 0, 300, 600);
      });
      change('a b c d');
      press(' ', fixture.nativeElement.querySelector('[data-draggable-id="b"]'));
      press('ArrowDown');
      // The key's own reveals are done
      fixture.detectChanges();
      revealSlot = vi.spyOn(TestBed.inject(DragIndexCalculatorService), 'revealSlot');
    });

    afterEach(() => {
      dragState.cancelDrag();
      fixture.destroy();
      vi.restoreAllMocks();
    });

    it('should scroll the slot into view', () => {
      change('x y a b c d');

      expect(service.targetIndex()).toBe(4);
      expect(revealSlot).toHaveBeenCalledWith(
        expect.any(HTMLElement),
        dragState.placeholderIndex(),
        50,
      );
    });

    it('should leave the scroll alone while the slot stays', () => {
      change('a b c d e');

      expect(service.targetIndex()).toBe(2);
      expect(revealSlot).not.toHaveBeenCalled();
    });
  });
});
