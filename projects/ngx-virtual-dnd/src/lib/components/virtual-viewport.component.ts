import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  OnInit,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import {
  VDND_OFFSET_ROWS_VIEWPORT,
  VDND_VIRTUAL_VIEWPORT,
  VdndVirtualViewportContext,
} from '../tokens/virtual-viewport.token';
import { VDND_SCROLL_CONTAINER, VdndScrollContainer } from '../tokens/scroll-container.token';
import type { AutoScrollConfig } from '../services/auto-scroll.service';
import { createScrollArea } from '../utils/scroll-area';
import { validScrollInset } from '../utils/scroll-insets';
import type { ViewportListener } from '../utils/viewport-changes';
import type { VirtualScrollStrategy } from '../models/virtual-scroll-strategy';
import { createHeightStrategy } from '../strategies/strategy-binding';

/** The styles of `vdnd-virtual-viewport` and of `vdnd-sortable-list`, which is one too (internal) */
export const VIEWPORT_STYLES = `
  :host {
    display: block;
    overflow: auto;
    position: relative;
    /* Disable browser scroll anchoring to prevent scroll position adjustments
       when DOM changes (e.g., placeholder position updates during drag) */
    overflow-anchor: none;
  }

  .vdnd-viewport-spacer {
    position: absolute;
    left: 0;
    width: 1px;
    visibility: hidden;
    pointer-events: none;
  }

  .vdnd-viewport-content {
    position: absolute;
    left: 0;
    right: 0;
    will-change: transform;
  }
`;

/**
 * A virtual viewport component that provides efficient wrapper-based positioning
 * for virtual scrolling. This component acts as the scroll container and provides
 * a content wrapper with GPU-accelerated transform positioning.
 *
 * Use this component when you need virtual scrolling with optimal performance.
 * Items rendered inside via `*vdndVirtualFor` will be positioned using a single
 * transform on the wrapper, rather than individual absolute positioning.
 *
 * @example
 * Basic usage:
 * ```html
 * <vdnd-virtual-viewport [itemHeight]="50" style="height: 400px;">
 *   <ng-container *vdndVirtualFor="let item of items(); itemIdFn: itemId">
 *     <div class="item">{{ item.name }}</div>
 *   </ng-container>
 * </vdnd-virtual-viewport>
 * ```
 *
 * @example
 * With dynamic item heights:
 * ```html
 * <vdnd-virtual-viewport
 *   [itemHeight]="50"
 *   [dynamicItemHeight]="true"
 *   style="height: 400px;">
 *   <ng-container *vdndVirtualFor="let item of items(); itemIdFn: itemId">
 *     <div class="item">{{ item.name }}</div>
 *   </ng-container>
 * </vdnd-virtual-viewport>
 * ```
 */
@Component({
  selector: 'vdnd-virtual-viewport',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    { provide: VDND_VIRTUAL_VIEWPORT, useExisting: VdndVirtualViewport },
    { provide: VDND_OFFSET_ROWS_VIEWPORT, useExisting: VdndVirtualViewport },
    { provide: VDND_SCROLL_CONTAINER, useExisting: VdndVirtualViewport },
  ],
  host: {
    class: 'vdnd-virtual-viewport',
    // Read by the drag index calculator: this element scrolls its own rows, which start
    // data-content-offset px below the top of the scroll area
    'data-virtual-viewport': '',
    '[attr.data-content-offset]': 'rowsOffset()',
    // Caps how deep a preview taller than the rows reaches into them
    '[attr.data-item-height]': 'itemHeight()',
    '[attr.data-scroll-inset-top]': 'rowsTopSpace() || null',
    '[attr.data-scroll-inset-bottom]': 'rowsBottomSpace() || null',
  },
  styles: VIEWPORT_STYLES,
  template: `
    <!-- Spacer maintains total scroll height -->
    <div
      class="vdnd-viewport-spacer"
      [style.top.px]="rowsOffset()"
      [style.height.px]="totalHeight() + placeholderGap() + rowsBottomSpace()"
    ></div>

    <!-- Content wrapper with GPU-accelerated transform. The space reserved below the rows follows
         the last one rendered, the placeholder after it too. Its transform is written, not bound:
         it moves with the rows, which *vdndVirtualFor renders in the scroll event (see
         setRenderStartIndex). -->
    <div
      #content
      class="vdnd-viewport-content"
      [style.top.px]="rowsOffset()"
      [style.padding-bottom.px]="rowsBottomSpace()"
    >
      <ng-content></ng-content>
    </div>
  `,
})
export class VdndVirtualViewport
  implements VdndVirtualViewportContext, VdndScrollContainer, OnInit
{
  readonly #elementRef = inject(ElementRef<HTMLElement>);
  readonly #changeDetector = inject(ChangeDetectorRef);

  /** The content wrapper (cannot use ES private with viewChild) */
  private readonly content = viewChild<string, ElementRef<HTMLElement>>('content', {
    read: ElementRef,
  });

  /** Content transform last written to the content wrapper */
  #contentTransformSet: string | null = null;

  /**
   * The actual first rendered item index, set by VdndVirtualFor.
   * This accounts for overscan and is used for wrapper positioning.
   */
  readonly #renderStartIndex = signal(0);

  // ========== Inputs ==========

  /** Height of each item in pixels (used as estimate in dynamic mode) */
  itemHeight = input.required<number>();

  /**
   * Enable dynamic item height mode.
   * When true, items are auto-measured via ResizeObserver and `itemHeight`
   * serves as the initial estimate for unmeasured items.
   */
  dynamicItemHeight = input<boolean>(false);

  /** Offset for content below headers (in pixels) */
  contentOffset = input<number>(0);

  /** Unique ID for this scroll container (used for auto-scroll registration) */
  scrollContainerId = input<string>();

  /** Whether auto-scroll is enabled when dragging near edges */
  autoScrollEnabled = input<boolean>(true);

  /** Auto-scroll configuration */
  autoScrollConfig = input<Partial<AutoScrollConfig>>({});

  /**
   * Space (px) at the top of the viewport covered by content pinned over it, such as a header
   * overlaid on its rows. A drag treats the viewport as starting below it: `constrainToContainer`
   * keeps the preview under it, the top autoscroll zone starts at its lower edge (the pointer over
   * it scrolls at full speed), a pointer over it is not over the list, and a keyboard drag keeps
   * the placeholder below it. The rows start below it (or `contentOffset` down, when that is
   * more) and the scroll range ends with as much space below them as `scrollInsetBottom` covers,
   * so the first and last rows can scroll clear of both. Measured from the element's border box.
   */
  scrollInsetTop = input<number>(0);

  /** Space (px) at the bottom of the viewport covered by content pinned over it: see `scrollInsetTop`. */
  scrollInsetBottom = input<number>(0);

  /**
   * How far down the scroll area the rows start: `contentOffset`, or `scrollInsetTop` when that
   * covers more. Public for `*vdndVirtualFor` (through an internal token), not for consumers.
   *
   * @internal
   */
  readonly rowsOffset = computed(() => Math.max(this.contentOffset(), this.rowsTopSpace()));

  /** The space covered above the rows: `scrollInsetTop`, or 0 when negative or invalid. */
  protected readonly rowsTopSpace = computed(() => validScrollInset(this.scrollInsetTop()));

  /** The space reserved below the rows: `scrollInsetBottom`, or 0 when negative or invalid. */
  protected readonly rowsBottomSpace = computed(() => validScrollInset(this.scrollInsetBottom()));

  /** The scroll position and height, autoscroll and insets of this element */
  readonly #scrollArea = createScrollArea('vdnd-viewport', this, VdndVirtualViewport);

  // ========== Strategy ==========

  /** The virtual scroll strategy, created based on dynamicItemHeight input */
  readonly #strategy = computed<VirtualScrollStrategy>(() =>
    createHeightStrategy(this.itemHeight(), this.dynamicItemHeight()),
  );

  get strategy(): VirtualScrollStrategy {
    return this.#strategy();
  }

  // ========== Computed Values ==========

  /** Total height of all items (for scroll height), derived from strategy item count */
  readonly totalHeight = computed(() => {
    const s = this.#strategy();
    s.version();
    return s.getTotalHeight(s.getItemCount());
  });

  /** Transform for content wrapper positioning */
  readonly contentTransform = computed(() => {
    const startIndex = this.#renderStartIndex();
    const s = this.#strategy();
    s.version();
    const offset = s.getOffsetForIndex(startIndex);
    return `translateY(${offset}px)`;
  });

  /**
   * The gap the placeholder of an item dragged in from another list opens among the rows. The
   * scroll range has room for it from the start, not only once the last rows render around it.
   */
  protected readonly placeholderGap = signal(0);

  // ========== VdndVirtualViewportContext Implementation ==========

  scrollTop(): number {
    return this.#scrollArea.scrollTop();
  }

  containerHeight(): number {
    return this.#scrollArea.containerHeight();
  }

  get nativeElement(): HTMLElement {
    return this.#elementRef.nativeElement;
  }

  /**
   * Called by VdndVirtualFor to inform this viewport of the actual
   * first rendered item index. Used for wrapper positioning.
   *
   * The wrapper moves right away: the directive renders the rows of a scroll in its scroll event,
   * and they must show at their offset in the frame that first shows the scroll.
   */
  setRenderStartIndex(index: number): void {
    this.#renderStartIndex.set(index);
    // Untracked: the directive calls this from its effect, which must not depend on it
    untracked(() => this.#writeContentTransform());
  }

  /** Called by VdndVirtualFor with the gap its placeholder opens (see placeholderGap). */
  setPlaceholderGap(height: number): void {
    this.placeholderGap.set(height);
  }

  /** Called by VdndVirtualFor before it scrolls to a row it may have measured just now. */
  updateScrollRange(): void {
    // Its own template only: the rows are in the consumer's
    this.#changeDetector.detectChanges();
  }

  getOffsetForIndex(index: number): number {
    return this.#strategy().getOffsetForIndex(index);
  }

  // ========== VdndScrollContainer Implementation ==========

  scrollTo(options: ScrollToOptions): void {
    this.#scrollArea.scrollTo(options);
  }

  scrollBy(delta: number): void {
    this.#scrollArea.scrollBy(delta);
  }

  /**
   * Tell `listener` each scroll position this viewport commits in its scroll event, and
   * each size or restored scroll position its ResizeObserver reports: before the browser paints
   * them (`*vdndVirtualFor` renders its rows there). Returns the unsubscribe.
   *
   * @internal
   */
  onViewportChange(listener: ViewportListener): () => void {
    return this.#scrollArea.viewportChanges.onViewportChange(listener);
  }

  /**
   * Called by `*vdndVirtualFor` after it scrolled: take over the position and size there is now,
   * before the browser tells them.
   *
   * @internal
   */
  commitViewport(): void {
    this.#scrollArea.commit();
  }

  /**
   * scrollTop() for `*vdndVirtualFor`, which is told each new position (`onViewportChange`).
   *
   * @internal
   */
  scrollTopForRows(): number {
    return this.#scrollArea.scrollTopForRows();
  }

  // ========== Lifecycle ==========

  constructor() {
    // The offset also follows the strategy's offsets: measured heights, a dragged item's slot
    effect(() => this.#writeContentTransform());
  }

  ngOnInit(): void {
    this.#scrollArea.follow();
  }

  // ========== Private Methods ==========

  /** Move the content wrapper to the first rendered row's offset, unless it is there already. */
  #writeContentTransform(): void {
    const transform = this.contentTransform();
    const content = this.content()?.nativeElement;
    if (!content || transform === this.#contentTransformSet) return;
    content.style.transform = transform;
    this.#contentTransformSet = transform;
  }
}
