import { onTestFinished, type Mock } from 'vitest';
import { ChangeDetectionStrategy, Component, signal, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { VdndVirtualContent } from '../components/virtual-content.component';
import { VdndVirtualViewport } from '../components/virtual-viewport.component';
import { VdndContentHeader } from '../directives/content-header.directive';
import { VdndDraggable } from '../directives/draggable.directive';
import { VdndDroppable } from '../directives/droppable.directive';
import { VdndScrollable } from '../directives/scrollable.directive';
import { VdndVirtualFor } from '../directives/virtual-for.directive';
import type { CursorPosition, GrabOffset } from '../models/drag-drop.models';
import type { VirtualScrollStrategy } from '../models/virtual-scroll-strategy';
import { DragIndexCalculatorService } from './drag-index-calculator.service';
import { DragStateService } from './drag-state.service';
import { useListOfRows, VIRTUAL_LISTS } from './keyboard-drag-lists.harness';
import { PositionCalculatorService } from './position-calculator.service';
import { FixedHeightStrategy } from '../strategies/fixed-height.strategy';
import { DynamicHeightStrategy } from '../strategies/dynamic-height.strategy';

class MockStrategy implements VirtualScrollStrategy {
  readonly #version = signal(0);
  readonly version = this.#version.asReadonly();
  readonly #itemCount: number;
  readonly #itemHeight: number;
  readonly #heights: number[] | null;

  constructor(
    private readonly offsetMap: number[],
    private readonly indexAtOffset: (offset: number) => number,
    itemCount?: number,
    itemHeight?: number,
    heights?: number[],
  ) {
    this.#itemCount = itemCount ?? Math.max(0, offsetMap.length - 1);
    this.#itemHeight = itemHeight ?? 50;
    this.#heights = heights ?? null;
  }

  getTotalHeight(itemCount: number): number {
    return itemCount * 50;
  }

  getFirstVisibleIndex(scrollTop: number): number {
    return Math.floor(scrollTop / 50);
  }

  getVisibleCount(startIndex: number, containerHeight: number): number {
    void startIndex;
    return Math.ceil(containerHeight / 50);
  }

  getOffsetForIndex(index: number): number {
    return this.offsetMap[index] ?? this.offsetMap[this.offsetMap.length - 1] ?? 0;
  }

  getItemHeight(index: number): number {
    if (this.#heights && index >= 0 && index < this.#heights.length) {
      return this.#heights[index];
    }
    return this.#itemHeight;
  }

  setMeasuredHeight(key: unknown, height: number): void {
    void key;
    void height;
    // no-op for mock
  }

  setItemKeys(keys: unknown[]): void {
    void keys;
    // no-op for mock
  }

  setExcludedIndex(index: number | null): void {
    void index;
    // no-op for mock
  }

  findIndexAtOffset(offset: number): number {
    return this.indexAtOffset(offset);
  }

  getItemCount(): number {
    return this.#itemCount;
  }
}

describe('DragIndexCalculatorService', () => {
  let service: DragIndexCalculatorService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [DragIndexCalculatorService, PositionCalculatorService],
    });
    service = TestBed.inject(DragIndexCalculatorService);
  });

  /** The vdnd-virtual-viewport that scrolls a list's rows, at the top of the page */
  function createViewportElement(height: number): HTMLElement {
    const viewport = document.createElement('vdnd-virtual-viewport');
    viewport.setAttribute('data-virtual-viewport', '');
    vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, height));
    return viewport;
  }

  /** A droppable around the viewport that scrolls its rows, as a board's column is */
  function createColumn(id: string, height = 500): { column: HTMLElement; viewport: HTMLElement } {
    const column = document.createElement('div');
    column.setAttribute('data-droppable-id', id);
    column.setAttribute('data-droppable-group', 'test-group');
    vi.spyOn(column, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, height));
    const viewport = createViewportElement(height);
    column.appendChild(viewport);
    return { column, viewport };
  }

  function createDroppable(id: string, itemCount = 5, constrained = false): HTMLElement {
    const droppable = document.createElement('div');
    droppable.setAttribute('data-droppable-id', id);
    droppable.setAttribute('data-droppable-group', 'test-group');
    if (constrained) {
      droppable.setAttribute('data-constrain-to-container', '');
    }

    for (let i = 0; i < itemCount; i++) {
      const child = document.createElement('div');
      child.setAttribute('data-draggable-id', `item-${i}`);
      droppable.appendChild(child);
    }

    vi.spyOn(droppable, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      width: 300,
      height: 500,
      top: 0,
      right: 300,
      bottom: 500,
      left: 0,
      toJSON: () => ({}),
    } as DOMRect);

    return droppable;
  }

  function calculateIndex(args: {
    strategy: VirtualScrollStrategy;
    position: CursorPosition;
    grabOffset: GrabOffset | null;
    draggedItemHeight: number;
    sourceDroppableId: string | null;
    sourceIndex: number | null;
    itemCount?: number;
    constrained?: boolean;
  }): number {
    const droppable = createDroppable('list-1', args.itemCount ?? 5, args.constrained ?? false);
    service.registerStrategy('list-1', args.strategy);

    return service.calculatePlaceholderIndex({
      droppableElement: droppable,
      position: args.position,
      grabOffset: args.grabOffset,
      draggedItemHeight: args.draggedItemHeight,
      sourceDroppableId: args.sourceDroppableId,
      sourceIndex: args.sourceIndex,
    });
  }

  it('applies same-list +1 when strategy does not yet exclude source index', () => {
    const strategy = new MockStrategy([0, 50, 100, 150, 200, 250], (offset) =>
      Math.floor(offset / 50),
    );

    const index = calculateIndex({
      strategy,
      position: { x: 10, y: 100 }, // center = 125 -> visual index 2
      grabOffset: null,
      draggedItemHeight: 50,
      sourceDroppableId: 'list-1',
      sourceIndex: 1,
    });

    expect(index).toBe(3);
  });

  it('does not double-adjust when strategy already excludes source index', () => {
    const strategy = new MockStrategy([0, 50, 50, 100, 150, 200], (offset) => {
      if (offset < 50) return 0;
      if (offset < 100) return 2;
      if (offset < 150) return 3;
      if (offset < 200) return 4;
      return 5;
    });

    const index = calculateIndex({
      strategy,
      position: { x: 10, y: 100 }, // center = 125 -> logical index 3
      grabOffset: null,
      draggedItemHeight: 50,
      sourceDroppableId: 'list-1',
      sourceIndex: 1,
    });

    expect(index).toBe(3);
  });

  it('allows constrained drag with tall preview to drop at top and bottom edges', () => {
    const strategy = new MockStrategy(
      [0, 50, 100, 150, 200, 250, 300, 350, 400, 450, 500, 550, 600],
      (offset) => Math.floor(offset / 50),
    );
    const draggedItemHeight = 240;
    const grabOffset = { x: 20, y: 120 };

    const topIndex = calculateIndex({
      strategy,
      position: { x: 20, y: 121 }, // clamped top: preview top = 1px
      grabOffset,
      draggedItemHeight,
      sourceDroppableId: null,
      sourceIndex: null,
      itemCount: 12,
      constrained: true,
    });

    const bottomIndex = calculateIndex({
      strategy,
      position: { x: 20, y: 379 }, // clamped bottom: preview bottom = 499px
      grabOffset,
      draggedItemHeight,
      sourceDroppableId: null,
      sourceIndex: null,
      itemCount: 12,
      constrained: true,
    });

    expect(topIndex).toBe(0);
    expect(bottomIndex).toBe(12);
  });

  it('uses edge snapping in constrained mode so tall items can reach first slot', () => {
    const itemHeight = 65;
    const offsets = [0, 65, 130, 195, 260, 325, 390, 455, 520, 585, 650, 715, 780];
    const strategy = new MockStrategy(
      offsets,
      (offset) => Math.floor(offset / itemHeight),
      undefined,
      65,
    );
    const draggedItemHeight = 130;
    const grabOffset = { x: 20, y: 65 };

    // When clamped at container top, preview top ≈ 1px from container edge.
    // Edge snapping detects this and overrides to index 0.
    const index = calculateIndex({
      strategy,
      position: { x: 20, y: 66 }, // clamped to top: previewTop = 1
      grabOffset,
      draggedItemHeight,
      sourceDroppableId: null,
      sourceIndex: null,
      itemCount: 12,
      constrained: true,
    });

    expect(index).toBe(0);
  });

  it('snaps to the edges of the part of a constrained list that nothing pinned over it covers', () => {
    const strategy = new MockStrategy(
      [0, 50, 100, 150, 200, 250, 300, 350, 400, 450, 500, 550, 600],
      (offset) => Math.floor(offset / 50),
    );
    // The list is its own vdndScrollable: a sticky header covers its top 100px of 500, a sticky
    // footer its bottom 60px
    const droppable = createDroppable('list-1', 12, true);
    droppable.setAttribute('data-scroll-inset-top', '100');
    droppable.setAttribute('data-scroll-inset-bottom', '60');
    service.registerStrategy('list-1', strategy);
    const indexAt = (y: number): number =>
      service.calculatePlaceholderIndex({
        droppableElement: droppable,
        position: { x: 20, y },
        grabOffset: { x: 20, y: 120 },
        draggedItemHeight: 240,
        sourceDroppableId: null,
        sourceIndex: null,
      });

    // Clamped below the header: preview top 101
    expect(indexAt(221)).toBe(0);
    // Clamped above the footer: preview bottom 439
    expect(indexAt(319)).toBe(12);
  });

  it('snaps to the end near the bottom edge of the part of the list nothing covers', () => {
    // 8 rows of 50px fill 0..400 of a 500px list whose bottom 100px a sticky footer covers
    const strategy = new MockStrategy([0, 50, 100, 150, 200, 250, 300, 350, 400], (offset) =>
      Math.floor(offset / 50),
    );
    const droppable = createDroppable('list-1', 8);
    droppable.setAttribute('data-scroll-inset-bottom', '100');
    service.registerStrategy('list-1', strategy);

    const index = service.calculatePlaceholderIndex({
      droppableElement: droppable,
      // Preview 360..410: its center (385) is 15px above the footer, over the last row
      position: { x: 20, y: 360 },
      grabOffset: { x: 20, y: 0 },
      draggedItemHeight: 50,
      sourceDroppableId: null,
      sourceIndex: null,
    });

    expect(index).toBe(8);
  });

  it('snaps to the top of the part of a constrained column its rows are not covered in', () => {
    // A header overlaid on the rows covers 100px of the viewport, whose rows start below it. The
    // first one is only 20px tall: the probe, half a row below the preview's top, is past it
    const { column, viewport } = createColumn('list-1');
    column.setAttribute('data-constrain-to-container', '');
    viewport.setAttribute('data-scroll-inset-top', '100');
    viewport.setAttribute('data-content-offset', '100');
    service.registerStrategy(
      'list-1',
      new MockStrategy([0, 20, 70, 120, 170, 220, 270, 320, 370, 420, 470, 520, 570], (offset) =>
        offset < 20 ? 0 : 1 + Math.floor((offset - 20) / 50),
      ),
      { itemHeight: () => 50 },
    );
    const indexAt = (y: number): number =>
      service.calculatePlaceholderIndex({
        droppableElement: column,
        position: { x: 20, y },
        grabOffset: { x: 20, y: 120 },
        draggedItemHeight: 240,
        sourceDroppableId: null,
        sourceIndex: null,
      });

    // Clamped below the header: preview top 101
    expect(indexAt(221)).toBe(0);
    // 3px further down it is not at that edge
    expect(indexAt(224)).toBe(1);
  });

  describe('revealSlot', () => {
    /** A vdnd-virtual-viewport (0..300) whose rows start 80px down, scrolled to `scrollTop` */
    function createViewport(scrollTop: number): HTMLElement {
      const viewport = document.createElement('div');
      viewport.setAttribute('data-droppable-id', 'list-1');
      viewport.setAttribute('data-virtual-viewport', '');
      viewport.setAttribute('data-content-offset', '80');
      viewport.setAttribute('data-scroll-inset-top', '40');
      viewport.setAttribute('data-scroll-inset-bottom', '30');
      viewport.getBoundingClientRect = () => new DOMRect(0, 0, 300, 300);
      viewport.style.cssText = 'height:300px; overflow:auto';
      const spacer = document.createElement('div');
      spacer.style.height = '5080px';
      viewport.append(spacer);
      document.body.append(viewport);
      onTestFinished(() => viewport.remove());
      viewport.scrollTop = scrollTop;
      service.registerStrategy(
        'list-1',
        new MockStrategy(
          Array.from({ length: 101 }, (_, i) => i * 50),
          (offset) => Math.floor(offset / 50),
        ),
      );
      return viewport;
    }

    it('should scroll a slot above the uncovered part down to its top edge', () => {
      const viewport = createViewport(1000);

      service.revealSlot(viewport, 10, 50);

      // Row 10 starts 500px into the rows, 580px into the viewport: 40px below its top
      expect(viewport.scrollTop).toBe(580 - 40);
    });

    it('should scroll a slot below the uncovered part up to its bottom edge', () => {
      const viewport = createViewport(0);

      service.revealSlot(viewport, 10, 50);

      // The slot ends 630px into the viewport; 270px show above the 30px covered at the bottom
      expect(viewport.scrollTop).toBe(630 - 270);
    });

    it('should leave a slot that shows in full where it is', () => {
      const viewport = createViewport(500);

      service.revealSlot(viewport, 10, 50);

      expect(viewport.scrollTop).toBe(500);
    });

    describe('in a list of plain rows', () => {
      // A 300px scroll container (0..300) holding a list of 20 rows of 50px, laid out from its
      // scroll position (no strategy: the rows are all rendered)
      let scroller: HTMLElement;
      let list: HTMLElement;
      let rows: HTMLElement[];

      beforeEach(() => {
        scroller = document.createElement('div');
        scroller.style.overflowY = 'auto';
        scroller.getBoundingClientRect = () => new DOMRect(0, 0, 300, 300);
        let scrollTop = 0;
        Object.defineProperty(scroller, 'scrollHeight', { value: 1100 });
        Object.defineProperty(scroller, 'clientHeight', { value: 300 });
        Object.defineProperty(scroller, 'scrollTop', {
          get: () => scrollTop,
          set: (value: number) => (scrollTop = Math.max(0, Math.min(value, 800))),
        });
        list = document.createElement('div');
        list.setAttribute('data-droppable-id', 'plain');
        scroller.appendChild(list);
        rows = Array.from({ length: 20 }, (_, i) => {
          const row = document.createElement('div');
          row.setAttribute('data-draggable-id', `row-${i}`);
          row.getBoundingClientRect = () => new DOMRect(0, i * 50 - scroller.scrollTop, 300, 50);
          list.appendChild(row);
          return row;
        });
        document.body.appendChild(scroller);
      });

      afterEach(() => scroller.remove());

      it('should scroll a slot below the visible part up to its bottom edge', () => {
        // The slot before row 11: 550..600
        service.revealSlot(list, 11, 50);

        expect(scroller.scrollTop).toBe(600 - 300);
      });

      it('should scroll a slot above the visible part down below the space covered at the top', () => {
        scroller.setAttribute('data-scroll-inset-top', '40');
        scroller.scrollTop = 800;

        // The slot before row 10: 500..550, to start 40px below the top edge
        service.revealSlot(list, 10, 50);

        expect(scroller.scrollTop).toBe(500 - 40);
      });

      it('should reveal the slot after the last row shown, past a hidden dragged row', () => {
        // The dragged row is hidden (display: none): the slot follows row 18, at 950..1000
        rows[19].getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);

        service.revealSlot(list, 20, 50);

        expect(scroller.scrollTop).toBe(1000 - 300);
      });

      it('should reveal the placeholder the list renders itself', () => {
        // A vdnd-placeholder rendered before row 11, pushing it down: 550..600
        const placeholder = document.createElement('vdnd-placeholder');
        placeholder.setAttribute('data-draggable-id', 'placeholder');
        placeholder.getBoundingClientRect = () => new DOMRect(0, 550 - scroller.scrollTop, 300, 50);
        list.insertBefore(placeholder, rows[11]);

        service.revealSlot(list, 11, 50);

        expect(scroller.scrollTop).toBe(600 - 300);
      });

      it('should reveal the slot below a header an ancestor that does not scroll lays over it', () => {
        // A container (0..400, too short to scroll) whose 40px header covers the top of the inner one
        const outer = document.createElement('div');
        outer.setAttribute('data-scroll-inset-top', '40');
        outer.getBoundingClientRect = () => new DOMRect(0, 0, 300, 400);
        document.body.appendChild(outer);
        outer.appendChild(scroller);
        scroller.scrollTop = 200;

        try {
          // The slot before row 4: 200..250, at the inner container's top edge, under the header
          service.revealSlot(list, 4, 50);

          expect(scroller.scrollTop).toBe(200 - 40);
        } finally {
          outer.remove();
        }
      });

      describe('in a vdndScrollable', () => {
        // A vdndScrollable (0..400) scrolling 2000px of content, holding the 300px container
        let outer: HTMLElement;

        beforeEach(() => {
          outer = document.createElement('div');
          outer.classList.add('vdnd-scrollable');
          outer.style.overflowY = 'auto';
          outer.getBoundingClientRect = () => new DOMRect(0, 0, 300, 400);
          let scrollTop = 0;
          Object.defineProperty(outer, 'scrollHeight', { value: 2000 });
          Object.defineProperty(outer, 'clientHeight', { value: 400 });
          Object.defineProperty(outer, 'scrollTop', {
            get: () => scrollTop,
            set: (value: number) => (scrollTop = Math.max(0, Math.min(value, 1600))),
          });
          document.body.appendChild(outer);
        });

        afterEach(() => outer.remove());

        /** Place the container `top` px down in the vdndScrollable's content */
        function placeScroller(top: number): void {
          scroller.getBoundingClientRect = () => new DOMRect(0, top - outer.scrollTop, 300, 300);
          rows.forEach((row, i) => {
            row.getBoundingClientRect = () =>
              new DOMRect(0, top - outer.scrollTop + i * 50 - scroller.scrollTop, 300, 50);
          });
        }

        it('should leave the slot to the vdndScrollable when it can scroll it into view', () => {
          // Only the container's top 60px show (340..400); the slot before row 2 is at 440..490
          outer.appendChild(scroller);
          placeScroller(340);

          service.revealSlot(list, 2, 50);

          expect(scroller.scrollTop).toBe(0);
          expect(outer.scrollTop).toBe(490 - 400);
        });

        it('should reveal the slot below a header over the vdndScrollable scrolled to its top', () => {
          // A 40px header overlaid on the vdndScrollable's top covers the container's (0..40)
          outer.setAttribute('data-scroll-inset-top', '40');
          outer.appendChild(scroller);
          placeScroller(0);
          scroller.scrollTop = 200;

          // The slot before row 4: 200..250, at the container's top edge, under the header
          service.revealSlot(list, 4, 50);

          expect(scroller.scrollTop).toBe(200 - 40);
          expect(outer.scrollTop).toBe(0);
        });

        it('should keep the slot clear of a header that does not scroll while the vdndScrollable scrolls', () => {
          // A box that does not scroll, 370px down, whose 40px header covers the container's top
          const box = document.createElement('div');
          box.setAttribute('data-scroll-inset-top', '40');
          box.getBoundingClientRect = () => new DOMRect(0, 370 - outer.scrollTop, 300, 300);
          outer.appendChild(box);
          box.appendChild(scroller);
          placeScroller(370);
          scroller.scrollTop = 200;

          // The slot before row 4: 370..420, under the header (370..410) and past the bottom edge
          service.revealSlot(list, 4, 50);

          // The container moves it below the header (410..460), the vdndScrollable up into view
          expect(scroller.scrollTop).toBe(200 - 40);
          expect(outer.scrollTop).toBe(460 - 400);
        });
      });

      it('should scroll an outer container when the inner one has no room left', () => {
        // The page (0..400) scrolls the 300px container, which sits 600px down in it
        const page = document.createElement('div');
        page.style.overflowY = 'auto';
        page.getBoundingClientRect = () => new DOMRect(0, 0, 300, 400);
        let pageScrollTop = 0;
        Object.defineProperty(page, 'scrollHeight', { value: 2000 });
        Object.defineProperty(page, 'clientHeight', { value: 400 });
        Object.defineProperty(page, 'scrollTop', {
          get: () => pageScrollTop,
          set: (value: number) => (pageScrollTop = Math.max(0, Math.min(value, 1600))),
        });
        scroller.getBoundingClientRect = () => new DOMRect(0, 600 - page.scrollTop, 300, 300);
        rows[2].getBoundingClientRect = () =>
          new DOMRect(0, 600 - page.scrollTop + 100 - scroller.scrollTop, 300, 50);
        document.body.appendChild(page);
        page.appendChild(scroller);

        try {
          // The slot before row 2 shows in the container, which is below the page's bottom edge
          service.revealSlot(list, 2, 50);

          expect(scroller.scrollTop).toBe(0);
          expect(page.scrollTop).toBe(750 - 400);
        } finally {
          page.remove();
        }
      });
    });
  });

  describe('firstItemInView', () => {
    /** A list that shows 100px at once, `top` px down the page. A row without a height is hidden */
    const listOf = (top: number, heights: (number | null)[], scrollTop: number): HTMLElement => {
      const list = document.createElement('div');
      list.setAttribute('data-droppable-id', 'rows');
      list.style.cssText = `position: fixed; top: ${top}px; width: 100px; height: 100px; overflow: auto`;
      heights.forEach((height, i) => {
        const row = list.appendChild(document.createElement('div'));
        row.setAttribute('data-draggable-id', `row-${i}`);
        row.style.cssText = height === null ? 'display: none' : `height: ${height}px`;
      });
      document.body.append(list);
      onTestFinished(() => list.remove());
      list.scrollTop = scrollTop;
      return list;
    };

    it.each([
      ['starts in view', 0, [40, 40, 40, 40], 30, 'row-1'],
      ['starts at the edge, but for a fraction of a pixel', 0, [39.6, 40, 40, 40], 40, 'row-1'],
      ['shows, not a hidden one', 0, [null, 40, 40, 40], 0, 'row-1'],
      ['shows, not a collapsed one', 0, [40, 0, 40, 40, 40], 30, 'row-2'],
      ['covers the view, when none starts in it', 0, [40, 300, 40], 80, 'row-1'],
      ['the list has, when it is out of view', -200, [40, 40, 40, 40], 40, 'row-0'],
    ])('is the first one that %s', (_, top, heights, scrollTop, expected) => {
      const item = service.firstItemInView(listOf(top, heights, scrollTop));

      expect(item?.getAttribute('data-draggable-id')).toBe(expected);
    });
  });

  describe('constrained edge snap on a scrollable list', () => {
    // 50 rows of 50px in a 400px list: max scrollTop = 2500 - 400 = 2100.
    const ROW = 50;
    const ROWS = 50;
    const LIST_HEIGHT = 400;
    const MAX_SCROLL = ROWS * ROW - LIST_HEIGHT;

    function mockRect(element: HTMLElement): void {
      vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({
        x: 0,
        y: 0,
        width: 300,
        height: LIST_HEIGHT,
        top: 0,
        right: 300,
        bottom: LIST_HEIGHT,
        left: 0,
        toJSON: () => ({}),
      } as DOMRect);
    }

    function mockScroll(element: HTMLElement, scrollTop: number): void {
      Object.defineProperty(element, 'scrollTop', { value: scrollTop, configurable: true });
      Object.defineProperty(element, 'clientHeight', { value: LIST_HEIGHT, configurable: true });
      Object.defineProperty(element, 'scrollHeight', { value: ROWS * ROW, configurable: true });
    }

    /** A constrained droppable whose rows scroll in its own element, or in a viewport inside it. */
    function createScrolledDroppable(
      container: 'viewport' | 'column',
      scrollTop: number,
      firstRowHeight = ROW,
    ): HTMLElement {
      const droppable = document.createElement('div');
      droppable.setAttribute('data-droppable-id', 'scrolled');
      droppable.setAttribute('data-droppable-group', 'test-group');
      droppable.setAttribute('data-constrain-to-container', '');
      mockRect(droppable);

      if (container === 'viewport') {
        droppable.setAttribute('data-virtual-viewport', '');
        mockScroll(droppable, scrollTop);
      } else {
        const viewport = createViewportElement(LIST_HEIGHT);
        mockScroll(viewport, scrollTop);
        droppable.appendChild(viewport);
      }

      const offsets = Array.from({ length: ROWS + 1 }, (_, i) =>
        i === 0 ? 0 : firstRowHeight + (i - 1) * ROW,
      );
      service.registerStrategy(
        'scrolled',
        new MockStrategy(offsets, (offset) =>
          offset < firstRowHeight
            ? 0
            : Math.min(ROWS - 1, 1 + Math.floor((offset - firstRowHeight) / ROW)),
        ),
      );
      return droppable;
    }

    function indexFor(args: {
      container: 'viewport' | 'column';
      scrollTop: number;
      previewTop: number;
      previewHeight?: number;
      firstRowHeight?: number;
    }): number {
      const previewHeight = args.previewHeight ?? ROW;
      const grabOffset = { x: 20, y: previewHeight / 2 };
      return service.calculatePlaceholderIndex({
        droppableElement: createScrolledDroppable(
          args.container,
          args.scrollTop,
          args.firstRowHeight,
        ),
        position: { x: 20, y: args.previewTop + grabOffset.y },
        grabOffset,
        draggedItemHeight: previewHeight,
        sourceDroppableId: null,
        sourceIndex: null,
      });
    }

    it('snaps page-scroll content to the first slot once its first row shows, whatever its scroll parent scrollTop', () => {
      // vdnd-virtual-content in a vdndScrollable parent scrolled by 900px of content above the
      // list: the droppable rect spans all rows, so a preview at its top is at the first row.
      const scrollable = document.createElement('div');
      scrollable.classList.add('vdnd-scrollable');
      mockRect(scrollable);
      mockScroll(scrollable, 900);
      const content = document.createElement('vdnd-virtual-content');
      content.setAttribute('data-content-offset', '900');
      const droppable = document.createElement('div');
      droppable.setAttribute('data-droppable-id', 'page-list');
      droppable.setAttribute('data-droppable-group', 'test-group');
      droppable.setAttribute('data-constrain-to-container', '');
      vi.spyOn(droppable, 'getBoundingClientRect').mockReturnValue({
        x: 0,
        y: 0,
        width: 300,
        height: ROWS * ROW,
        top: 0,
        right: 300,
        bottom: ROWS * ROW,
        left: 0,
        toJSON: () => ({}),
      } as DOMRect);
      content.appendChild(droppable);
      scrollable.appendChild(content);
      const offsets = Array.from({ length: ROWS + 1 }, (_, i) => i * ROW);
      service.registerStrategy(
        'page-list',
        new MockStrategy(offsets, (offset) =>
          Math.max(0, Math.min(ROWS - 1, Math.floor(offset / ROW))),
        ),
      );

      // A 240px preview 1px below the top: its probe reaches row 2, the snap gives 0
      const index = service.calculatePlaceholderIndex({
        droppableElement: droppable,
        position: { x: 20, y: 121 },
        grabOffset: { x: 20, y: 120 },
        draggedItemHeight: 240,
        sourceDroppableId: null,
        sourceIndex: null,
      });
      expect(index).toBe(0);
    });

    describe('page-scroll content scrolled to the middle of its rows', () => {
      // 100 rows of 50px below a 100px header (contentOffset) in a 400px vdndScrollable with a
      // 100px sticky header and a 50px sticky footer over it, scrolled by 1000px: the rows show
      // from 100 to 350, rows 20 to 24.
      const PAGE_ROWS = 100;

      function pageScrollIndex(scrollTop: number, previewTop: number): number {
        const scrollable = document.createElement('div');
        scrollable.classList.add('vdnd-scrollable');
        scrollable.setAttribute('data-scroll-inset-top', '100');
        scrollable.setAttribute('data-scroll-inset-bottom', '50');
        mockRect(scrollable);
        Object.defineProperty(scrollable, 'scrollTop', { value: scrollTop });
        Object.defineProperty(scrollable, 'clientHeight', { value: LIST_HEIGHT });
        Object.defineProperty(scrollable, 'scrollHeight', { value: 100 + PAGE_ROWS * ROW });
        const content = document.createElement('vdnd-virtual-content');
        content.setAttribute('data-content-offset', '100');
        const droppable = document.createElement('div');
        droppable.setAttribute('data-droppable-id', 'page-list');
        droppable.setAttribute('data-droppable-group', 'test-group');
        droppable.setAttribute('data-constrain-to-container', '');
        const top = 100 - scrollTop;
        vi.spyOn(droppable, 'getBoundingClientRect').mockReturnValue(
          new DOMRect(0, top, 300, PAGE_ROWS * ROW),
        );
        content.appendChild(droppable);
        scrollable.appendChild(content);
        document.body.appendChild(scrollable);
        const offsets = Array.from({ length: PAGE_ROWS + 1 }, (_, i) => i * ROW);
        service.registerStrategy(
          'page-list',
          new MockStrategy(offsets, (offset) =>
            Math.max(0, Math.min(PAGE_ROWS - 1, Math.floor(offset / ROW))),
          ),
        );

        try {
          return service.calculatePlaceholderIndex({
            droppableElement: droppable,
            position: { x: 20, y: previewTop + 25 },
            grabOffset: { x: 20, y: 25 },
            draggedItemHeight: ROW,
            sourceDroppableId: null,
            sourceIndex: null,
          });
        } finally {
          scrollable.remove();
        }
      }

      it('keeps the visible top row when the preview is pinned below the header', () => {
        expect(pageScrollIndex(1000, 100)).toBe(20);
      });

      it('keeps the visible bottom row when the preview is pinned above the footer', () => {
        expect(pageScrollIndex(1000, 300)).toBe(24);
      });

      it('still snaps to the first slot once its first row shows below the header', () => {
        // Scrolled by 0: the rows start at 100, right below the header
        expect(pageScrollIndex(0, 100)).toBe(0);
      });

      it('still snaps to the end once its last row shows above the footer', () => {
        // Scrolled by 4750: the rows end at 100 - 4750 + 5000 = 350, right above the footer
        expect(pageScrollIndex(4750, 300)).toBe(PAGE_ROWS);
      });
    });

    describe.each(['viewport', 'column'] as const)('in a %s', (container) => {
      it('keeps the visible top row when the preview is pinned at the top of a scrolled list', () => {
        // Preview top 1px below the list top at scrollTop 900: the capped probe is at
        // 26 + 900 = 926 → row 18, the first visible row. Snapping to 0 would drop the item
        // 18 rows above anything the user can see.
        expect(indexFor({ container, scrollTop: 900, previewTop: 1 })).toBe(18);
        expect(indexFor({ container, scrollTop: 900, previewTop: 2 })).toBe(18);
      });

      it('keeps the visible bottom row when the preview is pinned at the bottom of a scrolled list', () => {
        // Preview bottom 1px above the list bottom at scrollTop 900: probe 374 + 900 = 1274 → row 25.
        expect(indexFor({ container, scrollTop: 900, previewTop: LIST_HEIGHT - ROW - 1 })).toBe(25);
        expect(indexFor({ container, scrollTop: 900, previewTop: LIST_HEIGHT - ROW - 2 })).toBe(25);
      });

      it('still snaps to the first slot once the list is scrolled to its top', () => {
        // A 20px first row: the probe (at least 25px below the preview top) lands in row 1 or
        // further, so only the snap reaches slot 0.
        const top = { container, previewTop: 1, previewHeight: 240, firstRowHeight: 20 };
        expect(indexFor({ ...top, scrollTop: 0 })).toBe(0);
        // Fractional scrollTop (zoom/DPR) still counts as the top
        expect(indexFor({ ...top, scrollTop: 0.5 })).toBe(0);
        // Scrolled down a little: no snap, the probe's row
        expect(indexFor({ ...top, scrollTop: 10 })).toBeGreaterThan(0);
      });

      it('still snaps to the end once the list is scrolled to its bottom', () => {
        // A 240px preview pinned at the bottom: its probe reaches row 45 only, the snap gives 50.
        const previewTop = LIST_HEIGHT - 240 - 1;
        expect(indexFor({ container, scrollTop: MAX_SCROLL, previewTop, previewHeight: 240 })).toBe(
          ROWS,
        );
        // Fractional scrollTop just short of the integer max still counts as the bottom
        expect(
          indexFor({ container, scrollTop: MAX_SCROLL - 0.5, previewTop, previewHeight: 240 }),
        ).toBe(ROWS);
        // 100px short of the bottom: no snap, the visible bottom row (probe 374 + 2000 → row 47)
        expect(
          indexFor({ container, scrollTop: MAX_SCROLL - 100, previewTop: LIST_HEIGHT - ROW - 1 }),
        ).toBe(47);
      });
    });

    describe('under what a scroll container around it covers', () => {
      /** The list in a scroll container (its rect 0..400) with the given insets and scrollTop. */
      function indexInOuter(args: {
        insetTop?: number;
        insetBottom?: number;
        outerScrollTop: number;
        scrollTop: number;
        previewTop: number;
      }): number {
        const outer = document.createElement('div');
        outer.classList.add('vdnd-scrollable');
        if (args.insetTop) outer.setAttribute('data-scroll-inset-top', String(args.insetTop));
        if (args.insetBottom) {
          outer.setAttribute('data-scroll-inset-bottom', String(args.insetBottom));
        }
        mockRect(outer);
        mockScroll(outer, args.outerScrollTop);
        const droppable = createScrolledDroppable('viewport', args.scrollTop);
        outer.appendChild(droppable);
        const grabOffset = { x: 20, y: ROW / 2 };
        return service.calculatePlaceholderIndex({
          droppableElement: droppable,
          position: { x: 20, y: args.previewTop + grabOffset.y },
          grabOffset,
          draggedItemHeight: ROW,
          sourceDroppableId: null,
          sourceIndex: null,
        });
      }

      it('snaps to the first slot at the top it is clamped to, below the outer header', () => {
        // The outer header covers the list's top 100px; the preview is clamped 1px below it.
        // Its probe (126) is in row 2.
        expect(
          indexInOuter({ insetTop: 100, outerScrollTop: 0, scrollTop: 0, previewTop: 101 }),
        ).toBe(0);
      });

      it('keeps the probe row there while the outer container can still scroll up', () => {
        expect(
          indexInOuter({ insetTop: 100, outerScrollTop: 300, scrollTop: 0, previewTop: 101 }),
        ).toBe(2);
      });

      it('snaps to the end at the bottom it is clamped to, above the outer footer', () => {
        // The outer footer covers the list's bottom 100px; the preview's bottom is 1px above it.
        // Its probe (274 + 2100) is in row 47.
        const bottom = { insetBottom: 100, scrollTop: MAX_SCROLL, previewTop: 300 - ROW - 1 };
        expect(indexInOuter({ ...bottom, outerScrollTop: MAX_SCROLL })).toBe(ROWS);
      });

      it('snaps at the edges of the vdndScrollable it is clamped to, not at its own', () => {
        // The list (0..400, scrolled to its end) in a taller vdndScrollable (0..800) that doesn't
        // scroll: a constrained preview is clamped to the vdndScrollable
        const page = document.createElement('div');
        page.classList.add('vdnd-scrollable');
        vi.spyOn(page, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, 800));
        const droppable = createScrolledDroppable('viewport', MAX_SCROLL);
        page.appendChild(droppable);
        const indexAt = (previewTop: number): number =>
          service.calculatePlaceholderIndex({
            droppableElement: droppable,
            position: { x: 20, y: previewTop + 120 },
            grabOffset: { x: 20, y: 120 },
            draggedItemHeight: 240,
            sourceDroppableId: null,
            sourceIndex: null,
          });

        // A 240px preview whose bottom is 1px above the list's: free to move on, so its probe
        // row (279 + 2100 → row 47), not the end
        expect(indexAt(400 - 240 - 1)).toBe(47);
        // At the bottom it is clamped to: the end
        expect(indexAt(800 - 240 - 1)).toBe(ROWS);
      });

      it('keeps the probe row there while the outer container can still scroll down', () => {
        const bottom = { insetBottom: 100, scrollTop: MAX_SCROLL, previewTop: 300 - ROW - 1 };
        expect(indexInOuter({ ...bottom, outerScrollTop: 0 })).toBe(47);
      });
    });
  });

  it('uses center probe for dynamic heights regardless of direction', () => {
    const itemHeight = 65;
    const offsets = [0, 65, 130, 195, 260, 325];
    const strategy = new MockStrategy(
      offsets,
      (offset) => Math.floor(offset / itemHeight),
      5,
      itemHeight,
    );

    // Preview center at same position, different directions → same result
    // grabOffset y=65 (center of 130px preview), so center = position.y
    const upResult = calculateIndex({
      strategy,
      position: { x: 20, y: 97 },
      grabOffset: { x: 20, y: 65 },
      draggedItemHeight: 130,
      sourceDroppableId: null,
      sourceIndex: null,
      itemCount: 5,
      constrained: false,
    });

    const downResult = calculateIndex({
      strategy,
      position: { x: 20, y: 97 },
      grabOffset: { x: 20, y: 65 },
      draggedItemHeight: 130,
      sourceDroppableId: null,
      sourceIndex: null,
      itemCount: 5,
      constrained: false,
    });

    // Center probe: previewTop = 97 - 65 = 32, center = 32 + 65 = 97
    // relativeY = 97, floor(97/65) = 1. Same index regardless of direction.
    expect(upResult).toBe(1);
    expect(downResult).toBe(1);
  });

  it('center probe gives balanced threshold for mixed-height dynamic items', () => {
    const heights = [200, 60, 60];
    const strategy = new MockStrategy(
      [0, 200, 260, 320],
      (offset) => {
        if (offset < 200) return 0;
        if (offset < 260) return 1;
        if (offset < 320) return 2;
        return 3;
      },
      3,
      undefined,
      heights,
    );

    // 100px preview, grabOffset y=50, position y=280 → center = 280
    // relativeY = 280 → findIndexAtOffset(280) = 2
    const index = calculateIndex({
      strategy,
      position: { x: 20, y: 280 },
      grabOffset: { x: 20, y: 50 },
      draggedItemHeight: 100,
      sourceDroppableId: null,
      sourceIndex: null,
      itemCount: 3,
      constrained: false,
    });

    expect(index).toBe(2);
  });

  it('caps probe depth so tall preview among short items does not jump multiple positions', () => {
    // 10 items at 60px each. Item-1 (120px) is being dragged.
    // Strategy has exclusion applied: item-1 collapsed to 0 height.
    // Post-exclusion: [item-0: 0-60] [item-2: 60-120] [item-3: 120-180] ...
    const offsets = [0, 60, 60, 120, 180, 240, 300, 360, 420, 480];
    const strategy = new MockStrategy(
      offsets,
      (offset) => {
        if (offset < 60) return 0;
        if (offset < 120) return 2;
        if (offset < 180) return 3;
        if (offset < 240) return 4;
        if (offset < 300) return 5;
        if (offset < 360) return 6;
        if (offset < 420) return 7;
        if (offset < 480) return 8;
        return 9;
      },
      9,
      60,
    );

    const { column: droppable } = createColumn('list-v');
    service.registerStrategy('list-v', strategy, { itemHeight: () => 60 });

    // Preview is 120px, grabbed at center (grabOffset.y = 60).
    // Cursor at y=123: tiny movement from item-1's original position.
    //   previewTop = 123 - 60 = 63
    //   previewCenter = 63 + 60 = 123
    // Without cap: relativeY = 123 → findIndexAtOffset(123) = 3 (2-item jump!)
    // With cap: relativeY = min(123, 63 + 30) = 93 → findIndexAtOffset(93) = 2 (1-item move)
    const result = service.calculatePlaceholderIndex({
      droppableElement: droppable,
      position: { x: 10, y: 123 },
      grabOffset: { x: 10, y: 60 },
      draggedItemHeight: 120,
      sourceDroppableId: 'list-v',
      sourceIndex: 1,
    });

    expect(result).toBe(2);
  });

  it('does not displace a tall item until preview top passes its midpoint', () => {
    // Item-0 is 150px, items 1-5 are 60px. Item-4 excluded (being dragged).
    // Offsets with exclusion: [0, 150, 210, 270, 330(item-4 collapsed), 330, 390]
    const offsets = [0, 150, 210, 270, 330, 330, 390];
    const strategy = new MockStrategy(
      offsets,
      (offset) => {
        if (offset < 150) return 0;
        if (offset < 210) return 1;
        if (offset < 270) return 2;
        if (offset < 330) return 3;
        if (offset < 390) return 5;
        return 6;
      },
      6,
      undefined,
      [150, 60, 60, 60, 0, 60],
    );

    const { column: droppable } = createColumn('list-v2');
    service.registerStrategy('list-v2', strategy, { itemHeight: () => 80 });

    // Preview top at 119: 31px into the 150px item, midpoint is at 75.
    // Preview top (119) > midpoint (75) → should NOT displace (placeholder = 1).
    const shallowOverlap = service.calculatePlaceholderIndex({
      droppableElement: droppable,
      position: { x: 10, y: 119 },
      grabOffset: null,
      draggedItemHeight: 60,
      sourceDroppableId: 'list-v2',
      sourceIndex: 4,
    });

    // Preview top at 74: 76px into the 150px item, past midpoint.
    // Preview top (74) < midpoint (75) → should displace (placeholder = 0).
    const deepOverlap = service.calculatePlaceholderIndex({
      droppableElement: droppable,
      position: { x: 10, y: 74 },
      grabOffset: null,
      draggedItemHeight: 60,
      sourceDroppableId: 'list-v2',
      sourceIndex: 4,
    });

    expect(shallowOverlap).toBe(1);
    expect(deepOverlap).toBe(0);
  });

  it('constrained mode gives same index as unconstrained for dynamic heights', () => {
    // Items: [150px, 60px, 60px, 60px, 60px]
    // Offsets: [0, 150, 210, 270, 330, 390]
    // Regression: constrained mode used to probe at the preview top instead of the capped
    // center, so the placeholder lagged one item behind the unconstrained result.
    const offsets = [0, 150, 210, 270, 330, 390];
    const strategy = new MockStrategy(
      offsets,
      (offset) => {
        if (offset < 150) return 0;
        if (offset < 210) return 1;
        if (offset < 270) return 2;
        if (offset < 330) return 3;
        if (offset < 390) return 4;
        return 5;
      },
      5,
      80,
      [150, 60, 60, 60, 60],
    );

    const grabOffset = { x: 20, y: 60 };
    // The list registers no itemHeight, so the probe cap uses the dragged item height (120): the
    // strategy's own item height is not consulted.
    // At y=250: preview top = 190 (in item 1, 150-210), center = 250,
    // capped center = min(250, 190 + 120/2) = 250 (in item 2, 210-270) → index 2.
    // Midpoint of item 2 = 240; preview top 190 < 240 → stays at 2.
    // The old top-edge probe hit findIndexAtOffset(190) = 1 instead.
    const position = { x: 20, y: 250 };

    const unconstrainedIndex = calculateIndex({
      strategy,
      position,
      grabOffset,
      draggedItemHeight: 120,
      sourceDroppableId: null,
      sourceIndex: null,
      itemCount: 5,
      constrained: false,
    });

    const constrainedIndex = calculateIndex({
      strategy,
      position,
      grabOffset,
      draggedItemHeight: 120,
      sourceDroppableId: null,
      sourceIndex: null,
      itemCount: 5,
      constrained: true,
    });

    // Both should give index 2 — cursor center is solidly in item 2's range
    expect(unconstrainedIndex).toBe(2);
    expect(constrainedIndex).toBe(2);
  });

  it('uses fixed-height math for a plain list without a registered strategy', () => {
    // 5 rendered draggables, no strategy: the dragged item height (50) is the row height.
    const droppable = createDroppable('plain-list', 5);
    const args = {
      droppableElement: droppable,
      position: { x: 10, y: 100 }, // center = 125 -> visual index 2
      grabOffset: null,
      draggedItemHeight: 50,
      sourceIndex: 1,
    };

    // Same list: the hidden source item is still in the DOM, so indexes at/after it shift by 1
    expect(service.calculatePlaceholderIndex({ ...args, sourceDroppableId: 'plain-list' })).toBe(3);
    expect(service.calculatePlaceholderIndex({ ...args, sourceDroppableId: 'other-list' })).toBe(2);
  });

  describe('a plain list on later frames of a drag', () => {
    /** The preview near the list's bottom edge, which snaps the placeholder to the end */
    const atBottomEdge = (droppable: HTMLElement) => ({
      droppableElement: droppable,
      position: { x: 10, y: 440 },
      grabOffset: null,
      draggedItemHeight: 50,
      sourceDroppableId: null,
      sourceIndex: null,
    });

    it('does not look for virtual containers in the DOM again', () => {
      const droppable = createDroppable('plain-list', 5);
      // The first frame resolves the droppable
      expect(service.calculatePlaceholderIndex(atBottomEdge(droppable))).toBe(5);
      const querySelector = vi.spyOn(droppable, 'querySelector');
      const closest = vi.spyOn(droppable, 'closest');
      const matches = vi.spyOn(droppable, 'matches');

      expect(service.calculatePlaceholderIndex(atBottomEdge(droppable))).toBe(5);

      expect(querySelector).not.toHaveBeenCalled();
      expect(closest).not.toHaveBeenCalled();
      expect(matches).not.toHaveBeenCalled();
    });

    it('does not count a vdnd-placeholder the list renders among its items', () => {
      const droppable = createDroppable('plain-list', 2);
      const placeholder = document.createElement('vdnd-placeholder');
      placeholder.setAttribute('data-draggable-id', 'placeholder');
      droppable.insertBefore(placeholder, droppable.lastElementChild);

      expect(service.getTotalItemCount(droppable)).toBe(2);
      expect(service.calculatePlaceholderIndex(atBottomEdge(droppable))).toBe(2);
    });

    it('counts the items it renders now', () => {
      const droppable = createDroppable('plain-list', 5);
      expect(service.calculatePlaceholderIndex(atBottomEdge(droppable))).toBe(5);

      const added = document.createElement('div');
      added.setAttribute('data-draggable-id', 'item-5');
      droppable.appendChild(added);

      expect(service.calculatePlaceholderIndex(atBottomEdge(droppable))).toBe(6);
    });
  });

  it('snaps to the end of the list when the preview reaches the bottom edge', () => {
    // 12 rows (600px) in a 500px box scrolled to its max (100px).
    const droppable = createDroppable('plain-list', 12);
    droppable.style.cssText = 'height:500px; overflow:auto';
    for (const row of Array.from(droppable.children)) row.setAttribute('style', 'height:50px');
    document.body.append(droppable);
    onTestFinished(() => droppable.remove());
    droppable.scrollTop = 100;

    // Preview center 480 → content offset 580 → last row (11). The math alone can never
    // reach 12 (max scroll), so being within one row of the bottom edge snaps to the end.
    const result = service.calculatePlaceholderIndex({
      droppableElement: droppable,
      position: { x: 10, y: 455 },
      grabOffset: null,
      draggedItemHeight: 50,
      sourceDroppableId: null,
      sourceIndex: null,
    });

    expect(result).toBe(12);
  });

  describe('vdnd-virtual-viewport droppable', () => {
    /** A viewport droppable (300px tall, at the top of the page) with 30 rows of 50px. */
    function createViewport(contentOffset: number): HTMLElement {
      const viewport = createViewportElement(300);
      viewport.setAttribute('data-droppable-id', 'viewport');
      viewport.setAttribute('data-droppable-group', 'test-group');
      viewport.setAttribute('data-content-offset', String(contentOffset));
      service.registerStrategy(
        'viewport',
        new MockStrategy([0, 50, 100, 150, 200], (offset) => Math.floor(offset / 50), 30),
        { itemHeight: () => 50 },
      );
      return viewport;
    }

    it('measures rows from below the content offset', () => {
      // 80px reserved above the rows: the second row spans 130-180 and the preview covers it
      const result = service.calculatePlaceholderIndex({
        droppableElement: createViewport(80),
        position: { x: 10, y: 155 },
        grabOffset: { x: 10, y: 25 },
        draggedItemHeight: 50,
        sourceDroppableId: 'other-list',
        sourceIndex: 0,
      });

      expect(result).toBe(1);
    });

    // A tall card among 50px rows (dynamic heights): the probe reaches half a row below the
    // preview's top, as in the other virtual lists, so the first slots stay within reach
    it("caps the probe at half the list's row height for a preview taller than its rows", () => {
      const result = service.calculatePlaceholderIndex({
        droppableElement: createViewport(0),
        position: { x: 10, y: 30 },
        grabOffset: { x: 10, y: 20 },
        draggedItemHeight: 200,
        sourceDroppableId: 'other-list',
        sourceIndex: 0,
      });

      expect(result).toBe(0);
    });

    it('reports the scroll offset of the rows below the content offset', () => {
      const viewport = createViewport(80);
      Object.defineProperty(viewport, 'scrollTop', { value: 200 });

      expect(service.getScrollGeometry(viewport).scrollTop).toBe(120);
    });

    it('measures the viewport itself even when a row holds another virtual list', () => {
      const viewport = createViewport(0);
      Object.defineProperty(viewport, 'scrollTop', { value: 200 });
      const row = document.createElement('div');
      row.setAttribute('data-draggable-id', 'row');
      const nested = createViewportElement(100);
      Object.defineProperty(nested, 'scrollTop', { value: 30 });
      row.appendChild(nested);
      viewport.appendChild(row);

      expect(service.getScrollGeometry(viewport).scrollTop).toBe(200);
    });
  });

  // A 200px card among 50px rows, in a 300px list of 30 rows. Grabbed below its middle, its probe
  // (half a row below its top) can't reach the last rows of a list that makes room for one row:
  // with the pointer at the bottom edge of the list scrolled to its end, it is still above them.
  describe('a tall preview grabbed below its middle at the end of a list', () => {
    const rowOffsets = Array.from({ length: 31 }, (_, i) => i * 50);

    /** A list's scroll element, scrolled to `scrollTop` of a range of rows and `room` px below */
    function scrollTo(element: HTMLElement, scrollTop: number, room = 0): void {
      Object.defineProperty(element, 'scrollTop', { value: scrollTop, writable: true });
      Object.defineProperty(element, 'scrollHeight', { value: 1500 + room, configurable: true });
      Object.defineProperty(element, 'clientHeight', { value: 300, configurable: true });
    }

    interface TestList {
      name: string;
      droppable: HTMLElement;
      scroller: HTMLElement;
      /** The room the list makes below its rows for the placeholder of a drag from another list */
      room: number;
    }

    /** A column of fixed rows, which makes room for one row */
    function createRowList(): TestList {
      const { column, viewport } = createColumn('column', 300);
      service.registerStrategy(
        'column',
        new MockStrategy(rowOffsets, (offset) => Math.floor(offset / 50), 30),
        { itemHeight: () => 50, placeholderHeight: () => 50 },
      );
      return { name: 'column', droppable: column, scroller: viewport, room: 50 };
    }

    /** A vdnd-virtual-viewport of measured rows, which makes room for the whole card */
    function createCardList(): TestList {
      const viewport = createViewportElement(300);
      viewport.setAttribute('data-droppable-id', 'viewport');
      viewport.setAttribute('data-droppable-group', 'test-group');
      service.registerStrategy(
        'viewport',
        new MockStrategy(rowOffsets, (offset) => Math.floor(offset / 50), 30),
        { itemHeight: () => 50 },
      );
      return { name: 'viewport', droppable: viewport, scroller: viewport, room: 200 };
    }

    const indexAt = (droppable: HTMLElement, pointerY: number, grabY: number, height = 200) =>
      service.calculatePlaceholderIndex({
        droppableElement: droppable,
        position: { x: 10, y: pointerY },
        grabOffset: { x: 10, y: grabY },
        draggedItemHeight: height,
        sourceDroppableId: 'other-list',
        sourceIndex: 0,
      });

    it.each([100, 180])('reaches the end slot when grabbed %spx down', (grabY) => {
      for (const { name, droppable, scroller, room } of [createRowList(), createCardList()]) {
        scrollTo(scroller, 1200 + room, room);
        expect({ name, index: indexAt(droppable, 290, grabY) }).toEqual({ name, index: 30 });
      }
    });

    // The placeholder renders a frame after the slot is known, and its room only then adds to the
    // scroll range: the slots must not change with it
    it('keeps each slot when the list makes room for the placeholder', () => {
      const pointers = [60, 120, 160, 200, 240, 270, 290];
      for (const { name, droppable, scroller, room } of [createRowList(), createCardList()]) {
        for (const scrollTop of [1200, 1100]) {
          scrollTo(scroller, scrollTop);
          const before = pointers.map((y) => indexAt(droppable, y, 180));
          scrollTo(scroller, scrollTop, room);
          const after = pointers.map((y) => indexAt(droppable, y, 180));
          expect({ name, scrollTop, slots: after }).toEqual({ name, scrollTop, slots: before });
        }
      }
    });

    // Its probe reaches the last row only with the pointer on the last pixel of the list
    it('reaches the end slot as easily when the preview is hardly too tall', () => {
      const { droppable, scroller } = createRowList();
      scrollTo(scroller, 1250, 50);
      const slots = [240, 260, 270, 299].map((y) => indexAt(droppable, y, 74, 75));
      expect(slots).toEqual([28, 29, 29, 30]);
    });

    // constrainToContainer clamps the items of the list that sets it, not those from other lists
    it('reaches the end slot of a list that constrains its own items', () => {
      for (const { name, droppable, scroller, room } of [createRowList(), createCardList()]) {
        droppable.setAttribute('data-constrain-to-container', '');
        scrollTo(scroller, 1200 + room, room);
        expect({ name, index: indexAt(droppable, 290, 180) }).toEqual({ name, index: 30 });
      }
    });

    // Rows 25-29 show, and the room for one row below them: the probe goes through each row, the
    // last one too, before the room below it snaps to the end slot
    it('reaches the slots before the end too, one after the other', () => {
      for (const height of [50, 200]) {
        const { droppable, scroller } = createRowList();
        scrollTo(scroller, 1250, 50);
        const slots: number[] = [];
        for (let y = 0; y < 300; y += 0.5) {
          const slot = indexAt(droppable, y, height - 20, height);
          if (slots.at(-1) !== slot) slots.push(slot);
        }
        expect({ height, slots: slots.filter((slot) => slot >= 25) }).toEqual({
          height,
          slots: [25, 26, 27, 28, 29, 30],
        });
      }
    });

    // Autoscroll takes the list on towards its end: the slot slides on with it, rather than
    // jumping to the end slot once the list gets there
    it('slides on as the list scrolls to its end', () => {
      const { droppable, scroller } = createRowList();
      const slots = [1150, 1175, 1200, 1225, 1250].map((scrollTop) => {
        scrollTo(scroller, scrollTop, 50);
        return indexAt(droppable, 290, 180);
      });
      expect(slots).toEqual([26, 27, 28, 30, 30]);
    });

    // Rows still below the list scroll into view (autoscroll): the end is not under the pointer
    it('keeps the probed slot while the list can scroll further', () => {
      for (const { name, droppable, scroller, room } of [createRowList(), createCardList()]) {
        scrollTo(scroller, 600, room);
        expect({ name, index: indexAt(droppable, 290, 100) }).toEqual({ name, index: 16 });
      }
    });

    // A list that makes room for the whole card: the probe reaches the end by itself, and an item
    // picked up there leaves its slot as soon as its probe does
    it('keeps the probed slot where the probe can reach the end', () => {
      const { droppable, scroller } = createCardList();
      scrollTo(scroller, 1400, 200);
      // The probe is 155px above the pointer, in row 28 (1400-1450px)
      expect(indexAt(droppable, 200, 180)).toBe(28);
    });

    // Page-scroll content: a vdnd-virtual-content droppable in a 300px vdndScrollable, its rows'
    // box grown by the room for the card, its end at `listEnd` with more of the page below it
    function pageListIndex(listEnd: number, pointerY: number): number {
      const scrollable = document.createElement('div');
      scrollable.classList.add('vdnd-scrollable');
      vi.spyOn(scrollable, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, 300));
      const scrollTop = 1700 - listEnd;
      Object.defineProperty(scrollable, 'scrollTop', { value: scrollTop });
      Object.defineProperty(scrollable, 'clientHeight', { value: 300 });
      Object.defineProperty(scrollable, 'scrollHeight', { value: 1900 });
      const content = document.createElement('vdnd-virtual-content');
      content.setAttribute('data-droppable-id', 'page');
      content.setAttribute('data-droppable-group', 'test-group');
      content.setAttribute('data-content-offset', '0');
      vi.spyOn(content, 'getBoundingClientRect').mockReturnValue(
        new DOMRect(0, -scrollTop, 300, 1700),
      );
      scrollable.appendChild(content);
      document.body.appendChild(scrollable);
      service.registerStrategy(
        'page',
        new MockStrategy(rowOffsets, (offset) => Math.floor(offset / 50), 30),
        { itemHeight: () => 50 },
      );
      try {
        return indexAt(content, pointerY, 180);
      } finally {
        scrollable.remove();
      }
    }

    // Its rows' box grows by the room as a list that scrolls itself makes it, so the slots are
    // those of such a list: the same distance above the end of the list gives the same slot
    it('gives page-scroll content the slots of a list that scrolls itself', () => {
      const { droppable, scroller, room } = createCardList();
      scrollTo(scroller, 1400, room);
      const distances = [10, 40, 80, 120, 160, 200];
      const slots = distances.map((d) => indexAt(droppable, 300 - d, 180));
      for (const listEnd of [300, 100]) {
        const pageSlots = distances.map((d) => pageListIndex(listEnd, listEnd - d));
        expect({ listEnd, slots: pageSlots }).toEqual({ listEnd, slots });
      }
    });

    // A droppable can go on below the rows it scrolls: a footer with an "Add a card" button
    it('keeps the end slot with the pointer below the rows', () => {
      const { droppable, scroller } = createRowList();
      scrollTo(scroller, 1250, 50);
      const slots = [295, 305, 330, 355].map((y) => indexAt(droppable, y, 180));
      expect(slots).toEqual([30, 30, 30, 30]);
    });
  });

  // At the bottom edge of a list scrolled to its end, with a preview no taller than its rows
  describe('the slots before the end of a list', () => {
    it('are reachable in a plain list that shrinks as its last row is dragged', () => {
      // The second of two rows is dragged: hidden, so the list is only as tall as the first, plus
      // its 12px padding
      const droppable = createDroppable('plain-list', 2);
      vi.spyOn(droppable, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, 74));

      const slots = [
        { pointerY: 30, grabY: 25 },
        { pointerY: 30, grabY: 45 },
        { pointerY: 65, grabY: 45 },
      ].map(({ pointerY, grabY }) =>
        service.calculatePlaceholderIndex({
          droppableElement: droppable,
          position: { x: 10, y: pointerY },
          grabOffset: { x: 10, y: grabY },
          draggedItemHeight: 50,
          sourceDroppableId: 'plain-list',
          sourceIndex: 1,
        }),
      );

      expect(slots).toEqual([0, 0, 0]);
    });

    it('are reachable in a list of rows shorter than its height estimate', () => {
      // 30 rows of 40px, estimated at 120px, scrolled to the end: rows 22.5-30 show
      const viewport = createViewportElement(300);
      viewport.setAttribute('data-droppable-id', 'dynamic');
      Object.defineProperty(viewport, 'scrollTop', { value: 900, writable: true });
      Object.defineProperty(viewport, 'scrollHeight', { value: 1200 });
      Object.defineProperty(viewport, 'clientHeight', { value: 300 });
      const rowOffsets = Array.from({ length: 31 }, (_, i) => i * 40);
      service.registerStrategy(
        'dynamic',
        new MockStrategy(rowOffsets, (offset) => Math.floor(offset / 40), 30),
        { itemHeight: () => 120 },
      );

      // The middle of rows 26, 27 and 28, with the item held by its middle
      const slots = [160, 200, 240].map((y) =>
        service.calculatePlaceholderIndex({
          droppableElement: viewport,
          position: { x: 10, y },
          grabOffset: { x: 10, y: 20 },
          draggedItemHeight: 40,
          sourceDroppableId: 'other-list',
          sourceIndex: 0,
        }),
      );

      expect(slots).toEqual([26, 27, 28]);
    });
  });

  describe('a plain list whose rows hold virtual lists', () => {
    /** A plain list of 2 rows, each wrapping a nested list that scrolls 100 rows of its own. */
    function createBoard(): HTMLElement {
      const board = createDroppable('board', 0);
      for (let i = 0; i < 2; i++) {
        const row = document.createElement('div');
        row.setAttribute('data-draggable-id', `column-${i}`);
        const column = document.createElement('div');
        column.setAttribute('data-droppable-id', `column-list-${i}`);
        const nested = createViewportElement(100);
        Object.defineProperty(nested, 'scrollTop', { value: 30 });
        const card = document.createElement('div');
        card.setAttribute('data-draggable-id', `card-${i}`);
        nested.appendChild(card);
        column.appendChild(nested);
        row.appendChild(column);
        board.appendChild(row);
      }
      return board;
    }

    it('measures the list itself, not the virtual list in a row', () => {
      const board = createBoard();

      expect(service.getScrollElement(board)).toBe(board);
      expect(service.getScrollGeometry(board).scrollTop).toBe(0);
    });

    it('counts its own rows, not those of the lists nested in them', () => {
      expect(service.getTotalItemCount(createBoard())).toBe(2);
    });

    it('measures the list itself when a row scrolls content of its own', () => {
      // A card that is no list but scrolls its content in a vdnd-virtual-viewport
      const board = createDroppable('cards', 3);
      const card = board.querySelector('[data-draggable-id="item-1"]')!;
      card.appendChild(createViewportElement(100));

      expect(service.getScrollElement(board)).toBe(board);
    });

    it('still finds its own vdnd-virtual-viewport inside layout wrappers', () => {
      const droppable = createDroppable('wrapped', 0);
      const layout = document.createElement('div');
      const viewport = createViewportElement(300);
      layout.appendChild(viewport);
      droppable.appendChild(layout);

      expect(service.getScrollElement(droppable)).toBe(viewport);
    });
  });

  describe('a list inside a vdnd-virtual-content', () => {
    /** A page-scroll list; its rendered row holds a plain list of 3 cards */
    function createNestedList(): HTMLElement {
      const content = document.createElement('vdnd-virtual-content');
      content.setAttribute('data-droppable-id', 'board');
      content.setAttribute('data-droppable-group', 'test-group');
      const row = document.createElement('div');
      row.setAttribute('data-draggable-id', 'column-0');
      const column = createDroppable('column-list', 3);
      row.appendChild(column);
      content.appendChild(row);
      return column;
    }

    it('measures the list itself, not the page-scroll list around it', () => {
      const list = createNestedList();

      expect(service.getScrollElement(list)).toBe(list);
    });

    /** A page-scroll list, and in it a droppable with a virtual list, wrapped in layout markup */
    function createWrappedList(): { list: HTMLElement; scrollable: HTMLElement } {
      const scrollable = document.createElement('div');
      scrollable.className = 'vdnd-scrollable';
      const content = document.createElement('vdnd-virtual-content');
      const wrapper = document.createElement('div');
      const list = createDroppable('wrapped-list', 3);
      service.registerStrategy('wrapped-list', new MockStrategy([0, 50, 100, 150], () => 0, 3));
      wrapper.appendChild(list);
      content.appendChild(wrapper);
      scrollable.appendChild(content);
      return { list, scrollable };
    }

    it('still measures a list wrapped in layout markup inside the vdnd-virtual-content as its rows', () => {
      const { list, scrollable } = createWrappedList();

      expect(service.getScrollElement(list)).toBe(scrollable);
    });

    it('measures a virtual list in it that is a vdndScrollable of its own by that', () => {
      const { list } = createWrappedList();
      list.classList.add('vdnd-scrollable');

      expect(service.getScrollElement(list)).toBe(list);
    });
  });

  it('reads the scroll offset of a vdndScrollable ancestor outside the shadow root of a vdnd-virtual-content list', () => {
    const scrollable = document.createElement('div');
    scrollable.className = 'vdnd-scrollable';
    Object.defineProperty(scrollable, 'scrollTop', { value: 200 });
    const host = document.createElement('div');
    scrollable.appendChild(host);
    const content = document.createElement('vdnd-virtual-content');
    content.setAttribute('data-droppable-id', 'shadow-content');
    content.setAttribute('data-droppable-group', 'test-group');
    host.attachShadow({ mode: 'open' }).appendChild(content);
    document.body.appendChild(scrollable);

    try {
      expect(service.getScrollGeometry(content).scrollTop).toBe(200);
    } finally {
      scrollable.remove();
    }
  });

  it('measures a vdnd-virtual-content in a scroll container of the app from its own top', () => {
    // 80px of the app's own are above it in the page, which is scrolled to 30px below its top
    const content = document.createElement('vdnd-virtual-content');
    content.setAttribute('data-droppable-id', 'page');
    content.setAttribute('data-content-offset', '80');
    vi.spyOn(content, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, -30, 300, 5000));

    const { rect, scrollTop } = service.getScrollGeometry(content);

    expect(scrollTop - rect.top).toBe(30);
  });

  it('finds the vdnd-virtual-content around a droppable inside a shadow root', () => {
    const scrollable = document.createElement('div');
    scrollable.className = 'vdnd-scrollable';
    Object.defineProperty(scrollable, 'scrollTop', { value: 200 });
    const content = document.createElement('vdnd-virtual-content');
    scrollable.appendChild(content);
    const host = document.createElement('div');
    content.appendChild(host);
    const droppable = document.createElement('div');
    droppable.setAttribute('data-droppable-id', 'shadow-list');
    droppable.setAttribute('data-droppable-group', 'test-group');
    host.attachShadow({ mode: 'open' }).appendChild(droppable);
    service.registerStrategy('shadow-list', new MockStrategy([0, 50], () => 0, 1));
    document.body.appendChild(scrollable);

    try {
      // Measured as page-level content scrolled by the vdndScrollable, not as a plain list
      expect(service.getScrollElement(droppable)).toBe(scrollable);
      expect(service.getScrollGeometry(droppable).scrollTop).toBe(200);
    } finally {
      scrollable.remove();
    }
  });

  it('uses registered strategy item count for direct virtualized lists', () => {
    const droppable = createDroppable('list-direct', 3);
    const strategy = new MockStrategy([0, 50, 100, 150], (offset) => Math.floor(offset / 50), 100);
    service.registerStrategy('list-direct', strategy);

    expect(service.getTotalItemCount(droppable)).toBe(100);
  });

  describe('a list whose row height changes during a drag', () => {
    /** A cross-list drag over the list with the preview's top at y=210 */
    const indexAt210 = (droppable: HTMLElement): number =>
      service.calculatePlaceholderIndex({
        droppableElement: droppable,
        position: { x: 10, y: 210 },
        grabOffset: { x: 0, y: 0 },
        draggedItemHeight: 50,
        sourceDroppableId: 'other',
        sourceIndex: 0,
      });

    /** Registers 30 rows of `itemHeight` px. Returns the function that unregisters them */
    const registerRows = (itemHeight: number): (() => void) => {
      const strategy = new FixedHeightStrategy(itemHeight);
      strategy.setItemCount(30);
      return service.registerStrategy('list-h', strategy, { itemHeight: () => itemHeight });
    };

    it('uses the strategy that replaced the one the drag started with', () => {
      const { column } = createColumn('list-h');
      registerRows(50);
      expect(indexAt210(column)).toBe(4);

      registerRows(100);

      expect(indexAt210(column)).toBe(2);
    });

    it('goes by the rows it renders once its strategy is unregistered', () => {
      const list = createDroppable('list-h', 3);
      const unregister = registerRows(50);
      expect(indexAt210(list)).toBe(4);

      unregister();

      expect(indexAt210(list)).toBe(3);
    });
  });

  describe('warnIfNotItemHeight', () => {
    let warn: Mock;

    /** A row whose border box is `height` px tall */
    const rowOfHeight = (height: number): HTMLElement => {
      const row = document.createElement('div');
      Object.defineProperty(row, 'offsetHeight', { value: height });
      return row;
    };

    beforeEach(() => {
      warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    });

    afterEach(() => {
      warn.mockRestore();
    });

    it('warns once, in dev mode, when a row of a fixed-height list is not itemHeight tall', () => {
      service.registerStrategy('list', new FixedHeightStrategy(50));

      service.warnIfNotItemHeight('list', rowOfHeight(58));
      service.warnIfNotItemHeight('list', rowOfHeight(58));

      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain('58px');
      expect(warn.mock.calls[0][0]).toContain('itemHeight 50');
    });

    it('does not warn for a row within a pixel of itemHeight', () => {
      service.registerStrategy('list', new FixedHeightStrategy(50));

      service.warnIfNotItemHeight('list', rowOfHeight(51));

      expect(warn).not.toHaveBeenCalled();
    });

    it('does not warn for a list with dynamic heights', () => {
      service.registerStrategy('list', new DynamicHeightStrategy(50));

      service.warnIfNotItemHeight('list', rowOfHeight(80));

      expect(warn).not.toHaveBeenCalled();
    });

    it('does not warn for a list of plain rows', () => {
      service.warnIfNotItemHeight('list', rowOfHeight(80));

      expect(warn).not.toHaveBeenCalled();
    });

    it('never warns in production', () => {
      service.registerStrategy('list', new FixedHeightStrategy(50));

      inProduction(() => service.warnIfNotItemHeight('list', rowOfHeight(58)));

      expect(warn).not.toHaveBeenCalled();
    });
  });
});

describe('DragIndexCalculatorService (over each kind of virtual list)', () => {
  const { render, scroller, settle } = useListOfRows();

  /** Hold an item from another list over the list, scrolled to its end: 200px of it show */
  const holdOverEnd = async (height: number): Promise<void> => {
    TestBed.inject(DragStateService).startDrag(
      {
        draggableId: 'guest',
        droppableId: 'other',
        element: document.createElement('div'),
        height,
        width: 100,
      },
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      null,
      'list',
      19,
      null,
    );
    // Directly in vdndScrollable the room for the slot only shows with the last rows
    for (let times = 0; times < 2; times++) {
      TestBed.tick();
      scroller().scrollTop = scroller().scrollHeight;
      await settle();
    }
  };

  /**
   * The slots of that item as the pointer moves down the list, held `grabY` px below its top: also
   * where `constrainToContainer` of its own list keeps it inside the scroll container
   */
  const slotsOnTheWayDown = (height: number, grabY: number, keptInside = false): number[] => {
    const { top, bottom } = scroller().getBoundingClientRect();
    const slots = new Set<number>();
    for (let y = top; y < bottom; y++) {
      slots.add(
        TestBed.inject(DragIndexCalculatorService).calculatePlaceholderIndex({
          droppableElement: document.querySelector<HTMLElement>('[data-droppable-id="list"]')!,
          position: { x: 10, y: keptInside ? Math.min(y, bottom - height + grabY) : y },
          pointerY: y,
          grabOffset: { x: 10, y: grabY },
          draggedItemHeight: height,
          sourceDroppableId: 'other',
          sourceIndex: 0,
        }),
      );
    }
    return [...slots];
  };

  // Held near its bottom edge, the card is probed far above the pointer, and with fixed heights
  // the list makes room for one row, not for the card
  it.each(VIRTUAL_LISTS)(
    'lets a card of three rows reach each of the last slots of %s',
    async (kind) => {
      await render(kind);
      await holdOverEnd(150);

      expect(slotsOnTheWayDown(150, 140)).toEqual([14, 15, 16, 17, 18, 19, 20]);
    },
  );

  // Held near its top edge, the card stops there while the pointer goes on to the end of the list
  it.each(VIRTUAL_LISTS.flatMap((kind) => [true, false].map((itself) => ({ kind, itself }))))(
    'lets a card that is kept inside $kind reach the last slots too (constrained itself: $itself)',
    async ({ kind, itself }) => {
      await render(kind);
      document
        .querySelector('[data-droppable-id="list"]')!
        .toggleAttribute('data-constrain-to-container', itself);
      await holdOverEnd(150);

      expect(slotsOnTheWayDown(150, 10, true).slice(-4)).toEqual([17, 18, 19, 20]);
    },
  );

  // Both rows and the slot below them are within one estimate of the end
  it.each(VIRTUAL_LISTS)(
    'lets an item go between the last rows of %s when they are lower than the estimate',
    async (kind) => {
      const list = await render(kind, Array(20).fill(40));
      list.estimate.set(100);
      await settle();
      await holdOverEnd(40);

      expect(slotsOnTheWayDown(40, 20).slice(-3)).toEqual([18, 19, 20]);
    },
  );
});

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    VdndContentHeader,
    VdndDraggable,
    VdndDroppable,
    VdndScrollable,
    VdndVirtualContent,
    VdndVirtualFor,
  ],
  template: `
    <div vdndScrollable style="height: 400px; overflow: auto">
      <vdnd-virtual-content vdndDroppable="all" [itemHeight]="50">
        <div vdndContentHeader>
          <div vdndDroppable="pinned">
            @for (id of ['a', 'b', 'c']; track id) {
              <div [vdndDraggable]="id" style="height: 40px">{{ id }}</div>
            }
          </div>
        </div>
        <ng-container *vdndVirtualFor="let id of ids(); itemIdFn: idOf">
          <div [vdndDraggable]="id" style="height: 50px">{{ id }}</div>
        </ng-container>
      </vdnd-virtual-content>
    </div>
  `,
})
class PinnedRowsComponent {
  readonly ids = signal(Array.from({ length: 100 }, (_, i) => `${i}`));
  readonly idOf = (id: string): string => id;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    VdndContentHeader,
    VdndDraggable,
    VdndDroppable,
    VdndScrollable,
    VdndVirtualContent,
    VdndVirtualFor,
  ],
  template: `
    <div vdndScrollable style="height: 400px; overflow: auto">
      <vdnd-virtual-content vdndDroppable="all" [itemHeight]="50">
        <div vdndContentHeader vdndDroppable="pinned">
          @for (id of ['a', 'b', 'c']; track id) {
            <div [vdndDraggable]="id" style="height: 40px">{{ id }}</div>
          }
        </div>
        <ng-container *vdndVirtualFor="let id of ids(); itemIdFn: idOf">
          <div [vdndDraggable]="id" style="height: 50px">{{ id }}</div>
        </ng-container>
      </vdnd-virtual-content>
    </div>
  `,
})
class PinnedRowsHeaderComponent extends PinnedRowsComponent {}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [VdndDraggable, VdndDroppable, VdndScrollable, VdndVirtualContent, VdndVirtualFor],
  template: `
    <div vdndScrollable style="height: 400px; overflow: auto">
      <vdnd-virtual-content vdndDroppable="all" [itemHeight]="120">
        <ng-container *vdndVirtualFor="let folder of folders; itemIdFn: idOf">
          <div [vdndDraggable]="folder" [vdndDroppable]="folder">
            @for (id of ['a', 'b', 'c']; track id) {
              <div [vdndDraggable]="folder + id" style="height: 40px">{{ id }}</div>
            }
          </div>
        </ng-container>
      </vdnd-virtual-content>
    </div>
  `,
})
class FoldersComponent {
  readonly folders = ['first', 'pinned', 'last'];
  readonly idOf = (id: string): string => id;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [VdndDraggable, VdndDroppable, VdndScrollable, VdndVirtualContent, VdndVirtualFor],
  template: `
    <div vdndScrollable style="height: 400px; overflow: auto">
      <vdnd-virtual-content [itemHeight]="150">
        <ng-container *vdndVirtualFor="let day of days; itemIdFn: idOf">
          <section>
            <h2 style="height: 30px; margin: 0">{{ day }}</h2>
            <div [vdndDroppable]="day">
              @for (id of ['a', 'b', 'c']; track id) {
                <div [vdndDraggable]="day + id" style="height: 40px">{{ id }}</div>
              }
            </div>
          </section>
        </ng-container>
      </vdnd-virtual-content>
    </div>
  `,
})
class DaysComponent {
  readonly days = ['first', 'pinned', 'last'];
  readonly idOf = (id: string): string => id;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [VdndDraggable, VdndDroppable, VdndScrollable, VdndVirtualContent, VdndVirtualFor],
  template: `
    <div vdndScrollable style="height: 400px; overflow: auto">
      <vdnd-virtual-content [itemHeight]="150">
        <ng-container *vdndVirtualFor="let day of days; itemIdFn: idOf">
          <section>
            <h2 style="height: 30px; margin: 0">{{ day }}</h2>
            <div vdndScrollable style="height: 120px; overflow: auto">
              <div [vdndDroppable]="day" style="position: relative; height: 120px">
                <ng-container *vdndVirtualFor="let id of ids[day]; itemHeight: 40; itemIdFn: idOf">
                  <div [vdndDraggable]="id" style="height: 40px">{{ id }}</div>
                </ng-container>
              </div>
            </div>
          </section>
        </ng-container>
      </vdnd-virtual-content>
    </div>
  `,
})
class ScrolledDaysComponent extends DaysComponent {
  readonly ids: Record<string, string[]> = {
    first: ['1a', '1b', '1c'],
    pinned: ['2a', '2b', '2c'],
    last: ['3a', '3b', '3c'],
  };
}

describe('DragIndexCalculatorService (over a list of its own in vdnd-virtual-content)', () => {
  it.each<[string, Type<unknown>]>([
    ['in the header', PinnedRowsComponent],
    ['that is the header', PinnedRowsHeaderComponent],
    ['that is a row', FoldersComponent],
    ['in a row that is no item', DaysComponent],
    ['in a scroll container in a row', ScrolledDaysComponent],
  ])('goes by the rows of a list %s, not by those around it', async (_, component) => {
    const fixture = TestBed.createComponent(component);
    await fixture.whenStable();
    const service = TestBed.inject(DragIndexCalculatorService);
    const root = fixture.nativeElement as HTMLElement;
    const pinned = root.querySelector<HTMLElement>('[data-droppable-id="pinned"]')!;
    const { top } = pinned.getBoundingClientRect();

    // The middle of an item over the middle of each row
    const slots = [20, 60, 100].map((y) =>
      service.calculatePlaceholderIndex({
        droppableElement: pinned,
        position: { x: 10, y: top + y },
        grabOffset: { x: 0, y: 20 },
        draggedItemHeight: 40,
        sourceDroppableId: 'all',
        sourceIndex: 5,
      }),
    );

    // The last row's is within a row of the end of the list
    expect(slots).toEqual([0, 1, 3]);
    expect(service.getTotalItemCount(pinned)).toBe(3);
  });
});

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [VdndDraggable, VdndDroppable, VdndVirtualFor, VdndVirtualViewport],
  template: `
    <section vdndDroppable="column" style="display: block; margin-top: 100px">
      @if (ids().length > 5) {
        <vdnd-virtual-viewport [itemHeight]="50" style="height: 300px">
          <ng-container *vdndVirtualFor="let id of ids(); itemIdFn: idOf">
            <div [vdndDraggable]="id" style="height: 50px">{{ id }}</div>
          </ng-container>
        </vdnd-virtual-viewport>
      } @else {
        @for (id of ids(); track id) {
          <div [vdndDraggable]="id" style="height: 50px">{{ id }}</div>
        } @empty {
          <p style="height: 300px; margin: 0">Nothing here</p>
        }
      }
    </section>
  `,
})
class ColumnComponent {
  readonly ids = signal<string[]>([]);
  readonly idOf = (id: string): string => id;
}

describe('DragIndexCalculatorService (over a column that shows a virtual list for many rows)', () => {
  it('goes by the rows it shows now, when that list comes in or goes during the drag', async () => {
    const fixture = TestBed.createComponent(ColumnComponent);
    await fixture.whenStable();
    const service = TestBed.inject(DragIndexCalculatorService);
    const column = fixture.nativeElement.querySelector('section') as HTMLElement;
    const { top } = column.getBoundingClientRect();
    const show = async (count: number, scrollTop = 0): Promise<void> => {
      fixture.componentInstance.ids.set(Array.from({ length: count }, (_, i) => `${i}`));
      await fixture.whenStable();
      const viewport = column.querySelector('vdnd-virtual-viewport');
      if (viewport) viewport.scrollTop = scrollTop;
    };
    /** The slot of an item whose middle is over the third row shown */
    const slot = (): number =>
      service.calculatePlaceholderIndex({
        droppableElement: column,
        position: { x: 10, y: top + 125 },
        grabOffset: { x: 0, y: 25 },
        draggedItemHeight: 50,
        sourceDroppableId: 'other',
        sourceIndex: 0,
      });

    expect(slot()).toBe(0);
    await show(40, 500);
    expect(slot()).toBe(12);
    await show(5);
    expect(slot()).toBe(2);
    await show(30, 200);
    expect(slot()).toBe(6);
  });
});

/** Run `fn` as a production build does: isDevMode() is false while it runs */
function inProduction(fn: () => void): void {
  const global = globalThis as { ngDevMode?: unknown };
  const devMode = global.ngDevMode;
  global.ngDevMode = false;
  try {
    fn();
  } finally {
    global.ngDevMode = devMode;
  }
}
