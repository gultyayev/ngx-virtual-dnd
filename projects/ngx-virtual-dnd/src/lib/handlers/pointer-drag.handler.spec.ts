/* eslint-disable @typescript-eslint/no-explicit-any */
import { NgZone } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { Mock } from 'vitest';
import type { DragHost } from './drag-context';
import { PointerDragHandler, PointerDragCallbacks } from './pointer-drag.handler';

describe('PointerDragHandler', () => {
  let handler: PointerDragHandler;
  let mockCallbacks: PointerDragCallbacks;
  /** What the draggable (`host`) says of itself */
  let mockContext: any;
  let host: DragHost;
  let isDragging: boolean;
  let otherDragActive: boolean;

  const createElement = (): HTMLElement => {
    const el = document.createElement('div');
    el.getBoundingClientRect = vi.fn().mockReturnValue({
      left: 100,
      top: 200,
      width: 200,
      height: 50,
    });
    return el;
  };

  /** Create a MouseEvent with a real target element. */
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
    const touch = new Touch({ identifier: 0, target: mockContext.element, clientX: x, clientY: y });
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

  /**
   * Press on `target`, inside the draggable, with an event the handler gets in a listener on the
   * draggable, as from the directive: only while it is dispatched does an event have a path.
   */
  const pressOn = (target: Element): MouseEvent => {
    const event = createMouseEvent('mousedown', 150, 220);
    const onMouseDown = (press: Event) => handler.onPointerDown(press as MouseEvent, false);
    mockContext.element.addEventListener('mousedown', onMouseDown, { once: true });
    target.dispatchEvent(event);
    return event;
  };

  /** The event types a spied `addEventListener` was asked to listen for */
  const listenedTypes = (addSpy: Mock): string[] =>
    addSpy.mock.calls.map(([type]) => type as string);

  /**
   * Whether the listeners a spied `addEventListener` added for `type` are removed: the handler
   * adds each with the signal of an AbortController, which it aborts to remove them.
   */
  const isRemoved = (addSpy: Mock, type: string): boolean => {
    const calls = addSpy.mock.calls.filter(([added]) => added === type);
    return (
      calls.length > 0 &&
      calls.every(([, , options]) => (options as AddEventListenerOptions).signal?.aborted === true)
    );
  };

  beforeEach(() => {
    isDragging = false;
    otherDragActive = false;

    mockCallbacks = {
      onDragStart: vi.fn(() => {
        isDragging = true;
      }),
      onDragMove: vi.fn(),
      onDragEnd: vi.fn(() => {
        isDragging = false;
      }),
      isDragging: vi.fn(() => isDragging),
      isOtherDragActive: vi.fn(() => otherDragActive),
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

    host = {
      element: mockContext.element,
      draggableId: () => mockContext.draggableId,
      groupName: () => mockContext.groupName,
      disabled: () => mockContext.disabled,
      dragHandle: () => mockContext.dragHandle,
      dragThreshold: () => mockContext.dragThreshold,
      dragDelay: () => mockContext.dragDelay,
      setPending: vi.fn(),
    } as unknown as DragHost;

    handler = new PointerDragHandler({
      ngZone: TestBed.inject(NgZone),
      host,
      callbacks: mockCallbacks,
    });
  });

  afterEach(() => {
    handler.destroy();
    mockContext.element.remove();
    vi.restoreAllMocks();
  });

  describe('onPointerDown', () => {
    it('should ignore if disabled', () => {
      const addSpy = vi.spyOn(document, 'addEventListener');
      mockContext.disabled = true;

      handler.onPointerDown(createMouseDown(150, 220), false);

      expect(addSpy).not.toHaveBeenCalled();
    });

    it('should ignore if no group name', () => {
      const addSpy = vi.spyOn(document, 'addEventListener');
      mockContext.groupName = null;

      handler.onPointerDown(createMouseDown(150, 220), false);

      expect(addSpy).not.toHaveBeenCalled();
    });

    it('should ignore non-left mouse clicks', () => {
      const addSpy = vi.spyOn(document, 'addEventListener');

      handler.onPointerDown(createMouseDown(150, 220, 2), false);

      expect(addSpy).not.toHaveBeenCalled();
    });

    it('should add document listeners for mouse events', () => {
      const addSpy = vi.spyOn(document, 'addEventListener');

      handler.onPointerDown(createMouseDown(150, 220), false);

      expect(listenedTypes(addSpy)).toContain('mousemove');
      expect(listenedTypes(addSpy)).toContain('mouseup');
    });

    it('should add document listeners for touch events', () => {
      const addSpy = vi.spyOn(document, 'addEventListener');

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
      const preventSpy = vi.spyOn(event, 'preventDefault');

      handler.onPointerDown(event, false);

      expect(preventSpy).toHaveBeenCalled();
    });

    it.each([
      [200, false],
      [0, true],
    ])('should take a touch with a delay of %d from the page: %s', (delay, isTaken) => {
      // Taken, the touch neither scrolls nor clicks
      mockContext.dragDelay = delay;
      const event = createTouchStart(150, 220);

      handler.onPointerDown(event, true);

      expect(event.defaultPrevented).toBe(isTaken);
    });

    it('should store start position', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);

      expect(handler.getStartPosition()).toEqual({ x: 150, y: 220 });
    });

    it('should report a touch press as touch when its drag starts', () => {
      let touchAtStart: boolean | null = null;
      (mockCallbacks.onDragStart as Mock).mockImplementation(() => {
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
      (mockCallbacks.onDragStart as Mock).mockImplementation(() => {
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
      const addSpy = vi.spyOn(document, 'addEventListener');
      const button = document.createElement('button');
      mockContext.element.appendChild(button);

      const event = pressOn(button);

      expect(event.defaultPrevented).toBe(false);
      expect(listenedTypes(addSpy)).not.toContain('mousemove');
    });

    it('should ignore clicks on no-drag class elements', () => {
      const addSpy = vi.spyOn(document, 'addEventListener');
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
      const addSpy = vi.spyOn(document, 'addEventListener');
      const noDragEl = document.createElement('div');
      noDragEl.classList.add('no-drag');
      const label = document.createElement('span');
      noDragEl.appendChild(label);
      mockContext.element.appendChild(noDragEl);

      handler.onPointerDown(createMouseEvent('mousedown', 150, 220, 0, label), false);

      expect(listenedTypes(addSpy)).not.toContain('mousemove');
    });

    it('should ignore touches on an SVG icon inside a no-drag element', () => {
      const addSpy = vi.spyOn(document, 'addEventListener');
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
      const addSpy = vi.spyOn(document, 'addEventListener');
      mockContext.element.classList.add('no-drag');
      const content = document.createElement('span');
      mockContext.element.appendChild(content);

      handler.onPointerDown(createMouseEvent('mousedown', 150, 220, 0, content), false);

      expect(listenedTypes(addSpy)).not.toContain('mousemove');
    });

    it('should start tracking when the no-drag element is an ancestor of the draggable', () => {
      const addSpy = vi.spyOn(document, 'addEventListener');
      const outer = document.createElement('div');
      outer.classList.add('no-drag');
      outer.appendChild(mockContext.element);
      const content = document.createElement('span');
      mockContext.element.appendChild(content);

      handler.onPointerDown(createMouseEvent('mousedown', 150, 220, 0, content), false);

      expect(listenedTypes(addSpy)).toContain('mousemove');
    });

    it('should ignore pointer down outside the drag handle', () => {
      const addSpy = vi.spyOn(document, 'addEventListener');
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
      const addSpy = vi.spyOn(document, 'addEventListener');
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

      expect(pressOn(input).defaultPrevented).toBe(false);
    });

    it('should drop a pending press instead of marking it ready when another drag started', () => {
      vi.useFakeTimers();
      try {
        mockContext.dragDelay = 200;
        handler.onPointerDown(createTouchStart(150, 220), true);
        otherDragActive = true;

        vi.advanceTimersByTime(200);

        expect(host.setPending).not.toHaveBeenCalledWith(true);
        expect(handler.getStartPosition()).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it('should drop a pending press when another drag starts before the threshold is crossed', () => {
      const addSpy = vi.spyOn(document, 'addEventListener');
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
      vi.useFakeTimers();
      mockContext.dragDelay = 200;
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('should cancel drag if moved before delay fires', () => {
      handler.onPointerDown(createTouchStart(150, 220), true);

      // Move past threshold before delay fires
      const swipe = createTouchEvent('touchmove', 160, 220);
      document.dispatchEvent(swipe);
      expect(swipe.defaultPrevented).toBe(false);

      // The attempt is abandoned: neither the delay nor later moves revive it
      vi.advanceTimersByTime(200);
      document.dispatchEvent(createTouchEvent('touchmove', 170, 220));

      expect(mockCallbacks.onDragStart).not.toHaveBeenCalled();
      expect(host.setPending).not.toHaveBeenCalledWith(true);
    });

    it('should not hold a mouse drag', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);

      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));

      expect(mockCallbacks.onDragStart).toHaveBeenCalledWith({ x: 160, y: 220 });
      vi.advanceTimersByTime(200);
      expect(host.setPending).not.toHaveBeenCalledWith(true);
    });

    it('should not mark the item pending after a repeated press is released', () => {
      // A second press (e.g. another finger) before the first delay fires, then release:
      // no timer of the abandoned gesture may fire afterwards.
      handler.onPointerDown(createTouchStart(150, 220), true);
      vi.advanceTimersByTime(100);
      handler.onPointerDown(createTouchStart(150, 220), true);
      document.dispatchEvent(createTouchEvent('touchend', 150, 220));

      vi.advanceTimersByTime(200);

      expect(host.setPending).not.toHaveBeenCalledWith(true);
    });

    it('should emit pending change when delay fires', () => {
      handler.onPointerDown(createTouchStart(150, 220), true);

      vi.advanceTimersByTime(200);

      expect(host.setPending).toHaveBeenCalledWith(true);
    });

    it('should keep a finger that has held the item from scrolling the page', () => {
      // The browser scrolls once a finger has moved about 15px
      mockContext.dragThreshold = 30;
      handler.onPointerDown(createTouchStart(150, 220), true);
      vi.advanceTimersByTime(200);

      const move = createTouchEvent('touchmove', 150, 240);
      document.dispatchEvent(move);

      expect(move.defaultPrevented).toBe(true);
      expect(isDragging).toBe(false);
    });

    it('should let a finger scroll the page that has not held the item long enough', () => {
      mockContext.dragThreshold = 30;
      handler.onPointerDown(createTouchStart(150, 220), true);
      vi.advanceTimersByTime(199);

      const move = createTouchEvent('touchmove', 150, 240);
      document.dispatchEvent(move);
      expect(move.defaultPrevented).toBe(false);

      // It goes on scrolling, so nothing may drag with it later
      vi.advanceTimersByTime(200);
      document.dispatchEvent(createTouchEvent('touchmove', 150, 270));
      expect(mockCallbacks.onDragStart).not.toHaveBeenCalled();
    });

    it('should drag with a finger that trembles while it holds the item', () => {
      mockContext.dragThreshold = 30;
      handler.onPointerDown(createTouchStart(150, 220), true);
      document.dispatchEvent(createTouchEvent('touchmove', 150, 227));

      vi.advanceTimersByTime(200);
      document.dispatchEvent(createTouchEvent('touchmove', 150, 250));

      expect(mockCallbacks.onDragStart).toHaveBeenCalledWith({ x: 150, y: 250 });
    });

    it('should start drag after delay fires and movement exceeds threshold', () => {
      handler.onPointerDown(createTouchStart(150, 220), true);

      vi.advanceTimersByTime(200);

      // Move past threshold after delay
      document.dispatchEvent(createTouchEvent('touchmove', 160, 220));

      expect(mockCallbacks.onDragStart).toHaveBeenCalledWith({ x: 160, y: 220 });
    });
  });

  describe("the browser's own long press", () => {
    // Half a second into a touch it selects the text under the finger, or opens the menu of a link
    // or an image, or drags it, and takes the touch from the page

    /** Which of the events it asks the page with go through */
    const longPress = (target: Element = mockContext.element): string[] =>
      ['selectstart', 'contextmenu', 'dragstart'].filter((type) =>
        // As the browser's: only the text selection's stays in its shadow tree
        target.dispatchEvent(
          new Event(type, { bubbles: true, cancelable: true, composed: type !== 'selectstart' }),
        ),
      );

    const userSelect = (): string =>
      getComputedStyle(mockContext.element).getPropertyValue('-webkit-user-select');

    beforeEach(() => {
      mockContext.dragDelay = 200;
    });

    it('should not come while a finger holds the item', () => {
      handler.onPointerDown(createTouchStart(150, 220), true);

      expect(longPress()).toEqual([]);
      expect(userSelect()).toBe('none');
    });

    it('should not come while a finger holds an item in a shadow root', () => {
      const root = document.body.appendChild(document.createElement('div'));
      root.attachShadow({ mode: 'open' }).append(mockContext.element);

      handler.onPointerDown(createTouchStart(150, 220), true);

      expect(longPress()).toEqual([]);
      root.remove();
    });

    it('should not come over another item once the drag has started', () => {
      mockContext.dragDelay = 0;
      const other = document.body.appendChild(createElement());
      handler.onPointerDown(createTouchStart(150, 220), true);
      document.dispatchEvent(createTouchEvent('touchmove', 150, 230));

      expect(isDragging).toBe(true);
      expect(longPress(other)).toEqual([]);
      other.remove();
    });

    it.each<[string, () => void]>([
      ['the finger is up', () => document.dispatchEvent(createTouchEvent('touchend', 150, 220))],
      ['the finger scrolls', () => document.dispatchEvent(createTouchEvent('touchmove', 150, 260))],
      ['the item is destroyed', () => handler.destroy()],
    ])('should come again once %s', (_name, end) => {
      mockContext.element.style.userSelect = 'all';
      handler.onPointerDown(createTouchStart(150, 220), true);

      end();

      expect(longPress()).toEqual(['selectstart', 'contextmenu', 'dragstart']);
      expect(userSelect()).toBe('all');
    });

    it('should leave the item a style the app sets while the finger is down', () => {
      mockContext.element.style.userSelect = 'none';
      handler.onPointerDown(createTouchStart(150, 220), true);

      mockContext.element.style.userSelect = 'text';
      document.dispatchEvent(createTouchEvent('touchend', 150, 220));

      expect(userSelect()).toBe('text');
    });

    it('should give the item back a style that is !important', () => {
      mockContext.element.style.setProperty('user-select', 'text', 'important');
      handler.onPointerDown(createTouchStart(150, 220), true);
      expect(userSelect()).toBe('none');

      document.dispatchEvent(createTouchEvent('touchend', 150, 220));

      expect(mockContext.element.style.getPropertyPriority('user-select')).toBe('important');
      expect(userSelect()).toBe('text');
    });

    it('should leave a mouse press its menu and the item its style', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);

      expect(longPress()).toEqual(['selectstart', 'contextmenu', 'dragstart']);
      expect(userSelect()).not.toBe('none');
    });
  });

  // A live update can render what is under the finger anew. The events of a touch go to the element
  // it began on until it ends: they don't reach the document once that is out of the page.
  describe('a touch on an element that leaves the page', () => {
    let touched: HTMLElement;

    const touchOn = (target: HTMLElement): void => {
      const onTouchStart = (press: Event) => handler.onPointerDown(press as TouchEvent, true);
      mockContext.element.addEventListener('touchstart', onTouchStart, { once: true });
      target.dispatchEvent(createTouchEvent('touchstart', 150, 220));
    };

    beforeEach(() => {
      touched = mockContext.element.appendChild(document.createElement('i'));
    });

    it('should still drag the item, and drop it', () => {
      touchOn(touched);
      touched.remove();

      const move = createTouchEvent('touchmove', 150, 240);
      touched.dispatchEvent(move);
      expect(move.defaultPrevented).toBe(true);
      expect(mockCallbacks.onDragStart).toHaveBeenCalledWith({ x: 150, y: 240 });

      touched.dispatchEvent(createTouchEvent('touchend', 150, 240));
      expect(mockCallbacks.onDragEnd).toHaveBeenCalledExactlyOnceWith(false);
    });

    it.each(['touchend', 'touchcancel'])('should let go of the item on %s', (type) => {
      mockContext.dragDelay = 200;
      touchOn(touched);
      touched.remove();

      touched.dispatchEvent(createTouchEvent(type, 150, 220));

      expect(handler.getStartPosition()).toBeNull();
      const menu = new Event('contextmenu', { bubbles: true, cancelable: true });
      expect(document.body.dispatchEvent(menu)).toBe(true);
    });

    it('should not be listened to once the finger is up', () => {
      const addSpy = vi.spyOn(touched, 'addEventListener');
      touchOn(touched);

      touched.dispatchEvent(createTouchEvent('touchend', 150, 220));

      for (const type of ['touchmove', 'touchend', 'touchcancel']) {
        expect(isRemoved(addSpy, type)).toBe(true);
      }
    });

    it('should hear of each event once while it is in the page', () => {
      touchOn(touched);

      touched.dispatchEvent(createTouchEvent('touchmove', 150, 240));
      touched.dispatchEvent(createTouchEvent('touchmove', 150, 250));

      expect(mockCallbacks.onDragMove).toHaveBeenCalledTimes(2);
    });
  });

  describe('a draggable disabled during a press', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('should drop the press instead of starting a drag when the threshold is crossed', () => {
      const addSpy = vi.spyOn(document, 'addEventListener');
      handler.onPointerDown(createMouseDown(150, 220), false);
      mockContext.disabled = true;

      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));

      expect(mockCallbacks.onDragStart).not.toHaveBeenCalled();
      expect(mockCallbacks.onDragMove).not.toHaveBeenCalled();
      expect(handler.getStartPosition()).toBeNull();
      expect(isRemoved(addSpy, 'mousemove')).toBe(true);
    });

    it('should drop a delayed press instead of marking it ready', () => {
      vi.useFakeTimers();
      mockContext.dragDelay = 200;
      handler.onPointerDown(createTouchStart(150, 220), true);
      mockContext.disabled = true;

      vi.advanceTimersByTime(200);

      expect(host.setPending).not.toHaveBeenCalledWith(true);
      expect(handler.getStartPosition()).toBeNull();
    });

    it('should drop a press that is ready to drag instead of starting the drag', () => {
      vi.useFakeTimers();
      mockContext.dragDelay = 200;
      handler.onPointerDown(createTouchStart(150, 220), true);
      vi.advanceTimersByTime(200);
      expect(host.setPending).toHaveBeenLastCalledWith(true);
      mockContext.disabled = true;

      document.dispatchEvent(createTouchEvent('touchmove', 160, 220));

      expect(mockCallbacks.onDragStart).not.toHaveBeenCalled();
      expect(host.setPending).toHaveBeenLastCalledWith(false);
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

    it('should not read the draggable on moves once the drag has started', () => {
      // Only the threshold (and whether the press still applies) matter, and only before the drag
      const reads = (['draggableId', 'disabled', 'dragThreshold'] as const).map((name) =>
        vi.spyOn(host, name),
      );
      handler.onPointerDown(createMouseDown(150, 220), false);
      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));
      expect(mockCallbacks.onDragStart).toHaveBeenCalled();
      reads.forEach((read) => {
        expect(read).toHaveBeenCalled();
        read.mockClear();
      });

      for (let x = 170; x < 220; x += 10) {
        document.dispatchEvent(createMouseEvent('mousemove', x, 230));
      }

      expect(mockCallbacks.onDragMove).toHaveBeenCalledTimes(6);
      expect(mockCallbacks.onDragMove).toHaveBeenLastCalledWith({ x: 210, y: 230 });
      reads.forEach((read) => expect(read).not.toHaveBeenCalled());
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
        changedTouches: [
          new Touch({ identifier: 0, target: mockContext.element, clientX: 150, clientY: 240 }),
        ],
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
          changedTouches: [
            new Touch({ identifier: 0, target: mockContext.element, clientX: 150, clientY: 220 }),
          ],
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
    let addSpy: Mock;

    const trustedMove = (x: number, y: number, buttons: number): MouseEvent =>
      ({
        type: 'mousemove',
        isTrusted: true,
        clientX: x,
        clientY: y,
        buttons,
        preventDefault: vi.fn(),
      }) as unknown as MouseEvent;

    beforeEach(() => {
      addSpy = vi.spyOn(document, 'addEventListener');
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
    it.each([
      ['pointer up', document, createMouseEvent('mouseup', 160, 220)],
      ['focus loss', window, new Event('blur')],
    ] as const)('still stops tracking after %s', (_, target, event) => {
      const failure = new Error('handler failed');
      vi.mocked(mockCallbacks.onDragEnd).mockImplementation(() => {
        isDragging = false;
        throw failure;
      });
      const add = vi.spyOn(target, 'addEventListener');
      handler.onPointerDown(createMouseDown(150, 220), false);
      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));

      // dispatchEvent reports listener exceptions to the page. Invoke this listener
      // directly so the test can assert the consumer's error and the cleanup together.
      const listener = add.mock.calls.find(([type]) => type === event.type)?.[1];
      if (typeof listener !== 'function') throw new Error(`Missing ${event.type} listener`);
      expect(() => listener.call(target, event)).toThrow(failure);

      vi.mocked(mockCallbacks.onDragMove).mockClear();
      document.dispatchEvent(createMouseEvent('mousemove', 200, 260));
      expect(mockCallbacks.onDragMove).not.toHaveBeenCalled();
      expect(handler.getStartPosition()).toBeNull();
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
        new Touch({ identifier: id, clientX: x, clientY: y, target: mockContext.element });
      const event = new TouchEvent(type, {
        bubbles: true,
        cancelable: true,
        touches: touches.map(toTouch),
        changedTouches: changed.map(toTouch),
      });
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
        new Touch({ identifier: id, clientX: x, clientY: y, target });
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
      const move = new TouchEvent('touchmove', { cancelable: true });
      const moved = { ...touch, clientY: 260 };
      Object.defineProperty(move, 'touches', { value: [moved] });
      Object.defineProperty(move, 'changedTouches', { value: [moved] });
      document.dispatchEvent(move);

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

  describe('focus loss', () => {
    const setVisibility = (state: DocumentVisibilityState): void => {
      Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    };

    afterEach(() => {
      // Restore the native getter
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
      const windowAddSpy = vi.spyOn(window, 'addEventListener');
      const documentAddSpy = vi.spyOn(document, 'addEventListener');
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
      const addSpy = vi.spyOn(document, 'addEventListener');

      handler.onPointerDown(createMouseDown(150, 220), false);
      handler.cleanup();

      expect(isRemoved(addSpy, 'mousemove')).toBe(true);
      expect(isRemoved(addSpy, 'mouseup')).toBe(true);
    });

    it('should reset start position', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);
      expect(handler.getStartPosition()).toEqual({ x: 150, y: 220 });

      handler.cleanup();
      expect(handler.getStartPosition()).toBeNull();
    });

    it('should clear pending state', () => {
      handler.cleanup();
      expect(host.setPending).toHaveBeenCalledWith(false);
    });

    it('should remove no listeners when no press added them', () => {
      const abortSpy = vi.spyOn(AbortController.prototype, 'abort');

      handler.cleanup();
      handler.destroy();

      expect(abortSpy).not.toHaveBeenCalled();
    });

    it('should remove the listeners of a press once', () => {
      handler.onPointerDown(createMouseDown(150, 220), false);
      handler.cleanup();
      const abortSpy = vi.spyOn(AbortController.prototype, 'abort');

      handler.destroy();

      expect(abortSpy).not.toHaveBeenCalled();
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
      const addSpy = vi.spyOn(document, 'addEventListener');
      handler.onPointerDown(createMouseDown(150, 220), false);
      handler.onPointerDown(createMouseDown(150, 220), false);

      handler.cleanup();

      expect(isRemoved(addSpy, 'mousemove')).toBe(true);
      expect(isRemoved(addSpy, 'mouseup')).toBe(true);
    });

    it('should stop listening for the mouse when a touch press follows a mouse press', () => {
      const addSpy = vi.spyOn(document, 'addEventListener');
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
      const addSpy = vi.spyOn(document, 'addEventListener');
      handler.onPointerDown(createMouseDown(150, 220), false);
      mockContext.draggableId = 'item-2';

      document.dispatchEvent(createMouseEvent('mousemove', 160, 220));

      expect(mockCallbacks.onDragStart).not.toHaveBeenCalled();
      expect(handler.getStartPosition()).toBeNull();
      expect(isRemoved(addSpy, 'mousemove')).toBe(true);
    });

    it('should drop the press instead of marking it ready', () => {
      vi.useFakeTimers();
      try {
        mockContext.dragDelay = 200;
        handler.onPointerDown(createTouchStart(150, 220), true);
        mockContext.draggableId = 'item-2';

        vi.advanceTimersByTime(200);

        expect(host.setPending).not.toHaveBeenCalledWith(true);
        expect(handler.getStartPosition()).toBeNull();
      } finally {
        vi.useRealTimers();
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
      vi.useFakeTimers();
      try {
        mockContext.dragDelay = 200;
        handler.onPointerDown(createTouchStart(150, 220), true);
        mockContext.element.remove();

        vi.advanceTimersByTime(200);

        expect(host.setPending).not.toHaveBeenCalledWith(true);
        expect(handler.getStartPosition()).toBeNull();
      } finally {
        vi.useRealTimers();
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
      const addSpy = vi.spyOn(document, 'addEventListener');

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
