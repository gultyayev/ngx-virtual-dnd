import { inject, Injectable, isDevMode } from '@angular/core';
import type { CursorPosition, GrabOffset } from '../models/drag-drop.models';
import { PositionCalculatorService } from './position-calculator.service';
import { FixedHeightStrategy } from '../strategies/fixed-height.strategy';
import type { VirtualScrollStrategy } from '../models/virtual-scroll-strategy';
import { closestAcrossShadow, parentAcrossShadow } from '../utils/composed-dom';
import { listItems, listPlaceholder, listVirtualScroll } from '../utils/list-draggables';
import { constraintElementOf, constraintRectOf } from '../utils/constraint-rect';
import { probePlaceholderIndex } from '../utils/placeholder-probe';
import {
  ownUncoveredRect,
  pageHeight,
  readScrollInset,
  revealDelta,
  revealRange,
  revealRangeAround,
  scrollAncestors,
  shownPart,
  showsIn,
  uncoveredRect,
  visibleRect,
} from '../utils/scroll-insets';
import { isStyleVisible } from '../utils/style-visibility';
import { scrollAtOnce } from '../utils/scroll-at-once';

/**
 * Whether `element` can't scroll further towards `edge`. scrollTop is fractional on WebKit and at
 * non-integer zoom/DPR while scrollHeight and clientHeight are rounded integers, so "at the end"
 * allows a pixel of slack.
 */
function isScrolledToEdge(element: Element, edge: 'start' | 'end'): boolean {
  const tolerance = 1;
  if (edge === 'start') {
    return element.scrollTop <= tolerance;
  }
  return element.scrollTop >= element.scrollHeight - element.clientHeight - tolerance;
}

interface DroppableCache {
  droppableId: string | null;
  containerType: 'viewport' | 'virtualScroll' | 'virtualContent' | 'fallback';
  scrollContainer: HTMLElement;
  virtualScrollElement: HTMLElement | null;
  virtualContentElement: HTMLElement | null;
  scrollableParent: HTMLElement | null;
  /**
   * The element whose `data-item-height` is the list's configured row height. Read live, as is
   * the list's strategy: both change with the list's height inputs, during a drag too.
   */
  itemHeightElement: HTMLElement | null;
  isConstrainedToContainer: boolean;
}

/** Where a droppable's rows are, relative to the element they scroll in. */
export interface DroppableScrollGeometry {
  /** Viewport rect of the element the rows scroll in */
  rect: DOMRect;
  /**
   * How far the rows are scrolled: a row's offset from the first row (as in
   * `VirtualScrollStrategy.getOffsetForIndex`) is `rowTop - rect.top + scrollTop`. Space reserved
   * above the rows (`contentOffset`, a `vdnd-virtual-scroll`'s top inset) is already subtracted.
   */
  scrollTop: number;
  /**
   * Whether the container virtualizes its rows itself (`vdnd-virtual-scroll`,
   * `vdnd-virtual-content`), so a row's index can't be counted from the rows before it. A
   * viewport's rows are virtualized by `*vdndVirtualFor`, which registers a strategy.
   */
  isVirtual: boolean;
}

/** Where the drop slot of a droppable shows. */
export interface ShownSlot {
  /** Its top-left corner (viewport px) */
  corner: CursorPosition;
  /**
   * Whether the corner is that of a placeholder, which takes the place of a whole row: the dragged
   * item sits inside it by the row's margins. Else it is where the item itself goes.
   */
  isPlaceholder: boolean;
}

/** A virtual list, as it registers for its droppable ID */
interface VirtualListRegistration {
  strategy: VirtualScrollStrategy;
  /** The configured height of its rows: an estimate when they are measured */
  itemHeight?: () => number;
  /** A lazy reader for the keys of the items as they are now. */
  keySnapshot?: () => () => readonly unknown[];
  /**
   * The height of the placeholder it renders for an item dragged in from another list: the room
   * it makes below its rows. The dragged item's height when not given.
   */
  placeholderHeight?: () => number;
  /**
   * Run `scroll`, which scrolls the list to one of its rows if it is out of view, by the heights
   * the rendered rows have now. Render the rows there right away: again when the heights they are
   * measured at move that row.
   */
  scrollUntilMeasured?: (scroll: () => void) => void;
}

@Injectable({
  providedIn: 'root',
})
export class DragIndexCalculatorService {
  readonly #positionCalculator = inject(PositionCalculatorService);

  /**
   * The virtual lists registered under each droppable ID, the one in use (the latest) last. Lists
   * can share an ID for a while: two that swap theirs do, as each registers on its own, and so
   * does a page that stays below another of its kind.
   */
  readonly #virtualLists = new Map<string, readonly VirtualListRegistration[]>();

  /** Cached droppable metadata to avoid repeated DOM queries during drag */
  readonly #droppableCache = new Map<HTMLElement, DroppableCache>();

  /**
   * Register a virtual scroll strategy for a droppable.
   * Used by virtual scroll components to provide dynamic height lookups, with what else drag code
   * reads of the list (see {@link VirtualListRegistration}). Returns the function that
   * unregisters it.
   */
  registerStrategy(
    droppableId: string,
    strategy: VirtualScrollStrategy,
    rest: Omit<VirtualListRegistration, 'strategy'> = {},
  ): () => void {
    const list: VirtualListRegistration = { ...rest, strategy };
    this.#virtualLists.set(droppableId, [...(this.#virtualLists.get(droppableId) ?? []), list]);

    return () => {
      const others = this.#virtualLists.get(droppableId)?.filter((other) => other !== list) ?? [];
      if (others.length > 0) {
        this.#virtualLists.set(droppableId, others);
      } else {
        this.#virtualLists.delete(droppableId);
      }
    };
  }

  /** Whether warnIfNotItemHeight has warned */
  #warnedItemHeight = false;

  /**
   * In dev mode, warn once when a row picked up from a virtual list with a fixed `itemHeight` is
   * not that tall: the rows on screen drift from the slots the list computes, so drops land off.
   * Call before the row is hidden. It reads the row's layout height, which a transform doesn't
   * scale.
   */
  warnIfNotItemHeight(droppableId: string | null, row: HTMLElement): void {
    if (this.#warnedItemHeight || !isDevMode()) {
      return;
    }
    const strategy = this.#virtualListOf(droppableId)?.strategy;
    if (!(strategy instanceof FixedHeightStrategy)) {
      return;
    }
    const itemHeight = strategy.getItemHeight(0);
    const height = row.offsetHeight;
    if (height === 0 || Math.abs(height - itemHeight) <= 1) {
      return;
    }
    this.#warnedItemHeight = true;
    console.warn(
      `[ngx-virtual-dnd] A row of list "${droppableId}" is ${height}px tall, but the list has ` +
        `itemHeight ${itemHeight}: drops land off as the rows drift from where the list puts ` +
        'them. Make every row exactly itemHeight tall (borders and padding included), or set ' +
        'dynamicItemHeight.',
    );
  }

  /**
   * Get the registered strategy for a droppable ID.
   * Used by draggable to calculate source index with variable heights.
   */
  getStrategyForDroppable(droppableId: string): VirtualScrollStrategy | undefined {
    return this.#virtualListOf(droppableId)?.strategy;
  }

  /**
   * A virtual list captures the current array and key function without enumerating it.
   * Plain rows have only their current DOM, so collect their IDs now.
   */
  getKeySnapshot(droppableElement: HTMLElement): (() => readonly unknown[]) | null {
    const cache = this.#resolveDroppable(droppableElement);
    const snapshot = this.#virtualListOf(cache.droppableId)?.keySnapshot;
    if (snapshot) {
      return snapshot();
    }
    if (this.#strategyOf(cache) || cache.containerType !== 'fallback') {
      return null;
    }
    const keys = listItems(droppableElement).map((row) => row.getAttribute('data-draggable-id'));
    return () => keys;
  }

  clearCache(): void {
    this.#droppableCache.clear();
  }

  #resolveDroppable(droppableElement: HTMLElement): DroppableCache {
    const cached = this.#droppableCache.get(droppableElement);
    if (cached) return cached;

    const isViewport = droppableElement.hasAttribute('data-virtual-viewport');
    const virtualScrollElement = listVirtualScroll(droppableElement);
    const virtualContentElement = this.#findVirtualContent(droppableElement);

    let containerType: DroppableCache['containerType'];
    let scrollContainer: HTMLElement;
    let scrollableParent: HTMLElement | null = null;

    if (isViewport) {
      // The viewport scrolls its own rows. Checked first so a list nested in a row is not
      // mistaken for this one.
      containerType = 'viewport';
      scrollContainer = droppableElement;
    } else if (virtualScrollElement) {
      containerType = 'virtualScroll';
      scrollContainer = virtualScrollElement;
    } else if (virtualContentElement) {
      containerType = 'virtualContent';
      scrollableParent = closestAcrossShadow<HTMLElement>(
        virtualContentElement,
        '.vdnd-scrollable',
      );
      scrollContainer = scrollableParent ?? virtualContentElement;
    } else {
      containerType = 'fallback';
      scrollContainer = droppableElement;
    }

    const droppableId = this.#positionCalculator.getDroppableId(droppableElement);
    const itemHeightElement = [
      isViewport ? droppableElement : null,
      virtualScrollElement,
      virtualContentElement,
    ].find((element) => element?.hasAttribute('data-item-height'));

    const isConstrainedToContainer = droppableElement.hasAttribute('data-constrain-to-container');

    const entry: DroppableCache = {
      droppableId,
      containerType,
      scrollContainer,
      virtualScrollElement,
      virtualContentElement,
      scrollableParent,
      itemHeightElement: itemHeightElement ?? null,
      isConstrainedToContainer,
    };

    this.#droppableCache.set(droppableElement, entry);
    return entry;
  }

  getTotalItemCount(args: {
    droppableElement: HTMLElement;
    isSameList: boolean;
    draggedItemHeight: number;
  }): number {
    return this.#getTotalItemCount(args.droppableElement, args.draggedItemHeight);
  }

  /**
   * Live scroll geometry of a droppable's rows (see {@link DroppableScrollGeometry}). The same
   * measurement places the placeholder and finds the dragged item's source index.
   */
  getScrollGeometry(droppableElement: HTMLElement): DroppableScrollGeometry {
    return this.#getScrollGeometry(this.#resolveDroppable(droppableElement));
  }

  /** The element a droppable's rows scroll in. */
  getScrollElement(droppableElement: HTMLElement): HTMLElement {
    return this.#resolveDroppable(droppableElement).scrollContainer;
  }

  /** How tall the slot is that a droppable opens for an item of `draggedItemHeight` px */
  getSlotHeight(droppableElement: HTMLElement, draggedItemHeight: number): number {
    return this.#placeholderHeightOf(this.#resolveDroppable(droppableElement), draggedItemHeight);
  }

  /**
   * Scroll a droppable's rows so the slot of `height` px at `index` (where the placeholder renders
   * before the item at that index) shows in full: inside the part of its scroll element that
   * shows (see `visibleRect`), below and above the content pinned over its edges. For lists that
   * have no reveal of their own (`vdnd-virtual-scroll` has one), during a keyboard drag. When less
   * than the slot shows of the list, the slot goes by the list's own edges; the scroll containers
   * around it then reveal it there, and whatever of it the list's scroll range leaves hidden (see
   * `revealRangeAround`). A list without a registered strategy renders all its rows: see
   * #revealRenderedSlot.
   */
  revealSlot(droppableElement: HTMLElement, index: number, height: number): void {
    const cache = this.#resolveDroppable(droppableElement);
    const strategy = this.#strategyOf(cache);
    if (!strategy) {
      this.#revealRenderedSlot(droppableElement, index, height);
      return;
    }

    // Rows are placed relative to where the list starts in its scroll element (scrollTop below
    // has the space reserved above them subtracted), so offsets compare to it directly
    const { rect, scrollTop } = this.#getScrollGeometry(cache);
    const { scrollContainer } = cache;
    const slotTop = strategy.getOffsetForIndex(index);
    const visible = visibleRect(scrollContainer, rect);
    const fits = visible !== null && visible.height >= height;
    const shown = fits ? visible : uncoveredRect(scrollContainer, rect);
    if (shown) {
      const slotY = rect.top + slotTop - scrollTop;
      const delta = revealDelta(slotY - shown.top, slotY + height - shown.bottom);
      if (delta !== 0) {
        scrollAtOnce(scrollContainer, { top: scrollContainer.scrollTop + delta });
      }
    }

    // The list scrolls the slot no further than its own scroll range: at its first slot, a
    // page's sticky header can still cover it. The containers around it reveal the rest.
    const after = this.#getScrollGeometry(cache);
    const top = after.rect.top + slotTop - after.scrollTop;
    revealRangeAround(scrollContainer, top, top + height);
  }

  /**
   * Scroll a droppable to one of its items (by its ID), as
   * `revealSlot` does to a slot. A virtual list renders it there: it may not have where it was
   * scrolled to, or only among rows still to be measured, which would move the item out of view.
   * False when the list doesn't have the item, or doesn't show. For after a drag: it leaves no
   * metadata of the list behind (see `clearCache`).
   */
  revealItem(droppableElement: HTMLElement, draggableId: string): boolean {
    const { droppableId, scrollContainer } = this.#resolveDroppable(droppableElement);
    const isShown = isStyleVisible(droppableElement) && isStyleVisible(scrollContainer);
    const keys = isShown ? this.getKeySnapshot(droppableElement)?.() : null;
    const index = keys?.indexOf(draggableId) ?? -1;
    if (index >= 0) {
      const list = this.#virtualListOf(droppableId);
      const reveal = (): void => {
        const height = list
          ? list.strategy.getItemHeight(index)
          : listItems(droppableElement)[index].getBoundingClientRect().height;
        if (height > 0) this.revealSlot(droppableElement, index, height);
      };
      if (list?.scrollUntilMeasured) list.scrollUntilMeasured(reveal);
      else reveal();
    }
    this.clearCache();
    return index >= 0;
  }

  /**
   * The first item of a droppable that starts in view, or else the one that covers the view (a row
   * taller than it), or else its first one. For after a drag, as `revealItem`.
   */
  firstItemInView(droppableElement: HTMLElement): HTMLElement | undefined {
    const { scrollContainer } = this.#resolveDroppable(droppableElement);
    this.clearCache();
    const listRect = droppableElement.getBoundingClientRect();
    const shown = shownPart(scrollContainer, listRect, droppableElement);
    const items = listItems(droppableElement);
    if (!shown) return items[0];
    let covering: HTMLElement | undefined;
    for (const item of items) {
      const { top, bottom } = item.getBoundingClientRect();
      // A hidden or collapsed row has no height
      if (bottom <= top || bottom <= shown.top || top >= shown.bottom) continue;
      // A row right at the edge can start a fraction of a pixel past it
      if (top > shown.top - 1) return item;
      covering ??= item;
    }
    return covering ?? items[0];
  }

  /**
   * revealSlot for a list of plain rows (an `@for` of draggables), which renders all of them: the
   * slot is the placeholder the list renders itself, or where a drop would put the item. Scrolls
   * the containers around the list, nearest first and the page last (see `revealRange`).
   */
  #revealRenderedSlot(list: HTMLElement, index: number, height: number): void {
    const placeholder = this.#placeholderRect(listPlaceholder(list));
    const top = placeholder?.top ?? this.#plainSlot(list, index).corner.y;
    revealRange(list, top, placeholder?.bottom ?? top + height);
  }

  /**
   * What a keyboard drag pages through a droppable's list by: how much of the list shows at once
   * (px), and how far apart two of its slots are (px), by placeholder index, the lower one first.
   */
  getPage(droppableElement: HTMLElement): {
    height: number;
    distance: (from: number, to: number) => number;
  } {
    const cache = this.#resolveDroppable(droppableElement);
    const height = pageHeight(cache.scrollContainer);
    const strategy = this.#strategyOf(cache);
    if (strategy) {
      const distance = (from: number, to: number): number =>
        strategy.getLikelyDistance?.(from, to) ??
        strategy.getOffsetForIndex(to) - strategy.getOffsetForIndex(from);
      return { height, distance };
    }

    // Plain rows, placed as without the placeholder the list may render, which moves the rows
    // below it down. The dragged one is hidden: the next one takes its place.
    const rows = listItems(droppableElement).map((row) => row.getBoundingClientRect());
    const shown = rows.filter((row) => row.height > 0);
    const placeholder = this.#placeholderRect(listPlaceholder(droppableElement));
    const isBelow = (row: DOMRect | undefined): boolean =>
      !!row && !!placeholder && row.top > placeholder.top;
    const firstBelow = shown.find(isBelow);
    const room = placeholder && firstBelow ? firstBelow.top - placeholder.top : 0;
    const slotTop = (index: number): number => {
      const row = rows.slice(index).find((rect) => rect.height > 0);
      const last = shown.at(-1);
      // Past the last row: where that one ends
      const top = row?.top ?? last?.bottom ?? 0;
      return top - (isBelow(row ?? last) ? room : 0);
    };
    return { height, distance: (from, to) => slotTop(to) - slotTop(from) };
  }

  /**
   * Where the slot at `index` of a droppable shows (see {@link ShownSlot}), as rendered. Null while
   * it doesn't: scrolled out of view, not rendered by a virtual list, or in a hidden list.
   */
  getShownSlot(
    droppableElement: HTMLElement,
    index: number,
    element: HTMLElement | null,
  ): ShownSlot | null {
    const cache = this.#resolveDroppable(droppableElement);
    const placeholder = this.#placeholderRect(element);
    if (placeholder) {
      return showsIn(cache.scrollContainer, placeholder, droppableElement)
        ? { corner: { x: placeholder.left, y: placeholder.top }, isPlaceholder: true }
        : null;
    }
    if (this.#strategyOf(cache) || cache.containerType !== 'fallback') {
      return null;
    }
    const { corner, beside } = this.#plainSlot(droppableElement, index);
    return showsIn(cache.scrollContainer, beside, droppableElement)
      ? { corner, isPlaceholder: false }
      : null;
  }

  #placeholderRect(element: HTMLElement | null): DOMRect | null {
    const rect = element?.getBoundingClientRect();
    return rect && rect.height > 0 ? rect : null;
  }

  /**
   * Where a drop at `index` puts the item's top-left corner in a list of plain rows without a
   * placeholder, and the rect it goes by (`beside`). The slot itself may never show: below the last
   * row of a list scrolled to its end there is no room for it.
   */
  #plainSlot(list: HTMLElement, index: number): { corner: CursorPosition; beside: DOMRect } {
    // The place of the row at the index, which the drop moves down
    const rows = listItems(list);
    const atIndex = rows[index]?.getBoundingClientRect();
    if (atIndex && atIndex.height > 0) {
      return { corner: { x: atIndex.left, y: atIndex.top }, beside: atIndex };
    }

    // At the end: below the last row shown (the dragged one is hidden), as far as that one is below
    // the row before it
    let last: DOMRect | null = null;
    let gap = 0;
    for (let i = Math.min(index, rows.length) - 1; i >= 0; i--) {
      const row = rows[i].getBoundingClientRect();
      if (row.height === 0) {
        continue;
      }
      if (last) {
        gap = Math.max(0, last.top - row.bottom);
        break;
      }
      last = row;
    }
    if (last) {
      return { corner: { x: last.left, y: last.bottom + gap }, beside: last };
    }

    // No row shows: the start of the list's content
    const rect = list.getBoundingClientRect();
    const { paddingLeft, paddingTop } = getComputedStyle(list);
    const corner = {
      x: rect.left + list.clientLeft + (parseFloat(paddingLeft) || 0),
      y: rect.top + list.clientTop + (parseFloat(paddingTop) || 0),
    };
    return { corner, beside: rect };
  }

  calculatePlaceholderIndex(args: {
    droppableElement: HTMLElement;
    position: CursorPosition;
    /**
     * Where the pointer is, when `position` is held back to keep the item inside an area: no
     * further than the edge of that area
     */
    pointerY?: number;
    grabOffset: GrabOffset | null;
    draggedItemHeight: number;
    sourceDroppableId: string | null;
    sourceIndex: number | null;
  }): number {
    const {
      droppableElement,
      position,
      pointerY = position.y,
      grabOffset,
      draggedItemHeight,
      sourceDroppableId,
      sourceIndex,
    } = args;

    // Resolve cached metadata (DOM queries run once per droppable per drag session)
    const cache = this.#resolveDroppable(droppableElement);

    // Live reads: getBoundingClientRect() and scrollTop change during scroll, the strategy and
    // the configured height with the list's height inputs
    const { rect, scrollTop: currentScrollTop } = this.#getScrollGeometry(cache);
    const strategy = this.#strategyOf(cache);
    const itemHeight = this.#configuredItemHeight(cache, draggedItemHeight);

    const { droppableId: currentDroppableId, isConstrainedToContainer } = cache;

    // Calculate preview position mathematically
    // The preview is positioned at: cursorPosition - grabOffset (see drag-preview.component.ts)
    // Using math avoids Safari's stale getBoundingClientRect() issue during autoscroll
    // Use actual dragged item height when available (important for dynamic heights)
    const previewHeight = this.#getDraggedItemHeightFallback(draggedItemHeight, itemHeight);
    const previewTopY = position.y - (grabOffset?.y ?? 0);
    const previewBottomY = previewTopY + previewHeight;
    const previewCenterY = previewTopY + previewHeight / 2;

    const isSameList = sourceDroppableId !== null && sourceDroppableId === currentDroppableId;

    // Get total items using cached strategy to avoid duplicate DOM queries
    let totalItems: number;
    const cachedItemCount = strategy?.getItemCount();
    if (cachedItemCount !== undefined && Number.isFinite(cachedItemCount)) {
      totalItems = Math.max(0, cachedItemCount);
    } else {
      totalItems = this.#getTotalItemCount(droppableElement, draggedItemHeight, cache);
    }

    // The bottom edge is that of the part of the container nothing pinned over it covers.
    const uncovered = uncoveredRect(cache.scrollContainer, rect);

    // The room below the last row in a list scrolled to its end
    const slotHeight = this.#placeholderHeightOf(cache, previewHeight);

    /**
     * The slot of the preview moved down by `offset` px, the end slot once its probe is at the last
     * row within a row or that room of `edge`: rows can be much lower than their estimate
     */
    const slotAt = (offset: number, edge = uncovered?.bottom): number => {
      const index = probePlaceholderIndex({
        previewTopY: previewTopY + offset,
        previewHeight,
        itemHeight,
        listTopY: rect.top,
        scrollTop: currentScrollTop,
        strategy,
        sourceIndex: isSameList ? sourceIndex : null,
      });
      // Edge detection: allow dropping at the END of the list when cursor is near bottom edge.
      // Due to max scroll limits, the math alone can't reach totalItems when the list is longer
      // than the viewport. If cursor is in the bottom portion of the container and we're at
      // or past the last visible slot, snap to totalItems. Measured from the probe (the center,
      // capped half a row below the preview's top): the center of a preview more than three rows
      // tall is that near while the probe is still on the last row, which would never show.
      const probeY = Math.min(previewCenterY, previewTopY + itemHeight / 2) + offset;
      const isNearBottomEdge =
        edge !== undefined && edge - probeY < Math.min(itemHeight, slotHeight);
      return isNearBottomEdge && index >= totalItems - 1 ? totalItems : index;
    };

    // A preview taller than the rows, held far below its probe (half a row below its top): even
    // with the pointer at the end of the list, the probe can be above the last rows. When the end
    // slot is not reached with the pointer half a row above that end, the probe slides down to the
    // pointer as it nears the end: it is no further above the pointer than the end is below it,
    // so each slot up to the end gets its turn. The end is known before the placeholder renders
    // (see #listEnd), so a slot stays when the list makes room for it.
    let slide = 0;
    if (previewHeight > itemHeight && uncovered !== null) {
      const end = this.#listEnd(cache, {
        rowsEnd:
          rect.top -
          currentScrollTop +
          (strategy?.getTotalHeight(totalItems) ?? totalItems * itemHeight),
        // A placeholder that takes the dragged item's own slot adds nothing
        room: isSameList ? 0 : slotHeight,
        uncovered,
      });
      const toEnd = Math.max(0, end - pointerY);
      const pointerBelowProbe = pointerY - (previewTopY + itemHeight / 2);
      if (pointerBelowProbe > toEnd && slotAt(end - pointerY - itemHeight / 2, end) < totalItems) {
        slide = pointerBelowProbe - toEnd;
      }
    }
    let placeholderIndex = slotAt(slide);

    // When the preview is constrained to the container bounds, large dragged items can
    // cover the first/last slots while their center never reaches them. Snap to edges
    // using preview bounds so top/bottom drops remain reachable — but only once the list
    // is scrolled to that end. A preview pinned at the edge of a scrolled list (which is
    // how a constrained drag autoscrolls) keeps the probe's index, the visible edge row.
    // The edges are those the preview is clamped to (see `constraintRectOf`): of the part of the
    // list, or of the vdndScrollable around it, that shows. A scroll container around the list
    // that hides an end of it must be scrolled to that end too, or scrolling it would still bring
    // rows into view there.
    if (isConstrainedToContainer) {
      const own = ownUncoveredRect(droppableElement);
      const ancestors = scrollAncestors(droppableElement);
      const shown = constraintRectOf(constraintElementOf(droppableElement));
      const edgeTolerance = 2;
      // Lower than the preview: the slide above takes the slots next to the end one by one
      const opensLowerSlot = !isSameList && slotHeight < previewHeight;
      const distanceToTop = Math.abs(previewTopY - shown.top);
      const distanceToBottom = Math.abs(shown.bottom - previewBottomY);

      if (distanceToTop <= edgeTolerance && distanceToTop <= distanceToBottom) {
        if (this.#isScrolledToEnd(cache, 'start', own, shown, ancestors)) {
          placeholderIndex = 0;
        }
      } else if (distanceToBottom <= edgeTolerance && !opensLowerSlot) {
        if (this.#isScrolledToEnd(cache, 'end', own, shown, ancestors)) {
          placeholderIndex = totalItems;
        }
      }
    }

    // Clamp to valid range
    return Math.max(0, Math.min(placeholderIndex, totalItems));
  }

  /**
   * The viewport Y where a pointer moving down a droppable ends once the list is scrolled to its
   * end: the end of its rows (`rowsEnd`) with the `room` it makes below them for the placeholder,
   * or for a list that scrolls its rows itself the uncovered bottom edge of its scroll element
   * when that is lower (the rows end above it). A pointer below it, over a footer inside the
   * droppable, counts as at the end. Page-scroll content ends with its rows and the room: its
   * rows' box grows by it, and the uncovered rect is the page's, which goes on below the list.
   */
  #listEnd(
    cache: DroppableCache,
    { rowsEnd, room, uncovered }: { rowsEnd: number; room: number; uncovered: DOMRect },
  ): number {
    const end = rowsEnd + room;
    return cache.containerType === 'virtualContent' ? end : Math.max(uncovered.bottom, end);
  }

  /** The height of the placeholder a list renders for an item dragged in from another list */
  #placeholderHeightOf(cache: DroppableCache, draggedItemHeight: number): number {
    return this.#virtualListOf(cache.droppableId)?.placeholderHeight?.() ?? draggedItemHeight;
  }

  /** The virtual list registered under a droppable ID now, if any */
  #virtualListOf(droppableId: string | null): VirtualListRegistration | undefined {
    return droppableId ? this.#virtualLists.get(droppableId)?.at(-1) : undefined;
  }

  /** The strategy the list has registered now, if any */
  #strategyOf(cache: DroppableCache): VirtualScrollStrategy | null {
    return this.#virtualListOf(cache.droppableId)?.strategy ?? null;
  }

  /** The list's configured row height, or the dragged item's height (50px without one) */
  #configuredItemHeight(cache: DroppableCache, draggedItemHeight: number): number {
    const registeredHeight = this.#virtualListOf(cache.droppableId)?.itemHeight?.();
    if (registeredHeight !== undefined) return registeredHeight;
    const parsedHeight = parseFloat(
      cache.itemHeightElement?.getAttribute('data-item-height') ?? '',
    );
    return Number.isFinite(parsedHeight)
      ? parsedHeight
      : this.#getDraggedItemHeightFallback(draggedItemHeight, 50);
  }

  #getScrollGeometry(cache: DroppableCache): DroppableScrollGeometry {
    const { containerType, scrollContainer } = cache;
    const rect = scrollContainer.getBoundingClientRect();
    const isVirtual = containerType === 'virtualScroll' || containerType === 'virtualContent';

    switch (containerType) {
      case 'viewport':
        return {
          rect,
          scrollTop: scrollContainer.scrollTop - this.#readContentOffset(scrollContainer),
          isVirtual,
        };
      case 'virtualContent':
        // Without a vdndScrollable parent the content element itself is measured, unscrolled
        return cache.scrollableParent
          ? {
              rect,
              scrollTop:
                scrollContainer.scrollTop - this.#readContentOffset(cache.virtualContentElement),
              isVirtual,
            }
          : { rect, scrollTop: 0, isVirtual };
      case 'virtualScroll':
        // Its rows start below its top inset (see vdnd-virtual-scroll's scrollInsetTop)
        return {
          rect,
          scrollTop: scrollContainer.scrollTop - readScrollInset(scrollContainer, 'top'),
          isVirtual,
        };
      default:
        return { rect, scrollTop: scrollContainer.scrollTop, isVirtual };
    }
  }

  /**
   * Whether a droppable's rows can't scroll further towards `edge`: neither its own scroll
   * element nor a scroll container among `ancestors` that hides that end of its uncovered part
   * (`own`). Page-scroll content (`vdnd-virtual-content`) is at that end once the edge of its
   * droppable rect, which spans all of its rows, shows in `shown` (the rect the preview is clamped
   * to): before, the rows past the preview are only scrolled out of view.
   */
  #isScrolledToEnd(
    cache: DroppableCache,
    edge: 'start' | 'end',
    own: DOMRect | null,
    shown: DOMRect,
    ancestors: readonly Element[],
  ): boolean {
    if (cache.containerType === 'virtualContent') {
      // A pixel of slack, as in isScrolledToEdge (fractional scroll positions)
      const tolerance = 1;
      return (
        own === null ||
        (edge === 'start'
          ? own.top >= shown.top - tolerance
          : own.bottom <= shown.bottom + tolerance)
      );
    }
    if (!isScrolledToEdge(cache.scrollContainer, edge)) {
      return false;
    }
    if (!own) {
      return true;
    }
    return ancestors.every((ancestor) => {
      const uncovered = uncoveredRect(ancestor);
      const hidesEnd =
        uncovered === null ||
        (edge === 'start' ? uncovered.top > own.top : uncovered.bottom < own.bottom);
      return !hidesEnd || isScrolledToEdge(ancestor, edge);
    });
  }

  /** The `data-content-offset` (px reserved above the rows) of a virtual container, or 0. */
  #readContentOffset(element: HTMLElement | null): number {
    const offset = parseFloat(element?.getAttribute('data-content-offset') ?? '');
    return Number.isFinite(offset) ? offset : 0;
  }

  /**
   * The number of items in a droppable. With `cache`, the drag's resolved metadata, the virtual
   * containers it knows are not looked up in the DOM again: this runs on every frame of a drag
   * over a list without a registered strategy.
   */
  #getTotalItemCount(
    droppableElement: HTMLElement,
    draggedItemHeight: number,
    cache?: DroppableCache,
  ): number {
    // Check if a registered strategy exists
    const droppableId = this.#positionCalculator.getDroppableId(droppableElement);
    const strategy = this.#virtualListOf(droppableId)?.strategy;
    const strategyItemCount = strategy?.getItemCount();
    if (strategyItemCount !== undefined && Number.isFinite(strategyItemCount)) {
      return Math.max(0, strategyItemCount);
    }

    // Check for embedded virtual scroll component
    const virtualScroll = cache ? cache.virtualScrollElement : listVirtualScroll(droppableElement);
    if (virtualScroll) {
      // Use data-total-items attribute if available (always the true N)
      const totalItemsAttr = virtualScroll.getAttribute('data-total-items');
      if (totalItemsAttr) {
        const count = parseInt(totalItemsAttr, 10);
        if (Number.isFinite(count)) {
          return count;
        }
      }

      // Fallback: Use the spacer's height, NOT scrollHeight, to determine item count.
      // scrollHeight can be inflated by absolutely-positioned elements like the placeholder.
      const spacer = virtualScroll.querySelector(
        '.vdnd-virtual-scroll-spacer',
      ) as HTMLElement | null;
      const configuredHeight = virtualScroll.getAttribute('data-item-height');
      const itemHeight = configuredHeight
        ? parseInt(configuredHeight, 10)
        : this.#getDraggedItemHeightFallback(draggedItemHeight, 50);

      let totalHeight: number;
      if (spacer) {
        // Get the spacer's explicit height, without the space reserved around the rows
        totalHeight =
          (parseFloat(spacer.style.height) || 0) -
          readScrollInset(virtualScroll, 'top') -
          readScrollInset(virtualScroll, 'bottom');
      } else {
        // Fallback: use scrollHeight if spacer not found
        totalHeight = (virtualScroll as HTMLElement).scrollHeight;
      }

      // When strategy exists, spacer height already accounts for exclusion.
      // Don't apply same-list +1 adjustment — strategy handles it.
      if (strategy) {
        const count = Math.round(totalHeight / itemHeight);
        return count;
      }

      // Spacer height reflects full N items (getTotalHeight no longer excludes)
      const count = Math.floor(totalHeight / itemHeight);
      return count;
    }

    // Check for page-level scroll (vdnd-virtual-content)
    const virtualContent = cache
      ? cache.virtualContentElement
      : this.#findVirtualContent(droppableElement);
    if (virtualContent) {
      // Prefer explicit total items attribute (works for both fixed and dynamic heights)
      const totalItemsAttr = (virtualContent as HTMLElement).getAttribute('data-total-items');
      if (totalItemsAttr) {
        const count = parseInt(totalItemsAttr, 10);
        if (Number.isFinite(count)) {
          // data-total-items is the true total N (derived from strategy item count)
          return count;
        }
      }

      // Fallback: use spacer height to determine total items
      const spacer = virtualContent.querySelector('.vdnd-content-spacer') as HTMLElement | null;
      if (spacer) {
        const totalHeight = parseFloat(spacer.style.height) || 0;
        const configuredHeight = virtualContent.getAttribute('data-item-height');
        const itemHeight = configuredHeight
          ? parseInt(configuredHeight, 10)
          : this.#getDraggedItemHeightFallback(draggedItemHeight, 72);
        return Math.floor(totalHeight / itemHeight);
      }
    }

    // Fallback for non-virtual scroll — all N items are rendered (the hidden dragged item too),
    // so no adjustment needed. Not those of a list nested in a row, nor a vdnd-placeholder.
    return listItems(droppableElement).length;
  }

  /**
   * The `vdnd-virtual-content` that renders the droppable's rows (page-level scroll): the
   * droppable itself, or the nearest one around it with no list or row in between. None for a
   * list nested in a row of a page-scroll list: its rows are its own.
   */
  #findVirtualContent(droppableElement: HTMLElement): HTMLElement | null {
    if (droppableElement.matches('vdnd-virtual-content')) {
      return droppableElement;
    }
    const parent = parentAcrossShadow(droppableElement);
    const owner =
      parent &&
      closestAcrossShadow<HTMLElement>(
        parent,
        'vdnd-virtual-content, [data-droppable-id], [data-draggable-id]',
      );
    return owner?.matches('vdnd-virtual-content') ? owner : null;
  }

  #getDraggedItemHeightFallback(height: number, fallback: number): number {
    return Number.isFinite(height) && height > 0 ? height : fallback;
  }
}
