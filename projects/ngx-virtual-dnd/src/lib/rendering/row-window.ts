import { computed, linkedSignal, type Signal, untracked } from '@angular/core';
import type { VirtualScrollStrategy } from '../models/virtual-scroll-strategy';

/** A row starting less than this above the viewport's bottom edge shows nothing (sub-pixel) */
const BOTTOM_EDGE_TOLERANCE_PX = 0.5;

/**
 * The gap the placeholder opens among the rows: those at or after `index` are `height` further
 * down than their strategy offsets, which leave the gap out. It starts at `offset`.
 */
export interface PlaceholderGap {
  readonly index: number;
  readonly offset: number;
  readonly height: number;
}

/**
 * What a virtual list hands `createRowWindow`, all read reactively. Pass a getter, not the
 * signal, for a member a subclass can override (see `ListStrategySource`).
 */
export interface RowWindowSource {
  /** The list's strategy; replaced when its height inputs change */
  strategy: () => VirtualScrollStrategy;
  /** The number of items */
  itemCount: () => number;
  /** How many rows to render past each edge of the viewport */
  overscan: () => number;
  /**
   * The scroll position from where the rows start (negative while they start below the top edge).
   * It need not be tracked where `followScroll()` is called for it (see `untrackedInZone`).
   */
  scrollTop: () => number;
  /** The height of the scroll container */
  viewportHeight: () => number;
  /** The space the list keeps after its rows (a bottom scroll inset), if any */
  spaceBelow?: () => number;
  /** Where the placeholder goes among the items, or -1 without one */
  placeholderIndex: () => number;
  /** The placeholder's height, only read while there is one */
  placeholderHeight: () => number;
  /** The dragged item's index while the drag is from this list, otherwise -1 */
  excludedIndex: () => number;
}

/** Which rows a virtual list renders, and the room the placeholder takes among them. */
export interface RowWindow {
  /** The placeholder's gap, or null without a placeholder */
  readonly gap: Signal<PlaceholderGap | null>;
  /**
   * The height the placeholder adds to the rows: its gap, unless it fills the slot of the dragged
   * item, which the strategy excludes (a drag within this list)
   */
  readonly placeholderRoom: Signal<number>;
  /** The height of all the rows, with the room the placeholder adds */
  readonly rowsHeight: Signal<number>;
  /** How far down a row is among them: its strategy offset, and the gap when it is after that */
  readonly rowOffset: (index: number) => number;
  /** The first and last row to render: the rows in view and the overscan */
  readonly range: Signal<{ readonly start: number; readonly end: number }>;
  /**
   * Where the placeholder renders among those rows: before the one at this position, or after them
   * all when it equals their number. -1 when it doesn't render: there is none, or its slot is below
   * the rows. One above them renders before them all, out of view: in the flow, they stay where it
   * pushed them.
   */
  readonly placeholderSlot: Signal<number>;
  /**
   * Go by the scroll position there is now, also when `scrollTop` doesn't track it: then `range`
   * tells those who read it only of the scrolls that change it. Before the first render, it leaves
   * the position to that: the list has no inputs yet to go by.
   */
  followScroll(): void;
}

/**
 * The range and gap math of `vdnd-virtual-scroll` and `*vdndVirtualFor`.
 *
 * The placeholder moves the rows after its slot down by its height, also when that slot is above
 * the rendered rows: in the flow it then renders before them all, and rows positioned absolutely
 * leave the gap themselves. So the range counts the gap however far it is scrolled away.
 * @internal
 */
export function createRowWindow(source: RowWindowSource): RowWindow {
  /** The strategy, tracked together with what it changes in place (heights, the excluded item) */
  const currentStrategy = (): VirtualScrollStrategy => {
    const strategy = source.strategy();
    strategy.version();
    return strategy;
  };

  const gap = computed<PlaceholderGap | null>(() => {
    const index = source.placeholderIndex();
    if (index < 0) return null;
    return {
      index,
      offset: currentStrategy().getOffsetForIndex(index),
      height: source.placeholderHeight(),
    };
  });

  const placeholderRoom = computed(() => {
    const opened = gap();
    return opened !== null && source.excludedIndex() < 0 ? opened.height : 0;
  });

  const rowsHeight = computed(
    () => currentStrategy().getTotalHeight(source.itemCount()) + placeholderRoom(),
  );

  const rowOffset = (index: number): number => {
    const offset = currentStrategy().getOffsetForIndex(index);
    const opened = gap();
    return opened !== null && index >= opened.index ? offset + opened.height : offset;
  };

  /**
   * How far the rows are scrolled: not at all while the space above them is in view, and never
   * past where the scroll range now ends. Items that shrink to end above the scroll position (a
   * filter) leave it past the end until the browser lays the shorter list out and clamps it, and
   * the scroll event of that clamp comes a frame later: rendered for the old position, that frame
   * shows no row. Scrolled into content after the rows (a footer), the rows in view are the last
   * ones either way.
   */
  const clampedScrollTop = (): number => {
    const spaceBelow = source.spaceBelow?.() ?? 0;
    const maxScrollTop = rowsHeight() + spaceBelow - source.viewportHeight();
    return Math.max(0, Math.min(source.scrollTop(), maxScrollTop));
  };

  /**
   * A position among the rendered rows in the strategy's offsets: past the gap, subtract its
   * height; inside it, the gap's start (the row after it comes next).
   */
  const toStrategyOffset = (position: number): number => {
    const opened = gap();
    if (opened === null || position <= opened.offset) return position;
    return Math.max(opened.offset, position - opened.height);
  };

  /**
   * The last row to render, before the overscan, below `first` (the row at `top`, in the
   * strategy's offsets):
   * - The rows that fill the viewport from the first one's top, and a spare for the part of that
   *   one scrolled away. So rows of one height come in only as others leave.
   * - The dragged item's row among them is hidden, and takes the place of the spare: starting a
   *   drag renders no other row, unless that one is the first in view or taller than those below.
   * - Down to the row at the bottom edge when that is further: below a taller row that has mostly
   *   scrolled away, or with the dragged item's slot closed up.
   *
   * A gap in view doesn't move the bottom edge, so the rows it pushes out of view render too: the
   * range (and every row) stays as it is while the placeholder moves within view.
   */
  const lastRowBelow = (first: number, top: number, strategy: VirtualScrollStrategy): number => {
    const height = source.viewportHeight();
    if (height <= 0) return first;
    const reach = height - BOTTOM_EDGE_TOLERANCE_PX;
    const filling = strategy.getFirstVisibleIndex(strategy.getOffsetForIndex(first) + reach);
    const dragged = source.excludedIndex();
    const spare = dragged > first && dragged <= filling ? 0 : 1;
    return Math.max(filling + spare, strategy.getFirstVisibleIndex(top + reach));
  };

  const rowsInView = (): { start: number; end: number } => {
    const strategy = currentStrategy();
    const top = toStrategyOffset(clampedScrollTop());
    const first = strategy.getFirstVisibleIndex(top);
    const last = lastRowBelow(first, top, strategy);
    const overscan = source.overscan();
    return {
      start: Math.max(0, first - overscan),
      end: Math.min(source.itemCount() - 1, last + overscan),
    };
  };

  let isRendered = false;
  const range = linkedSignal(
    () => {
      const rows = rowsInView();
      isRendered = true;
      return rows;
    },
    // Most scroll events leave it as it is, and so can new items
    { equal: (a, b) => a.start === b.start && a.end === b.end },
  );

  const placeholderSlot = computed(() => {
    const opened = gap();
    if (opened === null) return -1;
    const { start, end } = range();
    if (opened.index > end && opened.index < source.itemCount()) return -1;
    return Math.max(0, Math.min(opened.index, end + 1) - start);
  });

  return {
    gap,
    placeholderRoom,
    rowsHeight,
    rowOffset,
    range: range.asReadonly(),
    placeholderSlot,
    followScroll: () => {
      if (isRendered) range.set(untracked(rowsInView));
    },
  };
}
