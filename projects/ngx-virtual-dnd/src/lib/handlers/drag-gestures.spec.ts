import { TestBed } from '@angular/core/testing';
import { DroppableRegistryService } from '../services/droppable-registry.service';
import { type DragHost, type DragServices, injectDragServices } from './drag-context';
import { DragGestures } from './drag-gestures';

/** The gestures of draggables on real services and layout, without the directives */
describe('DragGestures', () => {
  let services: DragServices;
  let list: HTMLElement;
  let unregister: () => void;
  let host: DragHost;
  let gestures: DragGestures;
  const created: DragGestures[] = [];

  /** The gestures of row `id` in the list */
  const createGestures = (id: string): { host: DragHost; gestures: DragGestures } => {
    const element = list.querySelector<HTMLElement>(`[data-draggable-id="${id}"]`)!;
    const rowHost: DragHost = {
      element,
      draggableId: () => id,
      data: () => undefined,
      groupName: vi.fn(() => 'group'),
      disabled: () => false,
      dragHandle: () => undefined,
      dragThreshold: () => 5,
      dragDelay: () => 0,
      lockAxis: vi.fn(() => null),
      setPending: vi.fn(),
      onDragStart: vi.fn(),
      onDragEnd: vi.fn(),
    };
    const rowGestures = new DragGestures(services, rowHost);
    created.push(rowGestures);
    return { host: rowHost, gestures: rowGestures };
  };

  beforeEach(() => {
    services = TestBed.runInInjectionContext(injectDragServices);
    // This fixture supplies rows directly, without mounting the app's preview.
    services.overlayContainer.setPreviewMounted(true);
    list = document.body.appendChild(document.createElement('div'));
    list.setAttribute('data-droppable-id', 'list');
    list.setAttribute('data-droppable-group', 'group');
    list.style.cssText = 'position: fixed; top: 0; left: 0; width: 200px';
    for (const id of ['a', 'b', 'c']) {
      const row = list.appendChild(document.createElement('div'));
      row.setAttribute('data-draggable-id', id);
      row.tabIndex = 0;
      row.style.height = '40px';
    }
    unregister = TestBed.inject(DroppableRegistryService).register(list, 'list', 'group');
    ({ host, gestures } = createGestures('a'));
  });

  afterEach(() => {
    created.forEach((each) => each.destroy());
    created.length = 0;
    unregister();
    list.remove();
    vi.restoreAllMocks();
  });

  const mouse = (type: string, x: number, y: number): MouseEvent =>
    new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true });

  const touch = (type: string, x: number, y: number): TouchEvent => {
    const finger = new Touch({ identifier: 1, target: host.element, clientX: x, clientY: y });
    const isDown = type === 'touchstart' || type === 'touchmove';
    return new TouchEvent(type, {
      touches: isDown ? [finger] : [],
      changedTouches: [finger],
      bubbles: true,
      cancelable: true,
    });
  };

  /** Press a key on the page. Returns whether the drag took it. */
  const press = (key: string): boolean => {
    const onKeydown = vi.fn();
    document.body.addEventListener('keydown', onKeydown);
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    document.body.dispatchEvent(event);
    document.body.removeEventListener('keydown', onKeydown);
    // Taken from the browser and the page's listeners alike, or left to both
    expect(event.defaultPrevented).toBe(onKeydown.mock.calls.length === 0);
    return event.defaultPrevented;
  };

  const pressMouse = (draggable = gestures, element = host.element): void => {
    element.addEventListener('mousedown', (event) => draggable.onPointerDown(event, false), {
      once: true,
    });
    element.dispatchEvent(mouse('mousedown', 20, 20));
  };

  const start = {
    mouse: (): void => {
      pressMouse();
      document.dispatchEvent(mouse('mousemove', 20, 30));
    },
    touch: (): void => {
      host.element.addEventListener('touchstart', (event) => gestures.onPointerDown(event, true), {
        once: true,
      });
      host.element.dispatchEvent(touch('touchstart', 20, 20));
      document.dispatchEvent(touch('touchmove', 20, 30));
    },
    keyboard: (): void => gestures.startKeyboardDrag(),
  };

  const drop = {
    mouse: (): boolean => document.dispatchEvent(mouse('mouseup', 20, 30)),
    touch: (): boolean => document.dispatchEvent(touch('touchend', 20, 30)),
    keyboard: (): boolean => press('Enter'),
  };

  const hidePage = (): void => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    try {
      document.dispatchEvent(new Event('visibilitychange'));
    } finally {
      delete (document as unknown as Record<string, unknown>)['visibilityState'];
    }
  };

  /** The app removes the item from a list tracked by index: its row renders the next one */
  const leaveList = (): void => {
    host.element.setAttribute('data-draggable-id', 'next');
    TestBed.tick();
  };

  type Gesture = keyof typeof start;
  const cancels: [string, Gesture[], () => void][] = [
    ['Escape', ['mouse', 'touch', 'keyboard'], () => press('Escape')],
    ['Tab', ['keyboard'], () => press('Tab')],
    [
      'the window losing the focus',
      ['mouse', 'touch'],
      () => window.dispatchEvent(new Event('blur')),
    ],
    ['the page being hidden', ['mouse', 'touch'], hidePage],
    [
      'the system taking the touch',
      ['touch'],
      () => document.dispatchEvent(touch('touchcancel', 20, 30)),
    ],
    ['the item leaving its list', ['mouse', 'touch', 'keyboard'], leaveList],
    ['the draggable being destroyed', ['mouse', 'touch', 'keyboard'], () => gestures.destroy()],
  ];
  const appEnds: [string, () => void][] = [
    ['cancelDrag()', () => services.dragState.cancelDrag()],
    ['endDrag()', () => services.dragState.endDrag()],
  ];

  /** Returns how often what a pointer drag runs was stopped since */
  const watchStops = (): (() => number[]) => {
    const { autoScroll, positionCalculator, scheduler } = services;
    const stops = [
      vi.spyOn(scheduler, 'stop'),
      vi.spyOn(autoScroll, 'stopMonitoring'),
      vi.spyOn(positionCalculator, 'endDragSession'),
    ];
    return () => stops.map((stop) => stop.mock.calls.length);
  };

  /** The key listeners added to the document since, and not removed */
  const watchKeyListeners = (): (() => number) => {
    const added = vi.spyOn(document, 'addEventListener');
    const removed = vi.spyOn(document, 'removeEventListener');
    const count = (spy: { mock: { calls: unknown[][] } }): number =>
      spy.mock.calls.filter(([type]) => type === 'keydown').length;
    return () => count(added) - count(removed);
  };

  /** The drag has ended, and stopped once what it ran */
  const expectOver = (gesture: Gesture, stops: number[]): void => {
    expect(services.dragState.isDragging()).toBe(false);
    expect(stops).toEqual(gesture === 'keyboard' ? [0, 0, 0] : [1, 1, 1]);
    // It takes no more keys, and the press that started it is over
    expect(press('Escape')).toBe(false);
    expect(press('ArrowDown')).toBe(false);
    document.dispatchEvent(mouse('mousemove', 20, 60));
    document.dispatchEvent(touch('touchmove', 20, 60));
    expect(services.dragState.isDragging()).toBe(false);
  };

  for (const gesture of ['mouse', 'touch', 'keyboard'] as const) {
    describe(`a ${gesture} drag`, () => {
      it('picks the item up', () => {
        const listeners = watchKeyListeners();
        let isPending: boolean | undefined;
        vi.mocked(host.onDragStart).mockImplementation(() => {
          isPending = vi.mocked(host.setPending).mock.lastCall?.[0];
        });

        start[gesture]();

        expect(services.dragState.draggedItemId()).toBe('a');
        expect(host.onDragStart).toHaveBeenCalledTimes(1);
        expect(host.onDragStart).toHaveBeenCalledWith(
          expect.objectContaining({
            draggableId: 'a',
            sourceDroppableId: 'list',
            sourceIndex: 0,
          }),
        );
        expect(isPending).toBe(false);
        expect(listeners()).toBe(1);
        gestures.cancel();
        expect(listeners()).toBe(0);
      });

      for (const [cause, gesturesIt, cancel] of cancels) {
        if (!gesturesIt.includes(gesture)) continue;

        it(`is cancelled once by ${cause}`, () => {
          start[gesture]();
          const stopped = watchStops();

          cancel();

          expect(host.onDragEnd).toHaveBeenCalledTimes(1);
          expect(host.onDragEnd).toHaveBeenCalledWith({
            draggableId: 'a',
            data: undefined,
            cancelled: true,
            sourceDroppableId: 'list',
            sourceIndex: 0,
            destinationDroppableId: null,
            destinationIndex: null,
          });
          expect(services.dragState.wasCancelled()).toBe(true);
          expectOver(gesture, stopped());
        });
      }

      for (const [call, end] of appEnds) {
        it(`stops without a dragEnd when the app calls ${call}`, () => {
          start[gesture]();
          const stopped = watchStops();

          const clearCache = vi.spyOn(services.dragIndexCalculator, 'clearCache');

          end();

          expect(host.onDragEnd).not.toHaveBeenCalled();
          expect(clearCache).toHaveBeenCalled();
          expectOver(gesture, stopped());
        });
      }

      it('stops without a dragEnd when the app replaces it with a drag of its own', () => {
        const listeners = watchKeyListeners();
        start[gesture]();
        const stopped = watchStops();

        const item = services.dragState.draggedItem()!;
        services.dragState.startDrag({ ...item, data: 'a group' });

        expect(stopped()).toEqual(gesture === 'keyboard' ? [0, 0, 0] : [1, 1, 1]);
        expect(listeners()).toBe(0);
        document.dispatchEvent(mouse('mouseup', 20, 60));
        expect(services.dragState.draggedItem()?.data).toBe('a group');
        expect(host.onDragEnd).not.toHaveBeenCalled();
      });

      for (const cancelled of [false, true]) {
        it(`leaves alone the drag the app starts in the dragEnd of a ${cancelled ? 'cancel' : 'drop'}`, () => {
          start[gesture]();
          const deliverDrop = vi.spyOn(TestBed.inject(DroppableRegistryService), 'deliverDrop');
          const item = services.dragState.draggedItem()!;
          // The same item, picked up again
          vi.mocked(host.onDragEnd).mockImplementation(() =>
            services.dragState.startDrag(item, undefined, undefined, null, 'list'),
          );

          if (cancelled) gestures.cancel();
          else drop[gesture]();

          expect(host.onDragEnd).toHaveBeenCalledTimes(1);
          expect(host.onDragEnd).toHaveBeenCalledWith(expect.objectContaining({ cancelled }));
          expect(services.dragState.draggedItem()).toBe(item);
          expect(services.dragState.isKeyboardDrag()).toBe(false);
          expect(deliverDrop).not.toHaveBeenCalled();
          services.dragState.cancelDrag();
        });
      }

      it('leaves the drag of another item alone once it has ended', () => {
        start[gesture]();
        services.dragState.cancelDrag();
        const other = createGestures('b');
        pressMouse(other.gestures, other.host.element);
        document.dispatchEvent(mouse('mousemove', 20, 60));
        expect(services.dragState.draggedItemId()).toBe('b');
        const stopped = watchStops();

        gestures.destroy();

        expect(services.dragState.draggedItemId()).toBe('b');
        expect(stopped()).toEqual([0, 0, 0]);
        expect(host.onDragEnd).not.toHaveBeenCalled();
      });

      it('stops what it runs before dragEnd, so a listener that throws leaves nothing behind', () => {
        const failure = new Error('listener failed');
        start[gesture]();
        const stopped = watchStops();
        const stoppedAtDragEnd: number[][] = [];
        vi.mocked(host.onDragEnd).mockImplementation(() => {
          stoppedAtDragEnd.push(stopped());
          throw failure;
        });

        expect(() => gestures.cancel()).toThrow(failure);

        expect(stoppedAtDragEnd).toEqual([stopped()]);
        expect(press('Escape')).toBe(false);
        services.dragState.cancelDrag();
        expectOver(gesture, stopped());
      });
    });
  }

  it('leaves the keys to the page while a press has not become a drag', () => {
    pressMouse();

    expect(press('Escape')).toBe(false);
  });

  it('leaves every key but Escape to the page during a pointer drag', () => {
    start.mouse();

    for (const key of [' ', 'Enter', 'Tab', 'ArrowDown', 'a']) {
      expect([key, press(key)]).toEqual([key, false]);
    }
    expect(services.dragState.isDragging()).toBe(true);
  });

  const nextFrame = (): Promise<unknown> => new Promise((done) => requestAnimationFrame(done));

  it.each([
    ['x', { x: 20, y: 60 }],
    ['y', { x: 90, y: 20 }],
    [null, { x: 90, y: 60 }],
  ] as const)('keeps the %s axis where the pointer was pressed', async (axis, position) => {
    vi.mocked(host.lockAxis).mockReturnValue(axis);
    start.mouse();

    document.dispatchEvent(mouse('mousemove', 90, 60));
    await nextFrame();
    await nextFrame();

    expect(services.dragState.cursorPosition()).toEqual(position);
  });

  it('hit-tests again when the list moves under a pointer held still', async () => {
    start.mouse();
    document.dispatchEvent(mouse('mousemove', 20, 100));
    await nextFrame();
    await nextFrame();
    expect(services.dragState.placeholderIndex()).toBe(3);

    // As the page scrolls: the pointer is over the first slot now
    list.style.top = '80px';
    window.dispatchEvent(new Event('scroll'));
    await nextFrame();
    await nextFrame();

    expect(services.dragState.placeholderIndex()).toBe(1);
  });

  it('hit-tests an autoscroll step where the lists are then, before their scroll event', () => {
    const monitoring = vi.spyOn(services.autoScroll, 'startMonitoring');
    start.mouse();
    expect(services.dragState.activeDroppableId()).toBe('list');

    list.style.left = '300px';
    monitoring.mock.lastCall![0]!();

    expect(services.dragState.activeDroppableId()).toBe(null);
  });

  it('keeps an item in its own constrained list when the drag starts over another one', async () => {
    const other = document.body.appendChild(list.cloneNode(true) as HTMLElement);
    other.setAttribute('data-droppable-id', 'other');
    other.style.left = '300px';
    const unregisterOther = TestBed.inject(DroppableRegistryService).register(
      other,
      'other',
      'group',
    );
    list.setAttribute('data-constrain-to-container', '');
    pressMouse();

    document.dispatchEvent(mouse('mousemove', 320, 60));
    expect(services.dragState.activeDroppableId()).toBe('other');
    await nextFrame();
    await nextFrame();

    expect(services.dragState.activeDroppableId()).toBe('list');
    expect(services.dragState.cursorPosition()?.x).toBeLessThan(200);
    unregisterOther();
    other.remove();
  });

  it('tells the hit test where the pointer is when its item is held back in the list', async () => {
    list.setAttribute('data-constrain-to-container', '');
    const hitTest = vi.spyOn(services.dragIndexCalculator, 'calculatePlaceholderIndex');
    pressMouse();

    const { bottom } = list.getBoundingClientRect();
    document.dispatchEvent(mouse('mousemove', 20, bottom - 1));
    await nextFrame();
    await nextFrame();

    const { position, pointerY } = hitTest.mock.lastCall![0];
    expect(pointerY).toBe(bottom - 1);
    expect(position.y).toBeLessThan(bottom - 1);
  });

  it('goes by no point outside the list that holds its item back', async () => {
    list.setAttribute('data-constrain-to-container', '');
    const hitTest = vi.spyOn(services.dragIndexCalculator, 'calculatePlaceholderIndex');
    const autoScroll = vi.spyOn(services.autoScroll, 'setCursorOverride');
    pressMouse();

    const { top, right, bottom, left } = list.getBoundingClientRect();
    for (const [pointer, nearest] of [
      [
        { x: right + 50, y: bottom + 200 },
        { x: right, y: bottom },
      ],
      [
        { x: left - 50, y: top - 200 },
        { x: left, y: top },
      ],
    ]) {
      document.dispatchEvent(mouse('mousemove', pointer.x, pointer.y));
      await nextFrame();
      await nextFrame();

      expect(hitTest.mock.lastCall![0].pointerY).toBe(nearest.y);
      expect(autoScroll).toHaveBeenLastCalledWith(nearest);
    }
  });

  it('forgets a press whose draggable lost its group before the drag starts', () => {
    pressMouse();
    vi.mocked(host.groupName).mockReturnValue(null);

    document.dispatchEvent(mouse('mousemove', 20, 30));
    vi.mocked(host.groupName).mockReturnValue('group');
    document.dispatchEvent(mouse('mousemove', 20, 40));

    expect(services.dragState.isDragging()).toBe(false);
    expect(host.onDragStart).not.toHaveBeenCalled();
  });

  it('cancels a drag of its item that the app started', () => {
    const item = { draggableId: 'a', droppableId: 'list', element: host.element };
    services.dragState.startDrag({ ...item, height: 40, width: 200 });

    gestures.cancel();

    expect(services.dragState.isDragging()).toBe(false);
    expect(host.onDragEnd).toHaveBeenCalledTimes(1);
    expect(host.onDragEnd).toHaveBeenCalledWith(
      expect.objectContaining({ draggableId: 'a', cancelled: true, destinationIndex: null }),
    );
  });

  describe('the focus after a keyboard drag', () => {
    beforeEach(() => {
      start.keyboard();
      // Angular hides the item: the focus goes to the page
      host.element.blur();
    });

    it('goes back to a cancelled item', () => {
      press('Escape');
      TestBed.tick();

      expect(document.activeElement).toBe(host.element);
    });

    it('is left alone when the draggable is destroyed, or the app ends the drag', () => {
      const focus = vi.spyOn(HTMLElement.prototype, 'focus');

      gestures.destroy();
      TestBed.tick();
      start.keyboard();
      services.dragState.cancelDrag();
      TestBed.tick();

      expect(focus).not.toHaveBeenCalled();
    });
  });
});
