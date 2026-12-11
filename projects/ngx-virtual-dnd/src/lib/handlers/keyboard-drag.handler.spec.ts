/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterNextRender, EnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  KeyboardDragCallbacks,
  KeyboardDragDeps,
  KeyboardDragHandler,
} from './keyboard-drag.handler';
import { PositionCalculatorService } from '../services/position-calculator.service';
import { DragIndexCalculatorService } from '../services/drag-index-calculator.service';
import { DroppableRegistryService } from '../services/droppable-registry.service';

jest.mock('@angular/core', () => {
  const actual = jest.requireActual('@angular/core');
  return {
    ...actual,
    afterNextRender: jest.fn(),
  };
});

describe('KeyboardDragHandler', () => {
  const afterNextRenderMock = jest.mocked(afterNextRender);

  let handler: KeyboardDragHandler;
  let mockDragState: any;
  let mockKeyboardDrag: any;
  let mockPositionCalculator: any;
  let mockDragIndexCalculator: any;
  let mockElementClone: any;
  let mockNgZone: any;
  let mockEnvInjector: any;
  let mockCallbacks: KeyboardDragCallbacks;
  let mockContext: {
    element: HTMLElement;
    draggableId: string;
    groupName: string | null;
    data: unknown;
  };

  /** Droppables the mocked position calculator resolves by ID (stands in for the registry). */
  const droppablesById = new Map<string, HTMLElement>();

  const createElement = (): HTMLElement => {
    const el = document.createElement('div');
    el.getBoundingClientRect = jest.fn().mockReturnValue({
      left: 100,
      top: 200,
      width: 200,
      height: 50,
    });
    return el;
  };

  beforeEach(() => {
    mockDragState = {
      sourceIndex: jest.fn().mockReturnValue(0),
      placeholderIndex: jest.fn().mockReturnValue(2),
      sourceDroppableId: jest.fn().mockReturnValue('list-1'),
      activeDroppableId: jest.fn().mockReturnValue('list-1'),
      draggedItem: jest.fn().mockReturnValue({ height: 50 }),
      setActiveDroppable: jest.fn(),
    };

    mockKeyboardDrag = {
      isActive: jest.fn().mockReturnValue(false),
      startKeyboardDrag: jest.fn(),
      completeKeyboardDrag: jest.fn(),
      endKeyboardDrag: jest.fn(),
      clampTargetIndex: jest.fn(),
      cancelKeyboardDrag: jest.fn(),
      moveUp: jest.fn(),
      moveDown: jest.fn(),
      moveToDroppable: jest.fn(),
      targetIndex: jest.fn().mockReturnValue(0),
    };

    mockPositionCalculator = {
      getDroppableParent: jest.fn().mockReturnValue(createElement()),
      getDroppableId: jest.fn().mockReturnValue('list-1'),
      findAdjacentDroppable: jest.fn(),
      canDropIntoById: jest.fn().mockReturnValue(true),
      getDroppableById: jest.fn((id: string) => droppablesById.get(id) ?? null),
    };
    droppablesById.clear();

    mockDragIndexCalculator = {
      getTotalItemCount: jest.fn().mockReturnValue(5),
      clearCache: jest.fn(),
      getScrollGeometry: jest.fn().mockReturnValue({ rect: { top: 200 }, scrollTop: 0 }),
      // The item is the list's first row
      getStrategyForDroppable: jest.fn().mockReturnValue({ findIndexAtOffset: () => 0 }),
      warnIfNotItemHeight: jest.fn(),
    };

    mockElementClone = {
      cloneElement: jest.fn().mockReturnValue(createElement()),
    };

    mockNgZone = {
      runOutsideAngular: jest.fn((fn: () => void) => fn()),
      run: jest.fn((fn: () => void) => fn()),
    };

    mockEnvInjector = {};

    mockCallbacks = {
      onDragStart: jest.fn(),
      onDragEnd: jest.fn(),
      getParentDroppableId: jest.fn().mockReturnValue('list-1'),
    };

    mockContext = {
      element: createElement(),
      draggableId: 'item-1',
      groupName: 'test-group',
      data: { name: 'Test' },
    };

    afterNextRenderMock.mockClear();

    handler = new KeyboardDragHandler({
      dragState: mockDragState,
      keyboardDrag: mockKeyboardDrag,
      positionCalculator: mockPositionCalculator,
      dragIndexCalculator: mockDragIndexCalculator,
      elementClone: mockElementClone,
      overlayContainer: {
        hasTemplatePreview: jest.fn().mockReturnValue(false),
        warnIfNoPreview: jest.fn(),
      },
      ngZone: mockNgZone,
      envInjector: mockEnvInjector,
      callbacks: mockCallbacks,
      getContext: () => mockContext,
    } as unknown as KeyboardDragDeps);
  });

  afterEach(() => {
    handler.destroy();
  });

  describe('isActive', () => {
    it('should be active for the keyboard drag this handler started', () => {
      handler.activate();

      mockKeyboardDrag.isActive.mockReturnValue(false);
      expect(handler.isActive()).toBe(false);

      mockKeyboardDrag.isActive.mockReturnValue(true);
      expect(handler.isActive()).toBe(true);
    });

    it("should not be active for another item's keyboard drag", () => {
      mockKeyboardDrag.isActive.mockReturnValue(true);

      expect(handler.isActive()).toBe(false);
    });

    it('should not be active once its drag was replaced by another', () => {
      handler.activate();
      mockKeyboardDrag.isActive.mockReturnValue(true);

      mockDragState.draggedItem.mockReturnValue({ height: 50 });

      expect(handler.isActive()).toBe(false);
    });

    it('should not be active after its drag completed', () => {
      handler.activate();
      mockKeyboardDrag.isActive.mockReturnValue(true);

      handler.complete();

      expect(handler.isActive()).toBe(false);
    });
  });

  describe('activate', () => {
    it('should start a keyboard drag', () => {
      handler.activate();

      expect(mockElementClone.cloneElement).toHaveBeenCalledWith(mockContext.element);
      expect(mockKeyboardDrag.startKeyboardDrag).toHaveBeenCalledWith(
        expect.objectContaining({
          draggableId: 'item-1',
          droppableId: 'list-1',
          element: mockContext.element,
          height: 50,
          width: 200,
          data: { name: 'Test' },
        }),
        0, // sourceIndex
        5, // totalItemCount
        'list-1', // droppableId
      );
    });

    it('should skip cloning when a template-based preview is active', () => {
      const cloneSpy = jest.fn().mockReturnValue(createElement());
      const templateHandler = new KeyboardDragHandler({
        dragState: mockDragState,
        keyboardDrag: mockKeyboardDrag,
        positionCalculator: mockPositionCalculator,
        dragIndexCalculator: mockDragIndexCalculator,
        elementClone: { cloneElement: cloneSpy },
        overlayContainer: {
          hasTemplatePreview: jest.fn().mockReturnValue(true),
          warnIfNoPreview: jest.fn(),
        },
        ngZone: mockNgZone,
        envInjector: mockEnvInjector,
        callbacks: mockCallbacks,
        getContext: () => mockContext,
      } as unknown as KeyboardDragDeps);

      templateHandler.activate();

      expect(cloneSpy).not.toHaveBeenCalled();
      expect(mockKeyboardDrag.startKeyboardDrag).toHaveBeenCalledWith(
        expect.objectContaining({ clonedElement: undefined }),
        expect.anything(),
        expect.anything(),
        expect.anything(),
      );

      templateHandler.destroy();
    });

    it('should emit drag start event', () => {
      handler.activate();

      expect(mockCallbacks.onDragStart).toHaveBeenCalledWith(
        expect.objectContaining({
          draggableId: 'item-1',
          droppableId: 'list-1',
          data: { name: 'Test' },
          position: { x: 100, y: 200 },
          sourceIndex: 0,
        }),
      );
    });

    it('should bail out if no group name', () => {
      mockContext.groupName = null;
      handler.activate();

      expect(mockKeyboardDrag.startKeyboardDrag).not.toHaveBeenCalled();
    });

    it('should bail out if no parent droppable', () => {
      mockPositionCalculator.getDroppableParent.mockReturnValue(null);
      handler.activate();

      expect(mockKeyboardDrag.startKeyboardDrag).not.toHaveBeenCalled();
    });

    it('should bail out if droppable has no ID', () => {
      mockPositionCalculator.getDroppableId.mockReturnValue(null);
      handler.activate();

      expect(mockKeyboardDrag.startKeyboardDrag).not.toHaveBeenCalled();
    });
  });

  describe('handleKey', () => {
    beforeEach(() => {
      handler.activate();
      mockKeyboardDrag.isActive.mockReturnValue(true);
    });

    const createKeyEvent = (key: string): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', { key });
      jest.spyOn(event, 'preventDefault');
      return event;
    };

    it('should return false when not active', () => {
      mockKeyboardDrag.isActive.mockReturnValue(false);
      const event = createKeyEvent('ArrowUp');
      expect(handler.handleKey(event)).toBe(false);
    });

    it('should handle Space key (complete)', () => {
      const event = createKeyEvent(' ');
      jest.spyOn(event, 'stopPropagation');
      const result = handler.handleKey(event);

      expect(result).toBe(true);
      expect(event.preventDefault).toHaveBeenCalled();
      // Stops the same keydown from also reaching the element's host binding (double move)
      expect(event.stopPropagation).toHaveBeenCalled();
      expect(mockKeyboardDrag.endKeyboardDrag).toHaveBeenCalled();
    });

    it('should handle Enter key (complete)', () => {
      const event = createKeyEvent('Enter');
      const result = handler.handleKey(event);

      expect(result).toBe(true);
      expect(event.preventDefault).toHaveBeenCalled();
      expect(mockKeyboardDrag.endKeyboardDrag).toHaveBeenCalled();
    });

    it('should handle Escape key (cancel)', () => {
      const event = createKeyEvent('Escape');
      const result = handler.handleKey(event);

      expect(result).toBe(true);
      expect(event.preventDefault).toHaveBeenCalled();
      expect(mockKeyboardDrag.cancelKeyboardDrag).toHaveBeenCalled();
    });

    it('should handle Tab key (cancel)', () => {
      const event = createKeyEvent('Tab');
      const result = handler.handleKey(event);

      expect(result).toBe(true);
      expect(event.preventDefault).toHaveBeenCalled();
      expect(mockKeyboardDrag.cancelKeyboardDrag).toHaveBeenCalled();
    });

    it('should handle ArrowUp key', () => {
      const event = createKeyEvent('ArrowUp');
      const result = handler.handleKey(event);

      expect(result).toBe(true);
      expect(event.preventDefault).toHaveBeenCalled();
      expect(mockKeyboardDrag.moveUp).toHaveBeenCalled();
    });

    it('should handle ArrowDown key', () => {
      const event = createKeyEvent('ArrowDown');
      const result = handler.handleKey(event);

      expect(result).toBe(true);
      expect(event.preventDefault).toHaveBeenCalled();
      expect(mockKeyboardDrag.moveDown).toHaveBeenCalled();
    });

    // A held key repeats its keydown: holding the Space that picked the item up must not drop it
    it.each([' ', 'Enter'])('should consume a repeated %p without dropping', (key) => {
      const event = new KeyboardEvent('keydown', { key, repeat: true });
      jest.spyOn(event, 'preventDefault');
      jest.spyOn(event, 'stopPropagation');

      expect(handler.handleKey(event)).toBe(true);
      expect(event.preventDefault).toHaveBeenCalled();
      expect(event.stopPropagation).toHaveBeenCalled();
      expect(mockKeyboardDrag.endKeyboardDrag).not.toHaveBeenCalled();
    });

    it('should keep moving on a repeated arrow key', () => {
      const event = new KeyboardEvent('keydown', { key: 'ArrowDown', repeat: true });

      expect(handler.handleKey(event)).toBe(true);
      expect(mockKeyboardDrag.moveDown).toHaveBeenCalled();
    });

    it('should handle ArrowLeft key (cross-list)', () => {
      const element = createElement();
      mockPositionCalculator.findAdjacentDroppable.mockReturnValue({ element, id: 'list-2' });
      mockDragIndexCalculator.getTotalItemCount.mockReturnValue(3);

      const event = createKeyEvent('ArrowLeft');
      const result = handler.handleKey(event);

      expect(result).toBe(true);
      expect(mockPositionCalculator.findAdjacentDroppable).toHaveBeenCalledWith(
        'list-1',
        'left',
        'test-group',
      );
      // The item count comes from DragIndexCalculatorService, not findAdjacentDroppable.
      expect(mockDragIndexCalculator.getTotalItemCount).toHaveBeenCalledWith(
        expect.objectContaining({ droppableElement: element }),
      );
      expect(mockKeyboardDrag.moveToDroppable).toHaveBeenCalledWith('list-2', 0, 3);
    });

    it('should handle ArrowRight key (cross-list)', () => {
      const element = createElement();
      mockPositionCalculator.findAdjacentDroppable.mockReturnValue({ element, id: 'list-2' });
      mockDragIndexCalculator.getTotalItemCount.mockReturnValue(3);

      const event = createKeyEvent('ArrowRight');
      const result = handler.handleKey(event);

      expect(result).toBe(true);
      expect(mockPositionCalculator.findAdjacentDroppable).toHaveBeenCalledWith(
        'list-1',
        'right',
        'test-group',
      );
      expect(mockKeyboardDrag.moveToDroppable).toHaveBeenCalledWith('list-2', 0, 3);
    });

    it('should return false for unhandled keys', () => {
      const event = createKeyEvent('a');
      const result = handler.handleKey(event);

      expect(result).toBe(false);
      expect(event.preventDefault).not.toHaveBeenCalled();
      expect(mockKeyboardDrag.endKeyboardDrag).not.toHaveBeenCalled();
      expect(mockKeyboardDrag.cancelKeyboardDrag).not.toHaveBeenCalled();
    });

    it('should clamp target index to new list size on cross-list move', () => {
      mockKeyboardDrag.targetIndex.mockReturnValue(10);
      const element = createElement();
      mockPositionCalculator.findAdjacentDroppable.mockReturnValue({ element, id: 'list-2' });
      mockDragIndexCalculator.getTotalItemCount.mockReturnValue(3);

      handler.handleKey(createKeyEvent('ArrowRight'));

      expect(mockKeyboardDrag.moveToDroppable).toHaveBeenCalledWith('list-2', 3, 3);
    });
  });

  describe('complete', () => {
    it('should emit drag end event with correct data', () => {
      mockDragState.sourceIndex.mockReturnValue(1);
      mockDragState.placeholderIndex.mockReturnValue(3);
      mockDragState.activeDroppableId.mockReturnValue('list-2');

      handler.complete();

      expect(mockCallbacks.onDragEnd).toHaveBeenCalledWith(
        expect.objectContaining({
          draggableId: 'item-1',
          droppableId: 'list-1',
          cancelled: false,
          sourceIndex: 1,
          destinationIndex: 3,
        }),
      );
      expect(mockKeyboardDrag.endKeyboardDrag).toHaveBeenCalled();
    });

    it('should settle the target once, before dragEnd, and end the drag without clamping again', () => {
      const calls: string[] = [];
      mockKeyboardDrag.clampTargetIndex.mockImplementation(() => calls.push('clamp'));
      jest.mocked(mockCallbacks.onDragEnd).mockImplementation(() => calls.push('dragEnd'));
      mockKeyboardDrag.endKeyboardDrag.mockImplementation(() => calls.push('end'));

      handler.complete();

      expect(calls).toEqual(['clamp', 'dragEnd', 'end']);
      expect(mockKeyboardDrag.completeKeyboardDrag).not.toHaveBeenCalled();
    });

    it('reports no destination when the active target was disabled mid-drag', () => {
      mockDragState.sourceIndex.mockReturnValue(1);
      mockDragState.placeholderIndex.mockReturnValue(3);
      mockDragState.activeDroppableId.mockReturnValue('list-2');
      // list-2 was disabled after the drag navigated into it.
      mockPositionCalculator.canDropIntoById.mockReturnValue(false);

      handler.complete();

      expect(mockCallbacks.onDragEnd).toHaveBeenCalledWith(
        expect.objectContaining({
          cancelled: false,
          destinationIndex: null,
        }),
      );
    });

    it('ends the drag over no list when its target can no longer take the drop', () => {
      const calls: string[] = [];
      mockDragState.activeDroppableId.mockReturnValue('list-2');
      mockDragState.setActiveDroppable = jest.fn((id: string | null) => {
        calls.push(`active:${id}`);
        mockDragState.activeDroppableId.mockReturnValue(id);
      });
      jest.mocked(mockCallbacks.onDragEnd).mockImplementation(() => calls.push('dragEnd'));
      mockKeyboardDrag.endKeyboardDrag.mockImplementation(() => calls.push('end'));
      // list-2 was hidden after the drag navigated into it
      mockPositionCalculator.canDropIntoById.mockImplementation((id: string) => id !== 'list-2');
      const source = createElement();
      droppablesById.set('list-1', source);

      handler.complete();

      // The drag state delivers the drop to its active list: none
      expect(calls).toEqual(['active:null', 'dragEnd', 'end']);
      expect(mockCallbacks.onDragEnd).toHaveBeenCalledWith(
        expect.objectContaining({ cancelled: false, destinationIndex: null }),
      );
      // Focus goes back to the source list
      (afterNextRenderMock.mock.calls.at(-1)?.[0] as () => void)();
      expect(mockPositionCalculator.getDroppableById).toHaveBeenLastCalledWith('list-1');
    });

    it('normalizes destination index for a same-list no-op drop', () => {
      mockDragState.sourceIndex.mockReturnValue(3);
      mockDragState.placeholderIndex.mockReturnValue(4);
      mockDragState.activeDroppableId.mockReturnValue('list-1');

      handler.complete();

      expect(mockCallbacks.onDragEnd).toHaveBeenCalledWith(
        expect.objectContaining({
          sourceIndex: 3,
          destinationIndex: 3,
        }),
      );
    });

    it('normalizes destination index for a same-list move down', () => {
      mockDragState.sourceIndex.mockReturnValue(1);
      mockDragState.placeholderIndex.mockReturnValue(4);
      mockDragState.activeDroppableId.mockReturnValue('list-1');

      handler.complete();

      expect(mockCallbacks.onDragEnd).toHaveBeenCalledWith(
        expect.objectContaining({
          sourceIndex: 1,
          destinationIndex: 3,
        }),
      );
    });

    it('keeps destination index for a same-list move up', () => {
      mockDragState.sourceIndex.mockReturnValue(3);
      mockDragState.placeholderIndex.mockReturnValue(1);
      mockDragState.activeDroppableId.mockReturnValue('list-1');

      handler.complete();

      expect(mockCallbacks.onDragEnd).toHaveBeenCalledWith(
        expect.objectContaining({
          sourceIndex: 3,
          destinationIndex: 1,
        }),
      );
    });

    it('keeps destination index for cross-list drops', () => {
      mockDragState.sourceIndex.mockReturnValue(1);
      mockDragState.placeholderIndex.mockReturnValue(4);
      mockDragState.activeDroppableId.mockReturnValue('list-2');

      handler.complete();

      expect(mockCallbacks.onDragEnd).toHaveBeenCalledWith(
        expect.objectContaining({
          sourceIndex: 1,
          destinationIndex: 4,
        }),
      );
    });

    it('restores focus when the draggable ID has selector-sensitive characters', () => {
      mockContext.draggableId = 'item-"quoted"\\[one]';
      const element = document.createElement('button');
      element.setAttribute('data-draggable-id', mockContext.draggableId);
      const focusSpy = jest.spyOn(element, 'focus');
      document.body.appendChild(element);

      handler.complete();

      const callback = afterNextRenderMock.mock.calls.at(-1)?.[0] as () => void;
      expect(() => callback()).not.toThrow();
      expect(focusSpy).toHaveBeenCalled();

      element.remove();
    });

    it('focuses the first destination draggable when destination ID has selector-sensitive characters', () => {
      const destinationId = 'list-"quoted"\\[one]';
      mockDragState.activeDroppableId.mockReturnValue(destinationId);
      mockContext.draggableId = 'missing-"quoted"\\[one]';

      const destination = document.createElement('div');
      destination.setAttribute('data-droppable-id', destinationId);
      droppablesById.set(destinationId, destination);
      const firstDraggable = document.createElement('button');
      firstDraggable.setAttribute('data-draggable-id', 'first');
      const focusSpy = jest.spyOn(firstDraggable, 'focus');
      destination.appendChild(firstDraggable);
      document.body.appendChild(destination);

      handler.complete();

      const callback = afterNextRenderMock.mock.calls.at(-1)?.[0] as () => void;
      expect(() => callback()).not.toThrow();
      expect(focusSpy).toHaveBeenCalled();

      destination.remove();
    });

    it('restores focus to the dropped item inside an open shadow root', () => {
      mockDragState.activeDroppableId.mockReturnValue('list-2');
      mockContext.draggableId = 'shadow-item';
      const host = document.createElement('div');
      document.body.appendChild(host);
      const list = document.createElement('div');
      list.setAttribute('data-droppable-id', 'list-2');
      droppablesById.set('list-2', list);
      host.attachShadow({ mode: 'open' }).appendChild(list);
      const first = document.createElement('button');
      first.setAttribute('data-draggable-id', 'first');
      const dropped = document.createElement('button');
      dropped.setAttribute('data-draggable-id', 'shadow-item');
      list.append(first, dropped);
      const firstFocus = jest.spyOn(first, 'focus');
      const droppedFocus = jest.spyOn(dropped, 'focus');

      handler.complete();
      const callback = afterNextRenderMock.mock.calls.at(-1)?.[0] as () => void;
      callback();

      expect(droppedFocus).toHaveBeenCalled();
      expect(firstFocus).not.toHaveBeenCalled();
      host.remove();
    });

    it('focuses the first destination draggable when the dropped item is not rendered', () => {
      // Dropped into list-2; the drop clears the drag state before the focus callback runs
      mockDragState.activeDroppableId.mockReturnValue('list-2');
      mockKeyboardDrag.endKeyboardDrag.mockImplementation(() => {
        mockDragState.activeDroppableId.mockReturnValue(null);
        mockDragState.sourceDroppableId.mockReturnValue(null);
      });
      mockContext.draggableId = 'not-rendered';
      const createList = (id: string): HTMLButtonElement => {
        const list = document.createElement('div');
        list.setAttribute('data-droppable-id', id);
        droppablesById.set(id, list);
        const firstDraggable = document.createElement('button');
        firstDraggable.setAttribute('data-draggable-id', `${id}-first`);
        list.appendChild(firstDraggable);
        document.body.appendChild(list);
        return firstDraggable;
      };
      const sourceFirst = createList('list-1');
      const destinationFirst = createList('list-2');
      const sourceFocus = jest.spyOn(sourceFirst, 'focus');
      const destinationFocus = jest.spyOn(destinationFirst, 'focus');

      handler.complete();
      const callback = afterNextRenderMock.mock.calls.at(-1)?.[0] as () => void;
      callback();

      expect(destinationFocus).toHaveBeenCalled();
      expect(sourceFocus).not.toHaveBeenCalled();
      // The list is looked up through the droppable registry, not a document query
      expect(mockPositionCalculator.getDroppableById).toHaveBeenCalledWith('list-2');
      sourceFirst.parentElement?.remove();
      destinationFirst.parentElement?.remove();
    });
  });

  describe('cancel', () => {
    it('should emit drag end event with cancelled=true', () => {
      mockDragState.sourceIndex.mockReturnValue(1);

      handler.cancel();

      expect(mockCallbacks.onDragEnd).toHaveBeenCalledWith(
        expect.objectContaining({
          draggableId: 'item-1',
          cancelled: true,
          destinationIndex: null,
        }),
      );
      expect(mockKeyboardDrag.cancelKeyboardDrag).toHaveBeenCalled();
    });
  });

  describe('cancel focus fallback', () => {
    it('focuses the first source draggable when the cancelled item is not rendered', () => {
      mockKeyboardDrag.isActive.mockReturnValue(true);
      mockDragState.activeDroppableId.mockReturnValue('list-2');
      mockKeyboardDrag.cancelKeyboardDrag.mockImplementation(() => {
        mockDragState.activeDroppableId.mockReturnValue(null);
        mockDragState.sourceDroppableId.mockReturnValue(null);
      });
      mockContext.draggableId = 'not-rendered';
      const createList = (id: string): HTMLButtonElement => {
        const list = document.createElement('div');
        list.setAttribute('data-droppable-id', id);
        droppablesById.set(id, list);
        const firstDraggable = document.createElement('button');
        firstDraggable.setAttribute('data-draggable-id', `${id}-first`);
        list.appendChild(firstDraggable);
        document.body.appendChild(list);
        return firstDraggable;
      };
      const sourceFirst = createList('list-1');
      const hoveredFirst = createList('list-2');
      const sourceFocus = jest.spyOn(sourceFirst, 'focus');
      const hoveredFocus = jest.spyOn(hoveredFirst, 'focus');

      handler.cancel();
      const callback = afterNextRenderMock.mock.calls.at(-1)?.[0] as () => void;
      callback();

      // A cancelled item goes back to its source list, not the list it was hovering
      expect(sourceFocus).toHaveBeenCalled();
      expect(hoveredFocus).not.toHaveBeenCalled();
      sourceFirst.parentElement?.remove();
      hoveredFirst.parentElement?.remove();
    });
  });

  describe('cross-list movement', () => {
    beforeEach(() => {
      handler.activate();
      mockKeyboardDrag.isActive.mockReturnValue(true);
    });

    it('should not move if no current droppable', () => {
      mockDragState.activeDroppableId.mockReturnValue(null);

      handler.handleKey(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));

      expect(mockPositionCalculator.findAdjacentDroppable).not.toHaveBeenCalled();
    });

    it('should not move if no group name', () => {
      mockContext.groupName = null;

      handler.handleKey(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));

      expect(mockPositionCalculator.findAdjacentDroppable).not.toHaveBeenCalled();
    });

    it('should not move if no adjacent droppable found', () => {
      mockPositionCalculator.findAdjacentDroppable.mockReturnValue(null);

      handler.handleKey(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));

      expect(mockKeyboardDrag.moveToDroppable).not.toHaveBeenCalled();
    });
  });

  describe('document listener lifecycle', () => {
    // The dragged element is hidden (display: none) during a keyboard drag, so keys must
    // reach the handler through the document listener that activate() installs.
    const pressOnDocument = (key: string): void => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    };

    beforeEach(() => {
      mockKeyboardDrag.isActive.mockReturnValue(true);
    });

    it('should not handle document keys before activation', () => {
      pressOnDocument('ArrowDown');

      expect(mockKeyboardDrag.moveDown).not.toHaveBeenCalled();
    });

    it('should handle document keys after activation', () => {
      handler.activate();

      pressOnDocument('ArrowDown');

      expect(mockKeyboardDrag.moveDown).toHaveBeenCalledTimes(1);
    });

    it('should stop handling document keys after complete', () => {
      handler.activate();
      handler.complete();

      pressOnDocument('ArrowDown');

      expect(mockKeyboardDrag.moveDown).not.toHaveBeenCalled();
    });

    it('should stop handling document keys after cancel', () => {
      handler.activate();
      handler.cancel();

      pressOnDocument('ArrowDown');

      expect(mockKeyboardDrag.moveDown).not.toHaveBeenCalled();
    });

    it('should stop listening when its drag ended without it', () => {
      const addListener = jest.spyOn(document, 'addEventListener');
      const removeListener = jest.spyOn(document, 'removeEventListener');
      try {
        handler.activate();
        const added = addListener.mock.calls.find(([type]) => type === 'keydown') ?? [];
        // The keyboard drag state was reset elsewhere; another item's keyboard drag started
        mockDragState.draggedItem.mockReturnValue({ height: 50 });

        pressOnDocument('ArrowDown');
        pressOnDocument('ArrowDown');

        expect(mockKeyboardDrag.moveDown).not.toHaveBeenCalled();
        expect(added).not.toEqual([]);
        expect(removeListener).toHaveBeenCalledWith(...added);
      } finally {
        addListener.mockRestore();
        removeListener.mockRestore();
      }
    });

    it('should stop handling document keys after destroy', () => {
      handler.activate();
      handler.destroy();

      pressOnDocument('ArrowDown');

      expect(mockKeyboardDrag.moveDown).not.toHaveBeenCalled();
    });
  });

  describe('keys pressed outside the item', () => {
    let page: HTMLElement;

    /** Press a key on an element of the page. Returns whether the key was left to it. */
    const press = (target: Element, key: string): boolean => {
      const onKeydown = jest.fn();
      target.addEventListener('keydown', onKeydown);
      const event = new KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
        composed: true,
      });
      target.dispatchEvent(event);
      target.removeEventListener('keydown', onKeydown);
      return onKeydown.mock.calls.length === 1 && !event.defaultPrevented;
    };

    const append = <K extends keyof HTMLElementTagNameMap>(
      tag: K,
      parent: Node = page,
    ): HTMLElementTagNameMap[K] => parent.appendChild(document.createElement(tag));

    beforeEach(() => {
      page = document.body.appendChild(document.createElement('div'));
      page.appendChild(mockContext.element);
      mockKeyboardDrag.isActive.mockReturnValue(true);
      handler.activate();
    });

    afterEach(() => {
      handler.destroy();
      page.remove();
    });

    it('should leave what is typed into a field to the field', () => {
      const field = append('input');

      for (const key of [' ', 'Enter', 'Tab', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight']) {
        expect([key, press(field, key)]).toEqual([key, true]);
      }

      expect(mockKeyboardDrag.moveDown).not.toHaveBeenCalled();
      expect(mockKeyboardDrag.moveUp).not.toHaveBeenCalled();
      expect(mockPositionCalculator.findAdjacentDroppable).not.toHaveBeenCalled();
      expect(mockCallbacks.onDragEnd).not.toHaveBeenCalled();
    });

    it('should leave what is typed into editable content or a shadow root to it', () => {
      const editor = append('div');
      editor.setAttribute('contenteditable', 'true');
      const shadowField = append('input', append('div').attachShadow({ mode: 'open' }));

      expect(press(append('p', editor), ' ')).toBe(true);
      expect(press(shadowField, ' ')).toBe(true);
      expect(mockCallbacks.onDragEnd).not.toHaveBeenCalled();
    });

    it('should cancel the drag with Escape pressed in a field', () => {
      expect(press(append('input'), 'Escape')).toBe(false);

      expect(mockCallbacks.onDragEnd).toHaveBeenCalledWith(
        expect.objectContaining({ cancelled: true }),
      );
    });

    it('should take the keys pressed in an editor around the item', () => {
      const editor = append('div');
      editor.setAttribute('contenteditable', 'true');
      editor.appendChild(mockContext.element);

      expect(press(editor, 'ArrowDown')).toBe(false);

      expect(mockKeyboardDrag.moveDown).toHaveBeenCalledTimes(1);
    });

    it('should take the keys pressed on a button', () => {
      expect(press(append('button'), 'ArrowDown')).toBe(false);

      expect(mockKeyboardDrag.moveDown).toHaveBeenCalledTimes(1);
    });

    it('should keep the Escape that cancels the drag from a dialog around the list', () => {
      expect(press(document.body, 'Escape')).toBe(false);

      const onKeydown = jest.fn();
      handler.activate();
      document.body.addEventListener('keydown', onKeydown);
      press(page, 'Escape');
      document.body.removeEventListener('keydown', onKeydown);

      expect(onKeydown).not.toHaveBeenCalled();
    });
  });

  // Issue #25: cross-list keyboard navigation must derive the destination list's item count
  // through DragIndexCalculatorService (the single source of truth), not the duplicated
  // spacer/itemHeight division that mis-counted dynamic-height and vdnd-virtual-content lists.
  describe('cross-list item counting (issue #25)', () => {
    const created: HTMLElement[] = [];
    const unregisters: (() => void)[] = [];
    let realPositionCalc: PositionCalculatorService;
    let realIndexCalc: DragIndexCalculatorService;
    let localHandler: KeyboardDragHandler;

    function stubRect(el: HTMLElement, left: number): void {
      el.getBoundingClientRect = () =>
        ({
          top: 0,
          left,
          right: left + 100,
          bottom: 100,
          width: 100,
          height: 100,
          x: left,
          y: 0,
          toJSON: () => ({}),
        }) as DOMRect;
    }

    function makeDroppable(id: string, left: number): HTMLElement {
      const el = document.createElement('div');
      el.setAttribute('data-droppable-id', id);
      el.setAttribute('data-droppable-group', 'test-group');
      stubRect(el, left);
      document.body.appendChild(el);
      created.push(el);
      unregisters.push(TestBed.inject(DroppableRegistryService).register(el, id, 'test-group'));
      return el;
    }

    beforeEach(() => {
      TestBed.configureTestingModule({
        providers: [PositionCalculatorService, DragIndexCalculatorService],
      });
      realPositionCalc = TestBed.inject(PositionCalculatorService);
      realIndexCalc = TestBed.inject(DragIndexCalculatorService);

      mockKeyboardDrag.isActive.mockReturnValue(true);
      // Large current target index so the clamp lands exactly on the list's item count.
      mockKeyboardDrag.targetIndex.mockReturnValue(100);
      mockDragState.activeDroppableId.mockReturnValue('source-list');

      localHandler = new KeyboardDragHandler({
        dragState: mockDragState,
        keyboardDrag: mockKeyboardDrag,
        positionCalculator: realPositionCalc,
        dragIndexCalculator: realIndexCalc,
        elementClone: mockElementClone,
        overlayContainer: {
          hasTemplatePreview: jest.fn().mockReturnValue(false),
          warnIfNoPreview: jest.fn(),
        },
        ngZone: mockNgZone,
        envInjector: TestBed.inject(EnvironmentInjector),
        callbacks: mockCallbacks,
        getContext: () => ({ ...mockContext, groupName: 'test-group' }),
      } as unknown as KeyboardDragDeps);

      // Source list on the left so the target is the right-hand neighbour. The dragged item
      // starts in it.
      makeDroppable('source-list', 0).appendChild(mockContext.element);
      localHandler.activate();
    });

    afterEach(() => {
      localHandler.destroy();
      unregisters.forEach((unregister) => unregister());
      unregisters.length = 0;
      created.forEach((el) => el.remove());
      created.length = 0;
    });

    it('clamps to the true item count for a dynamic-height list, not spacer/itemHeight division', () => {
      // Models a dynamic-height list: it publishes its true N via data-total-items (12) while
      // data-item-height is only a nominal estimate. The old duplicated logic ignored
      // data-total-items and divided spacer height (900) by data-item-height (50) = 18, which
      // overshoots when rows vary in height. The fix reads data-total-items instead.
      const target = makeDroppable('dynamic-list', 200);
      const virtualScroll = document.createElement('vdnd-virtual-scroll');
      virtualScroll.setAttribute('data-item-height', '50');
      virtualScroll.setAttribute('data-total-items', '12');
      const spacer = document.createElement('div');
      spacer.className = 'vdnd-virtual-scroll-spacer';
      spacer.style.height = '900px';
      virtualScroll.appendChild(spacer);
      target.appendChild(virtualScroll);

      localHandler.handleKey(new KeyboardEvent('keydown', { key: 'ArrowRight' }));

      expect(mockKeyboardDrag.moveToDroppable).toHaveBeenCalledWith('dynamic-list', 12, 12);
    });

    it('clamps to the true item count for a vdnd-virtual-content list, not the rendered DOM count', () => {
      // True N = 20 (data-total-items), but only 4 items are rendered in the virtual window.
      const target = document.createElement('vdnd-virtual-content');
      target.setAttribute('data-droppable-id', 'content-list');
      target.setAttribute('data-droppable-group', 'test-group');
      target.setAttribute('data-item-height', '40');
      target.setAttribute('data-total-items', '20');
      stubRect(target, 200);
      for (let i = 0; i < 4; i++) {
        const child = document.createElement('div');
        child.setAttribute('data-draggable-id', `rendered-${i}`);
        target.appendChild(child);
      }
      document.body.appendChild(target);
      created.push(target);
      unregisters.push(
        TestBed.inject(DroppableRegistryService).register(target, 'content-list', 'test-group'),
      );

      localHandler.handleKey(new KeyboardEvent('keydown', { key: 'ArrowRight' }));

      expect(mockKeyboardDrag.moveToDroppable).toHaveBeenCalledWith('content-list', 20, 20);
    });
  });
});
