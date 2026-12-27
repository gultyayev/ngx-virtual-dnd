import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { AutoScrollService, AutoScrollConfig } from './auto-scroll.service';
import { DragStateService } from './drag-state.service';
import { PositionCalculatorService } from './position-calculator.service';
import { DragSchedulerService } from './drag-scheduler.service';
import { DroppableRegistryService } from './droppable-registry.service';

/**
 * Mock requestAnimationFrame to give synchronous control of the tick loop.
 * AutoScrollService no longer owns its RAF loop — DragSchedulerService does.
 * Tests drive ticks by:
 *   1. Calling startMonitoringWithScheduler() (starts scheduler + registers participant).
 *   2. Calling flushRAF() to fire the scheduler's RAF, which in turn calls the participant.
 */
let rafCallbacks = new Map<number, FrameRequestCallback>();
let rafIdCounter = 0;

function mockRAF(cb: FrameRequestCallback): number {
  const id = ++rafIdCounter;
  rafCallbacks.set(id, cb);
  return id;
}

function mockCancelRAF(id: number): void {
  rafCallbacks.delete(id);
}

function flushRAF(): void {
  // Drain the current batch (callbacks may schedule new ones)
  const batch = new Map(rafCallbacks);
  rafCallbacks.clear();
  for (const cb of batch.values()) {
    cb(performance.now());
  }
}

describe('AutoScrollService', () => {
  let service: AutoScrollService;
  let scheduler: DragSchedulerService;
  let dragStateService: DragStateService;
  let mockElement: HTMLElement;
  let pageRoot: HTMLElement;

  function mountedContainer(): HTMLElement {
    const el = document.createElement('div');
    pageRoot.append(el);
    return el;
  }

  function nestedScroller(): HTMLElement {
    const inner = document.createElement('div');
    inner.getBoundingClientRect = () => new DOMRect(50, 150, 200, 300);
    inner.style.cssText = 'height:300px; width:200px; overflow:auto';
    const content = document.createElement('div');
    content.style.height = '1000px';
    inner.append(content);
    mockElement.append(inner);
    inner.scrollTop = 200;
    return inner;
  }

  // Save originals
  const originalRAF = globalThis.requestAnimationFrame;
  const originalCancelRAF = globalThis.cancelAnimationFrame;

  beforeEach(() => {
    // Install RAF mock
    rafCallbacks = new Map();
    rafIdCounter = 0;
    globalThis.requestAnimationFrame = mockRAF as typeof requestAnimationFrame;
    globalThis.cancelAnimationFrame = mockCancelRAF;

    TestBed.configureTestingModule({
      providers: [
        AutoScrollService,
        DragStateService,
        PositionCalculatorService,
        DragSchedulerService,
      ],
    });
    service = TestBed.inject(AutoScrollService);
    scheduler = TestBed.inject(DragSchedulerService);
    dragStateService = TestBed.inject(DragStateService);

    // Create a mock scrollable element with real-ish scroll properties
    pageRoot = document.createElement('div');
    document.body.append(pageRoot);
    mockElement = mountedContainer();
    Object.defineProperty(mockElement, 'scrollHeight', { value: 1000, configurable: true });
    Object.defineProperty(mockElement, 'clientHeight', { value: 400, configurable: true });
    Object.defineProperty(mockElement, 'scrollWidth', { value: 400, configurable: true });
    Object.defineProperty(mockElement, 'clientWidth', { value: 200, configurable: true });

    // scrollTop / scrollLeft need to be writable so += works
    let scrollTopVal = 200;
    Object.defineProperty(mockElement, 'scrollTop', {
      get: () => scrollTopVal,
      set: (v: number) => {
        scrollTopVal = v;
      },
      configurable: true,
    });
    let scrollLeftVal = 0;
    Object.defineProperty(mockElement, 'scrollLeft', {
      get: () => scrollLeftVal,
      set: (v: number) => {
        scrollLeftVal = v;
      },
      configurable: true,
    });

    // Container rect: top=100, bottom=500, left=50, right=250
    mockElement.getBoundingClientRect = vi.fn().mockReturnValue({
      top: 100,
      bottom: 500,
      left: 50,
      right: 250,
      height: 400,
      width: 200,
    });
  });

  afterEach(() => {
    pageRoot.remove();
    scheduler.stop();
    service.stopMonitoring();
    service.unregisterContainer('test-container');
    dragStateService.endDrag();
    globalThis.requestAnimationFrame = originalRAF;
    globalThis.cancelAnimationFrame = originalCancelRAF;
  });

  /** Helper: put the service into a dragging state with the given cursor position. */
  function setupDrag(cursor: { x: number; y: number }): void {
    dragStateService.startDrag(
      {
        draggableId: 'item-1',
        droppableId: 'list-1',
        element: document.createElement('div'),
        height: 50,
        width: 200,
      },
      cursor,
    );
  }

  /**
   * Helper: start the scheduler RAF loop (which drives autoscroll ticks) and
   * register AutoScrollService as a participant.
   * In production, DraggableDirective calls scheduler.start() then autoScroll.startMonitoring().
   * Tests must mirror this order so that flushRAF() fires the scheduler and participants.
   */
  function startMonitoringWithScheduler(onScroll?: () => void): void {
    scheduler.start(vi.fn()); // noop main tick — tests only care about participant behavior
    service.startMonitoring(onScroll);
  }

  // ---------------------------------------------------------------------------
  // registerContainer / unregisterContainer
  // ---------------------------------------------------------------------------
  describe('registerContainer', () => {
    it('should register a container that is used for scrolling', () => {
      // Cursor near bottom edge (y=480, threshold default=50, bottom=500)
      setupDrag({ x: 150, y: 480 });
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();

      const before = mockElement.scrollTop;
      flushRAF(); // one tick

      expect(mockElement.scrollTop).toBeGreaterThan(before);
    });

    it('should register with custom config that affects scroll behavior', () => {
      // Custom threshold of 10 — cursor at y=480 is 20px from bottom edge
      // With threshold=10 the cursor is NOT near the edge, so no scroll
      const config: Partial<AutoScrollConfig> = { threshold: 10 };
      setupDrag({ x: 150, y: 480 });
      service.registerContainer('test-container', mockElement, config);
      startMonitoringWithScheduler();

      const before = mockElement.scrollTop;
      flushRAF();

      expect(mockElement.scrollTop).toBe(before);
    });
  });

  // As with `* { scroll-behavior: smooth }`, where a scrollTop assignment only starts to scroll
  it('should scroll a container that scrolls smoothly at once, and tell about it', () => {
    const scroller = nestedScroller();
    scroller.style.scrollBehavior = 'smooth';
    setupDrag({ x: 150, y: 440 });
    service.registerContainer('test-container', scroller);
    const onScroll = vi.fn();
    startMonitoringWithScheduler(onScroll);

    flushRAF();

    expect(scroller.scrollTop).toBeGreaterThan(200);
    expect(onScroll).toHaveBeenCalled();
  });

  describe('unregisterContainer', () => {
    it('should stop a container from being scrolled after unregistration', () => {
      setupDrag({ x: 150, y: 480 });
      service.registerContainer('test-container', mockElement);
      service.unregisterContainer('test-container');
      startMonitoringWithScheduler();

      const before = mockElement.scrollTop;
      flushRAF();

      expect(mockElement.scrollTop).toBe(before);
    });

    it('should only unregister the given one of the containers under an ID', () => {
      // A droppable with the ID of the scroller in it
      const droppable = document.createElement('div');
      setupDrag({ x: 150, y: 480 });
      service.registerContainer('test-container', mockElement);
      service.registerContainer('test-container', droppable);
      startMonitoringWithScheduler();
      const scrolls = (): boolean => {
        const before = mockElement.scrollTop;
        flushRAF();
        return mockElement.scrollTop > before;
      };

      expect(scrolls()).toBe(true);

      service.unregisterContainer('test-container', droppable);
      expect(scrolls()).toBe(true);

      // Without an element, everything under the ID goes
      service.registerContainer('test-container', droppable);
      service.unregisterContainer('test-container');
      expect(scrolls()).toBe(false);
    });

    // A page opened above another of its kind: one ID, one rect. The later one in the page is
    // painted on top, whichever registered first.
    it.each([
      ['the one below', true],
      ['the one on top', false],
    ])(
      'should scroll the container on top of another at its depth when %s registered first',
      (_, belowFirst) => {
        const below = mockElement;
        const onTop = document.createElement('div');
        onTop.style.cssText = 'height:400px; overflow:auto';
        const content = document.createElement('div');
        content.style.height = '1000px';
        onTop.append(content);
        for (const [name, value] of Object.entries({
          scrollHeight: 1000,
          clientHeight: 400,
          scrollWidth: 200,
          clientWidth: 200,
        })) {
          Object.defineProperty(onTop, name, { value, configurable: true });
        }
        onTop.getBoundingClientRect = below.getBoundingClientRect;
        const page = document.createElement('div');
        page.append(below, onTop);
        document.body.append(page);
        setupDrag({ x: 150, y: 480 });
        for (const container of belowFirst ? [below, onTop] : [onTop, below]) {
          service.registerContainer('test-container', container);
        }
        startMonitoringWithScheduler();

        flushRAF();

        expect(onTop.scrollTop).toBeGreaterThan(0);
        expect(below.scrollTop).toBe(200);
        page.remove();
      },
    );

    // As the hit-test skips it: a page kept after another of its kind, hidden by its style
    it.each(['visibility', 'contentVisibility'] as const)(
      'should scroll the container that shows of two at its depth, not one hidden by %s',
      (property) => {
        const shows = mockElement;
        const hidden = document.createElement('div');
        for (const [name, value] of Object.entries({
          scrollHeight: 1000,
          clientHeight: 400,
          scrollWidth: 200,
          clientWidth: 200,
        })) {
          Object.defineProperty(hidden, name, { value, configurable: true });
        }
        hidden.getBoundingClientRect = shows.getBoundingClientRect;
        // A content-visibility container itself still has a box. Its descendants are skipped.
        const ancestor = document.createElement('div');
        ancestor.style[property] = 'hidden';
        ancestor.append(hidden);
        const page = document.createElement('div');
        page.append(shows, ancestor);
        document.body.append(page);
        setupDrag({ x: 150, y: 480 });
        service.registerContainer('test-container', shows);
        service.registerContainer('test-container', hidden);
        startMonitoringWithScheduler();

        flushRAF();

        expect(shows.scrollTop).toBeGreaterThan(200);
        expect(hidden.scrollTop).toBe(0);
        page.remove();
      },
    );

    it('should keep both containers registered when they swap their IDs', () => {
      const other = document.createElement('div');
      setupDrag({ x: 150, y: 480 });
      service.registerContainer('other', mockElement);
      service.registerContainer('test-container', other);

      // Each moves on its own, the one after the other
      service.unregisterContainer('other', mockElement);
      service.registerContainer('test-container', mockElement);
      service.unregisterContainer('test-container', other);
      service.registerContainer('other', other);
      startMonitoringWithScheduler();

      const before = mockElement.scrollTop;
      flushRAF();
      expect(mockElement.scrollTop).toBeGreaterThan(before);
      service.unregisterContainer('other');
    });
  });

  // ---------------------------------------------------------------------------
  // startMonitoring / stopMonitoring
  // ---------------------------------------------------------------------------
  describe('startMonitoring', () => {
    it('should scroll once per frame even if startMonitoring is called multiple times', () => {
      const callback = vi.fn();
      setupDrag({ x: 150, y: 480 });
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler(callback);
      service.startMonitoring(callback); // second call — must not add a second participant

      const before = mockElement.scrollTop;
      flushRAF();

      // 20px from the bottom edge: 30/50 of the threshold → 0.6 * maxSpeed(15) = 9px, once
      expect(mockElement.scrollTop - before).toBe(9);
      expect(callback).toHaveBeenCalledTimes(1);
    });
  });

  describe('stopMonitoring', () => {
    it('should stop scrolling when called — participant is removed from scheduler', () => {
      setupDrag({ x: 150, y: 480 });
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();
      flushRAF(); // scrolling active

      service.stopMonitoring();
      const scrollTopAfterStop = mockElement.scrollTop;
      flushRAF(); // scheduler tick runs but no participant registered
      expect(mockElement.scrollTop).toBe(scrollTopAfterStop); // no additional scroll
    });

    it('should reset isScrolling to false', () => {
      setupDrag({ x: 150, y: 480 });
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();
      flushRAF();

      expect(service.isScrolling()).toBe(true);

      service.stopMonitoring();
      expect(service.isScrolling()).toBe(false);
    });

    it('should reset scroll direction to zero', () => {
      setupDrag({ x: 150, y: 480 });
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();
      flushRAF();

      service.stopMonitoring();
      const dir = service.getScrollDirection();
      expect(dir.x).toBe(0);
      expect(dir.y).toBe(0);
    });

    it('should not report scrolling after the scroll callback stopped monitoring', () => {
      setupDrag({ x: 150, y: 480 }); // near bottom edge
      service.registerContainer('test-container', mockElement);
      // The callback ends the drag, as DraggableDirective does when the drag's group disappears
      startMonitoringWithScheduler(() => service.stopMonitoring());

      flushRAF();

      expect(mockElement.scrollTop).toBeGreaterThan(200);
      expect(service.isScrolling()).toBe(false);
      expect(service.getScrollDirection()).toEqual({ x: 0, y: 0 });
    });
  });

  // ---------------------------------------------------------------------------
  // isScrolling / getScrollDirection
  // ---------------------------------------------------------------------------
  describe('isScrolling', () => {
    it('should return false initially', () => {
      expect(service.isScrolling()).toBe(false);
    });
  });

  describe('getScrollDirection', () => {
    it('should return zero direction initially', () => {
      const dir = service.getScrollDirection();
      expect(dir.x).toBe(0);
      expect(dir.y).toBe(0);
    });
  });

  // ---------------------------------------------------------------------------
  // Auto-scroll behavior (participant tick)
  // ---------------------------------------------------------------------------
  describe('auto-scroll behavior', () => {
    it('should not scroll before the drag has a cursor position', () => {
      // Start drag without cursor position
      dragStateService.startDrag({
        draggableId: 'item-1',
        droppableId: 'list-1',
        element: document.createElement('div'),
        height: 50,
        width: 200,
      });
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();

      const before = mockElement.scrollTop;
      flushRAF();

      expect(mockElement.scrollTop).toBe(before);
      expect(service.isScrolling()).toBe(false);
    });

    it('should reset scroll state when cursor moves from edge to center', () => {
      setupDrag({ x: 150, y: 480 });
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();
      flushRAF();
      expect(service.isScrolling()).toBe(true);

      // Move cursor to center
      dragStateService.updateDragPosition({
        cursorPosition: { x: 150, y: 300 },
        activeDroppableId: null,
        placeholderId: null,
        placeholderIndex: null,
      });
      flushRAF();

      expect(service.isScrolling()).toBe(false);
    });
  });

  // ---------------------------------------------------------------------------
  // Acceleration and speed
  // ---------------------------------------------------------------------------
  describe('scroll speed', () => {
    it('should scroll faster when cursor is closer to the edge', () => {
      // First: cursor 10px from bottom edge (fast)
      setupDrag({ x: 150, y: 490 });
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();

      const start1 = mockElement.scrollTop;
      flushRAF();
      const delta1 = mockElement.scrollTop - start1;

      service.stopMonitoring();
      scheduler.stop();
      // Reset scrollTop
      mockElement.scrollTop = 200;

      // Second: cursor 40px from bottom edge (slow)
      dragStateService.updateDragPosition({
        cursorPosition: { x: 150, y: 460 },
        activeDroppableId: null,
        placeholderId: null,
        placeholderIndex: null,
      });
      startMonitoringWithScheduler();

      const start2 = mockElement.scrollTop;
      flushRAF();
      const delta2 = mockElement.scrollTop - start2;

      expect(delta1).toBeGreaterThan(delta2);
    });

    it('should not accelerate when accelerate is false', () => {
      const config: Partial<AutoScrollConfig> = { accelerate: false };
      setupDrag({ x: 150, y: 490 });
      service.registerContainer('test-container', mockElement, config);
      startMonitoringWithScheduler();

      const start1 = mockElement.scrollTop;
      flushRAF();
      const delta1 = mockElement.scrollTop - start1;

      service.stopMonitoring();
      scheduler.stop();
      mockElement.scrollTop = 200;

      dragStateService.updateDragPosition({
        cursorPosition: { x: 150, y: 460 },
        activeDroppableId: null,
        placeholderId: null,
        placeholderIndex: null,
      });
      startMonitoringWithScheduler();

      const start2 = mockElement.scrollTop;
      flushRAF();
      const delta2 = mockElement.scrollTop - start2;

      // Both should scroll at maxSpeed regardless of distance
      expect(delta1).toBe(delta2);
    });

    it('should respect custom maxSpeed', () => {
      const config: Partial<AutoScrollConfig> = { maxSpeed: 5, accelerate: false };
      setupDrag({ x: 150, y: 480 });
      service.registerContainer('test-container', mockElement, config);
      startMonitoringWithScheduler();

      const before = mockElement.scrollTop;
      flushRAF();

      expect(mockElement.scrollTop - before).toBe(5);
    });

    it('should scale scroll distance by elapsed frame time', () => {
      let now = 100;
      const performanceNowSpy = vi.spyOn(performance, 'now');
      performanceNowSpy.mockImplementation(() => now);

      const config: Partial<AutoScrollConfig> = { maxSpeed: 15, accelerate: false };
      setupDrag({ x: 150, y: 480 });
      service.registerContainer('test-container', mockElement, config);
      startMonitoringWithScheduler();

      const start = mockElement.scrollTop;
      flushRAF();
      const firstDelta = mockElement.scrollTop - start;

      now = 108.33;
      const afterFirst = mockElement.scrollTop;
      flushRAF();
      const fastFrameDelta = mockElement.scrollTop - afterFirst;

      now = 141.67;
      const afterFastFrame = mockElement.scrollTop;
      flushRAF();
      const slowFrameDelta = mockElement.scrollTop - afterFastFrame;

      expect(firstDelta).toBeCloseTo(15, 2);
      expect(fastFrameDelta).toBeCloseTo(15, 1);
      expect(slowFrameDelta).toBeCloseTo(30, 1);

      performanceNowSpy.mockRestore();
    });
  });

  // ---------------------------------------------------------------------------
  // Boundary clamping
  // ---------------------------------------------------------------------------
  describe('scroll insets', () => {
    // Container rect: top=100, bottom=500 (scrollTop 200 of 600); threshold 50, maxSpeed 15
    afterEach(() => {
      mockElement.removeAttribute('data-scroll-inset-top');
      mockElement.removeAttribute('data-scroll-inset-bottom');
    });

    function scrollTopAfterTick(cursor: { x: number; y: number }): number {
      setupDrag(cursor);
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();
      flushRAF();
      return mockElement.scrollTop;
    }

    it('should scroll up from the inner edge of the space covered at the top', () => {
      mockElement.setAttribute('data-scroll-inset-top', '100');

      // 20px below the covered space (top edge 200), 120px below the container's top edge
      expect(scrollTopAfterTick({ x: 150, y: 220 })).toBeLessThan(200);
    });

    it('should scroll down from the inner edge of the space covered at the bottom', () => {
      mockElement.setAttribute('data-scroll-inset-bottom', '80');

      // 20px above the covered space (bottom edge 420), 100px above the container's bottom edge
      expect(scrollTopAfterTick({ x: 150, y: 400 })).toBeGreaterThan(200);
    });

    it('should scroll at full speed while the cursor is over the covered space', () => {
      mockElement.setAttribute('data-scroll-inset-top', '100');

      // Over the covered space: deeper in the edge zone than its inner edge
      expect(scrollTopAfterTick({ x: 150, y: 150 })).toBe(185);
    });

    it('should not scroll while the cursor is away from the uncovered edges', () => {
      mockElement.setAttribute('data-scroll-inset-top', '100');
      mockElement.setAttribute('data-scroll-inset-bottom', '80');

      expect(scrollTopAfterTick({ x: 150, y: 300 })).toBe(200);
    });

    it('should scroll towards the nearer edge when the uncovered part is shorter than the threshold', () => {
      // Uncovered: 250..290, 40px (less than the 50px threshold), so both edge zones overlap
      mockElement.setAttribute('data-scroll-inset-top', '150');
      mockElement.setAttribute('data-scroll-inset-bottom', '210');

      // Over the bottom covered space: 45px below the top edge, 5px past the bottom one
      expect(scrollTopAfterTick({ x: 150, y: 295 })).toBeGreaterThan(200);
    });

    it('should scroll up when the cursor is nearer the top edge of a short uncovered part', () => {
      mockElement.setAttribute('data-scroll-inset-top', '150');
      mockElement.setAttribute('data-scroll-inset-bottom', '210');

      expect(scrollTopAfterTick({ x: 150, y: 260 })).toBeLessThan(200);
    });

    it('should check a resting cursor again after refresh() (the covered space changed)', () => {
      setupDrag({ x: 150, y: 300 });
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();
      flushRAF();
      expect(mockElement.scrollTop).toBe(200);

      // A header grows over the resting cursor
      mockElement.setAttribute('data-scroll-inset-top', '200');
      flushRAF();
      expect(mockElement.scrollTop).toBe(200);
      service.refresh();
      flushRAF();

      expect(mockElement.scrollTop).toBeLessThan(200);
    });

    it('should leave a nested container alone while the cursor is over what its outer one covers', () => {
      // The outer container's sticky header covers 100..200; the inner one (150..450) scrolls
      // under it
      mockElement.setAttribute('data-scroll-inset-top', '100');
      document.body.appendChild(mockElement);
      const inner = nestedScroller();
      service.registerContainer('inner', inner);

      try {
        // Over the header, inside the inner container's rect: the outer container scrolls up
        expect(scrollTopAfterTick({ x: 150, y: 170 })).toBeLessThan(200);
        expect(inner.scrollTop).toBe(200);
      } finally {
        service.unregisterContainer('inner');
        mockElement.remove();
      }
    });

    it("should start a nested container's edge zone at what its outer one leaves uncovered", () => {
      mockElement.setAttribute('data-scroll-inset-top', '100');
      document.body.appendChild(mockElement);
      const inner = nestedScroller();
      service.registerContainer('inner', inner);

      try {
        // 20px below the outer header (200), 70px below the inner container's own top edge
        scrollTopAfterTick({ x: 150, y: 220 });
        expect(inner.scrollTop).toBeLessThan(200);
      } finally {
        service.unregisterContainer('inner');
        mockElement.remove();
      }
    });

    it('should hand a nested container over to an outer one that gets insets during the drag', () => {
      // The outer container (100..500) is no scroll container until its header covers 100..200
      document.body.appendChild(mockElement);
      const inner = nestedScroller();
      service.registerContainer('inner', inner);

      try {
        // Away from both edge zones: nothing scrolls
        setupDrag({ x: 150, y: 300 });
        service.registerContainer('test-container', mockElement);
        startMonitoringWithScheduler();
        flushRAF();
        expect(inner.scrollTop).toBe(200);

        // The header appears over the inner container's top; the pointer moves over it
        mockElement.setAttribute('data-scroll-inset-top', '100');
        service.refresh();
        dragStateService.updateDragPosition({
          cursorPosition: { x: 150, y: 170 },
          activeDroppableId: null,
          placeholderId: null,
          placeholderIndex: null,
        });
        flushRAF();

        expect(inner.scrollTop).toBe(200);
        expect(mockElement.scrollTop).toBeLessThan(200);
      } finally {
        service.unregisterContainer('inner');
        mockElement.remove();
      }
    });

    it('should not scroll a container its insets cover all over', () => {
      // 250 + 250 covers all of the 400px container
      mockElement.setAttribute('data-scroll-inset-top', '250');
      mockElement.setAttribute('data-scroll-inset-bottom', '250');

      expect(scrollTopAfterTick({ x: 150, y: 300 })).toBe(200);
    });

    it('should not scroll from a cursor outside the container', () => {
      mockElement.setAttribute('data-scroll-inset-top', '100');

      expect(scrollTopAfterTick({ x: 150, y: 90 })).toBe(200);
    });
  });

  describe('boundary checking', () => {
    it('should not scroll past top boundary (scrollTop = 0)', () => {
      mockElement.scrollTop = 0;
      setupDrag({ x: 150, y: 120 }); // near top edge
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();

      flushRAF();

      expect(mockElement.scrollTop).toBe(0);
    });

    it('should not scroll past bottom boundary (scrollTop = max)', () => {
      // max = scrollHeight(1000) - clientHeight(400) = 600
      mockElement.scrollTop = 600;
      setupDrag({ x: 150, y: 480 }); // near bottom edge
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();

      flushRAF();

      expect(mockElement.scrollTop).toBe(600);
    });

    it('should not scroll left past 0', () => {
      mockElement.scrollLeft = 0;
      setupDrag({ x: 70, y: 300 }); // near left edge
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();

      flushRAF();

      expect(mockElement.scrollLeft).toBe(0);
    });

    it('should not scroll right past max scrollLeft', () => {
      // max = scrollWidth(400) - clientWidth(200) = 200
      mockElement.scrollLeft = 200;
      setupDrag({ x: 230, y: 300 }); // near right edge
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();

      flushRAF();

      expect(mockElement.scrollLeft).toBe(200);
    });
  });

  // ---------------------------------------------------------------------------
  // Resting cursor: frames where the cursor has not moved
  // ---------------------------------------------------------------------------
  describe('resting cursor', () => {
    it('should not read the containers again while the cursor rests away from their edges', () => {
      setupDrag({ x: 150, y: 300 }); // center
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();

      flushRAF();
      flushRAF();
      flushRAF();

      expect(mockElement.getBoundingClientRect).toHaveBeenCalledTimes(1);
    });

    it('should scroll once the cursor moves straight down into the edge zone', () => {
      setupDrag({ x: 150, y: 300 }); // center
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();
      flushRAF();

      // Only y changes, as with lockAxis: 'x'
      dragStateService.updateDragPosition({
        cursorPosition: { x: 150, y: 480 }, // near bottom edge
        activeDroppableId: null,
        placeholderId: null,
        placeholderIndex: null,
      });
      flushRAF();

      expect(mockElement.scrollTop).toBeGreaterThan(200);
      expect(service.isScrolling()).toBe(true);
    });

    it('should scroll once the cursor moves straight sideways into the edge zone', () => {
      setupDrag({ x: 150, y: 300 }); // center
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();
      flushRAF();

      // Only x changes, as with lockAxis: 'y'
      dragStateService.updateDragPosition({
        cursorPosition: { x: 230, y: 300 }, // near right edge
        activeDroppableId: null,
        placeholderId: null,
        placeholderIndex: null,
      });
      flushRAF();

      expect(mockElement.scrollLeft).toBeGreaterThan(0);
      expect(service.isScrolling()).toBe(true);
    });

    it('should not read the containers again while the cursor rests at an edge with no room left', () => {
      mockElement.scrollTop = 600; // max = scrollHeight(1000) - clientHeight(400)
      setupDrag({ x: 150, y: 480 }); // near bottom edge
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();

      flushRAF();
      flushRAF();
      flushRAF();

      expect(mockElement.getBoundingClientRect).toHaveBeenCalledTimes(1);
      expect(mockElement.scrollTop).toBe(600);
    });

    it('should not read the containers again while the cursor rests at a side edge with no room left', () => {
      mockElement.scrollLeft = 200; // max = scrollWidth(400) - clientWidth(200)
      setupDrag({ x: 230, y: 300 }); // near right edge
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();

      flushRAF();
      flushRAF();
      flushRAF();

      expect(mockElement.getBoundingClientRect).toHaveBeenCalledTimes(1);
      expect(mockElement.scrollLeft).toBe(200);
    });

    it('should not retry a container with no room once the cursor has left its edge', () => {
      mockElement.scrollTop = 600;
      setupDrag({ x: 150, y: 480 }); // near bottom edge, no room
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();
      flushRAF();

      dragStateService.updateDragPosition({
        cursorPosition: { x: 150, y: 300 }, // center
        activeDroppableId: null,
        placeholderId: null,
        placeholderIndex: null,
      });
      flushRAF();
      Object.defineProperty(mockElement, 'scrollHeight', { value: 1100, configurable: true });
      flushRAF();
      flushRAF();

      // One read for each cursor position, none for the change of the container
      expect(mockElement.getBoundingClientRect).toHaveBeenCalledTimes(2);
    });

    it('should not read the containers again when a container with no room to the left scrolls vertically', () => {
      mockElement.scrollLeft = 0;
      setupDrag({ x: 70, y: 300 }); // near left edge, no room to the left
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();
      flushRAF();

      // A wheel scroll moves the list vertically, which the cursor does not ask for
      mockElement.scrollTop = 250;
      flushRAF();
      mockElement.scrollTop = 300;
      flushRAF();

      expect(mockElement.getBoundingClientRect).toHaveBeenCalledTimes(1);
      expect(mockElement.scrollLeft).toBe(0);
    });

    it('should not read the containers again when a container with no room below scrolls sideways', () => {
      mockElement.scrollTop = 600; // max = scrollHeight(1000) - clientHeight(400)
      setupDrag({ x: 150, y: 480 }); // near bottom edge, no room below
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();
      flushRAF();

      // A shift-wheel scroll moves the list sideways, which the cursor does not ask for
      mockElement.scrollLeft = 50;
      flushRAF();
      mockElement.scrollLeft = 100;
      flushRAF();

      expect(mockElement.getBoundingClientRect).toHaveBeenCalledTimes(1);
      expect(mockElement.scrollTop).toBe(600);
    });

    it('should resume scrolling when the container grows while the cursor rests at its edge', () => {
      const callback = vi.fn();
      mockElement.scrollTop = 600;
      setupDrag({ x: 150, y: 480 });
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler(callback);
      flushRAF();
      expect(service.isScrolling()).toBe(false);

      // Rows measured taller or items added: the max scrollTop grows to 700
      Object.defineProperty(mockElement, 'scrollHeight', { value: 1100, configurable: true });
      flushRAF();

      expect(mockElement.scrollTop).toBeGreaterThan(600);
      expect(service.isScrolling()).toBe(true);
      expect(callback).toHaveBeenCalledTimes(1);
    });

    it('should resume scrolling sideways when the container grows while the cursor rests at its edge', () => {
      mockElement.scrollLeft = 200; // max = scrollWidth(400) - clientWidth(200)
      setupDrag({ x: 230, y: 300 }); // near right edge
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();
      flushRAF();
      expect(service.isScrolling()).toBe(false);

      // A column added to a horizontal board: the max scrollLeft grows to 300
      Object.defineProperty(mockElement, 'scrollWidth', { value: 500, configurable: true });
      flushRAF();

      expect(mockElement.scrollLeft).toBeGreaterThan(200);
      expect(service.isScrolling()).toBe(true);
    });

    it('should resume scrolling when the container is scrolled back while the cursor rests at its edge', () => {
      mockElement.scrollTop = 600;
      setupDrag({ x: 150, y: 480 });
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();
      flushRAF();

      mockElement.scrollTop = 500;
      flushRAF();

      expect(mockElement.scrollTop).toBeGreaterThan(500);
      expect(service.isScrolling()).toBe(true);
    });

    it('should resume scrolling sideways when the container is scrolled back while the cursor rests at its edge', () => {
      mockElement.scrollLeft = 200; // max = scrollWidth(400) - clientWidth(200)
      setupDrag({ x: 230, y: 300 }); // near right edge
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();
      flushRAF();

      // A shift-wheel scroll moves the board back to the left
      mockElement.scrollLeft = 100;
      flushRAF();

      expect(mockElement.scrollLeft).toBeGreaterThan(100);
      expect(service.isScrolling()).toBe(true);
    });

    it('should resume scrolling up when the container is scrolled back while the cursor rests at its top edge', () => {
      mockElement.scrollTop = 0;
      setupDrag({ x: 150, y: 120 }); // near top edge
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();
      flushRAF();

      mockElement.scrollTop = 100;
      flushRAF();

      expect(mockElement.scrollTop).toBeLessThan(100);
      expect(service.isScrolling()).toBe(true);
    });

    it('should resume scrolling left when the container is scrolled back while the cursor rests at its left edge', () => {
      mockElement.scrollLeft = 0;
      setupDrag({ x: 70, y: 300 }); // near left edge
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();
      flushRAF();

      mockElement.scrollLeft = 100;
      flushRAF();

      expect(mockElement.scrollLeft).toBeLessThan(100);
      expect(service.isScrolling()).toBe(true);
    });

    it('should resume scrolling the container the cursor moved to when it grows while the cursor rests at its edge', () => {
      // A second list beside the first, the same size: both at their end (max 600)
      const second = mountedContainer();
      Object.defineProperty(second, 'scrollHeight', { value: 1000, configurable: true });
      Object.defineProperty(second, 'clientHeight', { value: 400, configurable: true });
      let secondScrollTop = 600;
      Object.defineProperty(second, 'scrollTop', {
        get: () => secondScrollTop,
        set: (v: number) => {
          secondScrollTop = v;
        },
        configurable: true,
      });
      second.getBoundingClientRect = vi.fn().mockReturnValue({
        top: 100,
        bottom: 500,
        left: 300,
        right: 500,
        height: 400,
        width: 200,
      });
      mockElement.scrollTop = 600;
      setupDrag({ x: 150, y: 480 }); // near the first list's bottom edge
      service.registerContainer('test-container', mockElement);
      service.registerContainer('second', second);
      startMonitoringWithScheduler();
      flushRAF();

      dragStateService.updateDragPosition({
        cursorPosition: { x: 400, y: 480 }, // near the second list's bottom edge
        activeDroppableId: null,
        placeholderId: null,
        placeholderIndex: null,
      });
      flushRAF();
      // The first list has the same geometry: its record must not stand in for the second's
      Object.defineProperty(second, 'scrollHeight', { value: 1100, configurable: true });
      flushRAF();

      expect(secondScrollTop).toBeGreaterThan(600);
      expect(mockElement.scrollTop).toBe(600);

      service.unregisterContainer('second');
    });
  });

  // ---------------------------------------------------------------------------
  // Multiple containers
  // ---------------------------------------------------------------------------
  describe('multiple containers', () => {
    it('should only scroll the container that contains the cursor', () => {
      const element2 = mountedContainer();
      Object.defineProperty(element2, 'scrollHeight', { value: 800, configurable: true });
      Object.defineProperty(element2, 'clientHeight', { value: 400, configurable: true });
      Object.defineProperty(element2, 'scrollWidth', { value: 200, configurable: true });
      Object.defineProperty(element2, 'clientWidth', { value: 200, configurable: true });
      let el2ScrollTop = 100;
      Object.defineProperty(element2, 'scrollTop', {
        get: () => el2ScrollTop,
        set: (v: number) => {
          el2ScrollTop = v;
        },
        configurable: true,
      });
      element2.getBoundingClientRect = vi.fn().mockReturnValue({
        top: 600,
        bottom: 1000,
        left: 50,
        right: 250,
        height: 400,
        width: 200,
      });

      // Cursor is inside container-1's bottom edge, not container-2
      setupDrag({ x: 150, y: 480 });
      service.registerContainer('container-1', mockElement);
      service.registerContainer('container-2', element2);
      startMonitoringWithScheduler();

      const before1 = mockElement.scrollTop;
      const before2 = el2ScrollTop;
      flushRAF();

      expect(mockElement.scrollTop).toBeGreaterThan(before1);
      expect(el2ScrollTop).toBe(before2);

      service.unregisterContainer('container-2');
    });

    it('should stop after the first matching container (break)', () => {
      // Two containers that overlap (cursor inside both)
      const element2 = mountedContainer();
      Object.defineProperty(element2, 'scrollHeight', { value: 1000, configurable: true });
      Object.defineProperty(element2, 'clientHeight', { value: 400, configurable: true });
      Object.defineProperty(element2, 'scrollWidth', { value: 200, configurable: true });
      Object.defineProperty(element2, 'clientWidth', { value: 200, configurable: true });
      let el2ScrollTop = 200;
      Object.defineProperty(element2, 'scrollTop', {
        get: () => el2ScrollTop,
        set: (v: number) => {
          el2ScrollTop = v;
        },
        configurable: true,
      });
      // Same rect as mockElement so cursor is inside both
      element2.getBoundingClientRect = vi.fn().mockReturnValue({
        top: 100,
        bottom: 500,
        left: 50,
        right: 250,
        height: 400,
        width: 200,
      });

      // container-1 is later in the page, so it is painted on top and comes first
      pageRoot.append(element2, mockElement);
      setupDrag({ x: 150, y: 480 });
      service.registerContainer('container-1', mockElement);
      service.registerContainer('container-2', element2);
      startMonitoringWithScheduler();

      const before2 = el2ScrollTop;
      flushRAF();

      // Only container-1 should have scrolled (it was first in iteration order)
      expect(mockElement.scrollTop).toBeGreaterThan(200); // was 200
      expect(el2ScrollTop).toBe(before2);

      service.unregisterContainer('container-2');
    });
  });

  // ---------------------------------------------------------------------------
  // Nested scrollable containers (issue #26)
  // ---------------------------------------------------------------------------
  describe('nested scrollable containers', () => {
    /** Build a scrollable element with mocked rect + scroll geometry. */
    function makeScrollable(opts: {
      rect: { top: number; bottom: number; left: number; right: number };
      scrollHeight: number;
      clientHeight: number;
      scrollWidth?: number;
      clientWidth?: number;
      scrollTop?: number;
      scrollLeft?: number;
    }): HTMLElement {
      const el = mountedContainer();
      Object.defineProperty(el, 'scrollHeight', { value: opts.scrollHeight, configurable: true });
      Object.defineProperty(el, 'clientHeight', { value: opts.clientHeight, configurable: true });
      Object.defineProperty(el, 'scrollWidth', {
        value: opts.scrollWidth ?? opts.clientWidth ?? 200,
        configurable: true,
      });
      Object.defineProperty(el, 'clientWidth', {
        value: opts.clientWidth ?? 200,
        configurable: true,
      });
      let topVal = opts.scrollTop ?? 0;
      Object.defineProperty(el, 'scrollTop', {
        get: () => topVal,
        set: (v: number) => {
          topVal = v;
        },
        configurable: true,
      });
      let leftVal = opts.scrollLeft ?? 0;
      Object.defineProperty(el, 'scrollLeft', {
        get: () => leftVal,
        set: (v: number) => {
          leftVal = v;
        },
        configurable: true,
      });
      el.getBoundingClientRect = vi.fn().mockReturnValue({
        top: opts.rect.top,
        bottom: opts.rect.bottom,
        left: opts.rect.left,
        right: opts.rect.right,
        height: opts.rect.bottom - opts.rect.top,
        width: opts.rect.right - opts.rect.left,
      });
      return el;
    }

    it('should scroll the outer container the same tick when the inner container is at its boundary', () => {
      // Outer page scroller: can still scroll down (scrollTop 0, max 600).
      const outer = makeScrollable({
        rect: { top: 100, bottom: 500, left: 50, right: 250 },
        scrollHeight: 1000,
        clientHeight: 400,
        scrollTop: 0,
      });
      // Inner list nested inside outer, already scrolled to the bottom (max 600).
      const inner = makeScrollable({
        rect: { top: 100, bottom: 480, left: 50, right: 250 },
        scrollHeight: 1000,
        clientHeight: 400,
        scrollTop: 600,
      });
      outer.appendChild(inner);

      // Cursor near the bottom edge of BOTH containers.
      setupDrag({ x: 150, y: 470 });
      // Register inner FIRST — with registration-order selection the exhausted inner
      // would swallow the tick and the outer would never scroll.
      service.registerContainer('inner', inner);
      service.registerContainer('outer', outer);
      startMonitoringWithScheduler();

      const beforeOuter = outer.scrollTop;
      flushRAF();

      // Inner is exhausted → stays put; outer picks up the scroll the same tick.
      expect(inner.scrollTop).toBe(600);
      expect(outer.scrollTop).toBeGreaterThan(beforeOuter);

      service.unregisterContainer('inner');
      service.unregisterContainer('outer');
    });

    it('should resume scrolling the outer container when it grows while the cursor rests and the inner one stays at its end', () => {
      // Both at their max (600), the cursor near the bottom edge of both
      const outer = makeScrollable({
        rect: { top: 100, bottom: 500, left: 50, right: 250 },
        scrollHeight: 1000,
        clientHeight: 400,
        scrollTop: 600,
      });
      const inner = makeScrollable({
        rect: { top: 100, bottom: 480, left: 50, right: 250 },
        scrollHeight: 1000,
        clientHeight: 400,
        scrollTop: 600,
      });
      outer.appendChild(inner);

      setupDrag({ x: 150, y: 470 });
      service.registerContainer('inner', inner);
      service.registerContainer('outer', outer);
      startMonitoringWithScheduler();
      flushRAF();
      expect(service.isScrolling()).toBe(false);

      Object.defineProperty(outer, 'scrollHeight', { value: 1100, configurable: true });
      flushRAF();

      expect(inner.scrollTop).toBe(600);
      expect(outer.scrollTop).toBeGreaterThan(600);

      service.unregisterContainer('inner');
      service.unregisterContainer('outer');
    });

    it('should resume scrolling the inner container when it grows while the cursor rests and both are at their end', () => {
      const outer = makeScrollable({
        rect: { top: 100, bottom: 500, left: 50, right: 250 },
        scrollHeight: 1000,
        clientHeight: 400,
        scrollTop: 600,
      });
      const inner = makeScrollable({
        rect: { top: 100, bottom: 480, left: 50, right: 250 },
        scrollHeight: 1000,
        clientHeight: 400,
        scrollTop: 600,
      });
      outer.appendChild(inner);

      setupDrag({ x: 150, y: 470 });
      service.registerContainer('inner', inner);
      service.registerContainer('outer', outer);
      startMonitoringWithScheduler();
      flushRAF();
      flushRAF(); // resting, both recorded containers unchanged

      Object.defineProperty(inner, 'scrollHeight', { value: 1100, configurable: true });
      flushRAF();

      expect(inner.scrollTop).toBeGreaterThan(600);
      expect(outer.scrollTop).toBe(600);

      service.unregisterContainer('inner');
      service.unregisterContainer('outer');
    });

    it('should still scroll the available axis at a corner when the other axis is exhausted', () => {
      // Vertical exhausted (scrollTop at max 600), horizontal still available.
      const el = makeScrollable({
        rect: { top: 100, bottom: 500, left: 50, right: 250 },
        scrollHeight: 1000,
        clientHeight: 400,
        scrollWidth: 400,
        clientWidth: 200,
        scrollTop: 600,
        scrollLeft: 0,
      });

      // Cursor near the bottom-right corner (near both bottom and right edges).
      setupDrag({ x: 230, y: 480 });
      service.registerContainer('corner', el);
      startMonitoringWithScheduler();

      flushRAF();

      // Vertical is blocked, but horizontal must still scroll.
      expect(el.scrollTop).toBe(600);
      expect(el.scrollLeft).toBeGreaterThan(0);

      service.unregisterContainer('corner');
    });

    it('should scroll the innermost container regardless of registration order', () => {
      const outer = makeScrollable({
        rect: { top: 100, bottom: 500, left: 50, right: 250 },
        scrollHeight: 1000,
        clientHeight: 400,
        scrollTop: 0,
      });
      // Inner shares the rect and can also scroll — depth, not order, must decide.
      const inner = makeScrollable({
        rect: { top: 100, bottom: 500, left: 50, right: 250 },
        scrollHeight: 1000,
        clientHeight: 400,
        scrollTop: 0,
      });
      outer.appendChild(inner);

      setupDrag({ x: 150, y: 480 });
      // Register OUTER first: registration order would (wrongly) pick the outer.
      service.registerContainer('outer', outer);
      service.registerContainer('inner', inner);
      startMonitoringWithScheduler();

      const beforeInner = inner.scrollTop;
      const beforeOuter = outer.scrollTop;
      flushRAF();

      // Innermost (deepest) container under the cursor wins.
      expect(inner.scrollTop).toBeGreaterThan(beforeInner);
      expect(outer.scrollTop).toBe(beforeOuter);

      service.unregisterContainer('outer');
      service.unregisterContainer('inner');
    });

    it('should scroll the innermost container when an unrelated container is registered between them', () => {
      // Regression: an `element.contains()` comparator returns 0 for unrelated pairs and
      // is not a valid total order. With this exact registration interleaving the sort can
      // skip the outer↔inner comparison entirely and leave the outer ahead of its child.
      const board1 = makeScrollable({
        rect: { top: 100, bottom: 500, left: 50, right: 250 },
        scrollHeight: 1000,
        clientHeight: 400,
        scrollTop: 0,
      });
      // col1 is nested inside board1 and shares its rect (both under the cursor).
      const col1 = makeScrollable({
        rect: { top: 100, bottom: 500, left: 50, right: 250 },
        scrollHeight: 1000,
        clientHeight: 400,
        scrollTop: 0,
      });
      board1.appendChild(col1);
      // board2 is a second, unrelated board the cursor is NOT over.
      const board2 = makeScrollable({
        rect: { top: 600, bottom: 900, left: 50, right: 250 },
        scrollHeight: 1000,
        clientHeight: 400,
        scrollTop: 0,
      });

      setupDrag({ x: 150, y: 480 });
      // Interleave the unrelated board between the outer board and its inner column.
      service.registerContainer('board1', board1);
      service.registerContainer('board2', board2);
      service.registerContainer('col1', col1);
      startMonitoringWithScheduler();

      const beforeInner = col1.scrollTop;
      const beforeOuter = board1.scrollTop;
      flushRAF();

      // The deepest container under the cursor (col1) must win regardless of interleaving.
      expect(col1.scrollTop).toBeGreaterThan(beforeInner);
      expect(board1.scrollTop).toBe(beforeOuter);

      service.unregisterContainer('board1');
      service.unregisterContainer('board2');
      service.unregisterContainer('col1');
    });

    it('should scroll a container inside an open shadow root before the deeper-nested page scroller around it', () => {
      const outer = makeScrollable({
        rect: { top: 100, bottom: 500, left: 50, right: 250 },
        scrollHeight: 1000,
        clientHeight: 400,
        scrollTop: 0,
      });
      // The page scroller sits deep in the light DOM; the list inside the shadow root is only
      // one level below its shadow root, yet it is nested inside the page scroller.
      let parent: HTMLElement = outer;
      for (let i = 0; i < 5; i++) {
        const wrapper = document.createElement('div');
        parent.appendChild(wrapper);
        parent = wrapper;
      }
      const host = document.createElement('div');
      parent.appendChild(host);
      const inner = makeScrollable({
        rect: { top: 100, bottom: 500, left: 50, right: 250 },
        scrollHeight: 1000,
        clientHeight: 400,
        scrollTop: 0,
      });
      host.attachShadow({ mode: 'open' }).appendChild(inner);
      let top: HTMLElement = outer;
      for (let i = 0; i < 5; i++) {
        const wrapper = document.createElement('div');
        wrapper.appendChild(top);
        top = wrapper;
      }
      pageRoot.append(top);

      setupDrag({ x: 150, y: 480 });
      service.registerContainer('outer', outer);
      service.registerContainer('inner', inner);
      startMonitoringWithScheduler();

      flushRAF();

      expect(inner.scrollTop).toBeGreaterThan(0);
      expect(outer.scrollTop).toBe(0);

      service.unregisterContainer('outer');
      service.unregisterContainer('inner');
    });

    it('should not claim the tick or fire the callback when the container is at its fractional boundary', () => {
      // scrollHeight/clientHeight are rounded integers (max computes to 600), but the real
      // max is fractional (599.6) — as on WebKit / non-integer DPR. The integer pre-check
      // thinks the element can still scroll; only a before/after check reveals it cannot.
      const realMax = 599.6;
      const el = mountedContainer();
      Object.defineProperty(el, 'scrollHeight', { value: 1000, configurable: true });
      Object.defineProperty(el, 'clientHeight', { value: 400, configurable: true });
      Object.defineProperty(el, 'scrollWidth', { value: 200, configurable: true });
      Object.defineProperty(el, 'clientWidth', { value: 200, configurable: true });
      let topVal = realMax;
      Object.defineProperty(el, 'scrollTop', {
        get: () => topVal,
        // Browser-style clamp: assignments beyond the real max are no-ops.
        set: (v: number) => {
          topVal = Math.min(v, realMax);
        },
        configurable: true,
      });
      el.getBoundingClientRect = vi.fn().mockReturnValue({
        top: 100,
        bottom: 500,
        left: 50,
        right: 250,
        height: 400,
        width: 200,
      });

      const callback = vi.fn();
      setupDrag({ x: 150, y: 480 }); // near bottom edge
      service.registerContainer('fractional', el);
      startMonitoringWithScheduler(callback);

      flushRAF();

      // The clamped assignment does not move the element → no scroll is claimed.
      expect(el.scrollTop).toBe(realMax);
      expect(callback).not.toHaveBeenCalled();
      expect(service.isScrolling()).toBe(false);

      service.unregisterContainer('fractional');
    });

    it('should rebuild containment ordering on each drag when a container is reparented', () => {
      const a = makeScrollable({
        rect: { top: 100, bottom: 500, left: 50, right: 250 },
        scrollHeight: 1000,
        clientHeight: 400,
        scrollTop: 0,
      });
      const b = makeScrollable({
        rect: { top: 100, bottom: 500, left: 50, right: 250 },
        scrollHeight: 1000,
        clientHeight: 400,
        scrollTop: 0,
      });
      // Initially siblings (equal depth): the one later in the page comes first
      pageRoot.append(b, a);
      service.registerContainer('a', a);
      service.registerContainer('b', b);

      setupDrag({ x: 150, y: 480 });
      startMonitoringWithScheduler();
      flushRAF();
      expect(a.scrollTop).toBeGreaterThan(0);
      expect(b.scrollTop).toBe(0);

      service.stopMonitoring();
      scheduler.stop();
      a.scrollTop = 0;

      // Reparent b under a WITHOUT re-registering. Only startMonitoring refreshes the order.
      a.appendChild(b);

      startMonitoringWithScheduler();
      flushRAF();

      // b is now deeper → it must win, proving the per-drag cache refresh.
      expect(b.scrollTop).toBeGreaterThan(0);
      expect(a.scrollTop).toBe(0);

      service.unregisterContainer('a');
      service.unregisterContainer('b');
    });
  });

  // ---------------------------------------------------------------------------
  // Scrollability filtering (registration is unconditional; the candidate list
  // is checked against live scroll geometry on each tick)
  // ---------------------------------------------------------------------------
  describe('scrollability filtering', () => {
    /** Element whose content fits its box — nothing to scroll. */
    function makeNonScrollable(): { el: HTMLElement; rectSpy: Mock } {
      const el = mountedContainer();
      Object.defineProperty(el, 'scrollHeight', { value: 400, configurable: true });
      Object.defineProperty(el, 'clientHeight', { value: 400, configurable: true });
      Object.defineProperty(el, 'scrollWidth', { value: 200, configurable: true });
      Object.defineProperty(el, 'clientWidth', { value: 200, configurable: true });
      let topVal = 0;
      Object.defineProperty(el, 'scrollTop', {
        get: () => topVal,
        set: (v: number) => {
          topVal = v;
        },
        configurable: true,
      });
      const rectSpy = vi.fn().mockReturnValue({
        top: 100,
        bottom: 500,
        left: 50,
        right: 250,
        height: 400,
        width: 200,
      });
      el.getBoundingClientRect = rectSpy;
      return { el, rectSpy };
    }

    it('should skip a registered container that has nothing to scroll', () => {
      const { el, rectSpy } = makeNonScrollable();

      // Cursor sits right on the (would-be) bottom edge — the only reason not to
      // touch this container is that it is excluded from the candidate list.
      setupDrag({ x: 150, y: 480 });
      service.registerContainer('non-scrollable', el);
      startMonitoringWithScheduler();
      flushRAF();

      expect(rectSpy).not.toHaveBeenCalled();
      expect(el.scrollTop).toBe(0);

      service.unregisterContainer('non-scrollable');
    });

    it('should include a container once its content grows scrollable on the next drag', () => {
      let scrollHeight = 400; // === clientHeight → not scrollable yet
      const el = mountedContainer();
      Object.defineProperty(el, 'scrollHeight', { get: () => scrollHeight, configurable: true });
      Object.defineProperty(el, 'clientHeight', { value: 400, configurable: true });
      Object.defineProperty(el, 'scrollWidth', { value: 200, configurable: true });
      Object.defineProperty(el, 'clientWidth', { value: 200, configurable: true });
      let topVal = 0;
      Object.defineProperty(el, 'scrollTop', {
        get: () => topVal,
        set: (v: number) => {
          topVal = v;
        },
        configurable: true,
      });
      el.getBoundingClientRect = vi.fn().mockReturnValue({
        top: 100,
        bottom: 500,
        left: 50,
        right: 250,
        height: 400,
        width: 200,
      });

      // Registered up front, while not yet scrollable (mirrors a list awaiting data).
      service.registerContainer('grow-list', el);

      setupDrag({ x: 150, y: 480 });
      startMonitoringWithScheduler();
      flushRAF();
      expect(el.scrollTop).toBe(0);

      service.stopMonitoring();
      scheduler.stop();
      dragStateService.endDrag();

      // Content arrives — container is now scrollable. No re-registration happens.
      scrollHeight = 1000;

      setupDrag({ x: 150, y: 480 });
      startMonitoringWithScheduler();
      flushRAF();
      expect(el.scrollTop).toBeGreaterThan(0);

      service.unregisterContainer('grow-list');
    });

    /** A list whose content fits until `grow()` adds rows (no re-registration). */
    function makeGrowable(): { el: HTMLElement; rectSpy: Mock; grow: () => void } {
      const { el, rectSpy } = makeNonScrollable();
      let scrollHeight = 400;
      Object.defineProperty(el, 'scrollHeight', { get: () => scrollHeight, configurable: true });
      return {
        el,
        rectSpy,
        grow: () => {
          scrollHeight = 1000;
        },
      };
    }

    function moveCursor(
      cursorPosition: { x: number; y: number },
      activeDroppableId: string | null = null,
    ): void {
      dragStateService.updateDragPosition({
        cursorPosition,
        activeDroppableId,
        placeholderId: null,
        placeholderIndex: null,
      });
    }

    /**
     * Put `el` in the page as the droppable `id`, as `DroppableDirective` does, so the hit-test's
     * target (`activeDroppableId`) resolves to it. Returns the cleanup.
     */
    function renderDroppable(el: HTMLElement, id: string, parent: HTMLElement = document.body) {
      parent.appendChild(el);
      const unregister = TestBed.inject(DroppableRegistryService).register(el, id, 'group');
      return () => {
        unregister();
        el.remove();
      };
    }

    /** Put the cursor over the droppable `id` without moving it (a hit-test under a resting cursor). */
    function hitDroppable(id: string | null): void {
      dragStateService.setActiveDroppable(id);
    }

    it('should scroll a container that grows scrollable during the drag once the cursor moves', () => {
      const { el, grow } = makeGrowable();
      // The cursor is over the list: it is the drag's target
      const cleanup = renderDroppable(el, 'grow-list');
      service.registerContainer('grow-list', el);
      setupDrag({ x: 150, y: 480 }); // near the bottom edge
      hitDroppable('grow-list');
      startMonitoringWithScheduler();
      flushRAF();
      expect(el.scrollTop).toBe(0);

      grow(); // rows arrive during the same drag
      moveCursor({ x: 151, y: 481 }, 'grow-list');
      flushRAF();

      expect(el.scrollTop).toBeGreaterThan(0);
      expect(service.isScrolling()).toBe(true);

      service.unregisterContainer('grow-list');
      cleanup();
    });

    it('should check a grown container that is not the target again once the containers are collected again', () => {
      const { el, grow } = makeGrowable();
      service.registerContainer('grow-list', el); // over no droppable: never the target
      setupDrag({ x: 150, y: 480 });
      startMonitoringWithScheduler();
      flushRAF();

      grow();
      moveCursor({ x: 151, y: 481 });
      flushRAF();
      expect(el.scrollTop).toBe(0); // known to have nothing to scroll: not read again

      service.refresh(); // as a (un)registration or a scroll inset change does
      flushRAF();

      expect(el.scrollTop).toBeGreaterThan(0);

      service.unregisterContainer('grow-list');
    });

    it('should scroll a container that grows scrollable while the cursor rests at its edge', () => {
      const { el, grow } = makeGrowable();
      // The cursor rests over the list: it is the drag's target
      const cleanup = renderDroppable(el, 'grow-list');
      service.registerContainer('grow-list', el);
      setupDrag({ x: 150, y: 480 }); // near the bottom edge
      hitDroppable('grow-list');
      startMonitoringWithScheduler();
      flushRAF();
      expect(el.scrollTop).toBe(0);

      grow();
      flushRAF();

      expect(el.scrollTop).toBeGreaterThan(0);
      expect(service.isScrolling()).toBe(true);

      service.unregisterContainer('grow-list');
      cleanup();
    });

    it('should scroll a container around the target that grows scrollable while the cursor rests', () => {
      // A scroll container (vdndScrollable) around a list that never scrolls itself: rows that
      // arrive make the container scrollable
      const { el: scroller, grow } = makeGrowable();
      document.body.appendChild(scroller);
      const list = document.createElement('div');
      const cleanup = renderDroppable(list, 'list-in-scroller', scroller);
      service.registerContainer('scroller', scroller);
      setupDrag({ x: 150, y: 480 });
      hitDroppable('list-in-scroller');
      startMonitoringWithScheduler();
      flushRAF();
      expect(scroller.scrollTop).toBe(0);

      grow();
      flushRAF();

      expect(scroller.scrollTop).toBeGreaterThan(0);

      service.unregisterContainer('scroller');
      cleanup();
      scroller.remove();
    });

    it('should scroll a container in the target that grows scrollable while the cursor rests', () => {
      // The droppable wraps the scroller of its rows (vdnd-sortable-list's vdnd-virtual-scroll)
      const list = document.createElement('div');
      const cleanup = renderDroppable(list, 'sortable');
      const { el: scroller, grow } = makeGrowable();
      list.appendChild(scroller);
      service.registerContainer('rows', scroller);
      setupDrag({ x: 150, y: 480 });
      hitDroppable('sortable');
      startMonitoringWithScheduler();
      flushRAF();
      expect(scroller.scrollTop).toBe(0);

      grow();
      flushRAF();

      expect(scroller.scrollTop).toBeGreaterThan(0);

      service.unregisterContainer('rows');
      cleanup();
    });

    it('should scroll a container that grows scrollable once a resting cursor hits it', () => {
      const { el, grow } = makeGrowable();
      const cleanup = renderDroppable(el, 'grow-list');
      service.registerContainer('grow-list', el);
      setupDrag({ x: 150, y: 480 }); // over no droppable yet
      startMonitoringWithScheduler();
      flushRAF();

      // The hit-test finds the list under the resting cursor (it rendered there), then it grows
      hitDroppable('grow-list');
      flushRAF();
      grow();
      flushRAF();

      expect(el.scrollTop).toBeGreaterThan(0);

      service.unregisterContainer('grow-list');
      cleanup();
    });

    it('should read no unscrollable container the cursor is not over while it moves or rests', () => {
      const sizeProps = [
        'scrollHeight',
        'clientHeight',
        'scrollWidth',
        'clientWidth',
        'scrollTop',
        'scrollLeft',
      ];
      let reads = 0;
      const lists: HTMLElement[] = [];
      for (let i = 0; i < 200; i++) {
        const el = mountedContainer();
        for (const prop of sizeProps) {
          const value = prop === 'scrollTop' || prop === 'scrollLeft' ? 0 : 400;
          Object.defineProperty(el, prop, {
            get: () => {
              reads++;
              return value;
            },
            configurable: true,
          });
        }
        document.body.appendChild(el);
        service.registerContainer(`unrelated-${i}`, el);
        lists.push(el);
      }
      // The cursor rests over another list, at its bottom edge
      const { el: target } = makeNonScrollable();
      const cleanup = renderDroppable(target, 'target-list');
      service.registerContainer('target-list', target);
      setupDrag({ x: 150, y: 480 });
      hitDroppable('target-list');
      startMonitoringWithScheduler();
      flushRAF();

      reads = 0;
      // The cursor moves along the target's bottom edge, then rests there
      for (let frame = 0; frame < 60; frame++) {
        moveCursor({ x: 100 + frame, y: 480 }, 'target-list');
        flushRAF();
      }
      for (let frame = 0; frame < 60; frame++) {
        flushRAF();
      }

      expect(reads).toBe(0);

      service.unregisterContainer('target-list');
      cleanup();
      lists.forEach((el, i) => {
        service.unregisterContainer(`unrelated-${i}`);
        el.remove();
      });
    });

    it('should not read an unscrollable container again while the cursor rests and it does not grow', () => {
      const { el, rectSpy } = makeGrowable();
      service.registerContainer('grow-list', el);
      setupDrag({ x: 150, y: 480 });
      startMonitoringWithScheduler();
      flushRAF();
      flushRAF();
      flushRAF();
      moveCursor({ x: 151, y: 481 });
      flushRAF();

      // Still nothing to scroll: never measured, never scrolled
      expect(rectSpy).not.toHaveBeenCalled();
      expect(el.scrollTop).toBe(0);
      expect(service.isScrolling()).toBe(false);

      service.unregisterContainer('grow-list');
    });

    it('should scroll a container registered while the cursor rests at its edge', () => {
      setupDrag({ x: 150, y: 480 }); // near the bottom edge of mockElement
      startMonitoringWithScheduler();
      flushRAF();

      // The list renders (or is created) mid-drag under the resting cursor
      service.registerContainer('test-container', mockElement);
      flushRAF();

      expect(mockElement.scrollTop).toBeGreaterThan(200);
      expect(service.isScrolling()).toBe(true);
    });
  });

  // ---------------------------------------------------------------------------
  // Callback invocation
  // ---------------------------------------------------------------------------
  describe('callback invocation', () => {
    it('should not invoke callback when no scroll occurs', () => {
      const callback = vi.fn();
      setupDrag({ x: 150, y: 300 }); // center, no edge
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler(callback);

      flushRAF();

      expect(callback).not.toHaveBeenCalled();
    });

    it('should not invoke the previous drag callback after monitoring restarts without one', () => {
      const callback = vi.fn();
      setupDrag({ x: 150, y: 480 });
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler(callback);
      flushRAF();
      callback.mockClear();

      service.stopMonitoring();
      // Restart monitoring without callback, near edge again
      service.startMonitoring();
      flushRAF();

      expect(callback).not.toHaveBeenCalled();
    });

    it('should invoke callback on every tick that causes scroll', () => {
      const callback = vi.fn();
      setupDrag({ x: 150, y: 480 });
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler(callback);

      flushRAF(); // tick 1
      flushRAF(); // tick 2
      flushRAF(); // tick 3

      expect(callback.mock.calls.length).toBe(3);
    });
  });

  // ---------------------------------------------------------------------------
  // Edge detection directions
  // ---------------------------------------------------------------------------
  describe('edge detection', () => {
    it('should detect cursor near top edge and scroll up', () => {
      setupDrag({ x: 150, y: 120 }); // 20px from top (threshold=50)
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();
      flushRAF();

      expect(service.isScrolling()).toBe(true);
      expect(service.getScrollDirection().y).toBe(-1);
      expect(mockElement.scrollTop).toBeLessThan(200);
    });

    it('should detect cursor near bottom edge and scroll down', () => {
      setupDrag({ x: 150, y: 480 }); // 20px from bottom (threshold=50)
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();
      flushRAF();

      expect(service.isScrolling()).toBe(true);
      expect(service.getScrollDirection().y).toBe(1);
      expect(mockElement.scrollTop).toBeGreaterThan(200);
    });

    it('should detect cursor near left edge and scroll left', () => {
      mockElement.scrollLeft = 100;
      setupDrag({ x: 70, y: 300 }); // 20px from left (threshold=50)
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();
      flushRAF();

      expect(service.isScrolling()).toBe(true);
      expect(service.getScrollDirection().x).toBe(-1);
      expect(mockElement.scrollLeft).toBeLessThan(100);
    });

    it('should detect cursor near right edge and scroll right', () => {
      setupDrag({ x: 230, y: 300 }); // 20px from right (threshold=50)
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();
      flushRAF();

      expect(service.isScrolling()).toBe(true);
      expect(service.getScrollDirection().x).toBe(1);
      expect(mockElement.scrollLeft).toBeGreaterThan(0);
    });

    it('should not detect edge when cursor is in the center', () => {
      setupDrag({ x: 150, y: 300 });
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();
      flushRAF();

      expect(mockElement.scrollTop).toBe(200);
      expect(mockElement.scrollLeft).toBe(0);
      expect(service.isScrolling()).toBe(false);
      expect(service.getScrollDirection().x).toBe(0);
      expect(service.getScrollDirection().y).toBe(0);
    });

    it('should respect custom threshold', () => {
      // Default threshold is 50, cursor at y=460 is 40px from bottom => scrolls
      // Custom threshold of 30 means cursor at y=460 is 40px from bottom => NOT within 30px
      const config: Partial<AutoScrollConfig> = { threshold: 30 };
      setupDrag({ x: 150, y: 460 });
      service.registerContainer('test-container', mockElement, config);
      startMonitoringWithScheduler();
      flushRAF();

      expect(service.isScrolling()).toBe(false);

      service.stopMonitoring();
      scheduler.stop();

      // But y=480 is 20px from bottom edge, within threshold of 30
      dragStateService.updateDragPosition({
        cursorPosition: { x: 150, y: 480 },
        activeDroppableId: null,
        placeholderId: null,
        placeholderIndex: null,
      });
      startMonitoringWithScheduler();
      flushRAF();

      expect(service.isScrolling()).toBe(true);
      expect(service.getScrollDirection().y).toBe(1);
    });
  });

  // ---------------------------------------------------------------------------
  // setCursorOverride
  // ---------------------------------------------------------------------------
  describe('setCursorOverride', () => {
    it('should use override cursor instead of DragState cursor for edge detection', () => {
      // DragState cursor is in the center (no scroll)
      setupDrag({ x: 150, y: 300 });
      service.registerContainer('test-container', mockElement);

      // Override cursor to near bottom edge (should trigger scroll)
      service.setCursorOverride({ x: 150, y: 480 });
      startMonitoringWithScheduler();

      const before = mockElement.scrollTop;
      flushRAF();

      expect(mockElement.scrollTop).toBeGreaterThan(before);
    });

    it('should clear override on stopMonitoring', () => {
      // DragState cursor is in the center (no scroll)
      setupDrag({ x: 150, y: 300 });
      service.registerContainer('test-container', mockElement);

      // Override to near edge
      service.setCursorOverride({ x: 150, y: 480 });
      startMonitoringWithScheduler();
      flushRAF();
      expect(service.isScrolling()).toBe(true);

      // Stop clears override
      service.stopMonitoring();
      scheduler.stop();

      // Restart without override — should fall back to DragState center cursor
      startMonitoringWithScheduler();
      flushRAF();

      expect(service.isScrolling()).toBe(false);
    });
  });

  // ---------------------------------------------------------------------------
  // Cursor outside container
  // ---------------------------------------------------------------------------
  describe('cursor outside container', () => {
    it('should not scroll when cursor is above the container', () => {
      setupDrag({ x: 150, y: 50 }); // above container (top=100)
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();

      const before = mockElement.scrollTop;
      flushRAF();

      expect(mockElement.scrollTop).toBe(before);
      expect(service.isScrolling()).toBe(false);
    });

    it('should not scroll when cursor is below the container', () => {
      setupDrag({ x: 150, y: 550 }); // below container (bottom=500)
      service.registerContainer('test-container', mockElement);
      startMonitoringWithScheduler();

      const before = mockElement.scrollTop;
      flushRAF();

      expect(mockElement.scrollTop).toBe(before);
      expect(service.isScrolling()).toBe(false);
    });
  });
});
