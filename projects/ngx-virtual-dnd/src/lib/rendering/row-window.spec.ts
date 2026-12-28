import { computed, signal, untracked } from '@angular/core';
import type { VirtualScrollStrategy } from '../models/virtual-scroll-strategy';
import { DynamicHeightStrategy } from '../strategies/dynamic-height.strategy';
import { FixedHeightStrategy } from '../strategies/fixed-height.strategy';
import { createRowWindow, type RowWindow, type RowWindowSource } from './row-window';

describe('createRowWindow', () => {
  const allRows50px = Array.from({ length: 30 }, () => 50);

  /** Rows of a fixed 50px, or of the measured `heights` (50px each until measured) */
  const strategyOf = (count: number, heights?: number[]): VirtualScrollStrategy => {
    if (!heights) {
      const fixed = new FixedHeightStrategy(50);
      fixed.setItemCount(count);
      return fixed;
    }
    const dynamic = new DynamicHeightStrategy(50);
    dynamic.setItemKeys(Array.from({ length: count }, (_, i) => i));
    heights.forEach((height, i) => dynamic.setMeasuredHeight(i, height));
    return dynamic;
  };

  /** The rows of `strategy` in a 200px viewport at the top, without overscan or a drag */
  const windowOf = (
    strategy: VirtualScrollStrategy,
    overrides: Partial<RowWindowSource> = {},
  ): RowWindow =>
    createRowWindow({
      strategy: () => strategy,
      itemCount: () => strategy.getItemCount(),
      overscan: () => 0,
      scrollTop: () => 0,
      viewportHeight: () => 200,
      placeholderIndex: () => -1,
      placeholderHeight: () => 50,
      excludedIndex: () => -1,
      ...overrides,
    });

  describe('rows in view', () => {
    it('renders the overscan past each edge, within the list', () => {
      const strategy = strategyOf(30);
      const rangeAt = (scrollTop: number): unknown =>
        windowOf(strategy, { scrollTop: () => scrollTop, overscan: () => 3 }).range();

      expect(rangeAt(0)).toEqual({ start: 0, end: 7 });
      expect(rangeAt(500)).toEqual({ start: 7, end: 17 });
      expect(rangeAt(1300)).toEqual({ start: 23, end: 29 });
    });

    it('renders no row of an empty list', () => {
      expect(windowOf(strategyOf(0), { overscan: () => 3 }).range().end).toBe(-1);
    });

    it.each([
      ['fixed', undefined],
      ['measured', allRows50px],
    ])('renders only the overscan while the viewport has no height (%s heights)', (_, heights) => {
      const rows = windowOf(strategyOf(30, heights), {
        viewportHeight: () => 0,
        overscan: () => 3,
      });

      expect(rows.range()).toEqual({ start: 0, end: 3 });
    });

    it.each([
      ['fixed', undefined],
      ['measured', allRows50px],
    ])('renders one row as another leaves, never more (%s heights)', (_, heights) => {
      const scrollTop = signal(0);
      // 4.5 rows high: 5 or 6 rows are in view
      const rows = windowOf(strategyOf(30, heights), { scrollTop, viewportHeight: () => 225 });

      for (let position = 0; position < 500; position += 5) {
        scrollTop.set(position);
        const { start, end } = rows.range();
        expect({ position, start, end }).toEqual({
          position,
          start: Math.floor(position / 50),
          end: Math.floor(position / 50) + 5,
        });
      }
    });

    it('renders every row in view below a tall one that has mostly scrolled away', () => {
      // Row 0 is 400px tall: scrolled 390px, rows 1 to 4 cover 400-600px
      const rows = windowOf(strategyOf(30, [400]), { scrollTop: () => 390 });

      expect(rows.range()).toEqual({ start: 0, end: 4 });
    });

    it('renders a row that shows a few pixels at the bottom edge', () => {
      // Row 0 is 400px tall: scrolled 355px, row 4 starts 5px above the bottom edge
      const rows = windowOf(strategyOf(30, [400]), { scrollTop: () => 355 });

      expect(rows.range()).toEqual({ start: 0, end: 4 });
    });

    it('keeps the range while a scroll stays within a row', () => {
      const scrollTop = signal(100);
      const rows = windowOf(strategyOf(30), { scrollTop });
      const range = rows.range();

      scrollTop.set(140);
      expect(rows.range()).toBe(range);

      scrollTop.set(150);
      expect(rows.range()).toEqual({ start: 3, end: 7 });
    });

    it('goes by a scroll position it does not track once told of it', () => {
      const scrollTop = signal(100);
      const rows = windowOf(strategyOf(30), { scrollTop: () => untracked(scrollTop) });
      let reads = 0;
      const seen = computed(() => (reads++, rows.range()));
      seen();

      // Within the row: nothing that reads the range has to look again
      scrollTop.set(140);
      rows.followScroll();
      expect(seen()).toEqual({ start: 2, end: 6 });
      expect(reads).toBe(1);

      scrollTop.set(150);
      rows.followScroll();
      expect(seen()).toEqual({ start: 3, end: 7 });
      expect(reads).toBe(2);
    });

    it('leaves a scroll position told before the first render to that render', () => {
      const scrollTop = signal(0);
      const itemCount = vi.fn(() => 30);
      const rows = windowOf(strategyOf(30), { scrollTop: () => untracked(scrollTop), itemCount });

      // As when the list is created: its inputs have no values yet to read
      scrollTop.set(100);
      rows.followScroll();
      expect(itemCount).not.toHaveBeenCalled();

      expect(rows.range()).toEqual({ start: 2, end: 6 });
    });

    it('goes by the scroll position there is when something else changes the range', () => {
      const scrollTop = signal(100);
      const viewportHeight = signal(200);
      const rows = windowOf(strategyOf(30), {
        scrollTop: () => untracked(scrollTop),
        viewportHeight,
      });
      rows.range();

      scrollTop.set(140);
      rows.followScroll();
      // The rows from 140px to 310px: at 100px, row 6 would be the spare below them
      viewportHeight.set(170);

      expect(rows.range()).toEqual({ start: 2, end: 6 });
    });

    it('moves the first row at the end of the list, where the last one stays', () => {
      const scrollTop = signal(1200);
      const rows = windowOf(strategyOf(30), { scrollTop, overscan: () => 3 });
      expect(rows.range()).toEqual({ start: 21, end: 29 });

      scrollTop.set(1300);

      expect(rows.range()).toEqual({ start: 23, end: 29 });
    });

    it('follows the measured heights of the rows', () => {
      const strategy = strategyOf(30, []);
      const rows = windowOf(strategy);
      expect(rows.range().end).toBe(4);

      for (let i = 0; i < 4; i++) strategy.setMeasuredHeight(i, 25);

      // Rows 0 to 3 now cover 0-100px, rows 4 and 5 the rest
      expect(rows.range().end).toBe(6);
      expect(rows.rowsHeight()).toBe(1400);
    });
  });

  describe('scroll position', () => {
    it('renders from the first row while the rows start below the top edge', () => {
      expect(windowOf(strategyOf(30), { scrollTop: () => -120 }).range()).toEqual({
        start: 0,
        end: 4,
      });
    });

    // The browser clamps the position only when it lays the shorter list out, and its scroll event
    // comes a frame later
    it('renders the last rows when the list shrinks below the scroll position', () => {
      const count = signal(30);
      const strategy = strategyOf(30) as FixedHeightStrategy;
      const rows = windowOf(strategy, { itemCount: count, scrollTop: () => 1300 });
      expect(rows.range()).toEqual({ start: 26, end: 29 });

      strategy.setItemCount(10);
      count.set(10);

      expect(rows.range()).toEqual({ start: 6, end: 9 });
    });

    it('renders every row when the list shrinks to fit the viewport', () => {
      const rows = windowOf(strategyOf(3), { scrollTop: () => 1300 });

      expect(rows.range()).toEqual({ start: 0, end: 2 });
    });

    it('scrolls into the space below the rows', () => {
      const strategy = strategyOf(30);

      // The rows end at 1500px, the scroll range 100px further down
      expect(windowOf(strategy, { scrollTop: () => 1400 }).range().start).toBe(26);
      expect(
        windowOf(strategy, { scrollTop: () => 1400, spaceBelow: () => 100 }).range().start,
      ).toBe(28);
    });
  });

  describe('placeholder of an item from another list', () => {
    it('opens a gap at its index, which adds to the height of the rows', () => {
      const rows = windowOf(strategyOf(30), {
        placeholderIndex: () => 2,
        placeholderHeight: () => 80,
      });

      expect(rows.gap()).toEqual({ index: 2, offset: 100, height: 80 });
      expect(rows.placeholderRoom()).toBe(80);
      expect(rows.rowsHeight()).toBe(1580);
    });

    it('opens none without a placeholder', () => {
      const rows = windowOf(strategyOf(30));

      expect(rows.gap()).toBeNull();
      expect(rows.placeholderRoom()).toBe(0);
      expect(rows.rowsHeight()).toBe(1500);
    });

    // A 250px gap at 0-250px: row i is at i * 50 + 250
    it('counts a gap above the rows in view', () => {
      const rows = windowOf(strategyOf(30), {
        placeholderIndex: () => 0,
        placeholderHeight: () => 250,
        scrollTop: () => 500,
      });

      expect(rows.range()).toEqual({ start: 5, end: 9 });
    });

    it('renders the row before the gap while it shows', () => {
      const rows = windowOf(strategyOf(30), {
        placeholderIndex: () => 8,
        placeholderHeight: () => 250,
        scrollTop: () => 390,
      });

      expect(rows.range().start).toBe(7);
    });

    it('renders from the row after the gap when scrolled into it', () => {
      const rows = windowOf(strategyOf(30), {
        placeholderIndex: () => 8,
        placeholderHeight: () => 250,
        scrollTop: () => 500,
      });

      expect(rows.range().start).toBe(8);
    });

    it('reaches the last row at the end of the scroll range', () => {
      const rows = windowOf(strategyOf(30), {
        placeholderIndex: () => 0,
        placeholderHeight: () => 250,
        scrollTop: () => 1550,
      });

      expect(rows.range()).toEqual({ start: 26, end: 29 });
    });

    it('leaves the range as it is while the gap moves within view', () => {
      const placeholderIndex = signal(-1);
      const rows = windowOf(strategyOf(30), {
        placeholderIndex,
        placeholderHeight: () => 120,
        scrollTop: () => 500,
      });
      const range = rows.range();

      for (const index of [10, 11, 12, 13]) {
        placeholderIndex.set(index);
        expect(rows.range()).toBe(range);
      }
    });
  });

  describe('slot of the placeholder among the rendered rows', () => {
    const slotAt = (index: number, scrollTop: number, count = 30): number =>
      windowOf(strategyOf(count), {
        placeholderIndex: () => index,
        scrollTop: () => scrollTop,
      }).placeholderSlot();

    // 500px down, rows 10 to 14 render
    it.each([
      ['before the row at its index', 12, 2],
      ['before the last row', 14, 4],
      ['nowhere when it is below the rows', 15, -1],
      ['before them all when it is above them', 2, 0],
      ['nowhere without a placeholder', -1, -1],
    ])('is %s', (_, index, slot) => {
      expect(slotAt(index, 500)).toBe(slot);
    });

    it('is after the last row at the end of the list', () => {
      // Rows 27 to 29 render, the placeholder below them
      expect(slotAt(30, 1350)).toBe(3);
    });

    it('is the only one in an empty list', () => {
      expect(slotAt(0, 0, 0)).toBe(0);
    });

    it('is the only one in a list emptied during the drag', () => {
      const rows = windowOf(strategyOf(0), {
        placeholderIndex: () => 1,
        placeholderHeight: () => 300,
        scrollTop: () => 100,
      });

      expect(rows.placeholderSlot()).toBe(0);
    });
  });

  describe('drag within the list', () => {
    /** Drag the item at `index`: the strategy closes up its slot */
    const drag = (
      heights: number[] | undefined,
      index: number,
      overrides: Partial<RowWindowSource>,
    ): { rows: RowWindow; start: () => void } => {
      const strategy = strategyOf(30, heights);
      const excludedIndex = signal(-1);
      const placeholderIndex = signal(-1);
      return {
        rows: windowOf(strategy, { excludedIndex, placeholderIndex, ...overrides }),
        start: () => {
          strategy.setExcludedIndex(index);
          excludedIndex.set(index);
          placeholderIndex.set(index + 1);
        },
      };
    };

    it('adds no height: the placeholder fills the slot of the dragged item', () => {
      const { rows, start } = drag(undefined, 2, {});
      start();

      expect(rows.gap()).toEqual({ index: 3, offset: 100, height: 50 });
      expect(rows.placeholderRoom()).toBe(0);
      expect(rows.rowsHeight()).toBe(1500);
    });

    it.each([
      ['fixed heights', undefined, 200],
      ['fixed heights, a row cut off', undefined, 225],
      ['measured heights', allRows50px, 200],
      ['measured heights, a row cut off', allRows50px, 225],
    ])('renders no other row when the drag starts (%s)', (_, heights, viewportHeight) => {
      const { rows, start } = drag(heights, 2, { viewportHeight: () => viewportHeight });
      const range = rows.range();

      start();

      expect(rows.range()).toBe(range);
    });

    it('adds no height either for the first item', () => {
      const { rows, start } = drag(undefined, 0, {});
      start();

      expect(rows.placeholderRoom()).toBe(0);
      expect(rows.rowsHeight()).toBe(1500);
    });

    it('counts the placeholder above the rows in view', () => {
      // Rows 0 and 1, the placeholder, then rows 3 on: row 10 starts at 500px
      const { rows, start } = drag(undefined, 2, { scrollTop: () => 500 });
      start();

      expect(rows.range()).toEqual({ start: 10, end: 14 });
    });

    it('keeps the spare row while the dragged one is below the rows', () => {
      const { rows, start } = drag(undefined, 20, {});
      start();

      expect(rows.range()).toEqual({ start: 0, end: 4 });
    });

    // The list excludes the item in an effect, after a scroll event can have read the range
    it('follows the strategy when it closes up the slot', () => {
      const strategy = strategyOf(30);
      const excludedIndex = signal(-1);
      const rows = windowOf(strategy, { excludedIndex, scrollTop: () => 500 });
      excludedIndex.set(0);
      expect(rows.range()).toEqual({ start: 10, end: 14 });

      strategy.setExcludedIndex(0);

      expect(rows.range()).toEqual({ start: 11, end: 15 });
    });

    it('renders the row the closed-up slot pulls into view', () => {
      // Without a placeholder here (over another list): rows 0, 1, 3, 4 and 5 cover 0-250px
      const { rows, start } = drag(undefined, 2, {
        scrollTop: () => 25,
        placeholderIndex: () => -1,
      });
      start();

      expect(rows.range()).toEqual({ start: 0, end: 5 });
    });
  });
});
