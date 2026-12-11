import {
  computed,
  Directive,
  ElementRef,
  inject,
  input,
  NgZone,
  OnDestroy,
  OnInit,
  signal,
} from '@angular/core';
import { VDND_SCROLL_CONTAINER, VdndScrollContainer } from '../tokens/scroll-container.token';
import { VDND_VIRTUAL_VIEWPORT } from '../tokens/virtual-viewport.token';
import { AutoScrollConfig, AutoScrollService } from '../services/auto-scroll.service';
import { bindResizeObserverHeightSignal, bindScrollTopSignal } from '../utils/dom-signal-bindings';
import { createAutoScrollRegistration } from '../utils/auto-scroll-registration';
import { refreshDragOnScrollInsetChange } from '../utils/scroll-insets-refresh';
import { validScrollInset } from '../utils/scroll-insets';
import { ViewportChangeListeners } from '../utils/viewport-changes';

/**
 * Directive that marks an element as a scrollable container for virtual scrolling.
 *
 * Apply this directive to any scrollable element (with `overflow: auto` or `overflow: scroll`)
 * that contains a `*vdndVirtualFor` directive. The virtual scroll will use this element
 * as its scroll container.
 *
 * `*vdndVirtualFor` positions its rows absolutely inside this element. When neither the element
 * nor an element between it and the rows is positioned, `*vdndVirtualFor` gives it
 * `position: relative` so the rows scroll with it (the directive alone sets no position).
 *
 * @example
 * Basic usage with a custom scroll container:
 * ```html
 * <div vdndScrollable style="overflow: auto; height: 400px;">
 *   <ng-container *vdndVirtualFor="let item of items(); itemHeight: 50; trackBy: trackById">
 *     <div>{{ item.name }}</div>
 *   </ng-container>
 * </div>
 * ```
 *
 * @example
 * With Ionic ion-content:
 * ```html
 * <ion-content vdndScrollable class="ion-content-scroll-host">
 *   <ng-container *vdndVirtualFor="let item of items(); itemHeight: 50; trackBy: trackById">
 *     <div>{{ item.name }}</div>
 *   </ng-container>
 * </ion-content>
 * ```
 *
 * @example
 * With a sticky header and footer inside the container (their heights measured by the consumer):
 * ```html
 * <div vdndScrollable
 *      [scrollInsetTop]="headerHeight()"
 *      [scrollInsetBottom]="footerHeight()"
 *      style="overflow: auto; height: 400px;">
 *   <header style="position: sticky; top: 0;">...</header>
 *   ...
 *   <footer style="position: sticky; bottom: 0;">...</footer>
 * </div>
 * ```
 *
 * @example
 * With auto-scroll configuration:
 * ```html
 * <div vdndScrollable
 *      [autoScrollEnabled]="true"
 *      [autoScrollConfig]="{ threshold: 80, maxSpeed: 20 }"
 *      style="overflow: auto; height: 400px;">
 *   ...
 * </div>
 * ```
 */
@Directive({
  selector: '[vdndScrollable]',
  providers: [
    { provide: VDND_SCROLL_CONTAINER, useExisting: ScrollableDirective },
    // A list in it is its own, not the rows of a viewport around it (a page list it is a row of)
    { provide: VDND_VIRTUAL_VIEWPORT, useValue: null },
  ],
  host: {
    class: 'vdnd-scrollable',
    '[style.overflow-anchor]': '"none"',
    '[attr.data-scroll-inset-top]': 'coveredTop() || null',
    '[attr.data-scroll-inset-bottom]': 'coveredBottom() || null',
  },
})
export class ScrollableDirective implements VdndScrollContainer, OnInit, OnDestroy {
  readonly #elementRef = inject(ElementRef<HTMLElement>);
  readonly #ngZone = inject(NgZone);
  readonly #autoScrollService = inject(AutoScrollService);

  /** Current scroll position (reactive) */
  readonly #scrollTop = signal(0);

  /** Measured container height (reactive) */
  readonly #containerHeight = signal(0);

  /** The lists that render each scroll and resize before the browser paints it */
  readonly #viewportChanges = new ViewportChangeListeners();

  /** Cleanup function for scroll listener */
  #scrollCleanup: (() => void) | null = null;
  #resizeCleanup: (() => void) | null = null;

  /** Generated ID for auto-scroll registration */
  #generatedScrollId = `vdnd-scroll-${Math.random().toString(36).slice(2, 9)}`;

  // ========== Inputs ==========

  /** Unique ID for this scroll container (used for auto-scroll registration) */
  scrollContainerId = input<string>();

  /** Whether auto-scroll is enabled when dragging near edges */
  autoScrollEnabled = input<boolean>(true);

  /** Auto-scroll configuration */
  autoScrollConfig = input<Partial<AutoScrollConfig>>({});

  /**
   * Space (px) at the top of the container covered by content pinned over it, such as a sticky
   * header inside it. A drag treats the container as starting below it: `constrainToContainer`
   * keeps the preview under it, the top autoscroll zone starts at its lower edge (the pointer
   * over it scrolls at full speed), and a pointer over it is not over the lists inside. Measured
   * from the element's border box; changing it mid-drag makes the drag measure again.
   */
  scrollInsetTop = input<number>(0);

  /**
   * Space (px) at the bottom of the container covered by content pinned over it, such as a
   * sticky footer or button inside it. The bottom counterpart of `scrollInsetTop`.
   */
  scrollInsetBottom = input<number>(0);

  /** The space covered at the top, as the drag reads it: 0 when negative or invalid */
  protected readonly coveredTop = computed(() => validScrollInset(this.scrollInsetTop()));

  /** The space covered at the bottom, as the drag reads it: 0 when negative or invalid */
  protected readonly coveredBottom = computed(() => validScrollInset(this.scrollInsetBottom()));

  // ========== VdndScrollContainer Implementation ==========

  constructor() {
    createAutoScrollRegistration({
      autoScrollService: this.#autoScrollService,
      getElement: () => this.nativeElement,
      getId: () => this.scrollContainerId() ?? this.#generatedScrollId,
      enabled: () => this.autoScrollEnabled(),
      config: () => this.autoScrollConfig(),
    });

    refreshDragOnScrollInsetChange(this.scrollInsetTop, this.scrollInsetBottom);
  }

  get nativeElement(): HTMLElement {
    return this.#elementRef.nativeElement;
  }

  scrollTop(): number {
    return this.#scrollTop();
  }

  scrollTo(options: ScrollToOptions): void {
    this.nativeElement.scrollTo(options);
  }

  /**
   * Call `listener` after each scroll position this container commits in its scroll event, and
   * each size or restored scroll position its ResizeObserver reports: before the browser paints
   * them (`*vdndVirtualFor` renders its rows there). Returns the unsubscribe.
   *
   * @internal
   */
  onViewportChange(listener: () => void): () => void {
    return this.#viewportChanges.onViewportChange(listener);
  }

  // ========== Additional API ==========

  /** Get the measured container height */
  containerHeight(): number {
    return this.#containerHeight();
  }

  /** Scroll by a delta amount */
  scrollBy(delta: number): void {
    const newPosition = Math.max(
      0,
      Math.min(
        // The element's position, not scrollTop(): that signal is the rendered position, committed
        // in the scroll event and only after a 5px move, so calls in one frame (or after a
        // scrollTo()) would overwrite each other and small steps would never add up.
        this.nativeElement.scrollTop + delta,
        this.nativeElement.scrollHeight - this.nativeElement.clientHeight,
      ),
    );
    this.scrollTo({ top: newPosition });
  }

  // ========== Lifecycle ==========

  ngOnInit(): void {
    this.#setupScrollListener();
    this.#setupResizeObserver();
  }

  ngOnDestroy(): void {
    this.#scrollCleanup?.();
    this.#resizeCleanup?.();
  }

  // ========== Private Methods ==========

  /** Minimum scroll delta (px) to trigger signal update */
  readonly #scrollThreshold = 5;

  #setupScrollListener(): void {
    this.#scrollCleanup = bindScrollTopSignal({
      element: this.nativeElement,
      ngZone: this.#ngZone,
      scrollTop: this.#scrollTop,
      thresholdPx: this.#scrollThreshold,
      onCommit: () => this.#viewportChanges.notify(),
    });
  }

  #setupResizeObserver(): void {
    this.#resizeCleanup = bindResizeObserverHeightSignal({
      element: this.nativeElement,
      ngZone: this.#ngZone,
      height: this.#containerHeight,
      minDeltaPx: 1,
      scrollTop: this.#scrollTop,
      onCommit: () => this.#viewportChanges.notify(),
    });
  }
}
