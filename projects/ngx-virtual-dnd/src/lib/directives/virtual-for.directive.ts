import {
  AfterContentChecked,
  afterEveryRender,
  computed,
  Directive,
  DoCheck,
  effect,
  ElementRef,
  EmbeddedViewRef,
  inject,
  Injector,
  input,
  isDevMode,
  NgZone,
  OnDestroy,
  OnInit,
  PLATFORM_ID,
  TemplateRef,
  untracked,
  ViewContainerRef,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { VDND_ITEM_LIST } from '../tokens/item-list.token';
import { VDND_RECYCLE_ROWS } from '../tokens/recycle-rows.token';
import { VDND_ROW_TEMPLATE } from '../tokens/row-template.token';
import { VDND_SCROLL_CONTAINER } from '../tokens/scroll-container.token';
import {
  VDND_IN_FLOW_VIEWPORT,
  VDND_OFFSET_ROWS_VIEWPORT,
  VDND_VIRTUAL_VIEWPORT,
  type VdndVirtualViewportContext,
} from '../tokens/virtual-viewport.token';
import { DragStateService } from '../services/drag-state.service';
import { VdndDroppable } from './droppable.directive';
import type { VirtualScrollStrategy } from '../models/virtual-scroll-strategy';
import { FixedHeightStrategy } from '../strategies/fixed-height.strategy';
import { DynamicHeightStrategy } from '../strategies/dynamic-height.strategy';
import { bindListStrategy, createHeightStrategy } from '../strategies/strategy-binding';
import { parentAcrossShadow } from '../utils/composed-dom';
import { injectShiftAnimator } from '../utils/shift-animator';
import { onceRemoved } from '../utils/once-removed';
import { followDroppedRow } from '../rendering/dropped-row';
import { createFrameRender } from '../rendering/frame-render';
import { createRowMeasurer } from '../rendering/row-measurer';
import { createScrollRequest } from '../rendering/scroll-request';
import { createRowWindow, PlaceholderGap } from '../rendering/row-window';
import { createStickyRows } from '../rendering/sticky-rows';
import { rootElements, RowEntry, RowRenderer } from '../rendering/row-renderer';
import { readScrollInset } from '../utils/scroll-insets';
import { hasViewportChanges, scrollTopForRows } from '../utils/viewport-changes';

/**
 * Context provided to the template for each virtual item.
 */
export interface VirtualForContext<T> {
  /** The item data (also available as implicit context) */
  $implicit: T;
  /** The item's index in the original array */
  index: number;
  /** Whether this is the first item of the list */
  first: boolean;
  /** Whether this is the last item of the list */
  last: boolean;
  /** Count of total items */
  count: number;
}

/** The row height of a list without its `itemHeight`, a mistake the console points out */
const DEFAULT_ITEM_HEIGHT = 50;

/**
 * Scroll containers given `position: relative` by a `*vdndVirtualFor`: the directives that rely on
 * it, and the inline position to restore once the last of them is destroyed.
 */
const positionedScrollContainers = new WeakMap<HTMLElement, { users: number; saved: string }>();

/**
 * The droppable whose rows a virtual list renders: the one around it. None in an item of that one:
 * a list there, such as the log a task shows, is part of the item.
 */
function injectDroppableOfRows(): VdndDroppable | null {
  const around = inject(VdndDroppable, { optional: true });
  return around === inject(VDND_ITEM_LIST, { optional: true }) ? null : around;
}

/** Whether an element (in the page) is positioned: a containing block for absolute children. */
function isPositioned(element: Element): boolean {
  const position = getComputedStyle(element).position;
  return position !== '' && position !== 'static';
}

/**
 * A structural directive for virtual scrolling within custom scroll containers.
 * Provides maximum flexibility for advanced use cases where the component wrapper
 * is not suitable.
 *
 * The directive must be placed inside `<vdnd-virtual-viewport>`, `<vdnd-virtual-content>` or an
 * element marked with the `vdndScrollable` directive, which provide the scroll container context
 * via dependency injection.
 *
 * The directive renders the drag placeholder itself; consumers just render their items normally.
 * Inside a viewport component the rows and the placeholder are laid out in the flow. Directly in
 * a `vdndScrollable` element, each row and the placeholder are positioned absolutely at their
 * offset (the rows after the placeholder move down by its height), so the scroll container must
 * be their containing block: when neither it nor an element between it and the rows is
 * positioned, the directive gives it `position: relative`.
 *
 * @example
 * Inside a viewport component (itemHeight and droppableId inherited automatically):
 * ```html
 * <vdnd-virtual-viewport [itemHeight]="50" style="height: 400px">
 *   <ng-container *vdndVirtualFor="let item of items(); itemIdFn: itemId">
 *     <div class="item">{{ item.name }}</div>
 *   </ng-container>
 * </vdnd-virtual-viewport>
 * ```
 *
 * @example
 * Standalone usage (itemHeight required):
 * ```html
 * <div vdndScrollable style="overflow: auto; height: 400px">
 *   <ng-container *vdndVirtualFor="let item of items(); itemHeight: 50; itemIdFn: itemId">
 *     <div class="item">{{ item.name }}</div>
 *   </ng-container>
 * </div>
 * ```
 */
@Directive({
  selector: '[vdndVirtualFor][vdndVirtualForOf]',
})
export class VdndVirtualFor<T> implements OnInit, DoCheck, AfterContentChecked, OnDestroy {
  readonly #ownTemplate = inject(TemplateRef<VirtualForContext<T>>);
  /** The template of the rows: the directive's own, or that of `vdnd-sortable-list` */
  readonly #rowTemplate: () => TemplateRef<VirtualForContext<T>> =
    inject(VDND_ROW_TEMPLATE, { optional: true }) ?? (() => this.#ownTemplate);
  readonly #viewContainer = inject(ViewContainerRef);
  readonly #elementRef = inject(ElementRef<Comment>);
  readonly #scrollContainer = inject(VDND_SCROLL_CONTAINER);
  readonly #injector = inject(Injector);
  readonly #ngZone = inject(NgZone);
  readonly #isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  readonly #dragState = inject(DragStateService);

  /**
   * Optional viewport component that provides wrapper-based positioning.
   * When inside a viewport, items are positioned via the wrapper's transform,
   * so we skip individual absolute positioning.
   */
  readonly #viewport = inject(VDND_VIRTUAL_VIEWPORT, { optional: true });

  /** The viewport when it is a vdnd-virtual-viewport, whose rows start rowsOffset() px down */
  readonly #offsetRowsViewport = this.#own(inject(VDND_OFFSET_ROWS_VIEWPORT, { optional: true }));

  /** The viewport when its rows' box is in the page's flow (see VDND_IN_FLOW_VIEWPORT) */
  readonly #inFlowViewport = this.#own(inject(VDND_IN_FLOW_VIEWPORT, { optional: true }));

  /** The viewport when it makes room for the placeholder: one of the library's */
  readonly #roomyViewport = this.#inFlowViewport ?? this.#offsetRowsViewport;

  /** The droppable whose rows these are: it gives this list its ID */
  readonly #droppable = injectDroppableOfRows();

  /** Slides items displaced by the placeholder (only when VDND_ANIMATION_CONFIG is provided) */
  readonly #shiftAnimator = injectShiftAnimator({
    getScrollElement: () => this.#scrollContainer.nativeElement,
    getEntries: () => this.#rowRenderer.shiftEntries(),
  });

  /** Whether we're inside a viewport component (use wrapper positioning) */
  readonly #useViewportPositioning = this.#viewport !== null;

  /** The rows of the template */
  readonly #rowRenderer = new RowRenderer<VirtualForContext<T>>({
    shiftAnimator: this.#shiftAnimator,
    draggedElement: () => this.#dragState.draggedItem()?.element,
  });

  /** The offset each row element was last positioned at (see #positionRow) */
  readonly #positionedAt = new WeakMap<HTMLElement, number>();

  /** Single spacer element for scroll height */
  #spacer: HTMLDivElement | null = null;

  /** The placeholder, created on its first render and reused */
  #placeholder: HTMLElement | null = null;

  /** Whether #positionScrollContainer is done */
  #hasPositionedScrollContainer = false;

  /** Whether this directive counts as a user of the position it set on the scroll container */
  #usesScrollContainerPosition = false;

  /** Stops rendering the scroll container's viewport changes before they are painted */
  #viewportChangeCleanup: (() => void) | null = null;

  /** What the last #updateViews rendered from (see there): nothing before the first one */
  #rendered: readonly unknown[] = [];

  /**
   * Whether Angular is checking the view the rows are in and has yet to come to the rows: it runs
   * this directive's ngDoCheck, then its effects, then checks every row, then ngAfterContentChecked
   */
  #isViewCheckPending = false;

  /** Whether rows rendered before such a check are still to be laid out */
  #isLayoutPending = false;

  // ========== Inputs ==========

  /** The array of items to iterate over */
  vdndVirtualForOf = input.required<T[]>();

  /**
   * Height of each item in pixels (used as estimate in dynamic mode).
   * Optional when inside a viewport component — inherited from the viewport's strategy.
   */
  vdndVirtualForItemHeight = input<number>();

  /** Returns an item's unique ID: the `vdndDraggable` of the row rendered for it */
  vdndVirtualForItemIdFn = input.required<(item: T) => string>();

  /** Number of items to render outside the visible area */
  vdndVirtualForOverscan = input<number>(3);

  /**
   * IDs of items whose rows to keep rendered while they are out of view, for example one with an
   * open editor. They still scroll with the list.
   */
  vdndVirtualForStickyItemIds = input<readonly string[]>([]);

  /**
   * Reuse the views of rows that scroll out to render the rows that scroll in, instead of
   * destroying them and creating new ones. Scrolling creates fewer components and elements, but
   * a row's components, element and DOM state (focus aside) then carry over to other items.
   * @default false, unless `provideVdndRecycleRows()` sets another
   */
  vdndVirtualForRecycleRows = input<boolean>(inject(VDND_RECYCLE_ROWS));

  /**
   * ID of the droppable this directive belongs to.
   * Required for placeholder positioning during drag operations.
   */
  vdndVirtualForDroppableId = input<string>();

  /**
   * Enable dynamic item height mode.
   * When true, items are auto-measured via ResizeObserver and `itemHeight`
   * serves as the initial estimate for unmeasured items.
   */
  vdndVirtualForDynamicItemHeight = input<boolean>(false);

  // ========== Resolved Values ==========

  /**
   * Effective droppable ID — uses explicit input or inherits from parent VdndDroppable.
   */
  readonly #effectiveDroppableId = computed(() => {
    return this.vdndVirtualForDroppableId() || this.#droppable?.resolvedId();
  });

  // ========== Strategy ==========

  /**
   * The virtual scroll strategy.
   * If inside a viewport that has a strategy, use that. Otherwise create our own.
   */
  readonly #strategy = computed<VirtualScrollStrategy>(() => {
    // If viewport provides a strategy, use it (shared state for drag-drop)
    const viewportStrategy = this.#viewport?.strategy;
    if (viewportStrategy) return viewportStrategy;

    // Create our own strategy (standalone mode — itemHeight is required)
    const height = this.vdndVirtualForItemHeight();
    if (height === undefined) {
      if (isDevMode()) {
        console.warn(
          '[ngx-virtual-dnd] vdndVirtualFor requires itemHeight when not inside a viewport component ' +
            `(vdnd-virtual-viewport or vdnd-virtual-content). Falling back to ${DEFAULT_ITEM_HEIGHT}px.`,
        );
      }
      return new FixedHeightStrategy(DEFAULT_ITEM_HEIGHT);
    }
    return createHeightStrategy(height, this.vdndVirtualForDynamicItemHeight());
  });

  // ========== Placeholder Computed Values ==========

  /** Whether the placeholder should be shown in this container */
  readonly #shouldShowPlaceholder = computed(() => {
    const droppableId = this.#effectiveDroppableId();
    if (!droppableId) return false;
    if (!this.#dragState.isDragging()) return false;
    return this.#dragState.activeDroppableId() === droppableId;
  });

  /** The placeholder index when placeholder should be shown */
  readonly #placeholderIndex = computed(() => {
    if (!this.#shouldShowPlaceholder()) return -1;
    return this.#dragState.placeholderIndex() ?? -1;
  });

  /** How tall the placeholder is: as the item dropped there, with fixed heights as every row */
  readonly #placeholderHeight = computed(() => {
    const strategy = this.#strategy();
    const draggedHeight = this.#dragState.draggedItem()?.height;
    return draggedHeight && !(strategy instanceof FixedHeightStrategy)
      ? draggedHeight
      : strategy.getItemHeight(this.#placeholderIndex());
  });

  // ========== Computed Values ==========

  /**
   * Where the rows start, in the scroll container's scrollTop(): a vdnd-virtual-viewport's start
   * rowsOffset() px down its scroll area (its content offset or top scroll inset), and its
   * scrollTop() is the raw position. vdnd-virtual-content's already excludes its offset.
   */
  #rowsTop(): number {
    return this.#offsetRowsViewport?.rowsOffset() ?? 0;
  }

  /** `viewport`, or null when it is that of an outer list, around the viewport this list is in. */
  #own<V extends VdndVirtualViewportContext>(viewport: V | null): V | null {
    return viewport === this.#viewport ? viewport : null;
  }

  /**
   * Which rows to render and the gap the placeholder opens among them. Without a viewport,
   * #positionRows moves the absolutely positioned rows by the gap; with one, the placeholder pushes
   * them in the flow.
   */
  readonly #rowWindow = createRowWindow({
    strategy: this.#strategy,
    itemCount: () => this.vdndVirtualForOf().length,
    overscan: () => this.vdndVirtualForOverscan(),
    scrollTop: () => scrollTopForRows(this.#scrollContainer) - this.#rowsTop(),
    viewportHeight: () => this.#scrollContainer.containerHeight(),
    placeholderIndex: this.#placeholderIndex,
    placeholderHeight: this.#placeholderHeight,
    excludedIndex: () => this.#excludedDraggedIndex(),
  });

  /** With a viewport, places the sticky rows outside the rendered range */
  readonly #placeStickyRows = createStickyRows({
    rowWindow: this.#rowWindow,
    strategy: this.#strategy,
    rows: () => this.#rowRenderer.rows,
    draggedIndex: () => this.#excludedDraggedIndex(),
  });

  /** Renders the rows of a scroll or resize that the scroll container tells, before it is painted */
  readonly #frameRender = createFrameRender({
    rowWindow: this.#rowWindow,
    strategy: this.#strategy,
    measure: () => this.#rowMeasurer.measure(),
    render: () => this.#updateViews(),
    updateScrollRange: () => this.#updateScrollRange(),
  });

  /** Measures the rows in dynamic height mode: the directive's own, or that of its viewport */
  readonly #rowMeasurer = createRowMeasurer({
    strategy: this.#strategy,
    enabled: () =>
      this.vdndVirtualForDynamicItemHeight() || this.#strategy() instanceof DynamicHeightStrategy,
    rows: () => this.#rowRenderer.measurableRows(),
    updateScrollRange: () => this.#updateScrollRange(),
  });

  /** Scrolls to a row, which the next render brings in (see `createScrollRequest`) */
  readonly #requestScroll = createScrollRequest({
    scrollElement: () => this.#scrollElement(),
    rowTop: (index) => this.#rowTop(index),
    scrollTo: (top) => {
      // vdnd-virtual-content counts from where its list starts
      const listTop = this.#inFlowViewport?.effectiveContentOffset() ?? 0;
      this.#scrollContainer.scrollTo({ top: top - listTop, behavior: 'instant' });
    },
    commit: () => this.#commitViewport(),
    isRendered: () => this.#isRendered(),
    rendered: () => this.#rendered,
    heightsVersion: () => this.#strategy().version(),
    measure: () => this.#rowMeasurer.measure(),
    scrollUntilMeasured: (scroll) => this.#scrollUntilMeasured(scroll),
  });

  /**
   * Every item's ID, in order. Computed once per items change, and only when something reads it: a
   * dynamic-height strategy, a drag or a sticky row. A fixed-height strategy needs only the count.
   */
  readonly #keySnapshot = computed(() => {
    const items = this.vdndVirtualForOf();
    const itemId = this.vdndVirtualForItemIdFn();
    // A keyboard drag can retain this version without reading all its keys on pickup.
    return computed(() => items.map((item) => itemId(item)));
  });
  readonly #itemIds = () => this.#keySnapshot()();

  /** The index of each sticky row. None on a server: it has no state to keep in rows out of view. */
  readonly #stickyIndices = computed<readonly number[]>(() => {
    const stickyIds = new Set(this.#isBrowser ? this.vdndVirtualForStickyItemIds() : []);
    if (stickyIds.size === 0) return [];
    return this.#itemIds().flatMap((id, index) => (stickyIds.has(id) ? [index] : []));
  });

  /**
   * Index of the dragged item in this list (-1 if not present or not dragging). The index where
   * the drag found its item is checked first: it spares a search of every ID.
   */
  readonly #draggedItemIndex = computed(() => {
    const draggedItem = this.#dragState.draggedItem();
    if (!draggedItem) return -1;

    const items = this.vdndVirtualForOf();
    const sourceIndex = this.#dragState.sourceIndex();
    if (sourceIndex !== null && sourceIndex >= 0 && sourceIndex < items.length) {
      const item = items[sourceIndex];
      if (
        this.vdndVirtualForItemIdFn()(item) === draggedItem.draggableId ||
        (draggedItem.data !== null && draggedItem.data !== undefined && item === draggedItem.data)
      ) {
        return sourceIndex;
      }
    }

    // The last item with the ID, as an index map filled in order would give
    const byId = this.#itemIds().lastIndexOf(draggedItem.draggableId);
    if (byId >= 0) {
      return byId;
    }

    const data = draggedItem.data as T | null | undefined;
    if (data !== null && data !== undefined) {
      return items.indexOf(data);
    }

    return -1;
  });

  /**
   * Index of the dragged item while the strategy excludes it (a drag from this list), else -1.
   * Only the source list looks for the dragged item (in all its IDs).
   */
  readonly #excludedDraggedIndex = computed(() => {
    const droppableId = this.#effectiveDroppableId();
    const isSourceList =
      this.#dragState.isDragging() &&
      droppableId !== undefined &&
      droppableId === this.#dragState.sourceDroppableId();
    return isSourceList ? this.#draggedItemIndex() : -1;
  });

  constructor() {
    // The strategy's items, registration and dragged-item exclusion
    bindListStrategy({
      strategy: this.#strategy,
      itemHeight: () =>
        (this.#viewport?.strategy
          ? this.#viewport.itemHeight()
          : this.vdndVirtualForItemHeight()) ?? DEFAULT_ITEM_HEIGHT,
      itemCount: () => this.vdndVirtualForOf().length,
      itemKeys: this.#itemIds,
      keySnapshot: this.#keySnapshot,
      droppableId: this.#effectiveDroppableId,
      excludedIndex: this.#excludedDraggedIndex,
      placeholderHeight: this.#placeholderHeight,
      scrollUntilMeasured: (scroll) => this.#scrollUntilMeasured(scroll),
    });

    // React to changes and update views
    effect(() => {
      this.#updateViews(this.#isViewCheckPending);
    });

    // The viewport's scroll range (and its rows' box in the page's flow) grows by the room the
    // placeholder makes, as the spacer does
    const viewport = this.#roomyViewport;
    if (viewport) {
      effect(() => viewport.setPlaceholderGap(this.#rowWindow.placeholderRoom()));
    }

    followDroppedRow({
      droppableId: this.#effectiveDroppableId,
      strategy: this.#strategy,
      itemIdAt: (index) => {
        const item = this.vdndVirtualForOf()[index];
        return item === undefined ? undefined : this.vdndVirtualForItemIdFn()(item);
      },
      viewport: this.#offsetRowsViewport,
    });
  }

  /**
   * Scroll to the item at `index`: its row starts at the top of the part the scroll container's
   * `scrollInsetTop` leaves uncovered. It goes by the items the list renders next, so it can be
   * called right after changing them. The row is there after that render: focus it in
   * `afterNextRender()`.
   */
  scrollToIndex(index: number): void {
    this.#requestScroll(index);
  }

  /** Where the element that scrolls has to be for a row to start below its `scrollInsetTop`. */
  #rowTop(index: number): number {
    this.#positionScrollContainer();
    const listTop = this.#inFlowViewport?.effectiveContentOffset() ?? this.#rowsTop();
    const covered = readScrollInset(this.#scrollElement(), 'top');
    return listTop + this.#rowWindow.rowOffset(index) - covered;
  }

  /** The element that scrolls: around a vdnd-virtual-content, that of its scroll container. */
  #scrollElement(): HTMLElement {
    return this.#inFlowViewport?.scrollElement ?? this.#scrollContainer.nativeElement;
  }

  /**
   * In a render hook: scroll with `scroll` and render the rows there, until they are measured (see
   * RowMeasurer).
   */
  #scrollUntilMeasured(scroll: () => void): void {
    this.#rowMeasurer.scrollUntilMeasured(() => {
      scroll();
      this.#commitViewport();
      this.#updateViews();
    });
  }

  /**
   * Have the scroll container take over the position and size it has now. One of the app's own
   * tells its new position only in its scroll event.
   */
  #commitViewport(): void {
    if (hasViewportChanges(this.#scrollContainer)) this.#scrollContainer.commitViewport();
  }

  ngOnInit(): void {
    // Server rendering: there is no ResizeObserver, and elements added outside the template
    // (spacer, placeholder) would not match the client's DOM during hydration. The browser adds
    // the spacer on init, so the server markup lacks only the list's scroll height until then.
    if (!this.#isBrowser) {
      return;
    }

    // Only create spacer when NOT inside a viewport component
    // (viewport provides its own spacer and wrapper positioning)
    if (!this.#useViewportPositioning) {
      this.#createSpacer();
      // Once the scroll container is in the page with its styles
      // (retried on later renders while it is not)
      const positionRef = afterEveryRender(
        () => {
          if (this.#positionScrollContainer()) {
            positionRef.destroy();
          }
        },
        { injector: this.#injector },
      );
    }

    // Render the rows of each scroll and resize before the browser paints it. A custom scroll
    // container that doesn't tell about them leaves it to the effect.
    const scrollContainer = this.#scrollContainer;
    if (hasViewportChanges(scrollContainer)) {
      this.#viewportChangeCleanup = scrollContainer.onViewportChange(this.#frameRender);
    }
  }

  ngDoCheck(): void {
    this.#isViewCheckPending = true;
  }

  ngAfterContentChecked(): void {
    this.#isViewCheckPending = false;
    if (this.#isLayoutPending) this.#layOutRows();
  }

  ngOnDestroy(): void {
    this.#viewportChangeCleanup?.();
    this.#roomyViewport?.setPlaceholderGap(0);
    this.#rowRenderer.destroy();
    this.#releaseScrollContainer();
  }

  /**
   * The rows and the spacer are positioned absolutely, so the scroll container (or an element
   * inside it) must be their containing block, or they would not scroll with it. When neither the
   * scroll container nor an element between it and the rows is positioned, give the scroll
   * container `position: relative`. Directives sharing the scroll container share that position:
   * it is restored when the rows of the last of them are gone. Once done, or with a viewport
   * (which positions its rows itself), it does nothing.
   *
   * Returns false while the scroll container is not in the page (its computed style is empty).
   */
  #positionScrollContainer(): boolean {
    if (this.#useViewportPositioning || this.#hasPositionedScrollContainer) return true;
    const scrollElement = this.#scrollContainer.nativeElement;
    if (!scrollElement.isConnected) return false;
    this.#hasPositionedScrollContainer = true;

    let element = parentAcrossShadow(this.#elementRef.nativeElement as Comment);
    while (element) {
      if (element === scrollElement) {
        const positioned = positionedScrollContainers.get(scrollElement);
        if (positioned) {
          positioned.users++;
          this.#usesScrollContainerPosition = true;
        } else if (!isPositioned(scrollElement)) {
          positionedScrollContainers.set(scrollElement, {
            users: 1,
            saved: scrollElement.style.position,
          });
          scrollElement.style.position = 'relative';
          this.#usesScrollContainerPosition = true;
        }
        break;
      }
      if (isPositioned(element)) break;
      element = parentAcrossShadow(element);
    }
    return true;
  }

  /**
   * Take out the spacer and stop using the scroll container's position. The rows keep their places
   * by both, so not before they are out of the page: a leave animation, of theirs or of an element
   * around the list, still shows them.
   */
  #releaseScrollContainer(): void {
    const spacer = this.#spacer;
    if (!spacer) return;

    const scrollElement = this.#scrollContainer.nativeElement;
    const rows = this.#rowRenderer.rows.flatMap(({ view }) => rootElements(view));
    this.#ngZone.runOutsideAngular(() => {
      onceRemoved(rows, () => {
        spacer.remove();
        this.#restoreScrollContainerPosition(scrollElement);
      });
    });
  }

  /** Restore the scroll container's position after its last user (see #positionScrollContainer). */
  #restoreScrollContainerPosition(scrollElement: HTMLElement): void {
    if (!this.#usesScrollContainerPosition) return;
    this.#usesScrollContainerPosition = false;

    const positioned = positionedScrollContainers.get(scrollElement);
    if (!positioned || --positioned.users > 0) return;

    positionedScrollContainers.delete(scrollElement);
    if (scrollElement.style.position === 'relative') {
      scrollElement.style.position = positioned.saved;
    }
  }

  /** Add the spacer, which gives the scroll container the height of all the rows. */
  #createSpacer(): void {
    // Create single spacer that maintains total scroll height
    const spacer = document.createElement('div');
    spacer.className = 'vdnd-virtual-for-spacer';
    spacer.style.cssText =
      'position: absolute; top: 0; left: 0; width: 1px; visibility: hidden; pointer-events: none;';

    // Insert spacer before the directive's anchor comment
    const comment = this.#elementRef.nativeElement;
    comment.parentNode?.insertBefore(spacer, comment);

    this.#spacer = spacer;
  }

  /** Whether the list has rendered the items and strategy it has now. */
  #isRendered(): boolean {
    const rendered = this.#rendered;
    // Before the first render, its inputs may not be set
    if (rendered.length === 0) return false;
    const current = untracked(() => [this.vdndVirtualForOf(), this.#strategy()]);
    return current.every((value) => rendered.includes(value));
  }

  /** Give the browser the scroll range of all the rows, by the heights measured so far. */
  #updateScrollRange(): void {
    this.#writeSpacerHeight();
    this.#roomyViewport?.updateScrollRange();
  }

  /** As #updateScrollRange(), but only of the directive's own spacer. */
  #writeSpacerHeight(): void {
    if (this.#spacer) this.#spacer.style.height = `${this.#rowWindow.rowsHeight()}px`;
  }

  /**
   * Render the rows and the placeholder, once something they are rendered from has changed. With
   * `viewCheckPending`, Angular checks the rows right after this.
   */
  #updateViews(viewCheckPending = false): void {
    const items = this.vdndVirtualForOf();
    const { start, end } = this.#rowWindow.range();
    const strategy = this.#strategy();
    strategy.version();
    const droppableId = this.#effectiveDroppableId();
    const sourceDroppableId = this.#dragState.sourceDroppableId();
    const isSourceList = droppableId ? droppableId === sourceDroppableId : true;
    // Only the source list keeps the dragged item rendered, so only it looks for the item
    const draggedIndex =
      this.#dragState.isDragging() && isSourceList ? this.#draggedItemIndex() : -1;
    const shouldKeepDragged = draggedIndex >= 0 && draggedIndex < items.length;
    const isDragging = this.#dragState.isDragging();
    const gap = this.#rowWindow.gap();
    const placeholderSlot = this.#rowWindow.placeholderSlot();
    const rowsHeight = this.#rowWindow.rowsHeight();
    const stickyIndices = this.#stickyIndices();
    const recycle = this.vdndVirtualForRecycleRows();
    // None, although it is required, when the app's own template query finds it only later
    const template = this.#rowTemplate() ?? null;

    // Everything the rows and the placeholder are rendered from. While none of it changed there
    // is nothing to do: the effect's run after #frameRender rendered a change in its scroll event.
    const rendered: readonly unknown[] = [
      items,
      start,
      end,
      strategy,
      strategy.version(),
      draggedIndex,
      isDragging,
      this.#dragState.draggedItem(),
      this.vdndVirtualForItemIdFn(),
      gap,
      placeholderSlot,
      rowsHeight,
      stickyIndices,
      recycle,
      template,
    ];
    const previous = this.#rendered;
    if (rendered.every((value, i) => Object.is(value, previous[i]))) return;
    this.#rendered = rendered;

    // Snapshot positions before the DOM changes so displaced items can slide
    this.#shiftAnimator?.beforeUpdate(isDragging, gap?.index ?? -1);

    this.#writeSpacerHeight();

    // Notify viewport of render start index for wrapper positioning
    this.#notifyViewportRenderStart(start);

    const rows = this.#calculateRowsToRender(
      items,
      start,
      end,
      shouldKeepDragged ? [...stickyIndices, draggedIndex] : stickyIndices,
    );
    this.#rowRenderer.render(this.#viewContainer, template, rows, { recycle, viewCheckPending });
    this.#isLayoutPending = viewCheckPending;
    if (!viewCheckPending) this.#layOutRows();
  }

  /**
   * Place and measure the rendered rows, and put the placeholder among them. Once the rows are
   * checked: that creates the root nodes of a row whose root is in a control flow block (`@if`), or
   * replaces them.
   */
  #layOutRows(): void {
    this.#isLayoutPending = false;
    if (this.#useViewportPositioning) {
      this.#placeStickyRows();
    } else {
      this.#positionRows();
    }
    this.#rowMeasurer.update();
    this.#renderPlaceholder(this.#rowWindow.placeholderSlot(), this.#rowWindow.gap());
  }

  /**
   * Without a viewport, position each row absolutely at its offset (with one, the rows are in the
   * flow, where the placeholder pushes them).
   */
  #positionRows(): void {
    for (const { view } of this.#rowRenderer.rows) {
      if (view.destroyed) continue;
      this.#positionRow(view, this.#rowWindow.rowOffset(view.context.index));
    }
  }

  /**
   * Position a row's root elements absolutely, unless they are at that offset already: a row
   * keeps its offset through most renders.
   */
  #positionRow(view: EmbeddedViewRef<VirtualForContext<T>>, offset: number): void {
    for (const element of rootElements(view)) {
      if (this.#positionedAt.get(element) === offset) continue;
      this.#positionedAt.set(element, offset);
      element.style.position = 'absolute';
      element.style.top = `${offset}px`;
      element.style.left = '0';
      element.style.right = '0';
    }
  }

  /**
   * Notify viewport of render start index for wrapper positioning.
   * With persistent excluded index, getOffsetForIndex already accounts for hidden items.
   */
  #notifyViewportRenderStart(start: number): void {
    if (!this.#useViewportPositioning) return;
    this.#viewport?.setRenderStartIndex(start);
  }

  /**
   * The rows to render: those in range, and those of `keptIndices` outside it (sticky rows and the
   * dragged item's). In the order of the items, so a row stays where it is in the DOM while it
   * scrolls in and out of the range: moved, it would lose the focus of a field in it.
   */
  #calculateRowsToRender(
    items: T[],
    start: number,
    end: number,
    keptIndices: readonly number[],
  ): RowEntry<VirtualForContext<T>>[] {
    const itemId = this.vdndVirtualForItemIdFn();
    const count = items.length;
    const rows: RowEntry<VirtualForContext<T>>[] = [];
    const ids = new Set<string>();
    const addRow = (id: string, index: number): void => {
      ids.add(id);
      const place = { index, first: index === 0, last: index === count - 1, count };
      rows.push({ key: id, context: { $implicit: items[index], ...place } });
    };

    for (let i = start; i <= end; i++) {
      const id = itemId(items[i]);
      if (ids.has(id)) {
        this.#warnDuplicateId(id);
        continue;
      }
      addRow(id, i);
    }

    for (const index of keptIndices) {
      const id = itemId(items[index]);
      // In range, or the dragged item's and sticky too
      if (!ids.has(id)) addRow(id, index);
    }

    return rows.sort((a, b) => a.context.index - b.context.index);
  }

  /** Only the first item with an ID renders, with a warning in dev mode. */
  #warnDuplicateId(id: string): void {
    if (isDevMode()) {
      console.warn(
        `[ngx-virtual-dnd] vdndVirtualFor has two items with the ID ${id} and renders only the ` +
          'first. Give every item a unique ID (itemIdFn).',
      );
    }
  }

  /**
   * Put the placeholder in its slot among the rows, or take it out of the DOM. Without a viewport
   * it is positioned absolutely as the rows are, in the gap they leave.
   */
  #renderPlaceholder(slot: number, gap: PlaceholderGap | null): void {
    if (gap === null || slot < 0) {
      this.#rowRenderer.removePlaceholder();
      return;
    }
    const placeholder = (this.#placeholder ??= this.#createPlaceholder());
    placeholder.style.height = `${gap.height}px`;
    if (!this.#useViewportPositioning) {
      placeholder.style.top = `${gap.offset}px`;
    }
    this.#rowRenderer.placePlaceholder(this.#viewContainer, gap.index, placeholder);
  }

  #createPlaceholder(): HTMLElement {
    const placeholder = document.createElement('div');
    placeholder.className = 'vdnd-drag-placeholder vdnd-drag-placeholder-visible';
    placeholder.style.cssText = 'display: block; pointer-events: none;';
    if (!this.#useViewportPositioning) {
      placeholder.style.position = 'absolute';
      placeholder.style.left = '0';
      placeholder.style.right = '0';
    }
    return placeholder;
  }

  /**
   * Static method for Angular's structural directive microsyntax.
   */
  // Angular's template type checker reads the signature only: the parameters exist for the type
  // predicate.
  /* eslint-disable @typescript-eslint/no-unused-vars */
  static ngTemplateContextGuard<T>(
    _dir: VdndVirtualFor<T>,
    _ctx: unknown,
  ): _ctx is VirtualForContext<T> {
    return true;
  }
  /* eslint-enable @typescript-eslint/no-unused-vars */
}
