import { TestBed } from '@angular/core/testing';
import { PositionCalculatorService } from './position-calculator.service';
import { DroppableRegistryService } from './droppable-registry.service';

describe('PositionCalculatorService', () => {
  let service: PositionCalculatorService;
  let registry: DroppableRegistryService;
  const unregisters: (() => void)[] = [];

  /** Register a test droppable the way `DroppableDirective` does, from its data attributes. */
  function registerDroppable(el: HTMLElement): void {
    unregisters.push(
      registry.register(
        el,
        el.getAttribute('data-droppable-id') ?? '',
        el.getAttribute('data-droppable-group') ?? '',
      ),
    );
  }

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(PositionCalculatorService);
    registry = TestBed.inject(DroppableRegistryService);
  });

  afterEach(() => {
    unregisters.forEach((unregister) => unregister());
    unregisters.length = 0;
  });

  describe('calculateDropIndex', () => {
    it('should calculate index 0 when cursor is at top of container', () => {
      const index = service.calculateDropIndex(
        0, // scrollTop
        100, // cursorY
        100, // containerTop
        50, // itemHeight
        10, // totalItems
      );
      expect(index).toBe(0);
    });

    it('should calculate correct index based on cursor position', () => {
      const index = service.calculateDropIndex(
        0, // scrollTop
        200, // cursorY (100px into content = 2 items)
        100, // containerTop
        50, // itemHeight
        10, // totalItems
      );
      expect(index).toBe(2);
    });

    it('should account for scroll offset', () => {
      const index = service.calculateDropIndex(
        100, // scrollTop (scrolled down 2 items)
        150, // cursorY (50px into viewport)
        100, // containerTop
        50, // itemHeight
        10, // totalItems
      );
      // relativeY = 150 - 100 + 100 = 150
      // index = floor(150 / 50) = 3
      expect(index).toBe(3);
    });

    it('should clamp index to 0 when cursor is above container', () => {
      const index = service.calculateDropIndex(
        0, // scrollTop
        50, // cursorY (above containerTop)
        100, // containerTop
        50, // itemHeight
        10, // totalItems
      );
      expect(index).toBe(0);
    });

    it('should clamp index to totalItems when cursor is below all items', () => {
      const index = service.calculateDropIndex(
        0, // scrollTop
        700, // cursorY (way below)
        100, // containerTop
        50, // itemHeight
        10, // totalItems
      );
      expect(index).toBe(10);
    });

    it('should handle edge case of very large scroll offset', () => {
      const index = service.calculateDropIndex(
        5000, // scrollTop
        150, // cursorY
        100, // containerTop
        50, // itemHeight
        200, // totalItems
      );
      // relativeY = 150 - 100 + 5000 = 5050
      // index = floor(5050 / 50) = 101
      expect(index).toBe(101);
    });
  });

  describe('getNearEdge', () => {
    const containerRect = {
      top: 100,
      bottom: 500,
      left: 100,
      right: 600,
    } as DOMRect;

    it('should detect near top edge', () => {
      const result = service.getNearEdge({ x: 300, y: 120 }, containerRect, 50);
      expect(result.top).toBe(true);
      expect(result.bottom).toBe(false);
      expect(result.left).toBe(false);
      expect(result.right).toBe(false);
    });

    it('should detect near bottom edge', () => {
      const result = service.getNearEdge({ x: 300, y: 480 }, containerRect, 50);
      expect(result.top).toBe(false);
      expect(result.bottom).toBe(true);
      expect(result.left).toBe(false);
      expect(result.right).toBe(false);
    });

    it('should detect near left edge', () => {
      const result = service.getNearEdge({ x: 120, y: 300 }, containerRect, 50);
      expect(result.top).toBe(false);
      expect(result.bottom).toBe(false);
      expect(result.left).toBe(true);
      expect(result.right).toBe(false);
    });

    it('should detect near right edge', () => {
      const result = service.getNearEdge({ x: 580, y: 300 }, containerRect, 50);
      expect(result.top).toBe(false);
      expect(result.bottom).toBe(false);
      expect(result.left).toBe(false);
      expect(result.right).toBe(true);
    });

    it('should detect multiple edges (corner)', () => {
      const result = service.getNearEdge({ x: 120, y: 120 }, containerRect, 50);
      expect(result.top).toBe(true);
      expect(result.left).toBe(true);
      expect(result.bottom).toBe(false);
      expect(result.right).toBe(false);
    });

    it('should detect no edges when in center', () => {
      const result = service.getNearEdge({ x: 350, y: 300 }, containerRect, 50);
      expect(result.top).toBe(false);
      expect(result.bottom).toBe(false);
      expect(result.left).toBe(false);
      expect(result.right).toBe(false);
    });
  });

  describe('isInsideContainer', () => {
    const containerRect = {
      top: 100,
      bottom: 500,
      left: 100,
      right: 600,
    } as DOMRect;

    it('should return true when position is inside container', () => {
      expect(service.isInsideContainer({ x: 300, y: 300 }, containerRect)).toBe(true);
    });

    it('should return true when position is on edge', () => {
      expect(service.isInsideContainer({ x: 100, y: 100 }, containerRect)).toBe(true);
      expect(service.isInsideContainer({ x: 600, y: 500 }, containerRect)).toBe(true);
    });

    it('should return false when position is outside container (left)', () => {
      expect(service.isInsideContainer({ x: 50, y: 300 }, containerRect)).toBe(false);
    });

    it('should return false when position is outside container (right)', () => {
      expect(service.isInsideContainer({ x: 650, y: 300 }, containerRect)).toBe(false);
    });

    it('should return false when position is outside container (top)', () => {
      expect(service.isInsideContainer({ x: 300, y: 50 }, containerRect)).toBe(false);
    });

    it('should return false when position is outside container (bottom)', () => {
      expect(service.isInsideContainer({ x: 300, y: 550 }, containerRect)).toBe(false);
    });
  });

  describe('DOM element finding', () => {
    let container: HTMLElement;
    let droppable: HTMLElement;
    let draggable: HTMLElement;

    beforeEach(() => {
      // Set up test DOM
      container = document.createElement('div');
      droppable = document.createElement('div');
      droppable.setAttribute('data-droppable-id', 'test-droppable');
      droppable.setAttribute('data-droppable-group', 'test-group');

      draggable = document.createElement('div');
      draggable.setAttribute('data-draggable-id', 'test-draggable');

      droppable.appendChild(draggable);
      container.appendChild(droppable);
      document.body.appendChild(container);
    });

    afterEach(() => {
      document.body.removeChild(container);
    });

    it('should find droppable parent element', () => {
      const result = service.getDroppableParent(draggable, 'test-group');
      expect(result).toBe(droppable);
    });

    it('should return null if droppable not found', () => {
      const result = service.getDroppableParent(draggable, 'wrong-group');
      expect(result).toBeNull();
    });

    it('should find draggable parent element', () => {
      const inner = document.createElement('span');
      draggable.appendChild(inner);

      const result = service.getDraggableParent(inner);
      expect(result).toBe(draggable);
    });

    it('should return null if draggable not found', () => {
      const orphan = document.createElement('div');
      container.appendChild(orphan);

      const result = service.getDraggableParent(orphan);
      expect(result).toBeNull();
    });

    /** Append a chain of `depth` nested divs under `parent`; returns the innermost. */
    const nest = (parent: HTMLElement, depth: number): HTMLElement => {
      let current = parent;
      for (let i = 0; i < depth; i++) {
        const child = document.createElement('div');
        current.appendChild(child);
        current = child;
      }
      return current;
    };

    it('should find a droppable parent any number of levels up', () => {
      // Component wrappers and layout shells between a list and its rows
      const deepDraggable = nest(droppable, 20);
      deepDraggable.setAttribute('data-draggable-id', 'deep-draggable');

      expect(service.getDroppableParent(deepDraggable, 'test-group')).toBe(droppable);
    });

    it('should skip droppables of other groups on the way up', () => {
      const otherGroup = nest(droppable, 3);
      otherGroup.setAttribute('data-droppable-group', 'other-group');
      const deepDraggable = nest(otherGroup, 17);

      expect(service.getDroppableParent(deepDraggable, 'test-group')).toBe(droppable);
      expect(service.getDroppableParent(deepDraggable, 'other-group')).toBe(otherGroup);
    });

    it('should find a draggable parent any number of levels up', () => {
      const deepTarget = nest(draggable, 20);

      expect(service.getDraggableParent(deepTarget)).toBe(draggable);
    });

    it('should skip elements with an empty draggable ID', () => {
      const unnamed = nest(draggable, 2);
      unnamed.setAttribute('data-draggable-id', '');
      const target = nest(unnamed, 2);

      expect(service.getDraggableParent(target)).toBe(draggable);
    });

    it('should not match an empty group name', () => {
      const unnamed = nest(droppable, 1);
      unnamed.setAttribute('data-droppable-group', '');

      expect(service.getDroppableParent(nest(unnamed, 1), '')).toBeNull();
    });

    it('should not treat <body> as a droppable or draggable', () => {
      document.body.setAttribute('data-droppable-group', 'body-group');
      document.body.setAttribute('data-draggable-id', 'body');
      try {
        const orphan = nest(container, 1);

        expect(service.getDroppableParent(orphan, 'body-group')).toBeNull();
        expect(service.getDraggableParent(orphan)).toBeNull();
      } finally {
        document.body.removeAttribute('data-droppable-group');
        document.body.removeAttribute('data-draggable-id');
      }
    });

    it('should get draggable ID from element', () => {
      const id = service.getDraggableId(draggable);
      expect(id).toBe('test-draggable');
    });

    it('should get droppable ID from element', () => {
      const id = service.getDroppableId(droppable);
      expect(id).toBe('test-droppable');
    });
  });

  describe('geometric hit-testing (cached rects)', () => {
    // jsdom has no layout engine, so getBoundingClientRect() returns zeros and
    // elementFromPoint() returns null. We stub rects to exercise the pure-geometry
    // hit-testing path that replaces elementFromPoint.
    const created: HTMLElement[] = [];

    function makeDroppable(id: string, group: string, rect: Partial<DOMRect>): HTMLElement {
      const el = document.createElement('div');
      el.setAttribute('data-droppable-id', id);
      el.setAttribute('data-droppable-group', group);
      stubRect(el, rect);
      registerDroppable(el);
      document.body.appendChild(el);
      created.push(el);
      return el;
    }

    function stubRect(el: HTMLElement, rect: Partial<DOMRect>): void {
      const full = {
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        width: 0,
        height: 0,
        x: 0,
        y: 0,
        toJSON: () => ({}),
        ...rect,
      } as DOMRect;
      el.getBoundingClientRect = () => full;
    }

    afterEach(() => {
      service.endDragSession();
      created.forEach((el) => el.remove());
      created.length = 0;
    });

    it('returns the droppable whose snapshot rect contains the point', () => {
      const dragged = document.createElement('div');
      const drop = makeDroppable('list', 'g', { top: 100, left: 100, right: 300, bottom: 400 });

      service.beginDragSession('g');
      const result = service.findDroppableAtPoint(200, 250, dragged, 'g');
      expect(result).toBe(drop);
    });

    it('returns null when the point is outside every droppable', () => {
      const dragged = document.createElement('div');
      makeDroppable('list', 'g', { top: 100, left: 100, right: 300, bottom: 400 });

      service.beginDragSession('g');
      expect(service.findDroppableAtPoint(50, 50, dragged, 'g')).toBeNull();
    });

    it('only considers droppables in the requested group', () => {
      const dragged = document.createElement('div');
      makeDroppable('other', 'other-group', { top: 100, left: 100, right: 300, bottom: 400 });
      const mine = makeDroppable('mine', 'g', { top: 100, left: 100, right: 300, bottom: 400 });

      service.beginDragSession('g');
      expect(service.findDroppableAtPoint(200, 250, dragged, 'g')).toBe(mine);
    });

    it('prefers the nested (inner) droppable via painter-order tie-break', () => {
      const dragged = document.createElement('div');
      const outer = makeDroppable('outer', 'g', { top: 0, left: 0, right: 400, bottom: 400 });
      const inner = document.createElement('div');
      inner.setAttribute('data-droppable-id', 'inner');
      inner.setAttribute('data-droppable-group', 'g');
      stubRect(inner, { top: 100, left: 100, right: 300, bottom: 300 });
      outer.appendChild(inner);
      registerDroppable(inner);
      created.push(inner);

      service.beginDragSession('g');
      // Point inside both outer and inner — inner is later in document order (painted on top).
      expect(service.findDroppableAtPoint(200, 200, dragged, 'g')).toBe(inner);
    });

    it('prefers the later overlapping sibling via painter-order tie-break', () => {
      const dragged = document.createElement('div');
      makeDroppable('a', 'g', { top: 0, left: 0, right: 200, bottom: 200 });
      const b = makeDroppable('b', 'g', { top: 50, left: 50, right: 250, bottom: 250 });

      service.beginDragSession('g');
      // Point (100,100) is inside both A and B; B comes later in the DOM.
      expect(service.findDroppableAtPoint(100, 100, dragged, 'g')).toBe(b);
    });

    it('re-reads rects after invalidateDroppableRects (scroll/resize)', () => {
      const dragged = document.createElement('div');
      const drop = makeDroppable('list', 'g', { top: 100, left: 100, right: 300, bottom: 400 });

      service.beginDragSession('g');
      expect(service.findDroppableAtPoint(200, 250, dragged, 'g')).toBe(drop);

      // Simulate the container scrolling up by 100px (rect moves up).
      stubRect(drop, { top: 0, left: 100, right: 300, bottom: 300 });
      service.invalidateDroppableRects();
      expect(service.findDroppableAtPoint(200, 350, dragged, 'g')).toBeNull();
      expect(service.findDroppableAtPoint(200, 250, dragged, 'g')).toBe(drop);
    });

    // A pointer held still hit-tests again when the lists may have moved under it
    it('reports stale rects after a scroll, until the next hit-test', () => {
      const dragged = document.createElement('div');
      makeDroppable('list', 'g', { top: 100, left: 100, right: 300, bottom: 400 });
      expect(service.hasStaleRects()).toBe(false);

      service.beginDragSession('g');
      expect(service.hasStaleRects()).toBe(false);

      window.dispatchEvent(new Event('scroll'));
      expect(service.hasStaleRects()).toBe(true);

      service.findDroppableAtPoint(200, 250, dragged, 'g');
      expect(service.hasStaleRects()).toBe(false);
    });

    it('reports stale rects when a list of the drag group is added or removed', () => {
      const dragged = document.createElement('div');
      makeDroppable('list', 'g', { top: 100, left: 100, right: 300, bottom: 400 });
      service.beginDragSession('g');

      service.notifyCandidatesChanged('other-group');
      expect(service.hasStaleRects()).toBe(false);

      service.notifyCandidatesChanged('g');
      expect(service.hasStaleRects()).toBe(true);

      service.findDroppableAtPoint(200, 250, dragged, 'g');
      expect(service.hasStaleRects()).toBe(false);
    });

    it('reports no stale rects once the drag session ends', () => {
      makeDroppable('list', 'g', { top: 100, left: 100, right: 300, bottom: 400 });
      service.beginDragSession('g');
      service.invalidateDroppableRects();

      service.endDragSession();

      expect(service.hasStaleRects()).toBe(false);
    });

    it('follows a droppable that moves without resizing, scrolling or invalidation', () => {
      const dragged = document.createElement('div');
      const drop = makeDroppable('list', 'g', { top: 100, left: 100, right: 300, bottom: 400 });

      service.beginDragSession('g');
      expect(service.findDroppableAtPoint(200, 250, dragged, 'g')).toBe(drop);

      // A transform moves it 250px down: no scroll, resize or registration change
      stubRect(drop, { top: 350, left: 100, right: 300, bottom: 650, height: 300, width: 200 });

      expect(service.findDroppableAtPoint(200, 250, dragged, 'g')).toBeNull();
      expect(service.findDroppableAtPoint(200, 500, dragged, 'g')).toBe(drop);
    });

    it('falls back to a one-shot geometric query when no session is active', () => {
      const dragged = document.createElement('div');
      const drop = makeDroppable('list', 'g', { top: 100, left: 100, right: 300, bottom: 400 });

      // No beginDragSession() — one-shot path reads the registry directly.
      expect(service.findDroppableAtPoint(200, 250, dragged, 'g')).toBe(drop);
    });

    describe('hidden droppables', () => {
      // Keyboard navigation skips them too (findAdjacentDroppable): the user can't see them
      const dragged = document.createElement('div');
      const box = { top: 100, left: 100, right: 300, bottom: 400 };

      it('excludes a visibility: hidden droppable', () => {
        const drop = makeDroppable('list', 'g', box);
        drop.style.visibility = 'hidden';

        service.beginDragSession('g');
        expect(service.findDroppableAtPoint(200, 250, dragged, 'g')).toBeNull();
      });

      it('excludes a droppable inside a visibility: hidden ancestor', () => {
        const panel = document.createElement('div');
        panel.style.visibility = 'hidden';
        document.body.appendChild(panel);
        created.push(panel);
        const drop = makeDroppable('list', 'g', box);
        panel.appendChild(drop);

        service.beginDragSession('g');
        expect(service.findDroppableAtPoint(200, 250, dragged, 'g')).toBeNull();
      });

      it('excludes a droppable that checkVisibility() reports as not visible', () => {
        const drop = makeDroppable('list', 'g', box);
        // jsdom lacks checkVisibility(); browsers have it (content-visibility, ancestors, ...)
        const checkVisibility = jest.fn(() => false);
        Object.assign(drop, { checkVisibility });

        service.beginDragSession('g');
        expect(service.findDroppableAtPoint(200, 250, dragged, 'g')).toBeNull();
        expect(checkVisibility).toHaveBeenCalledWith({ visibilityProperty: true });
      });

      it('a hidden droppable does not occlude a visible one it overlaps', () => {
        const visible = makeDroppable('visible', 'g', { top: 0, left: 0, right: 300, bottom: 300 });
        // Later in document order (would win the painter-order tie-break) but hidden
        const hidden = makeDroppable('hidden', 'g', { top: 50, left: 50, right: 350, bottom: 350 });
        hidden.style.visibility = 'hidden';

        service.beginDragSession('g');
        expect(service.findDroppableAtPoint(100, 100, dragged, 'g')).toBe(visible);
      });

      it('follows a droppable hidden and shown again during the drag session', () => {
        // Changing visibility resizes nothing and scrolls nothing, so no cached rect goes stale
        const drop = makeDroppable('list', 'g', box);

        service.beginDragSession('g');
        expect(service.findDroppableAtPoint(200, 250, dragged, 'g')).toBe(drop);

        drop.style.visibility = 'hidden';
        expect(service.findDroppableAtPoint(200, 250, dragged, 'g')).toBeNull();

        drop.style.visibility = '';
        expect(service.findDroppableAtPoint(200, 250, dragged, 'g')).toBe(drop);
      });

      it('excludes a hidden droppable on the one-shot (no-session) path', () => {
        const drop = makeDroppable('list', 'g', box);
        drop.style.visibility = 'hidden';

        expect(service.findDroppableAtPoint(200, 250, dragged, 'g')).toBeNull();
      });

      it('checks the visibility only of droppables under the point', () => {
        const under = makeDroppable('under', 'g', box);
        const elsewhere = makeDroppable('elsewhere', 'g', {
          top: 500,
          left: 100,
          right: 300,
          bottom: 800,
        });
        const checkUnder = jest.fn(() => true);
        const checkElsewhere = jest.fn(() => true);
        Object.assign(under, { checkVisibility: checkUnder });
        Object.assign(elsewhere, { checkVisibility: checkElsewhere });

        service.beginDragSession('g');
        expect(service.findDroppableAtPoint(200, 250, dragged, 'g')).toBe(under);
        expect(checkUnder).toHaveBeenCalled();
        expect(checkElsewhere).not.toHaveBeenCalled();
      });
    });
  });

  describe('mid-drag candidate changes', () => {
    // Exercises the divergence cases from issue #23: droppables added/removed after
    // the candidate snapshot was captured at drag start.
    const created: HTMLElement[] = [];

    function stubRect(el: HTMLElement, rect: Partial<DOMRect>): void {
      const full = {
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        width: 0,
        height: 0,
        x: 0,
        y: 0,
        toJSON: () => ({}),
        ...rect,
      } as DOMRect;
      el.getBoundingClientRect = () => full;
    }

    function makeDroppable(id: string, group: string, rect: Partial<DOMRect>): HTMLElement {
      const el = document.createElement('div');
      el.setAttribute('data-droppable-id', id);
      el.setAttribute('data-droppable-group', group);
      stubRect(el, rect);
      registerDroppable(el);
      document.body.appendChild(el);
      created.push(el);
      return el;
    }

    afterEach(() => {
      service.endDragSession();
      created.forEach((el) => el.remove());
      created.length = 0;
    });

    it('a droppable registered mid-drag is a candidate on the next hit-test', () => {
      const dragged = document.createElement('div');
      makeDroppable('a', 'g', { top: 0, left: 0, right: 100, bottom: 100 });

      service.beginDragSession('g');

      // A new droppable mounts mid-drag (e.g. a conditionally rendered list) and registers.
      const b = makeDroppable('b', 'g', { top: 200, left: 200, right: 400, bottom: 400 });

      expect(service.findDroppableAtPoint(300, 300, dragged, 'g')).toBe(b);
    });

    it('a droppable unregistered mid-drag stops being a candidate', () => {
      const dragged = document.createElement('div');
      const el = document.createElement('div');
      stubRect(el, { top: 0, left: 0, right: 300, bottom: 300 });
      document.body.appendChild(el);
      created.push(el);
      const unregister = registry.register(el, 'a', 'g');

      service.beginDragSession('g');
      expect(service.findDroppableAtPoint(100, 100, dragged, 'g')).toBe(el);

      // Destroyed directive: unregistered while its element is still in the DOM.
      unregister();

      expect(service.findDroppableAtPoint(100, 100, dragged, 'g')).toBeNull();
    });

    it('refreshCandidates drops a droppable removed from the DOM mid-session', () => {
      const dragged = document.createElement('div');
      const a = makeDroppable('a', 'g', { top: 0, left: 0, right: 300, bottom: 300 });

      service.beginDragSession('g');
      expect(service.findDroppableAtPoint(100, 100, dragged, 'g')).toBe(a);

      a.remove();
      service.refreshCandidates();

      expect(service.findDroppableAtPoint(100, 100, dragged, 'g')).toBeNull();
    });

    it("a registration in another group does not re-read this session's candidates", () => {
      const dragged = document.createElement('div');
      makeDroppable('a', 'g', { top: 0, left: 0, right: 100, bottom: 100 });
      service.beginDragSession('g');
      const getGroup = jest.spyOn(registry, 'getGroup');

      makeDroppable('foreign', 'other-group', { top: 200, left: 200, right: 400, bottom: 400 });
      service.findDroppableAtPoint(50, 50, dragged, 'g');

      expect(getGroup).not.toHaveBeenCalled();
    });

    it('notifyCandidatesChanged re-reads candidates only for the session group', () => {
      const dragged = document.createElement('div');
      makeDroppable('a', 'g', { top: 0, left: 0, right: 100, bottom: 100 });
      service.beginDragSession('g');
      const getGroup = jest.spyOn(registry, 'getGroup');

      service.notifyCandidatesChanged('other-group');
      service.findDroppableAtPoint(50, 50, dragged, 'g');
      expect(getGroup).not.toHaveBeenCalled();

      service.notifyCandidatesChanged('g');
      service.findDroppableAtPoint(50, 50, dragged, 'g');
      expect(getGroup).toHaveBeenCalledWith('g');
    });

    it('refreshCandidates is a no-op when no session is active', () => {
      expect(() => service.refreshCandidates()).not.toThrow();
    });
  });

  describe('droppable discovery via the registry', () => {
    const created: HTMLElement[] = [];

    function stubRect(el: HTMLElement, rect: Partial<DOMRect>): void {
      el.getBoundingClientRect = () =>
        ({
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          width: 0,
          height: 0,
          x: 0,
          y: 0,
          toJSON: () => ({}),
          ...rect,
        }) as DOMRect;
    }

    afterEach(() => {
      service.endDragSession();
      created.forEach((el) => el.remove());
      created.length = 0;
    });

    it('ignores an element with droppable attributes that never registered', () => {
      const dragged = document.createElement('div');
      const stray = document.createElement('div');
      stray.setAttribute('data-droppable-id', 'stray');
      stray.setAttribute('data-droppable-group', 'g');
      stubRect(stray, { top: 0, left: 0, right: 300, bottom: 300 });
      document.body.appendChild(stray);
      created.push(stray);

      service.beginDragSession('g');

      expect(service.findDroppableAtPoint(100, 100, dragged, 'g')).toBeNull();
      expect(service.getDroppableById('stray')).toBeNull();
    });

    it('finds droppables registered inside an open shadow root', () => {
      const dragged = document.createElement('div');
      const host = document.createElement('div');
      document.body.appendChild(host);
      created.push(host);
      const shadow = host.attachShadow({ mode: 'open' });

      const left = document.createElement('div');
      left.setAttribute('data-droppable-id', 'left');
      stubRect(left, { top: 0, left: 0, right: 100, bottom: 100 });
      shadow.appendChild(left);
      unregisters.push(registry.register(left, 'left', 'g'));

      const right = document.createElement('div');
      right.setAttribute('data-droppable-id', 'right');
      stubRect(right, { top: 0, left: 200, right: 300, bottom: 100 });
      shadow.appendChild(right);
      unregisters.push(registry.register(right, 'right', 'g'));

      expect(service.getDroppableById('right')).toBe(right);
      expect(service.findAdjacentDroppable('left', 'right', 'g')?.element).toBe(right);

      service.beginDragSession('g');
      expect(service.findDroppableAtPoint(250, 50, dragged, 'g')).toBe(right);
    });
  });

  describe('rect clipping by scrollable ancestor', () => {
    // Issue #23 case 3: a droppable scrolled mostly out of a clipping ancestor still
    // hit-tests over its full unclipped rect. Rects are clipped to the nearest
    // `.vdnd-scrollable` ancestor at snapshot/refresh time.
    const created: HTMLElement[] = [];

    function stubRect(el: HTMLElement, rect: Partial<DOMRect>): void {
      const full = {
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        width: 0,
        height: 0,
        x: 0,
        y: 0,
        toJSON: () => ({}),
        ...rect,
      } as DOMRect;
      el.getBoundingClientRect = () => full;
    }

    afterEach(() => {
      service.endDragSession();
      created.forEach((el) => el.remove());
      created.length = 0;
    });

    it('clips a candidate rect to its scrollable ancestor viewport', () => {
      const dragged = document.createElement('div');

      const scrollable = document.createElement('div');
      scrollable.className = 'vdnd-scrollable';
      stubRect(scrollable, { top: 100, left: 100, right: 300, bottom: 300 });
      document.body.appendChild(scrollable);
      created.push(scrollable);

      // Droppable content is taller than the scrollable viewport and scrolled so its
      // unclipped rect (top: 0) extends above the visible clip region (top: 100).
      const drop = document.createElement('div');
      drop.setAttribute('data-droppable-id', 'list');
      drop.setAttribute('data-droppable-group', 'g');
      stubRect(drop, { top: 0, left: 100, right: 300, bottom: 600 });
      scrollable.appendChild(drop);
      registerDroppable(drop);
      created.push(drop);

      service.beginDragSession('g');

      // A point inside the unclipped rect but ABOVE the scrollable viewport must miss.
      expect(service.findDroppableAtPoint(200, 50, dragged, 'g')).toBeNull();
      // A point inside the visible (clipped) region hits.
      expect(service.findDroppableAtPoint(200, 200, dragged, 'g')).toBe(drop);
      // A point inside the unclipped rect but BELOW the scrollable viewport must miss.
      expect(service.findDroppableAtPoint(200, 400, dragged, 'g')).toBeNull();
    });

    /** A `.vdnd-scrollable` viewport (100..300 on both axes) holding droppables taller than it */
    function scrollableWithLists(ids: string[]): { scrollable: HTMLElement; lists: HTMLElement[] } {
      const scrollable = document.createElement('div');
      scrollable.className = 'vdnd-scrollable';
      stubRect(scrollable, { top: 100, left: 100, right: 300, bottom: 300 });
      document.body.appendChild(scrollable);
      created.push(scrollable);
      const lists = ids.map((id, i) => {
        const list = document.createElement('div');
        list.setAttribute('data-droppable-id', id);
        list.setAttribute('data-droppable-group', 'g');
        stubRect(list, { top: 0, left: 100 + i * 100, right: 200 + i * 100, bottom: 600 });
        scrollable.appendChild(list);
        registerDroppable(list);
        created.push(list);
        return list;
      });
      return { scrollable, lists };
    }

    it('clips a droppable moved into another scroller mid-drag to that scroller', () => {
      const dragged = document.createElement('div');
      const [drop] = scrollableWithLists(['list']).lists;
      const other = document.createElement('div');
      other.className = 'vdnd-scrollable';
      stubRect(other, { top: 100, left: 400, right: 600, bottom: 300 });
      document.body.appendChild(other);
      created.push(other);
      service.beginDragSession('g');

      // Moved (by a portal, say): it keeps its registration
      other.appendChild(drop);
      stubRect(drop, { top: 0, left: 400, right: 600, bottom: 600 });
      service.invalidateDroppableRects();

      expect(service.findDroppableAtPoint(500, 200, dragged, 'g')).toBe(drop);
      expect(service.findDroppableAtPoint(500, 50, dragged, 'g')).toBeNull();
    });

    it('reads the rect of a scroller once for the lists it clips', () => {
      const dragged = document.createElement('div');
      const { scrollable, lists } = scrollableWithLists(['a', 'b']);
      const readScrollable = jest.spyOn(scrollable, 'getBoundingClientRect');

      service.beginDragSession('g');
      expect(readScrollable).toHaveBeenCalledTimes(1);
      service.invalidateDroppableRects();
      expect(service.findDroppableAtPoint(250, 200, dragged, 'g')).toBe(lists[1]);

      expect(readScrollable).toHaveBeenCalledTimes(2);
      expect(service.findDroppableAtPoint(250, 350, dragged, 'g')).toBeNull();
    });

    it('keeps clipping a droppable that leaves the page and comes back mid-drag', () => {
      // e.g. a list in a row of a virtual list, pooled and then rendered again
      const dragged = document.createElement('div');
      const { scrollable, lists } = scrollableWithLists(['list']);
      const [drop] = lists;
      service.beginDragSession('g');

      drop.remove();
      service.invalidateDroppableRects();
      service.findDroppableAtPoint(150, 200, dragged, 'g');
      scrollable.appendChild(drop);
      service.invalidateDroppableRects();

      expect(service.findDroppableAtPoint(150, 50, dragged, 'g')).toBeNull();
      expect(service.findDroppableAtPoint(150, 200, dragged, 'g')).toBe(drop);
    });

    it('clips a candidate rect to the part of its scrollable ancestor nothing covers', () => {
      const dragged = document.createElement('div');
      const { scrollable, lists } = scrollableWithLists(['list']);
      const [drop] = lists;
      // Sticky content covers 100..140 and 270..300 of the 100..300 viewport
      scrollable.setAttribute('data-scroll-inset-top', '40');
      scrollable.setAttribute('data-scroll-inset-bottom', '30');

      service.beginDragSession('g');

      expect(service.findDroppableAtPoint(150, 120, dragged, 'g')).toBeNull();
      expect(service.findDroppableAtPoint(150, 200, dragged, 'g')).toBe(drop);
      expect(service.findDroppableAtPoint(150, 285, dragged, 'g')).toBeNull();
    });

    it('clips a droppable that is the scrollable itself to the part nothing covers', () => {
      const dragged = document.createElement('div');
      const drop = document.createElement('div');
      drop.className = 'vdnd-scrollable';
      drop.setAttribute('data-droppable-id', 'list');
      drop.setAttribute('data-droppable-group', 'g');
      drop.setAttribute('data-scroll-inset-top', '40');
      stubRect(drop, { top: 100, left: 100, right: 300, bottom: 300 });
      document.body.appendChild(drop);
      registerDroppable(drop);
      created.push(drop);

      service.beginDragSession('g');

      expect(service.findDroppableAtPoint(150, 120, dragged, 'g')).toBeNull();
      expect(service.findDroppableAtPoint(150, 200, dragged, 'g')).toBe(drop);
    });

    it('clips a list in a nested scroll container to what its outer container leaves uncovered', () => {
      const dragged = document.createElement('div');
      // A page scroller whose sticky header covers 100..140, around a column scroller
      const page = document.createElement('div');
      page.className = 'vdnd-scrollable';
      page.setAttribute('data-scroll-inset-top', '40');
      stubRect(page, { top: 100, left: 100, right: 300, bottom: 300 });
      document.body.appendChild(page);
      created.push(page);
      const column = document.createElement('div');
      column.className = 'vdnd-scrollable';
      stubRect(column, { top: 100, left: 100, right: 300, bottom: 300 });
      page.appendChild(column);
      const drop = document.createElement('div');
      drop.setAttribute('data-droppable-id', 'list');
      drop.setAttribute('data-droppable-group', 'g');
      stubRect(drop, { top: 0, left: 100, right: 300, bottom: 600 });
      column.appendChild(drop);
      registerDroppable(drop);

      service.beginDragSession('g');

      expect(service.findDroppableAtPoint(150, 120, dragged, 'g')).toBeNull();
      expect(service.findDroppableAtPoint(150, 200, dragged, 'g')).toBe(drop);
    });

    it('clips a droppable to what the vdnd-virtual-scroll inside it leaves uncovered', () => {
      const dragged = document.createElement('div');
      const drop = document.createElement('div');
      drop.setAttribute('data-droppable-id', 'list');
      drop.setAttribute('data-droppable-group', 'g');
      stubRect(drop, { top: 100, left: 100, right: 300, bottom: 300 });
      const scroller = document.createElement('vdnd-virtual-scroll');
      scroller.setAttribute('data-scroll-inset-top', '40');
      stubRect(scroller, { top: 100, left: 100, right: 300, bottom: 300 });
      drop.appendChild(scroller);
      document.body.appendChild(drop);
      registerDroppable(drop);
      created.push(drop);

      service.beginDragSession('g');

      expect(service.findDroppableAtPoint(150, 120, dragged, 'g')).toBeNull();
      expect(service.findDroppableAtPoint(150, 200, dragged, 'g')).toBe(drop);
    });

    /** A droppable (100..130) in a `.vdnd-scrollable` with the given rect and insets */
    function droppableIn(
      scrollerRect: Partial<DOMRect>,
      insets: { top?: number; bottom?: number } = {},
    ): HTMLElement {
      const scroller = document.createElement('div');
      scroller.className = 'vdnd-scrollable';
      if (insets.top) scroller.setAttribute('data-scroll-inset-top', String(insets.top));
      if (insets.bottom) scroller.setAttribute('data-scroll-inset-bottom', String(insets.bottom));
      stubRect(scroller, scrollerRect);
      document.body.appendChild(scroller);
      created.push(scroller);
      const drop = document.createElement('div');
      drop.setAttribute('data-droppable-id', 'list');
      drop.setAttribute('data-droppable-group', 'g');
      stubRect(drop, { top: 100, left: 100, right: 300, bottom: 130 });
      scroller.appendChild(drop);
      registerDroppable(drop);
      return drop;
    }

    it('does not hit a droppable scrolled out of its scroll container, between the two', () => {
      const dragged = document.createElement('div');
      droppableIn({ top: 160, left: 100, right: 300, bottom: 300 });

      service.beginDragSession('g');

      expect(service.findDroppableAtPoint(150, 150, dragged, 'g')).toBeNull();
    });

    it("does not hit a droppable all behind the space covered at its scroller's top", () => {
      const dragged = document.createElement('div');
      droppableIn({ top: 100, left: 100, right: 300, bottom: 300 }, { top: 60 });

      service.beginDragSession('g');

      expect(service.findDroppableAtPoint(150, 150, dragged, 'g')).toBeNull();
    });

    it('does not hit a droppable whose scroller is covered all over', () => {
      const dragged = document.createElement('div');
      const drop = droppableIn(
        { top: 100, left: 100, right: 300, bottom: 300 },
        { top: 150, bottom: 150 },
      );
      stubRect(drop, { top: 100, left: 100, right: 300, bottom: 300 });

      service.beginDragSession('g');

      expect(service.findDroppableAtPoint(150, 200, dragged, 'g')).toBeNull();
    });

    it('does not clip when the droppable has no scrollable ancestor', () => {
      const dragged = document.createElement('div');
      const drop = document.createElement('div');
      drop.setAttribute('data-droppable-id', 'list');
      drop.setAttribute('data-droppable-group', 'g');
      stubRect(drop, { top: 0, left: 0, right: 300, bottom: 600 });
      registerDroppable(drop);
      document.body.appendChild(drop);
      created.push(drop);

      service.beginDragSession('g');
      expect(service.findDroppableAtPoint(100, 500, dragged, 'g')).toBe(drop);
    });
  });

  describe('getDroppableById', () => {
    const createdById: HTMLElement[] = [];

    function makeDroppableById(id: string, group: string): HTMLElement {
      const el = document.createElement('div');
      el.setAttribute('data-droppable-id', id);
      el.setAttribute('data-droppable-group', group);
      registerDroppable(el);
      document.body.appendChild(el);
      createdById.push(el);
      return el;
    }

    afterEach(() => {
      service.endDragSession();
      createdById.forEach((el) => el.remove());
      createdById.length = 0;
    });

    it('returns the element from session candidates when a session is active', () => {
      const drop = makeDroppableById('list-1', 'g');
      service.beginDragSession('g');

      expect(service.getDroppableById('list-1')).toBe(drop);
    });

    it('returns null when the ID is not in the session candidates', () => {
      makeDroppableById('list-1', 'g');
      service.beginDragSession('g');

      expect(service.getDroppableById('list-999')).toBeNull();
    });

    it('finds the droppable through the registry when no session is active', () => {
      const drop = makeDroppableById('list-1', 'g');

      // No session active — found through the registry.
      expect(service.getDroppableById('list-1')).toBe(drop);
    });

    it('finds a droppable with selector-sensitive characters in its ID', () => {
      const unsafeId = 'list-"quoted"\\[one]';
      const drop = makeDroppableById(unsafeId, 'g');

      expect(() => service.getDroppableById(unsafeId)).not.toThrow();
      expect(service.getDroppableById(unsafeId)).toBe(drop);
    });

    it('returns null when the element does not exist in the DOM (no session)', () => {
      expect(service.getDroppableById('nonexistent')).toBeNull();
    });
  });

  describe('findAdjacentDroppable', () => {
    const createdAdjacent: HTMLElement[] = [];

    function makeAdjacentDroppable(
      id: string,
      group: string,
      left: number,
      { top = 0, width, height }: { top?: number; width: number; height: number } = {
        width: 100,
        height: 100,
      },
      parent: HTMLElement = document.body,
    ): HTMLElement {
      const el = document.createElement('div');
      el.setAttribute('data-droppable-id', id);
      el.setAttribute('data-droppable-group', group);
      el.getBoundingClientRect = () => new DOMRect(left, top, width, height);
      registerDroppable(el);
      parent.appendChild(el);
      createdAdjacent.push(el);
      return el;
    }

    /** A droppable that is mounted but `display: none`: browsers report an all-zero rect. */
    function makeDisplayNoneDroppable(id: string, group: string): HTMLElement {
      const el = makeAdjacentDroppable(id, group, 0, { width: 0, height: 0 });
      el.style.display = 'none';
      return el;
    }

    afterEach(() => {
      createdAdjacent.forEach((el) => el.remove());
      createdAdjacent.length = 0;
    });

    it('follows DOM order even when CSS changes the visual order', () => {
      // DOM order: right, left, middle
      const right = makeAdjacentDroppable('right', 'g', 400);
      const left = makeAdjacentDroppable('left', 'g', 0);
      makeAdjacentDroppable('middle', 'g', 200);

      expect(service.findAdjacentDroppable('left', 'left', 'g')?.element).toBe(right);
      expect(service.findAdjacentDroppable('middle', 'left', 'g')?.element).toBe(left);
    });

    it('returns null past either end of the row', () => {
      makeAdjacentDroppable('left', 'g', 0);
      makeAdjacentDroppable('right', 'g', 200);

      expect(service.findAdjacentDroppable('left', 'left', 'g')).toBeNull();
      expect(service.findAdjacentDroppable('right', 'right', 'g')).toBeNull();
    });

    describe('on a board wrapped into rows', () => {
      /** Press the same arrow key from `from` until it leads nowhere */
      const visit = (from: string, direction: 'left' | 'right'): string[] => {
        const visited = [from];
        for (
          let next = service.findAdjacentDroppable(from, direction, 'g');
          next;
          next = service.findAdjacentDroppable(next.id, direction, 'g')
        ) {
          visited.push(next.id);
        }
        return visited;
      };

      const makeRows = (rows: string[][]): void =>
        rows.forEach((ids, row) =>
          ids.forEach((id, column) =>
            makeAdjacentDroppable(id, 'g', column * 200, {
              top: row * 120,
              width: 180,
              height: 100,
            }),
          ),
        );

      it('goes on in the next row past the end of one', () => {
        makeRows([
          ['a', 'b', 'c'],
          ['d', 'e'],
        ]);

        expect(visit('a', 'right')).toEqual(['a', 'b', 'c', 'd', 'e']);
        expect(visit('e', 'left')).toEqual(['e', 'd', 'c', 'b', 'a']);
      });

      it('uses ArrowLeft to advance in DOM order on a right-to-left page', () => {
        makeRows([
          ['a', 'b', 'c'],
          ['d', 'e', 'f'],
        ]);
        // Browsers inherit it from the page, jsdom doesn't
        createdAdjacent.forEach((el) => (el.style.direction = 'rtl'));

        expect(visit('a', 'left')).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
        expect(visit('f', 'right')).toEqual(['f', 'e', 'd', 'c', 'b', 'a']);
      });
    });

    it('ignores droppables from other groups', () => {
      makeAdjacentDroppable('left', 'g', 0);
      makeAdjacentDroppable('foreign', 'other', 100);
      const right = makeAdjacentDroppable('right', 'g', 200);

      expect(service.findAdjacentDroppable('left', 'right', 'g')?.element).toBe(right);
    });

    it('finds adjacent droppables when the group contains selector-sensitive characters', () => {
      const group = 'group-"quoted"\\[one]';
      makeAdjacentDroppable('left', group, 0);
      const right = makeAdjacentDroppable('right', group, 200);

      expect(() => service.findAdjacentDroppable('left', 'right', group)).not.toThrow();
      expect(service.findAdjacentDroppable('left', 'right', group)?.element).toBe(right);
    });

    describe('hidden droppables', () => {
      it('skips a display: none droppable in both directions', () => {
        const left = makeAdjacentDroppable('left', 'g', 100);
        // Sorts at x = 0 (all-zero rect), so it would be the left neighbour of `left`
        makeDisplayNoneDroppable('hidden', 'g');
        const right = makeAdjacentDroppable('right', 'g', 300);

        expect(service.findAdjacentDroppable('left', 'left', 'g')).toBeNull();
        expect(service.findAdjacentDroppable('right', 'left', 'g')?.element).toBe(left);
        expect(service.findAdjacentDroppable('left', 'right', 'g')?.element).toBe(right);
      });

      it('skips a visibility: hidden droppable in both directions', () => {
        const left = makeAdjacentDroppable('left', 'g', 0);
        const hidden = makeAdjacentDroppable('hidden', 'g', 200);
        hidden.style.visibility = 'hidden';
        const right = makeAdjacentDroppable('right', 'g', 400);

        expect(service.findAdjacentDroppable('left', 'right', 'g')?.element).toBe(right);
        expect(service.findAdjacentDroppable('right', 'left', 'g')?.element).toBe(left);
      });

      it('skips a droppable inside a visibility: hidden ancestor', () => {
        makeAdjacentDroppable('left', 'g', 0);
        const panel = document.createElement('div');
        panel.style.visibility = 'hidden';
        document.body.appendChild(panel);
        createdAdjacent.push(panel);
        makeAdjacentDroppable('hidden', 'g', 200, { width: 100, height: 100 }, panel);
        const right = makeAdjacentDroppable('right', 'g', 400);

        expect(service.findAdjacentDroppable('left', 'right', 'g')?.element).toBe(right);
      });

      it('skips a droppable that checkVisibility() reports as not visible', () => {
        makeAdjacentDroppable('left', 'g', 0);
        const hidden = makeAdjacentDroppable('hidden', 'g', 200);
        // jsdom lacks checkVisibility(); browsers have it (content-visibility, ancestors, ...)
        const checkVisibility = jest.fn(() => false);
        Object.assign(hidden, { checkVisibility });
        const right = makeAdjacentDroppable('right', 'g', 400);

        expect(service.findAdjacentDroppable('left', 'right', 'g')?.element).toBe(right);
        expect(checkVisibility).toHaveBeenCalledWith({ visibilityProperty: true });
      });

      it('skips a collapsed (zero-size) droppable', () => {
        makeAdjacentDroppable('left', 'g', 0);
        makeAdjacentDroppable('collapsed-width', 'g', 200, { width: 0, height: 100 });
        makeAdjacentDroppable('collapsed-height', 'g', 300, { width: 100, height: 0 });
        const right = makeAdjacentDroppable('right', 'g', 500);

        expect(service.findAdjacentDroppable('left', 'right', 'g')?.element).toBe(right);
      });

      it('returns null when the only neighbour is hidden', () => {
        makeAdjacentDroppable('left', 'g', 0);
        const hidden = makeAdjacentDroppable('hidden', 'g', 200);
        hidden.style.visibility = 'hidden';

        expect(service.findAdjacentDroppable('left', 'right', 'g')).toBeNull();
      });

      it('still reaches the neighbours of a hidden current droppable', () => {
        // The drag's current list became hidden mid-drag: the drag must be able to leave it.
        const left = makeAdjacentDroppable('left', 'g', 0);
        const current = makeAdjacentDroppable('current', 'g', 200);
        current.style.visibility = 'hidden';
        const right = makeAdjacentDroppable('right', 'g', 400);

        expect(service.findAdjacentDroppable('current', 'left', 'g')?.element).toBe(left);
        expect(service.findAdjacentDroppable('current', 'right', 'g')?.element).toBe(right);
      });

      it('still reaches a neighbour of a display: none current droppable', () => {
        makeDisplayNoneDroppable('current', 'g');
        const right = makeAdjacentDroppable('right', 'g', 200);

        expect(service.findAdjacentDroppable('current', 'right', 'g')?.element).toBe(right);
      });
    });
  });

  describe('disabled droppable filtering', () => {
    const createdDisabled: HTMLElement[] = [];

    function stub(el: HTMLElement, rect: Partial<DOMRect>): void {
      el.getBoundingClientRect = () =>
        ({
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          width: 0,
          height: 0,
          x: 0,
          y: 0,
          toJSON: () => ({}),
          ...rect,
        }) as DOMRect;
    }

    function make(
      id: string,
      group: string,
      rect: Partial<DOMRect>,
      disabled = false,
    ): HTMLElement {
      const el = document.createElement('div');
      el.setAttribute('data-droppable-id', id);
      el.setAttribute('data-droppable-group', group);
      if (disabled) {
        el.setAttribute('data-droppable-disabled', 'true');
      }
      stub(el, rect);
      registerDroppable(el);
      document.body.appendChild(el);
      createdDisabled.push(el);
      return el;
    }

    afterEach(() => {
      service.endDragSession();
      createdDisabled.forEach((el) => el.remove());
      createdDisabled.length = 0;
    });

    it('excludes a disabled droppable from hit-test candidates (treated as no target)', () => {
      const dragged = document.createElement('div');
      make('disabled-list', 'g', { top: 100, left: 100, right: 300, bottom: 400 }, true);

      service.beginDragSession('g');
      expect(service.findDroppableAtPoint(200, 250, dragged, 'g')).toBeNull();
    });

    it('excludes a droppable that becomes disabled during an active drag session', () => {
      const dragged = document.createElement('div');
      const drop = make('list', 'g', { top: 100, left: 100, right: 300, bottom: 400 });

      service.beginDragSession('g');
      expect(service.findDroppableAtPoint(200, 250, dragged, 'g')).toBe(drop);

      // Consumer disables it mid-drag (e.g. from a (dragStart) handler, which fires
      // AFTER the candidate snapshot is captured). It must stop being a target.
      drop.setAttribute('data-droppable-disabled', 'true');
      expect(service.findDroppableAtPoint(200, 250, dragged, 'g')).toBeNull();
    });

    it('includes a droppable that becomes enabled during an active drag session', () => {
      const dragged = document.createElement('div');
      const drop = make('list', 'g', { top: 100, left: 100, right: 300, bottom: 400 }, true);

      service.beginDragSession('g');
      expect(service.findDroppableAtPoint(200, 250, dragged, 'g')).toBeNull();

      // Consumer re-enables it mid-drag — it must become targetable again.
      drop.removeAttribute('data-droppable-disabled');
      expect(service.findDroppableAtPoint(200, 250, dragged, 'g')).toBe(drop);
    });

    it('a disabled droppable does not occlude an enabled one it overlaps', () => {
      const dragged = document.createElement('div');
      const enabled = make('enabled', 'g', { top: 0, left: 0, right: 300, bottom: 300 });
      // Later in document order (would win the painter-order tie-break) but disabled.
      make('disabled', 'g', { top: 50, left: 50, right: 350, bottom: 350 }, true);

      service.beginDragSession('g');
      expect(service.findDroppableAtPoint(100, 100, dragged, 'g')).toBe(enabled);
    });

    it('excludes disabled droppables on the one-shot (no-session) path', () => {
      const dragged = document.createElement('div');
      make('disabled-list', 'g', { top: 100, left: 100, right: 300, bottom: 400 }, true);

      expect(service.findDroppableAtPoint(200, 250, dragged, 'g')).toBeNull();
    });

    it('skips a disabled droppable during adjacent (cross-list) navigation', () => {
      make('left', 'g', { top: 0, left: 0, right: 100, bottom: 100 });
      make('middle', 'g', { top: 0, left: 200, right: 300, bottom: 100 }, true);
      const right = make('right', 'g', { top: 0, left: 400, right: 500, bottom: 100 });

      const result = service.findAdjacentDroppable('left', 'right', 'g');
      expect(result?.id).toBe('right');
      expect(result?.element).toBe(right);
    });

    it('returns null when the only adjacent droppable is disabled', () => {
      make('left', 'g', { top: 0, left: 0, right: 100, bottom: 100 });
      make('right', 'g', { top: 0, left: 200, right: 300, bottom: 100 }, true);

      expect(service.findAdjacentDroppable('left', 'right', 'g')).toBeNull();
    });

    it('navigates out of a disabled current container to an enabled neighbour', () => {
      // The current container was disabled mid-drag (keyboard drag). Navigation must still
      // be able to escape it toward an enabled neighbour rather than trapping the drag.
      make('current', 'g', { top: 0, left: 0, right: 100, bottom: 100 }, true);
      const right = make('right', 'g', { top: 0, left: 200, right: 300, bottom: 100 });

      const result = service.findAdjacentDroppable('current', 'right', 'g');
      expect(result?.id).toBe('right');
      expect(result?.element).toBe(right);
    });

    it('reports whether a droppable can take a drop by id via canDropIntoById', () => {
      make('enabled', 'g', { top: 0, left: 0, right: 100, bottom: 100 });
      make('off', 'g', { top: 0, left: 200, right: 300, bottom: 100 }, true);
      make('invisible', 'g', { top: 0, left: 400, right: 500, bottom: 100 }).style.visibility =
        'hidden';
      // display: none: jsdom lacks checkVisibility(), which browsers report it with
      Object.assign(make('undisplayed', 'g', { top: 0, left: 600, right: 700, bottom: 100 }), {
        checkVisibility: () => false,
      });

      expect(service.canDropIntoById('enabled')).toBe(true);
      expect(service.canDropIntoById('off')).toBe(false);
      expect(service.canDropIntoById('invisible')).toBe(false);
      expect(service.canDropIntoById('undisplayed')).toBe(false);
      expect(service.canDropIntoById('nonexistent')).toBe(false);
    });

    it('reports a droppable as disabled by id via isDroppableDisabledById', () => {
      make('enabled', 'g', { top: 0, left: 0, right: 100, bottom: 100 });
      make('off', 'g', { top: 0, left: 200, right: 300, bottom: 100 }, true);

      expect(service.isDroppableDisabledById('off')).toBe(true);
      expect(service.isDroppableDisabledById('enabled')).toBe(false);
      // A missing droppable is treated as not a valid target.
      expect(service.isDroppableDisabledById('nonexistent')).toBe(true);
    });
  });

  describe('open shadow roots', () => {
    const created: HTMLElement[] = [];

    function stubRect(el: HTMLElement, rect: Partial<DOMRect>): void {
      const full = {
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        width: 0,
        height: 0,
        x: 0,
        y: 0,
        toJSON: () => ({}),
        ...rect,
      } as DOMRect;
      el.getBoundingClientRect = () => full;
    }

    /** An element with an open shadow root, appended to `parent` (the body by default). */
    function shadowHost(parent: HTMLElement = document.body): {
      host: HTMLElement;
      root: ShadowRoot;
    } {
      const host = document.createElement('div');
      parent.appendChild(host);
      if (parent === document.body) {
        created.push(host);
      }
      return { host, root: host.attachShadow({ mode: 'open' }) };
    }

    function droppableEl(id: string, group = 'g'): HTMLElement {
      const el = document.createElement('div');
      el.setAttribute('data-droppable-id', id);
      el.setAttribute('data-droppable-group', group);
      return el;
    }

    afterEach(() => {
      service.endDragSession();
      created.forEach((el) => el.remove());
      created.length = 0;
    });

    it('finds the droppable parent of an element inside a shadow root it contains', () => {
      const list = droppableEl('list');
      document.body.appendChild(list);
      created.push(list);
      const { root } = shadowHost(list);
      const item = document.createElement('div');
      item.setAttribute('data-draggable-id', 'item');
      root.appendChild(item);

      expect(service.getDroppableParent(item, 'g')).toBe(list);
    });

    it('finds the draggable host of an element inside its shadow root', () => {
      const { host, root } = shadowHost();
      host.setAttribute('data-draggable-id', 'card');
      const inner = document.createElement('span');
      root.appendChild(inner);

      expect(service.getDraggableParent(inner)).toBe(host);
    });

    it('stops at the page root when walking out of shadow roots', () => {
      const { root } = shadowHost();
      const inner = document.createElement('span');
      root.appendChild(inner);

      expect(service.getDraggableParent(inner)).toBeNull();
      expect(service.getDroppableParent(inner, 'g')).toBeNull();
    });

    it('finds the draggable at a point inside an open shadow root', () => {
      const { host, root } = shadowHost();
      const item = document.createElement('div');
      item.setAttribute('data-draggable-id', 'item');
      const label = document.createElement('span');
      item.appendChild(label);
      root.appendChild(item);
      const dragged = document.createElement('div');

      // jsdom has no layout: stub the hit-test of the document (which returns the shadow host)
      // and of the shadow root (which returns the element under the point inside it)
      const original = document.elementFromPoint;
      document.elementFromPoint = jest.fn(() => host);
      (root as unknown as { elementFromPoint: () => Element }).elementFromPoint = jest.fn(
        () => label,
      );
      try {
        expect(service.findDraggableAtPoint(10, 10, dragged)).toBe(item);
      } finally {
        document.elementFromPoint = original;
      }
    });

    it('stops looking into shadow roots whose hit-tests point back at each other', () => {
      const first = shadowHost();
      first.host.setAttribute('data-draggable-id', 'first');
      const second = shadowHost();
      const dragged = document.createElement('div');
      const stub = (root: ShadowRoot, element: Element): void => {
        (root as unknown as { elementFromPoint: () => Element }).elementFromPoint = () => element;
      };
      stub(first.root, second.host);
      stub(second.root, first.host);

      const original = document.elementFromPoint;
      document.elementFromPoint = jest.fn(() => first.host);
      try {
        // Ends on the last element it reached (second's host) instead of looping
        expect(service.findDraggableAtPoint(10, 10, dragged)).toBeNull();
      } finally {
        document.elementFromPoint = original;
      }
    });

    it('clips a droppable inside a shadow root to a scrollable ancestor outside it', () => {
      const dragged = document.createElement('div');
      const scrollable = document.createElement('div');
      scrollable.className = 'vdnd-scrollable';
      stubRect(scrollable, { top: 100, left: 100, right: 300, bottom: 300 });
      document.body.appendChild(scrollable);
      created.push(scrollable);

      const { root } = shadowHost(scrollable);
      const list = droppableEl('list');
      stubRect(list, { top: 0, left: 100, right: 300, bottom: 600 });
      root.appendChild(list);
      registerDroppable(list);

      service.beginDragSession('g');

      expect(service.findDroppableAtPoint(200, 50, dragged, 'g')).toBeNull();
      expect(service.findDroppableAtPoint(200, 200, dragged, 'g')).toBe(list);
    });

    /**
     * A list with a moving rect (`top`) inside a scroller in an open shadow root, nested in a
     * second open shadow root. Scrolling the scroller moves the list without resizing it.
     */
    function listInNestedShadowScroller(id: string): {
      list: HTMLElement;
      scroller: HTMLElement;
      roots: ShadowRoot[];
      moveTo: (top: number) => void;
    } {
      const outer = shadowHost();
      const inner = shadowHost(outer.root as unknown as HTMLElement);
      const scroller = document.createElement('div');
      inner.root.appendChild(scroller);
      const list = droppableEl(id);
      scroller.appendChild(list);
      let top = 0;
      list.getBoundingClientRect = () =>
        ({ top, left: 0, right: 100, bottom: top + 100, width: 100, height: 100 }) as DOMRect;
      registerDroppable(list);
      return { list, scroller, roots: [outer.root, inner.root], moveTo: (t) => (top = t) };
    }

    it('re-reads the rects after a scroll inside a shadow root during a drag', () => {
      const dragged = document.createElement('div');
      const { list, scroller, moveTo } = listInNestedShadowScroller('list');
      service.beginDragSession('g');
      expect(service.findDroppableAtPoint(50, 50, dragged, 'g')).toBe(list);

      // Scroll events don't cross the shadow boundary, so no window listener sees this one
      moveTo(-200);
      scroller.dispatchEvent(new Event('scroll'));

      expect(service.findDroppableAtPoint(50, 50, dragged, 'g')).toBeNull();
    });

    it('re-reads the rects after a scroll inside the shadow root of a list added mid-drag', () => {
      const dragged = document.createElement('div');
      service.beginDragSession('g');
      const { list, scroller, moveTo } = listInNestedShadowScroller('late');
      expect(service.findDroppableAtPoint(50, 50, dragged, 'g')).toBe(list);

      moveTo(-200);
      scroller.dispatchEvent(new Event('scroll'));

      expect(service.findDroppableAtPoint(50, 50, dragged, 'g')).toBeNull();
    });

    it('re-reads the rects after a scroll in a shadow-root scroller the list is slotted into', () => {
      const dragged = document.createElement('div');
      // A "scroll area" web component: its scroller lives in its shadow root, the list is slotted
      const { host, root } = shadowHost();
      const scroller = document.createElement('div');
      scroller.appendChild(document.createElement('slot'));
      root.appendChild(scroller);
      const list = droppableEl('slotted');
      host.appendChild(list);
      let top = 0;
      list.getBoundingClientRect = () =>
        ({ top, left: 0, right: 100, bottom: top + 100, width: 100, height: 100 }) as DOMRect;
      registerDroppable(list);
      expect(list.assignedSlot).not.toBeNull();

      service.beginDragSession('g');
      expect(service.findDroppableAtPoint(50, 50, dragged, 'g')).toBe(list);

      top = -200;
      scroller.dispatchEvent(new Event('scroll'));

      expect(service.findDroppableAtPoint(50, 50, dragged, 'g')).toBeNull();
    });

    it('listens for scroll on each shadow root of the candidates once, and stops at session end', () => {
      const first = listInNestedShadowScroller('first');
      // A second list in the same shadow roots
      const second = droppableEl('second');
      first.scroller.appendChild(second);
      registerDroppable(second);
      const added = first.roots.map((root) => jest.spyOn(root, 'addEventListener'));
      const removed = first.roots.map((root) => jest.spyOn(root, 'removeEventListener'));

      service.beginDragSession('g');
      for (const spy of added) {
        const scrollCalls = spy.mock.calls.filter(([type]) => type === 'scroll');
        expect(scrollCalls).toEqual([
          ['scroll', expect.any(Function), { capture: true, passive: true }],
        ]);
      }

      service.endDragSession();
      first.roots.forEach((_, i) => {
        const listener = added[i].mock.calls.find(([type]) => type === 'scroll')![1];
        expect(removed[i]).toHaveBeenCalledWith('scroll', listener, { capture: true });
      });
    });

    it('hit-tests a droppable nested in a shadow root inside another droppable as the inner one', () => {
      const dragged = document.createElement('div');
      const outer = droppableEl('outer');
      stubRect(outer, { top: 0, left: 0, right: 400, bottom: 400 });
      document.body.appendChild(outer);
      created.push(outer);
      const { root } = shadowHost(outer);
      const inner = droppableEl('inner');
      stubRect(inner, { top: 100, left: 100, right: 200, bottom: 200 });
      root.appendChild(inner);
      // Inner registers first (a child renders before its parent registers)
      registerDroppable(inner);
      registerDroppable(outer);

      // Browsers order nodes of different trees (a shadow tree and the page) arbitrarily, only
      // consistently; jsdom happens to order them by page position. Order shadow trees first
      // (wrong) so only a comparison within one tree can find the inner droppable.
      const original = Node.prototype.compareDocumentPosition;
      const spy = jest
        .spyOn(Node.prototype, 'compareDocumentPosition')
        .mockImplementation(function (this: Node, other: Node) {
          if (this.getRootNode() === other.getRootNode()) {
            return original.call(this, other);
          }
          const order =
            this.getRootNode() instanceof ShadowRoot
              ? Node.DOCUMENT_POSITION_FOLLOWING
              : Node.DOCUMENT_POSITION_PRECEDING;
          return (
            Node.DOCUMENT_POSITION_DISCONNECTED |
            Node.DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC |
            order
          );
        });
      try {
        service.beginDragSession('g');

        expect(service.findDroppableAtPoint(150, 150, dragged, 'g')).toBe(inner);
        expect(service.findDroppableAtPoint(50, 50, dragged, 'g')).toBe(outer);
      } finally {
        spy.mockRestore();
      }
    });
  });
});
