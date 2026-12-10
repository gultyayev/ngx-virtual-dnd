/* eslint-disable @typescript-eslint/no-explicit-any */
import { PointerDragHandler, PointerDragCallbacks, PointerDragDeps } from './pointer-drag.handler';

describe('PointerDragHandler', () => {
  let handler: PointerDragHandler;
  let mockNgZone: any;
  let mockCallbacks: PointerDragCallbacks;
  let mockContext: any;
  let isDragging: boolean;
  let otherDragActive: boolean;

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

  /** Create a MouseEvent with a real target element (JSDOM requires this). */
  const createMouseEvent = (
    type: string,
    x: number,
    y: number,
    button = 0,
    target?: HTMLElement,
  ): MouseEvent => {
    const event = new MouseEvent(type, {
      clientX: x,
      clientY: y,
      button,
      bubbles: true,
      cancelable: true,
    });
    if (target) {
      Object.defineProperty(event, 'target', { value: target });
    }
    return event;
  };

  /** Create a MouseEvent whose target is the draggable element itself. */
  const createMouseDown = (x: number, y: number, button = 0): MouseEvent =>
    createMouseEvent('mousedown', x, y, button, mockContext.element);

  const createTouchEvent = (
    type: string,
    x: number,
    y: number,
    target?: HTMLElement,
  ): TouchEvent => {
    const touch = { clientX: x, clientY: y } as Touch;
    const event = new TouchEvent(type, {
      touches: type === 'touchend' ? [] : [touch],
      changedTouches: [touch],
      bubbles: true,
      cancelable: true,
    });
    if (target) {
      Object.defineProperty(event, 'target', { value: target });
    }
    return event;
  };

  /** Create a TouchEvent whose target is the draggable element itself. */
  const createTouchStart = (x: number, y: number): TouchEvent =>
    createTouchEvent('touchstart', x, y, mockContext.element);

  /** The event types a spied `addEventListener` was asked to listen for */
  const listenedTypes = (addSpy: jest.SpyInstance): string[] =>
    addSpy.mock.calls.map(([type]) => type as string);

  /**
   * Whether the listeners a spied `addEventListener` added for `type` are removed: the handler
   * adds each with the signal of an AbortController, which it aborts to remove them.
   */
  const isRemoved = (addSpy: jest.SpyInstance, type: string): boolean => {
    const calls = addSpy.mock.calls.filter(([added]) => added === type);
    return (
      calls.length > 0 &&
      calls.every(([, , options]) => (options as AddEventListenerOptions).signal?.aborted === true)
    );
  };

  beforeEach(() => {
    isDragging = false;
    otherDragActive = false;

    mockNgZone = {
      runOutsideAngular: jest.fn((fn: () => void) => fn()),
    };

    mockCallbacks = {
      onDragStart: jest.fn(() => {
        isDragging = true;
      }),
      onDragMove: jest.fn(),
      onDragEnd: jest.fn(() => {
        isDragging = false;
      }),
      onPendingChange: jest.fn(),
      isDragging: jest.fn(() => isDragging),
      isOtherDragActive: jest.fn(() => otherDragActive),
    };

    // A draggable element in the page (a pooled row's element is not)
    mockContext = {
      element: document.body.appendChild(createElement()),
      groupName: 'test-group',
      disabled: false,
      dragHandle: undefined,
      dragThreshold: 5,
      dragDelay: 0,
    };

    handler = new PointerDragHandler({
      ngZone: mockNgZone,
      callbacks: mockCallbacks,
      getContext: () => mockContext,
    } as PointerDragDeps);
  });

  afterEach(() => {
    handler.destroy();
    mockContext.element.remove();
    jest.restoreAllMocks();
  });

  describe('onPointerDown', () => {
    it('should ignore if disabled', () => {
      const addSpy = jest.spyOn(document, 'addEventListener');
      mockContext.disabled = true;

      handler.onPointerDown(createMouseDown(150, 220), false);

      expect(addSpy).not.toHaveBeenCalled();
    });

    it('should ignore if no group name', () => {
      const addSpy = jest.spyOn(document, 'addEventListener');
      mockContext.groupName = null;

      handler.onPointerDown(createMouseDown(150, 220), false);

      expect(addSpy).not.toHaveBeenCalled();
    });

    it('should ignore non-left mouse clicks', () => {
      const addSpy = jest.spyOn(document, 'addEventListener');

      handler.onPointerDown(createMouseDown(150, 220, 2), false);

      expect(addSpy).not.toHaveBeenCalled();
    });

    it('should add document listeners for mouse events', () => {
      const addSpy = jest.spyOn(document, 'addEventListener');

      handler.onPointerDown(createMouseDown(150, 220), false);

      expect(listenedTypes(addSpy)).toContain('mousemove');
      expect(listenedTypes(addSpy)).toContain('mouseup');
      expect(listenedTypes(addSpy)).toContain('keydown');
    });

    it('should add document listeners for touch events', () => {
      const addSpy = jest.spyOn(document, 'addEventListener');

      handler.onPointerDown(createTouchStart(150, 220), true);

      expect(addSpy).toHaveBeenCalledWith(
        'touchmove',
        expect.any(Function),
        expect.objectContaining({ passive: false }),
      );
      expect(listenedTypes(addSpy)).toContain('touchend');
      expect(listenedTypes(addSpy)).toContain('touchcancel');
    });

    it('should prevent default for mouse events', () => {
      const event = createMouseDown(150, 220);
      const preventSpy = jest.spyOn(event, 'preventDefault');

      handler.onPointerDown(event, false);

      expect(preventSpy).toHaveBeenCalled();
    });

    it('should NOT prevent default for touch events with delay', () => {
      mockContext.dragDelay = 200;
      const event = createTouchStart(150, 220);
      const preventSpy = jest.spyOn(event, 'preventDefault');

      handler.onPointerDown(event, true);

      expect(preventSpy).not.toHaveBeenCalled();
    });

    it('should prevent default for touch events without delay', () => {
      const event = createTouchStart(150, 220);
      const preventSpy = jest.spyOn(event, 'preventDefault');

      handler.onPointerDown(event, true);

      expect(preventSpy).toHaveBeenCalled();
    });

    it('should store start position', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);

      expect(handler.getStartPosition()).toEqual({ x: 150, y: 220 });
    });

    it('should report a touch press as touch when its drag starts', () => {
      let touchAtStart: boolean | null = null;
      (mockCallbacks.onDragStart as jest.Mock).mockImplementation(() => {
        touchAtStart = handler.isTouchPress();
        isDragging = true;
      });

      handler.onPointerDown(createTouchStart(150, 220), true);
      document.dispatchEvent(createTouchEvent('touchmove', 150, 260));

      expect(mockCallbacks.onDragStart).toHaveBeenCalled();
      expect(touchAtStart).toBe(true);
    });

    it('should not report a mouse press as touch when its drag starts', () => {
      let touchAtStart: boolean | null = null;
      (mockCallbacks.onDragStart as jest.Mock).mockImplementation(() => {
        touchAtStart = handler.isTouchPress();
        isDragging = true;
      });

      handler.onPointerDown(createMouseDown(150, 220), false);
      document.dispatchEvent(createMouseEvent('mousemove', 150, 260));

      expect(mockCallbacks.onDragStart).toHaveBeenCalled();
      expect(touchAtStart).toBe(false);
    });

    it('should not report a touch press once it has ended', () => {
      handler.onPointerDown(createTouchStart(150, 220), true);
      expect(handler.isTouchPress()).toBe(true);

      handler.cleanup();

      expect(handler.isTouchPress()).toBe(false);
    });

    it('should ignore clicks on interactive elements', () => {
      const addSpy = jest.spyOn(document, 'addEventListener');
      const button = document.createElement('button');
      mockContext.element.appendChild(button);

      const event = new MouseEvent('mousedown', {
        clientX: 150,
        clientY: 220,
        button: 0,
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(event, 'target', { value: button });

      handler.onPointerDown(event, false);

      expect(listenedTypes(addSpy)).not.toContain('mousemove');
    });

    it('should ignore clicks on no-drag class elements', () => {
      const addSpy = jest.spyOn(document, 'addEventListener');
      const noDragEl = document.createElement('div');
      noDragEl.classList.add('no-drag');
      mockContext.element.appendChild(noDragEl);

      const event = new MouseEvent('mousedown', {
        clientX: 150,
        clientY: 220,
        button: 0,
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(event, 'target', { value: noDragEl });

      handler.onPointerDown(event, false);

      expect(listenedTypes(addSpy)).not.toContain('mousemove');
    });

    it('should ignore presses on elements inside a no-drag element', () => {
      const addSpy = jest.spyOn(document, 'addEventListener');
      const noDragEl = document.createElement('div');
      noDragEl.classList.add('no-drag');
      const label = document.createElement('span');
      noDragEl.appendChild(label);
      mockContext.element.appendChild(noDragEl);

      handler.onPointerDown(createMouseEvent('mousedown', 150, 220, 0, label), false);

      expect(listenedTypes(addSpy)).not.toContain('mousemove');
    });

    it('should ignore touches on an SVG icon inside a no-drag element', () => {
      const addSpy = jest.spyOn(document, 'addEventListener');
      const noDragEl = document.createElement('div');
      noDragEl.classList.add('no-drag');
      const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      icon.appendChild(path);
      noDragEl.appendChild(icon);
      mockContext.element.appendChild(noDragEl);

      const event = createTouchEvent('touchstart', 150, 220);
      Object.defineProperty(event, 'target', { value: path });
      handler.onPointerDown(event, true);

      expect(listenedTypes(addSpy)).not.toContain('touchmove');
    });

    it('should ignore presses anywhere inside a draggable that carries no-drag itself', () => {
      const addSpy = jest.spyOn(document, 'addEventListener');
      mockContext.element.classList.add('no-drag');
      const content = document.createElement('span');
      mockContext.element.appendChild(content);

      handler.onPointerDown(createMouseEvent('mousedown', 150, 220, 0, content), false);

      expect(listenedTypes(addSpy)).not.toContain('mousemove');
    });

    it('should start tracking when the no-drag element is an ancestor of the draggable', () => {
      const addSpy = jest.spyOn(document, 'addEventListener');
      const outer = document.createElement('div');
      outer.classList.add('no-drag');
      outer.appendChild(mockContext.element);
      const content = document.createElement('span');
      mockContext.element.appendChild(content);

      handler.onPointerDown(createMouseEvent('mousedown', 150, 220, 0, content), false);

      expect(listenedTypes(addSpy)).toContain('mousemove');
    });

    it('should ignore pointer down outside the drag handle', () => {
      const addSpy = jest.spyOn(document, 'addEventListener');
      mockContext.dragHandle = '.handle';
      const contentEl = document.createElement('span');
      contentEl.className = 'content';
      mockContext.element.appendChild(contentEl);

      handler.onPointerDown(createMouseEvent('mousedown', 150, 220, 0, contentEl), false);

      expect(listenedTypes(addSpy)).not.toContain('mousemove');
    });

    it('should start tracking on pointer down inside the drag handle', () => {
      mockContext.dragHandle = '.handle';
      const handleEl = document.createElement('span');
      handleEl.className = 'handle';
      const handleIcon = document.createElement('i');
      handleEl.appendChild(handleIcon);
      mockContext.element.appendChild(handleEl);

      handler.onPointerDown(createMouseEvent('mousedown', 150, 220, 0, handleIcon), false);
      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));

      expect(mockCallbacks.onDragStart).toHaveBeenCalledWith({ x: 160, y: 220 });
    });
  });

  describe('threshold detection', () => {
    it('should not start drag when movement is below threshold', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);

      // Move less than threshold (5px)
      document.dispatchEvent(createMouseEvent('mousemove', 152, 221));

      expect(mockCallbacks.onDragStart).not.toHaveBeenCalled();
    });

    it('should start drag when movement exceeds threshold', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);

      // Move more than threshold (5px)
      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));

      expect(mockCallbacks.onDragStart).toHaveBeenCalledWith({ x: 160, y: 220 });
    });
  });

  describe('another drag in progress', () => {
    it('should ignore a press while another drag is active', () => {
      const addSpy = jest.spyOn(document, 'addEventListener');
      otherDragActive = true;

      handler.onPointerDown(createMouseDown(150, 220), false);

      expect(addSpy).not.toHaveBeenCalled();
      expect(handler.getStartPosition()).toBeNull();
    });

    it('should keep a rejected mouse press from moving focus or selecting text', () => {
      otherDragActive = true;
      const event = createMouseDown(150, 220);

      handler.onPointerDown(event, false);

      // Focusing this item mid-drag would route the next key (Space) to the wrong draggable
      expect(event.defaultPrevented).toBe(true);
    });

    it('should leave a rejected touch alone when a drag delay lets the page scroll', () => {
      otherDragActive = true;
      mockContext.dragDelay = 200;
      const event = createTouchStart(150, 220);

      handler.onPointerDown(event, true);

      expect(event.defaultPrevented).toBe(false);
    });

    it('should let a press on a control in another item focus it as usual', () => {
      otherDragActive = true;
      const input = document.createElement('input');
      mockContext.element.appendChild(input);
      const event = createMouseEvent('mousedown', 150, 220, 0, input);

      handler.onPointerDown(event, false);

      expect(event.defaultPrevented).toBe(false);
    });

    it('should drop a pending press instead of marking it ready when another drag started', () => {
      jest.useFakeTimers();
      try {
        mockContext.dragDelay = 200;
        handler.onPointerDown(createTouchStart(150, 220), true);
        otherDragActive = true;

        jest.advanceTimersByTime(200);

        expect(mockCallbacks.onPendingChange).not.toHaveBeenCalledWith(true);
        expect(handler.getStartPosition()).toBeNull();
      } finally {
        jest.useRealTimers();
      }
    });

    it('should drop a pending press when another drag starts before the threshold is crossed', () => {
      const addSpy = jest.spyOn(document, 'addEventListener');
      handler.onPointerDown(createTouchStart(150, 220), true);
      otherDragActive = true;

      const move = createTouchEvent('touchmove', 160, 220);
      document.dispatchEvent(move);

      expect(mockCallbacks.onDragStart).not.toHaveBeenCalled();
      expect(mockCallbacks.onDragMove).not.toHaveBeenCalled();
      expect(handler.getStartPosition()).toBeNull();
      expect(isRemoved(addSpy, 'touchmove')).toBe(true);
      // The other drag owns the gesture: leave its touchmove alone
      expect(move.defaultPrevented).toBe(false);
    });
  });

  describe('drag delay', () => {
    beforeEach(() => {
      jest.useFakeTimers();
      mockContext.dragDelay = 200;
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('should cancel drag if moved before delay fires', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);

      // Move past threshold before delay fires
      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));

      // The attempt is abandoned: neither the delay nor later moves revive it
      jest.advanceTimersByTime(200);
      document.dispatchEvent(createMouseEvent('mousemove', 170, 220));

      expect(mockCallbacks.onDragStart).not.toHaveBeenCalled();
      expect(mockCallbacks.onPendingChange).not.toHaveBeenCalledWith(true);
    });

    it('should not mark the item pending after a repeated press is released', () => {
      // A second press (e.g. another finger) before the first delay fires, then release:
      // no timer of the abandoned gesture may fire afterwards.
      handler.onPointerDown(createTouchStart(150, 220), true);
      jest.advanceTimersByTime(100);
      handler.onPointerDown(createTouchStart(150, 220), true);
      document.dispatchEvent(createTouchEvent('touchend', 150, 220));

      jest.advanceTimersByTime(200);

      expect(mockCallbacks.onPendingChange).not.toHaveBeenCalledWith(true);
    });

    it('should emit pending change when delay fires', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);

      jest.advanceTimersByTime(200);

      expect(mockCallbacks.onPendingChange).toHaveBeenCalledWith(true);
    });

    it('should start drag after delay fires and movement exceeds threshold', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);

      jest.advanceTimersByTime(200);

      // Move past threshold after delay
      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));

      expect(mockCallbacks.onDragStart).toHaveBeenCalledWith({ x: 160, y: 220 });
    });
  });

  describe('a draggable disabled during a press', () => {
    afterEach(() => {
      jest.useRealTimers();
    });

    it('should drop the press instead of starting a drag when the threshold is crossed', () => {
      const addSpy = jest.spyOn(document, 'addEventListener');
      handler.onPointerDown(createMouseDown(150, 220), false);
      mockContext.disabled = true;

      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));

      expect(mockCallbacks.onDragStart).not.toHaveBeenCalled();
      expect(mockCallbacks.onDragMove).not.toHaveBeenCalled();
      expect(handler.getStartPosition()).toBeNull();
      expect(isRemoved(addSpy, 'mousemove')).toBe(true);
    });

    it('should drop a delayed press instead of marking it ready', () => {
      jest.useFakeTimers();
      mockContext.dragDelay = 200;
      handler.onPointerDown(createTouchStart(150, 220), true);
      mockContext.disabled = true;

      jest.advanceTimersByTime(200);

      expect(mockCallbacks.onPendingChange).not.toHaveBeenCalledWith(true);
      expect(handler.getStartPosition()).toBeNull();
    });

    it('should drop a press that is ready to drag instead of starting the drag', () => {
      jest.useFakeTimers();
      mockContext.dragDelay = 200;
      handler.onPointerDown(createMouseDown(150, 220), false);
      jest.advanceTimersByTime(200);
      expect(mockCallbacks.onPendingChange).toHaveBeenLastCalledWith(true);
      mockContext.disabled = true;

      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));

      expect(mockCallbacks.onDragStart).not.toHaveBeenCalled();
      expect(mockCallbacks.onPendingChange).toHaveBeenLastCalledWith(false);
      expect(handler.getStartPosition()).toBeNull();
    });

    it('should keep a drag that started before the draggable was disabled', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);
      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));
      mockContext.disabled = true;

      document.dispatchEvent(createMouseEvent('mousemove', 170, 220));
      document.dispatchEvent(createMouseEvent('mouseup', 170, 220));

      expect(mockCallbacks.onDragMove).toHaveBeenLastCalledWith({ x: 170, y: 220 });
      expect(mockCallbacks.onDragEnd).toHaveBeenCalledWith(false);
    });
  });

  describe('drag move notification', () => {
    it('should call onDragMove directly on each pointer move while dragging', () => {
      // The handler no longer owns a RAF — it calls onDragMove synchronously so that
      // DragSchedulerService can coalesce multiple moves into one RAF per frame.
      handler.onPointerDown(createMouseDown(150, 220), false);

      // Trigger drag start
      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));
      expect(mockCallbacks.onDragStart).toHaveBeenCalled();

      // Subsequent move — onDragMove is called directly (no RAF in the handler)
      document.dispatchEvent(createMouseEvent('mousemove', 170, 230));
      expect(mockCallbacks.onDragMove).toHaveBeenCalledWith({ x: 170, y: 230 });
    });

    it('should not read the draggable context on moves once the drag has started', () => {
      // Only the threshold (and whether the press still applies) matter, and only before the drag
      const getContext = jest.fn(() => mockContext);
      handler = new PointerDragHandler({
        ngZone: mockNgZone,
        callbacks: mockCallbacks,
        getContext,
      } as PointerDragDeps);
      handler.onPointerDown(createMouseDown(150, 220), false);
      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));
      expect(mockCallbacks.onDragStart).toHaveBeenCalled();
      getContext.mockClear();

      for (let x = 170; x < 220; x += 10) {
        document.dispatchEvent(createMouseEvent('mousemove', x, 230));
      }

      expect(mockCallbacks.onDragMove).toHaveBeenCalledTimes(6);
      expect(mockCallbacks.onDragMove).toHaveBeenLastCalledWith({ x: 210, y: 230 });
      expect(getContext).not.toHaveBeenCalled();
    });

    it('should call onDragMove on every move event (RAF coalescing is done by DragSchedulerService)', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);
      // Move 1 triggers drag start AND the first onDragMove (position is now dragging)
      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));
      // Moves 2 and 3 each produce a direct onDragMove call
      document.dispatchEvent(createMouseEvent('mousemove', 170, 230));
      document.dispatchEvent(createMouseEvent('mousemove', 180, 240));

      expect(mockCallbacks.onDragMove).toHaveBeenCalledTimes(3);
      expect(mockCallbacks.onDragMove).toHaveBeenLastCalledWith({ x: 180, y: 240 });
    });
  });

  describe('pointer up', () => {
    it('should stop tracking moves after pointer up', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);
      document.dispatchEvent(createMouseEvent('mouseup', 150, 220));

      document.dispatchEvent(createMouseEvent('mousemove', 200, 220));

      expect(mockCallbacks.onDragStart).not.toHaveBeenCalled();
    });

    it('should end drag on pointer up while dragging', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);

      // Start drag
      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));

      // Pointer up
      document.dispatchEvent(createMouseEvent('mouseup', 160, 220));

      expect(mockCallbacks.onDragEnd).toHaveBeenCalledWith(false);
    });

    it('should cancel a touch drag when the touch is cancelled', () => {
      handler.onPointerDown(createTouchStart(150, 220), true);
      document.dispatchEvent(createTouchEvent('touchmove', 150, 240));

      const cancel = new TouchEvent('touchcancel', {
        touches: [],
        changedTouches: [{ clientX: 150, clientY: 240 } as Touch],
        bubbles: true,
      });
      document.dispatchEvent(cancel);

      expect(mockCallbacks.onDragEnd).toHaveBeenCalledWith(true);
    });

    it('should drop a pending touch press quietly when the touch is cancelled', () => {
      handler.onPointerDown(createTouchStart(150, 220), true);

      document.dispatchEvent(
        new TouchEvent('touchcancel', {
          touches: [],
          changedTouches: [{ clientX: 150, clientY: 220 } as Touch],
          bubbles: true,
        }),
      );
      document.dispatchEvent(createTouchEvent('touchmove', 150, 260));

      expect(mockCallbacks.onDragEnd).not.toHaveBeenCalled();
      expect(mockCallbacks.onDragStart).not.toHaveBeenCalled();
    });

    it('should not end drag on pointer up if not dragging', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);

      // Pointer up without moving past threshold
      document.dispatchEvent(createMouseEvent('mouseup', 150, 220));

      expect(mockCallbacks.onDragEnd).not.toHaveBeenCalled();
    });

    describe.each([
      ['middle', 1],
      ['right', 2],
    ])('releasing the %s button while the left one stays held', (_name, button) => {
      const releaseOtherButton = (x: number, y: number): void => {
        document.dispatchEvent(
          new MouseEvent('mouseup', {
            clientX: x,
            clientY: y,
            button,
            buttons: 1, // The left button is still down
            bubbles: true,
            cancelable: true,
          }),
        );
      };

      it('should keep an active drag going until the left button is released', () => {
        handler.onPointerDown(createMouseDown(150, 220), false);
        document.dispatchEvent(createMouseEvent('mousemove', 160, 220));

        releaseOtherButton(160, 220);
        document.dispatchEvent(createMouseEvent('mousemove', 170, 240));

        expect(mockCallbacks.onDragEnd).not.toHaveBeenCalled();
        expect(mockCallbacks.onDragMove).toHaveBeenLastCalledWith({ x: 170, y: 240 });

        document.dispatchEvent(createMouseEvent('mouseup', 170, 240));

        expect(mockCallbacks.onDragEnd).toHaveBeenCalledTimes(1);
        expect(mockCallbacks.onDragEnd).toHaveBeenCalledWith(false);
      });

      it('should keep a pending press so the left button can still start the drag', () => {
        handler.onPointerDown(createMouseDown(150, 220), false);

        releaseOtherButton(150, 220);
        document.dispatchEvent(createMouseEvent('mousemove', 160, 220));

        expect(mockCallbacks.onDragStart).toHaveBeenCalledWith({ x: 160, y: 220 });
      });
    });
  });

  describe('a release the page never saw', () => {
    // Released over a cross-origin iframe or a browser dialog: no mouseup reaches the document,
    // and the next move arrives with no button down. Events a script dispatches are not trusted
    // (and leave `buttons` at 0 unless told), so the browser's own move is handed to the listener.
    let moveListener: (event: MouseEvent) => void;
    let addSpy: jest.SpyInstance;

    const trustedMove = (x: number, y: number, buttons: number): MouseEvent =>
      ({
        type: 'mousemove',
        isTrusted: true,
        clientX: x,
        clientY: y,
        buttons,
        preventDefault: jest.fn(),
      }) as unknown as MouseEvent;

    beforeEach(() => {
      addSpy = jest.spyOn(document, 'addEventListener');
      handler.onPointerDown(createMouseDown(150, 220), false);
      moveListener = addSpy.mock.calls.find(([type]) => type === 'mousemove')![1] as (
        event: MouseEvent,
      ) => void;
    });

    it('should cancel the drag on a move with the left button up', () => {
      moveListener(trustedMove(160, 220, 1));
      expect(isDragging).toBe(true);

      moveListener(trustedMove(300, 400, 0));

      expect(mockCallbacks.onDragEnd).toHaveBeenCalledTimes(1);
      expect(mockCallbacks.onDragEnd).toHaveBeenCalledWith(true);
      expect(mockCallbacks.onDragMove).not.toHaveBeenCalledWith({ x: 300, y: 400 });
    });

    it('should stop following the pointer after it cancelled', () => {
      moveListener(trustedMove(160, 220, 1));

      moveListener(trustedMove(300, 400, 0));

      expect(isRemoved(addSpy, 'mousemove')).toBe(true);
    });

    it('should drop a press that had not started a drag', () => {
      moveListener(trustedMove(300, 400, 0));
      moveListener(trustedMove(310, 410, 1));

      expect(mockCallbacks.onDragStart).not.toHaveBeenCalled();
      expect(mockCallbacks.onDragEnd).not.toHaveBeenCalled();
    });

    it('should keep the drag while another button is the only one released', () => {
      moveListener(trustedMove(160, 220, 1));

      // Left and right down, then the left one still down
      moveListener(trustedMove(170, 230, 3));
      moveListener(trustedMove(180, 240, 1));

      expect(mockCallbacks.onDragEnd).not.toHaveBeenCalled();
      expect(mockCallbacks.onDragMove).toHaveBeenLastCalledWith({ x: 180, y: 240 });
    });

    it('should keep the drag on a scripted move, which reports no buttons', () => {
      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));

      document.dispatchEvent(createMouseEvent('mousemove', 170, 230));

      expect(mockCallbacks.onDragEnd).not.toHaveBeenCalled();
      expect(mockCallbacks.onDragMove).toHaveBeenLastCalledWith({ x: 170, y: 230 });
    });
  });

  describe('a drag end that throws', () => {
    // e.g. a consumer's (dragEnd)/(drop) handler under an ErrorHandler that rethrows
    beforeEach(() => {
      (mockCallbacks.onDragEnd as jest.Mock).mockImplementation(() => {
        isDragging = false;
        throw new Error('handler failed');
      });
      // The listener's exception is reported as an uncaught error; this suite expects it
      window.addEventListener('error', swallowError);
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => window.removeEventListener('error', swallowError));

    const swallowError = (event: ErrorEvent): void => event.preventDefault();

    const expectListenersRemoved = (): void => {
      (mockCallbacks.onDragMove as jest.Mock).mockClear();
      document.dispatchEvent(createMouseEvent('mousemove', 200, 260));
      expect(mockCallbacks.onDragMove).not.toHaveBeenCalled();
      expect(handler.getStartPosition()).toBeNull();
    };

    it('still stops tracking after pointer up', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);
      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));

      document.dispatchEvent(createMouseEvent('mouseup', 160, 220));

      expectListenersRemoved();
    });

    it('still stops tracking after Escape', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);
      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

      expectListenersRemoved();
    });

    it('still stops tracking after focus loss', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);
      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));

      window.dispatchEvent(new Event('blur'));

      expectListenersRemoved();
    });
  });

  describe('multi-touch', () => {
    interface TouchPoint {
      id: number;
      x: number;
      y: number;
    }

    /** A touch event listing `touches` (all fingers down) and `changed` (the ones it is about). */
    const multiTouch = (type: string, touches: TouchPoint[], changed: TouchPoint[]): TouchEvent => {
      const toTouch = ({ id, x, y }: TouchPoint) =>
        ({ identifier: id, clientX: x, clientY: y, target: mockContext.element }) as Touch;
      const event = new TouchEvent(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'touches', { value: touches.map(toTouch) });
      Object.defineProperty(event, 'changedTouches', { value: changed.map(toTouch) });
      Object.defineProperty(event, 'target', { value: mockContext.element });
      return event;
    };

    const dragFinger = { id: 7, x: 150, y: 220 };
    const otherFinger = { id: 3, x: 400, y: 600 };

    /** Press with `dragFinger` and move it past the threshold to start the drag. */
    const startTouchDrag = (): void => {
      handler.onPointerDown(multiTouch('touchstart', [dragFinger], [dragFinger]), true);
      const moved = { ...dragFinger, y: 240 };
      document.dispatchEvent(multiTouch('touchmove', [moved], [moved]));
      expect(mockCallbacks.onDragStart).toHaveBeenCalledWith({ x: 150, y: 240 });
    };

    it('should not start the drag when only another finger moves', () => {
      handler.onPointerDown(multiTouch('touchstart', [dragFinger], [dragFinger]), true);

      // The other finger comes first in the list and moves far past the threshold
      const otherMoved = { ...otherFinger, y: 700 };
      document.dispatchEvent(multiTouch('touchmove', [otherMoved, dragFinger], [otherMoved]));

      expect(mockCallbacks.onDragStart).not.toHaveBeenCalled();
    });

    it('should follow the finger that started the drag, not the first one in the list', () => {
      startTouchDrag();

      const moved = { ...dragFinger, x: 180, y: 260 };
      document.dispatchEvent(multiTouch('touchmove', [otherFinger, moved], [otherFinger, moved]));

      expect(mockCallbacks.onDragMove).toHaveBeenLastCalledWith({ x: 180, y: 260 });
      expect(mockCallbacks.onDragMove).not.toHaveBeenCalledWith({ x: 400, y: 600 });
    });

    it('should keep dragging when another finger lifts', () => {
      startTouchDrag();

      document.dispatchEvent(multiTouch('touchend', [dragFinger], [otherFinger]));

      expect(mockCallbacks.onDragEnd).not.toHaveBeenCalled();
      const moved = { ...dragFinger, y: 300 };
      document.dispatchEvent(multiTouch('touchmove', [moved], [moved]));
      expect(mockCallbacks.onDragMove).toHaveBeenLastCalledWith({ x: 150, y: 300 });
    });

    it('should drop when the finger that started the drag lifts', () => {
      startTouchDrag();

      document.dispatchEvent(multiTouch('touchend', [otherFinger], [dragFinger]));

      expect(mockCallbacks.onDragEnd).toHaveBeenCalledWith(false);
    });

    it("should keep another finger's move from scrolling the page during the drag", () => {
      startTouchDrag();

      const otherMoved = { ...otherFinger, y: 650 };
      const move = multiTouch('touchmove', [otherMoved, { ...dragFinger, y: 240 }], [otherMoved]);
      document.dispatchEvent(move);

      expect(move.defaultPrevented).toBe(true);
    });

    it('should let another finger scroll the page while a delayed press is pending', () => {
      mockContext.dragDelay = 200;
      handler.onPointerDown(multiTouch('touchstart', [dragFinger], [dragFinger]), true);

      const otherMoved = { ...otherFinger, y: 650 };
      const move = multiTouch('touchmove', [otherMoved, dragFinger], [otherMoved]);
      document.dispatchEvent(move);

      expect(move.defaultPrevented).toBe(false);
      expect(mockCallbacks.onDragStart).not.toHaveBeenCalled();
    });

    it('should follow the finger on the draggable when several touches start at once', () => {
      const elsewhere = document.createElement('div');
      const toTouch = ({ id, x, y }: TouchPoint, target: Element) =>
        ({ identifier: id, clientX: x, clientY: y, target }) as unknown as Touch;
      const start = new TouchEvent('touchstart', { bubbles: true, cancelable: true });
      const started = [toTouch(otherFinger, elsewhere), toTouch(dragFinger, mockContext.element)];
      Object.defineProperty(start, 'touches', { value: started });
      Object.defineProperty(start, 'changedTouches', { value: started });
      Object.defineProperty(start, 'target', { value: mockContext.element });

      handler.onPointerDown(start, true);

      expect(handler.getStartPosition()).toEqual({ x: dragFinger.x, y: dragFinger.y });
    });

    it('should keep following the first finger when a second one lands on the same item', () => {
      handler.onPointerDown(multiTouch('touchstart', [dragFinger], [dragFinger]), true);
      const second = { id: 9, x: 160, y: 230 };
      // The browser lists the new finger first
      handler.onPointerDown(multiTouch('touchstart', [second, dragFinger], [second]), true);
      expect(handler.getStartPosition()).toEqual({ x: dragFinger.x, y: dragFinger.y });

      const moved = { ...dragFinger, y: 260 };
      document.dispatchEvent(multiTouch('touchmove', [second, moved], [moved]));

      expect(mockCallbacks.onDragStart).toHaveBeenCalledWith({ x: 150, y: 260 });
    });

    it('should end the gesture on any release when touches carry no identifier', () => {
      // Malformed synthetic events: the press and the release list touches without identifiers
      const touch = { clientX: 150, clientY: 220 };
      const start = new TouchEvent('touchstart', { bubbles: true, cancelable: true });
      Object.defineProperty(start, 'touches', { value: [touch] });
      Object.defineProperty(start, 'changedTouches', { value: [touch] });
      Object.defineProperty(start, 'target', { value: mockContext.element });
      handler.onPointerDown(start, true);
      document.dispatchEvent(createTouchEvent('touchmove', 150, 260));

      const end = new TouchEvent('touchend', { bubbles: true, cancelable: true });
      Object.defineProperty(end, 'touches', { value: [touch] });
      Object.defineProperty(end, 'changedTouches', { value: undefined });
      document.dispatchEvent(end);

      expect(mockCallbacks.onDragEnd).toHaveBeenCalledWith(false);
    });

    it('should not throw on synthetic touch events without changedTouches', () => {
      const start = new TouchEvent('touchstart', { bubbles: true, cancelable: true });
      Object.defineProperty(start, 'touches', { value: [{ clientX: 150, clientY: 220 }] });
      Object.defineProperty(start, 'changedTouches', { value: undefined });
      Object.defineProperty(start, 'target', { value: mockContext.element });
      const move = new TouchEvent('touchmove', { bubbles: true, cancelable: true });
      Object.defineProperty(move, 'touches', { value: [{ clientX: 150, clientY: 260 }] });
      Object.defineProperty(move, 'changedTouches', { value: undefined });
      const end = new TouchEvent('touchend', { bubbles: true, cancelable: true });
      Object.defineProperty(end, 'touches', { value: [] });
      Object.defineProperty(end, 'changedTouches', { value: undefined });

      expect(() => {
        handler.onPointerDown(start, true);
        document.dispatchEvent(move);
        document.dispatchEvent(end);
      }).not.toThrow();
      expect(mockCallbacks.onDragStart).toHaveBeenCalledWith({ x: 150, y: 260 });
      expect(mockCallbacks.onDragEnd).toHaveBeenCalledWith(false);
    });

    it('should keep the drag when another finger is cancelled', () => {
      startTouchDrag();

      document.dispatchEvent(multiTouch('touchcancel', [dragFinger], [otherFinger]));

      expect(mockCallbacks.onDragEnd).not.toHaveBeenCalled();
    });

    it('should cancel the drag, not drop, when the dragging finger is cancelled', () => {
      startTouchDrag();

      // The system took the touch (an incoming call, an OS gesture): the user never released
      document.dispatchEvent(multiTouch('touchcancel', [otherFinger], [dragFinger]));

      expect(mockCallbacks.onDragEnd).toHaveBeenCalledTimes(1);
      expect(mockCallbacks.onDragEnd).toHaveBeenCalledWith(true);
    });

    it('should drop when the dragging finger lifts while another is down', () => {
      startTouchDrag();

      document.dispatchEvent(multiTouch('touchend', [otherFinger], [dragFinger]));

      expect(mockCallbacks.onDragEnd).toHaveBeenCalledWith(false);
    });
  });

  describe('escape key cancellation', () => {
    it('should cancel drag on Escape key', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);

      // Start drag
      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));

      // Press Escape
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

      expect(mockCallbacks.onDragEnd).toHaveBeenCalledWith(true);
    });

    it('should ignore non-Escape keys', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);

      // Start drag
      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));

      // Press a non-Escape key
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));

      // Should not have called onDragEnd yet (only onDragStart)
      expect(mockCallbacks.onDragEnd).not.toHaveBeenCalled();
    });

    /** Press Escape on the page's body. Returns whether it was left to the page. */
    const pressEscapeOnPage = (): { listened: boolean; prevented: boolean } => {
      const onKeydown = jest.fn();
      document.body.addEventListener('keydown', onKeydown);
      const event = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      document.body.dispatchEvent(event);
      document.body.removeEventListener('keydown', onKeydown);
      return { listened: onKeydown.mock.calls.length > 0, prevented: event.defaultPrevented };
    };

    it('should keep the Escape that cancels the drag from a dialog around the list', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);
      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));

      // The browser closes a dialog as the default action, a library in a listener of its own
      expect(pressEscapeOnPage()).toEqual({ listened: false, prevented: true });
      expect(mockCallbacks.onDragEnd).toHaveBeenCalledWith(true);
    });

    it('should leave Escape to the page while the press has not become a drag', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);

      expect(pressEscapeOnPage()).toEqual({ listened: true, prevented: false });
    });
  });

  describe('focus loss', () => {
    const setVisibility = (state: DocumentVisibilityState): void => {
      Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    };

    afterEach(() => {
      // Restore jsdom's own getter
      delete (document as unknown as Record<string, unknown>)['visibilityState'];
    });

    it('should cancel the drag when the window loses focus', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);
      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));

      window.dispatchEvent(new Event('blur'));

      expect(mockCallbacks.onDragEnd).toHaveBeenCalledTimes(1);
      expect(mockCallbacks.onDragEnd).toHaveBeenCalledWith(true);
      expect(handler.getStartPosition()).toBeNull();
    });

    it('should cancel a touch drag when the page is hidden', () => {
      handler.onPointerDown(createTouchStart(150, 220), true);
      document.dispatchEvent(createTouchEvent('touchmove', 150, 240));

      setVisibility('hidden');

      expect(mockCallbacks.onDragEnd).toHaveBeenCalledTimes(1);
      expect(mockCallbacks.onDragEnd).toHaveBeenCalledWith(true);
    });

    it('should keep the drag when the page becomes visible', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);
      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));

      setVisibility('visible');

      expect(mockCallbacks.onDragEnd).not.toHaveBeenCalled();
      expect(isDragging).toBe(true);
    });

    it('should drop a pending press without ending a drag when the window loses focus', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);

      window.dispatchEvent(new Event('blur'));
      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));

      expect(mockCallbacks.onDragEnd).not.toHaveBeenCalled();
      expect(mockCallbacks.onDragStart).not.toHaveBeenCalled();
    });

    it('should stop listening for focus loss once the drag has ended', () => {
      const windowAddSpy = jest.spyOn(window, 'addEventListener');
      const documentAddSpy = jest.spyOn(document, 'addEventListener');
      handler.onPointerDown(createMouseDown(150, 220), false);
      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));
      document.dispatchEvent(createMouseEvent('mouseup', 160, 220));

      window.dispatchEvent(new Event('blur'));
      setVisibility('hidden');

      expect(mockCallbacks.onDragEnd).toHaveBeenCalledTimes(1);
      expect(mockCallbacks.onDragEnd).toHaveBeenCalledWith(false);
      expect(isRemoved(windowAddSpy, 'blur')).toBe(true);
      expect(isRemoved(documentAddSpy, 'visibilitychange')).toBe(true);
    });
  });

  describe('cleanup', () => {
    it('should remove all document listeners', () => {
      const addSpy = jest.spyOn(document, 'addEventListener');

      handler.onPointerDown(createMouseDown(150, 220), false);
      handler.cleanup();

      expect(isRemoved(addSpy, 'mousemove')).toBe(true);
      expect(isRemoved(addSpy, 'mouseup')).toBe(true);
      expect(isRemoved(addSpy, 'keydown')).toBe(true);
    });

    it('should reset start position', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);
      expect(handler.getStartPosition()).toEqual({ x: 150, y: 220 });

      handler.cleanup();
      expect(handler.getStartPosition()).toBeNull();
    });

    it('should clear pending state', () => {
      handler.cleanup();
      expect(mockCallbacks.onPendingChange).toHaveBeenCalledWith(false);
    });

    it('should remove no listeners when no press added them', () => {
      const abortSpy = jest.spyOn(AbortController.prototype, 'abort');

      handler.cleanup();
      handler.destroy();

      expect(abortSpy).not.toHaveBeenCalled();
    });

    it('should remove the listeners of a press once', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);
      handler.cleanup();
      const abortSpy = jest.spyOn(AbortController.prototype, 'abort');

      handler.destroy();

      expect(abortSpy).not.toHaveBeenCalled();
    });

    it('should stop reading keys once removed', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);
      handler.cleanup();
      (mockCallbacks.isDragging as jest.Mock).mockClear();

      // The Escape listener asks whether a drag runs before anything else
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

      expect(mockCallbacks.isDragging).not.toHaveBeenCalled();
    });

    it('should handle each event of a repeated press once', () => {
      // A release the page never saw, then another press
      handler.onPointerDown(createMouseDown(150, 220), false);
      handler.onPointerDown(createMouseDown(150, 220), false);

      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));
      document.dispatchEvent(createMouseEvent('mousemove', 170, 220));

      expect(mockCallbacks.onDragStart).toHaveBeenCalledTimes(1);
      expect(mockCallbacks.onDragMove).toHaveBeenCalledTimes(2);
    });

    it('should remove the listeners of a repeated press', () => {
      const addSpy = jest.spyOn(document, 'addEventListener');
      handler.onPointerDown(createMouseDown(150, 220), false);
      handler.onPointerDown(createMouseDown(150, 220), false);

      handler.cleanup();

      expect(isRemoved(addSpy, 'mousemove')).toBe(true);
      expect(isRemoved(addSpy, 'mouseup')).toBe(true);
    });

    it('should stop listening for the mouse when a touch press follows a mouse press', () => {
      const addSpy = jest.spyOn(document, 'addEventListener');
      handler.onPointerDown(createMouseDown(150, 220), false);

      // A stray mouse move must not cancel the touch drag (see 'a release the page never saw')
      handler.onPointerDown(createTouchStart(150, 220), true);

      expect(isRemoved(addSpy, 'mousemove')).toBe(true);
      expect(isRemoved(addSpy, 'mouseup')).toBe(true);
      expect(isRemoved(addSpy, 'touchmove')).toBe(false);
    });
  });

  describe('when the draggable changes to another item during a press', () => {
    beforeEach(() => {
      mockContext.draggableId = 'item-1';
    });

    it('should drop the press instead of starting a drag', () => {
      const addSpy = jest.spyOn(document, 'addEventListener');
      handler.onPointerDown(createMouseDown(150, 220), false);
      mockContext.draggableId = 'item-2';

      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));

      expect(mockCallbacks.onDragStart).not.toHaveBeenCalled();
      expect(handler.getStartPosition()).toBeNull();
      expect(isRemoved(addSpy, 'mousemove')).toBe(true);
    });

    it('should drop the press instead of marking it ready', () => {
      jest.useFakeTimers();
      try {
        mockContext.dragDelay = 200;
        handler.onPointerDown(createMouseDown(150, 220), false);
        mockContext.draggableId = 'item-2';

        jest.advanceTimersByTime(200);

        expect(mockCallbacks.onPendingChange).not.toHaveBeenCalledWith(true);
        expect(handler.getStartPosition()).toBeNull();
      } finally {
        jest.useRealTimers();
      }
    });

    it('should drop the press when the element leaves the page', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);
      // A pooled row: detached, and still rendering the pressed item
      mockContext.element.remove();

      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));

      expect(mockCallbacks.onDragStart).not.toHaveBeenCalled();
      expect(handler.getStartPosition()).toBeNull();
    });

    it('should not mark a press on an element that left the page ready', () => {
      jest.useFakeTimers();
      try {
        mockContext.dragDelay = 200;
        handler.onPointerDown(createMouseDown(150, 220), false);
        mockContext.element.remove();

        jest.advanceTimersByTime(200);

        expect(mockCallbacks.onPendingChange).not.toHaveBeenCalledWith(true);
        expect(handler.getStartPosition()).toBeNull();
      } finally {
        jest.useRealTimers();
      }
    });

    it('should keep a drag that has started', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);
      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));
      mockContext.draggableId = 'item-2';

      document.dispatchEvent(createMouseEvent('mousemove', 170, 220));

      expect(mockCallbacks.onDragMove).toHaveBeenLastCalledWith({ x: 170, y: 220 });
    });
  });

  describe('destroy', () => {
    it('should call cleanup', () => {
      const addSpy = jest.spyOn(document, 'addEventListener');

      handler.onPointerDown(createMouseDown(150, 220), false);
      handler.destroy();

      expect(isRemoved(addSpy, 'mousemove')).toBe(true);
    });
  });

  describe('getStartPosition', () => {
    it('should return null before any pointer down', () => {
      expect(handler.getStartPosition()).toBeNull();
    });

    it('should return correct position for touch events', () => {
      handler.onPointerDown(createTouchStart(100, 300), true);
      expect(handler.getStartPosition()).toEqual({ x: 100, y: 300 });
    });
  });
});
