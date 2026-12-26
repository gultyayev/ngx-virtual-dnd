import {
  afterEveryRender,
  computed,
  Directive,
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
import { VDND_SCROLL_CONTAINER } from '../tokens/scroll-container.token';
import {
  VDND_IN_FLOW_VIEWPORT,
  VDND_OFFSET_ROWS_VIEWPORT,
  VDND_VIRTUAL_VIEWPORT,
} from '../tokens/virtual-viewport.token';
import { DragStateService } from '../services/drag-state.service';
import { DroppableDirective } from './droppable.directive';
import type { VirtualScrollStrategy } from '../models/virtual-scroll-strategy';
import { FixedHeightStrategy } from '../strategies/fixed-height.strategy';
import { DynamicHeightStrategy } from '../strategies/dynamic-height.strategy';
import { bindListStrategy, createHeightStrategy } from '../strategies/strategy-binding';
import { VDND_ANIMATION_CONFIG } from '../tokens/animation-config.token';
import { ShiftAnimationEntry, ShiftAnimator } from '../utils/shift-animator';
import { onceRemoved } from '../utils/once-removed';
import { createRowWindow, PlaceholderGap } from '../rendering/row-window';
import { rootElements, RowEntry, RowRenderer } from '../rendering/row-renderer';
import { hasViewportChanges } from '../utils/viewport-changes';

/**
 * Context provided to the template for each virtual item.
 */
export interface VirtualForContext<T> {
  /** The item data (also available as implicit context) */
  $implicit: T;
  /** The item's index in the original array */
  index: number;
  /** Whether this is the first visible item */
  first: boolean;
  /** Whether this is the last visible item */
  last: boolean;
  /** Count of total items */
  count: number;
}

/**
 * Scroll containers given `position: relative` by a `*vdndVirtualFor`: the directives that rely on
 * it, and the inline position to restore once the last of them is destroyed.
 */
const positionedScrollContainers = new WeakMap<HTMLElement, { users: number; saved: string }>();

/** Whether an element (in the page) is positioned: a containing block for absolute children. */
function isPositioned(element: HTMLElement): boolean {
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
 *   <ng-container *vdndVirtualFor="let item of items(); trackBy: trackById">
 *     <div class="item">{{ item.name }}</div>
 *   </ng-container>
 * </vdnd-virtual-viewport>
 * ```
 *
 * @example
 * Standalone usage (itemHeight required):
 * ```html
 * <div vdndScrollable style="overflow: auto; height: 400px">
 *   <ng-container *vdndVirtualFor="let item of items(); itemHeight: 50; trackBy: trackById">
 *     <div class="item">{{ item.name }}</div>
 *   </ng-container>
 * </div>
 * ```
 */
@Directive({
  selector: '[vdndVirtualFor][vdndVirtualForOf]',
})
export class VirtualForDirective<T> implements OnInit, OnDestroy {
  readonly #templateRef = inject(TemplateRef<VirtualForContext<T>>);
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

  /** A vdnd-virtual-viewport, whose rows start rowsOffset() px down (see #rowsScrollTop) */
  readonly #offsetRowsViewport = inject(VDND_OFFSET_ROWS_VIEWPORT, { optional: true });

  /** The viewport when its rows' box is in the page's flow (see VDND_IN_FLOW_VIEWPORT) */
  readonly #inFlowViewport = (() => {
    const viewport = inject(VDND_IN_FLOW_VIEWPORT, { optional: true });
    // Not that of an outer list, around the viewport this list is in
    return viewport !== null && viewport === this.#viewport ? viewport : null;
  })();

  /**
   * Optional parent droppable directive.
   * When present, droppableId is inherited automatically.
   */
  readonly #droppable = inject(DroppableDirective, { optional: true });

  /** Slides items displaced by the placeholder (only when VDND_ANIMATION_CONFIG is provided) */
  readonly #shiftAnimator = this.#createShiftAnimator();

  /** Whether we're inside a viewport component (use wrapper positioning) */
  readonly #useViewportPositioning = this.#viewport !== null;

  /** The rows, which it always recycles */
  readonly #rowRenderer = new RowRenderer<VirtualForContext<T>>({
    shiftAnimator: this.#shiftAnimator,
    draggedElement: () => this.#dragState.draggedItem()?.element,
    rowLeaves: (view) => this.#stopMeasuringRow(view),
  });

  /** The offset each row element was last positioned at (see #layoutRows) */
  readonly #positionedAt = new WeakMap<HTMLElement, number>();

  /** Single spacer element for scroll height */
  #spacer: HTMLDivElement | null = null;

  /** Placeholder element for drag operations */
  #placeholder: HTMLDivElement | null = null;

  /** Whether this directive counts as a user of the position it set on the scroll container */
  #usesScrollContainerPosition = false;

  /** Stops rendering the scroll container's viewport changes before they are painted */
  #viewportChangeCleanup: (() => void) | null = null;

  /** What the last #updateViews rendered from (see there) */
  #rendered: readonly unknown[] | null = null;

  /** ResizeObserver for dynamic height measurement */
  #resizeObserver: ResizeObserver | null = null;

  /** Map from observed HTMLElement to its trackBy key (reset with each new observer) */
  #observedElements = new WeakMap<HTMLElement, unknown>();

  // ========== Inputs ==========

  /** The array of items to iterate over */
  vdndVirtualForOf = input.required<T[]>();

  /**
   * Height of each item in pixels (used as estimate in dynamic mode).
   * Optional when inside a viewport component — inherited from the viewport's strategy.
   */
  vdndVirtualForItemHeight = input<number>();

  /** Track-by function for efficient updates */
  vdndVirtualForTrackBy = input.required<(index: number, item: T) => unknown>();

  /** Number of items to render outside the visible area */
  vdndVirtualForOverscan = input<number>(3);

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
   * Effective droppable ID — uses explicit input or inherits from parent DroppableDirective.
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
            '(vdnd-virtual-viewport or vdnd-virtual-content). Falling back to 50px.',
        );
      }
      return new FixedHeightStrategy(50);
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

  // ========== Computed Values ==========

  /**
   * The scroll position from where the rows start. A vdnd-virtual-viewport's rows start
   * rowsOffset() px down its scroll area (its content offset or top scroll inset), but its
   * scrollTop() is the raw position, so subtract the offset here. vdnd-virtual-content's
   * scrollTop() already excludes its offset.
   */
  #rowsScrollTop(): number {
    const scrollTop = this.#scrollContainer.scrollTop();
    const viewport = this.#offsetRowsViewport;
    return viewport === null || viewport !== this.#viewport
      ? scrollTop
      : scrollTop - viewport.rowsOffset();
  }

  /**
   * Which rows to render and the gap the placeholder opens among them. Without a viewport,
   * #layoutRows moves the absolutely positioned rows by the gap; with one, the placeholder pushes
   * them in the flow.
   */
  readonly #rowWindow = createRowWindow({
    strategy: this.#strategy,
    itemCount: () => this.vdndVirtualForOf().length,
    overscan: () => this.vdndVirtualForOverscan(),
    scrollTop: () => this.#rowsScrollTop(),
    viewportHeight: () => this.#scrollContainer.containerHeight(),
    placeholderIndex: this.#placeholderIndex,
    placeholderHeight: () => this.#placeholderHeight(this.#strategy(), this.#placeholderIndex()),
    excludedIndex: () => this.#excludedDraggedIndex(),
  });

  /**
   * Every item's track key, in order. Computed once per items change, and only when something
   * reads it: a dynamic-height strategy or a drag. A fixed-height strategy needs only the count.
   */
  readonly #keySnapshot = computed(() => {
    const items = this.vdndVirtualForOf();
    const key = this.vdndVirtualForTrackBy();
    // A keyboard drag can retain this version without reading all its keys on pickup.
    return computed(() => items.map((item, index) => key(index, item)));
  });
  readonly #itemKeys = () => this.#keySnapshot()();

  /**
   * Index of the dragged item in this list (-1 if not present or not dragging). The index where
   * the drag found its item is checked first: it spares a search of every track key.
   */
  readonly #draggedItemIndex = computed(() => {
    const draggedItem = this.#dragState.draggedItem();
    if (!draggedItem) return -1;

    const items = this.vdndVirtualForOf();
    const sourceIndex = this.#dragState.sourceIndex();
    if (sourceIndex !== null && sourceIndex >= 0 && sourceIndex < items.length) {
      const item = items[sourceIndex];
      if (
        this.vdndVirtualForTrackBy()(sourceIndex, item) === draggedItem.draggableId ||
        (draggedItem.data !== null && draggedItem.data !== undefined && item === draggedItem.data)
      ) {
        return sourceIndex;
      }
    }

    // The last item with the key, as an index map filled in order would give
    const byId = this.#itemKeys().lastIndexOf(draggedItem.draggableId);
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
   * Only the source list looks for the dragged item (in all its keys).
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
      itemCount: () => this.vdndVirtualForOf().length,
      itemKeys: this.#itemKeys,
      keySnapshot: this.#keySnapshot,
      droppableId: this.#effectiveDroppableId,
      excludedIndex: this.#excludedDraggedIndex,
      // The dragged item's (see #placeholderHeight)
      placeholderHeight: () => this.#dragState.draggedItem()?.height ?? 0,
    });

    // Measure item heights in dynamic height mode: the directive's own input, or the viewport's
    // strategy when inherited. Both can change at runtime, and the strategy is replaced when they
    // do, so this creates, replaces or removes the observer. A new observer reports every
    // rendered item, so a new strategy gets their heights.
    effect((onCleanup) => {
      // Read the strategy first so the effect tracks its replacement even when the input is on
      const strategy = this.#strategy();
      const measure =
        this.vdndVirtualForDynamicItemHeight() || strategy instanceof DynamicHeightStrategy;
      // No ResizeObserver during server rendering
      if (!measure || !this.#isBrowser) {
        return;
      }
      untracked(() => this.#startMeasuring());
      onCleanup(() => this.#stopMeasuring());
    });

    // React to changes and update views
    effect(() => {
      this.#updateViews();
    });

    // A rows' box in the page's flow grows by the room the placeholder makes, as the spacer does
    const inFlowViewport = this.#inFlowViewport;
    if (inFlowViewport) {
      effect(() => inFlowViewport.setPlaceholderGap(this.#rowWindow.placeholderRoom()));
    }

    // A row dropped in from another list counts at the strategy's estimate until it is measured:
    // the rows would shrink by the difference for a frame, and a scroll container scrolled near
    // its end (the page) would clamp its scroll position for good. Give the row the height the
    // item had, when the app inserted it at the drop index under its draggable ID.
    effect(() => {
      const ended = this.#dragState.endedDragState();
      untracked(() => {
        const droppableId = this.#effectiveDroppableId();
        const item = ended?.draggedItem;
        const index = ended?.placeholderIndex;
        if (
          !item ||
          !droppableId ||
          index === null ||
          index === undefined ||
          this.#dragState.wasCancelled() ||
          ended?.activeDroppableId !== droppableId ||
          ended.sourceDroppableId === droppableId
        ) {
          return;
        }
        if (this.#itemKeys()[index] === item.draggableId) {
          this.#strategy().setMeasuredHeight(item.draggableId, item.height);
        }
      });
    });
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
      this.#updateSpacers();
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

    // Create placeholder element for drag operations
    this.#createPlaceholder();

    // Render the rows of each scroll and resize before the browser paints it. A custom scroll
    // container that doesn't tell about them leaves it to the effect.
    const scrollContainer = this.#scrollContainer;
    if (hasViewportChanges(scrollContainer)) {
      this.#viewportChangeCleanup = scrollContainer.onViewportChange(() => this.#renderNow());
    }
  }

  ngOnDestroy(): void {
    this.#viewportChangeCleanup?.();
    this.#inFlowViewport?.setPlaceholderGap(0);
    // Detached, so not destroyed with this view. The rendered rows are: destroying them here would
    // take them out of the page before a leave animation that still shows them.
    this.#rowRenderer.destroyPool();

    this.#releaseScrollContainer();

    // Clean up placeholder element
    this.#placeholder?.remove();

    // Clean up ResizeObserver
    this.#resizeObserver?.disconnect();

    this.#shiftAnimator?.cancelAll();
  }

  #createShiftAnimator(): ShiftAnimator | null {
    const config = inject(VDND_ANIMATION_CONFIG, { optional: true });
    if (!config) return null;
    return new ShiftAnimator({
      config,
      injector: this.#injector,
      getScrollElement: () => this.#scrollContainer.nativeElement,
      getEntries: () => this.#shiftAnimationEntries(),
    });
  }

  /** The rendered rows' elements and the placeholder. */
  *#shiftAnimationEntries(): Iterable<ShiftAnimationEntry> {
    yield* this.#rowRenderer.shiftEntries();
    const placeholder = this.#placeholder;
    if (placeholder?.isConnected) {
      yield [placeholder, placeholder];
    }
  }

  /**
   * Create the placeholder element for drag operations.
   */
  #createPlaceholder(): void {
    const placeholder = document.createElement('div');
    placeholder.className = 'vdnd-drag-placeholder vdnd-drag-placeholder-visible';
    placeholder.style.cssText = 'display: block; pointer-events: none;';
    // Without a viewport the rows are positioned absolutely, so the placeholder is too
    if (!this.#useViewportPositioning) {
      placeholder.style.position = 'absolute';
      placeholder.style.left = '0';
      placeholder.style.right = '0';
    }
    this.#placeholder = placeholder;
  }

  /** The placeholder's height: the dragged item's, else the strategy's for the index. */
  #placeholderHeight(strategy: VirtualScrollStrategy, placeholderIndex: number): number {
    return this.#dragState.draggedItem()?.height ?? strategy.getItemHeight(placeholderIndex);
  }

  /**
   * The rows and the spacer are positioned absolutely, so the scroll container (or an element
   * inside it) must be their containing block, or they would not scroll with it. When neither the
   * scroll container nor an element between it and the rows is positioned, give the scroll
   * container `position: relative`. Directives sharing the scroll container share that position:
   * it is restored when the rows of the last of them are gone.
   *
   * Returns false while the scroll container is not in the page (its computed style is empty).
   */
  #positionScrollContainer(): boolean {
    const scrollElement = this.#scrollContainer.nativeElement;
    if (!scrollElement.isConnected) return false;

    let element = (this.#elementRef.nativeElement as Comment).parentElement;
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
        return true;
      }
      if (isPositioned(element)) return true;
      element = element.parentElement;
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

  /**
   * Set up spacer element for scroll height.
   */
  #updateSpacers(): void {
    // Create single spacer that maintains total scroll height
    const spacer = document.createElement('div');
    spacer.className = 'vdnd-virtual-for-spacer';
    spacer.style.cssText =
      'position: absolute; top: 0; left: 0; width: 1px; visibility: hidden; pointer-events: none;';

    // Insert spacer before the directive's anchor comment
    const comment = this.#elementRef.nativeElement;
    comment.parentNode?.insertBefore(spacer, comment);

    this.#spacer = spacer;

    // Update spacer height reactively
    // Must pass injector since we're outside constructor
    effect(
      () => {
        spacer.style.height = `${this.#rowWindow.rowsHeight()}px`;
      },
      { injector: this.#injector },
    );
  }

  /** Create the ResizeObserver and observe the items already rendered. */
  #startMeasuring(): void {
    this.#setupResizeObserver();
    for (const { key, view } of this.#rowRenderer.rows) {
      this.#measureRow(key, rootElements(view));
    }
  }

  /** Disconnect the ResizeObserver and forget what it observed. */
  #stopMeasuring(): void {
    this.#resizeObserver?.disconnect();
    this.#resizeObserver = null;
    this.#observedElements = new WeakMap();
  }

  /**
   * Set up ResizeObserver for dynamic height measurement.
   */
  #setupResizeObserver(): void {
    this.#ngZone.runOutsideAngular(() => {
      this.#resizeObserver = new ResizeObserver((entries) => {
        const strategy = this.#strategy();
        for (const entry of entries) {
          const element = entry.target as HTMLElement;
          const key = this.#observedElements.get(element);
          if (key === undefined) continue;

          const height = entry.borderBoxSize?.[0]?.blockSize ?? element.offsetHeight;
          if (height > 0) {
            strategy.setMeasuredHeight(key, height);
          }
        }
      });
    });
  }

  /** Observe a row's root elements for height changes, as the row with this key. */
  #measureRow(key: unknown, elements: readonly HTMLElement[]): void {
    if (!this.#resizeObserver) return;

    for (const element of elements) {
      // An observed element has this key: a row that leaves stops being observed
      if (this.#observedElements.has(element)) continue;
      this.#observedElements.set(element, key);
      this.#resizeObserver.observe(element, { box: 'border-box' });
    }
  }

  /** Stop observing the root elements of a row that leaves. */
  #stopMeasuringRow(view: EmbeddedViewRef<VirtualForContext<T>>): void {
    if (!this.#resizeObserver) return;

    for (const element of rootElements(view)) {
      this.#observedElements.delete(element);
      this.#resizeObserver.unobserve(element);
    }
  }

  /**
   * Render the rows of a scroll position or size the scroll container committed (in its scroll
   * event or resize observer callback): before the browser paints the frame that first shows it.
   * Rendered later (the effect runs in the change detection the commit schedules, after that
   * frame), a fast scroll would paint blank space wherever it moved past the overscan, and a list
   * shown again or grown taller would paint where it has no rows. Run in Angular's zone, as change
   * detection is: the listeners of the rows it creates run there. The effect then finds nothing
   * left to render.
   */
  #renderNow(): void {
    this.#ngZone.run(() => this.#updateViews());
  }

  /**
   * Update the rendered views with true view recycling.
   * Views are kept in the DOM and have their context updated in place when possible.
   */
  #updateViews(): void {
    const items = this.vdndVirtualForOf();
    const { start, end } = this.#rowWindow.range();
    const strategy = this.#strategy();
    strategy.version();
    const placeholderIndex = this.#placeholderIndex();
    const showPlaceholder = this.#shouldShowPlaceholder();
    const droppableId = this.#effectiveDroppableId();
    const sourceDroppableId = this.#dragState.sourceDroppableId();
    const isSourceList = droppableId ? droppableId === sourceDroppableId : true;
    // Only the source list keeps the dragged item rendered, so only it looks for the item
    const draggedIndex =
      this.#dragState.isDragging() && isSourceList ? this.#draggedItemIndex() : -1;
    const shouldKeepDragged = draggedIndex >= 0 && draggedIndex < items.length;
    const isDragging = this.#dragState.isDragging();
    const gap = this.#rowWindow.gap();

    // Everything the rows and the placeholder are rendered from. While none of it changed there
    // is nothing to reconcile: a scroll within the rendered range (most scroll events), and the
    // effect's run after #renderNow rendered a change in its scroll event. The rows are still
    // positioned and measured, which costs nothing for rows that are (see #layoutRows).
    const rendered: readonly unknown[] = [
      items,
      start,
      end,
      strategy,
      strategy.version(),
      placeholderIndex,
      showPlaceholder,
      draggedIndex,
      isDragging,
      this.#dragState.draggedItem(),
      this.vdndVirtualForTrackBy(),
      gap,
    ];
    const previous = this.#rendered;
    if (previous && rendered.every((value, i) => Object.is(value, previous[i]))) {
      this.#layoutRows(strategy, gap);
      return;
    }
    this.#rendered = rendered;

    // Snapshot positions before the DOM changes so displaced items can slide
    this.#shiftAnimator?.beforeUpdate(isDragging, placeholderIndex);

    // Notify viewport of render start index for wrapper positioning
    this.#notifyViewportRenderStart(start);

    // 1. Build the list of rows to render
    const { rows, placeholderSlot } = this.#calculateRowsToRender({
      items,
      start,
      end,
      placeholderIndex,
      shouldKeepDragged,
      draggedIndex,
    });

    // Remove placeholder from DOM if not needed
    if (!showPlaceholder) {
      this.#placeholder?.remove();
    }

    // 2. Reconcile views with the DOM
    this.#rowRenderer.render(this.#viewContainer, this.#templateRef, rows, {
      recycle: true,
      viewCheckPending: false,
    });
    this.#layoutRows(strategy, gap);

    // 3. Position placeholder in DOM
    if (showPlaceholder) {
      this.#positionPlaceholder(placeholderSlot, strategy, placeholderIndex);
    }
  }

  /**
   * Position and measure the rendered rows: all #updateViews leaves to do when nothing it renders
   * them from changed (a scroll within the rendered range). Without a viewport, each row is
   * positioned absolutely at its offset, and those at or after the gap move down by its height
   * (with a viewport, the placeholder pushes them in the flow). Run after the rows are checked,
   * which creates the root nodes of a row whose root is in a control flow block (`@if`), or
   * replaces them.
   */
  #layoutRows(strategy: VirtualScrollStrategy, gap: PlaceholderGap | null): void {
    for (const { key, view } of this.#rowRenderer.rows) {
      if (view.destroyed) continue;
      const elements = rootElements(view);
      if (!this.#useViewportPositioning) {
        const { index } = view.context;
        const offset = strategy.getOffsetForIndex(index);
        this.#positionRow(elements, gap && index >= gap.index ? offset + gap.height : offset);
      }
      this.#measureRow(key, elements);
    }
  }

  /**
   * Position a row's root elements absolutely, unless they are at that offset already: a row
   * keeps its offset through most renders.
   */
  #positionRow(elements: readonly HTMLElement[], offset: number): void {
    for (const element of elements) {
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
   * Calculate the rows to render, and the row the placeholder goes before (their count: after the
   * last one, -1: none). The dragged item keeps its row when scrolled out of range.
   */
  #calculateRowsToRender(params: {
    items: T[];
    start: number;
    end: number;
    placeholderIndex: number;
    shouldKeepDragged: boolean;
    draggedIndex: number;
  }): { rows: RowEntry<VirtualForContext<T>>[]; placeholderSlot: number } {
    const { items, start, end, placeholderIndex, shouldKeepDragged, draggedIndex } = params;
    const trackByFn = this.vdndVirtualForTrackBy();
    const count = items.length;
    const lastInRange = Math.min(end, count - 1);
    const rows: RowEntry<VirtualForContext<T>>[] = [];
    const keys = new Set<unknown>();
    const addRow = (key: unknown, index: number, first: boolean, last: boolean): void => {
      rows.push({ key, context: { $implicit: items[index], index, first, last, count } });
    };

    // The placeholder goes where the whole list has it: before the item at its index, before the
    // rows when its slot is above them and after them when below. A slot that a jump moved out of
    // the range never leaves it among the rows: with a viewport, it would push them out of place.
    let placeholderSlot = placeholderIndex >= 0 && placeholderIndex < start ? 0 : -1;
    for (let i = start; i <= lastInRange; i++) {
      if (i === placeholderIndex) {
        placeholderSlot = rows.length;
      }
      const key = trackByFn(i, items[i]);
      if (keys.has(key)) {
        this.#warnDuplicateTrackByKey(key);
        continue;
      }
      keys.add(key);
      addRow(key, i, i === start, i === lastInRange);
    }
    if (placeholderIndex > lastInRange) {
      placeholderSlot = rows.length;
    }

    // Keep dragged item view alive when scrolled out of range
    if (shouldKeepDragged && (draggedIndex < start || draggedIndex > end)) {
      const key = trackByFn(draggedIndex, items[draggedIndex]);
      if (!keys.has(key)) {
        addRow(key, draggedIndex, draggedIndex === 0, draggedIndex === count - 1);
      }
    }

    return { rows, placeholderSlot };
  }

  /** Only the first item with a key renders, with a warning in dev mode. */
  #warnDuplicateTrackByKey(key: unknown): void {
    if (isDevMode()) {
      console.warn(
        `[ngx-virtual-dnd] Duplicate trackBy key detected in vdndVirtualFor: ${String(key)}. ` +
          'Skipping duplicate item to avoid view reconciliation errors.',
      );
    }
  }

  /** Put the placeholder before the row at `slot` (see #calculateRowsToRender), in its gap. */
  #positionPlaceholder(
    slot: number,
    strategy: VirtualScrollStrategy,
    placeholderIndex: number,
  ): void {
    const placeholder = this.#placeholder;
    if (!placeholder) {
      return;
    }

    // Use the dragged item's height if available, otherwise use strategy height
    placeholder.style.height = `${this.#placeholderHeight(strategy, placeholderIndex)}px`;
    // Without a viewport, place it in the gap the rows leave at its index. Also while the index
    // is outside the rendered range, so a placeholder left in the DOM never covers a row.
    if (!this.#useViewportPositioning && placeholderIndex >= 0) {
      placeholder.style.top = `${strategy.getOffsetForIndex(placeholderIndex)}px`;
    }

    if (slot >= 0) {
      this.#rowRenderer.placeBefore(this.#viewContainer, slot, placeholder);
    }
  }

  /**
   * Static method for Angular's structural directive microsyntax.
   */
  // Angular's template type checker reads the signature only: the parameters exist for the type
  // predicate.
  /* eslint-disable @typescript-eslint/no-unused-vars */
  static ngTemplateContextGuard<T>(
    _dir: VirtualForDirective<T>,
    _ctx: unknown,
  ): _ctx is VirtualForContext<T> {
    return true;
  }
  /* eslint-enable @typescript-eslint/no-unused-vars */
}
