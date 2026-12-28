import { computed, Directive, ElementRef, inject, input, OnInit } from '@angular/core';
import { VDND_SCROLL_CONTAINER, VdndScrollContainer } from '../tokens/scroll-container.token';
import { VDND_VIRTUAL_VIEWPORT } from '../tokens/virtual-viewport.token';
import type { AutoScrollConfig } from '../services/auto-scroll.service';
import { createScrollArea } from '../utils/scroll-area';
import { validScrollInset } from '../utils/scroll-insets';
import type { ViewportListener } from '../utils/viewport-changes';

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
export class ScrollableDirective implements VdndScrollContainer, OnInit {
  readonly #elementRef = inject(ElementRef<HTMLElement>);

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

  /** The scroll position and height, autoscroll and insets of this element */
  readonly #scrollArea = createScrollArea('vdnd-scroll', this, ScrollableDirective);

  // ========== VdndScrollContainer Implementation ==========

  get nativeElement(): HTMLElement {
    return this.#elementRef.nativeElement;
  }

  scrollTop(): number {
    return this.#scrollArea.scrollTop();
  }

  scrollTo(options: ScrollToOptions): void {
    this.#scrollArea.scrollTo(options);
  }

  /**
   * Tell `listener` each scroll position this container commits in its scroll event, and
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

  // ========== Additional API ==========

  /** Get the measured container height */
  containerHeight(): number {
    return this.#scrollArea.containerHeight();
  }

  /** Scroll by a delta amount */
  scrollBy(delta: number): void {
    this.#scrollArea.scrollBy(delta);
  }

  // ========== Lifecycle ==========

  ngOnInit(): void {
    this.#scrollArea.follow();
  }
}
