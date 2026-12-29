import { NgZone, type WritableSignal } from '@angular/core';

/** How far the element has to scroll for its new position to be committed */
const SCROLL_THRESHOLD_PX = 5;

/** How much its height has to change for the new one to be committed: more than a rounding */
const RESIZE_TOLERANCE_PX = 1;

/** A layout value, or 0 where there is no layout (server rendering leaves them undefined). */
function layoutValue(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

/** What keeps a list in step with the size of its element: see `bindResizeObserverHeightSignal`. */
export interface HeightBinding {
  /**
   * Commit the height and scroll position the element has now that the library scrolled it, before
   * the browser tells them. Its scroll event comes with the next frame, or not at all when the
   * scroll range kept it where it was. Its ResizeObserver reports in the next frame too: until
   * then, a list shown for the first time, or one with a max-height whose rows just rendered, has
   * the height it had before. A hidden element keeps what it showed.
   *
   * It calls `onMove`, but not `onCommit`, which those reports still do.
   */
  commit(): void;
  /** Stop following the element. */
  stop(): void;
}

/**
 * Keep `scrollTop` in step with the element's scroll position: committed in the scroll event
 * itself, after a move of a few pixels, and handed to `onCommit` right away. `onMove` hears of each
 * position before that, and of the first one: a list goes by it without tracking the signal.
 *
 * Browsers dispatch scroll events once per frame, in the frame whose scroll position they report,
 * before its animation frame callbacks, layout and paint. Whatever `onCommit` renders therefore
 * shows in the frame that first shows the new position. Waiting for an animation frame, or for
 * the change detection a signal change schedules (a task or an animation frame after this one),
 * paints that frame with the rows of the previous position: blank space wherever a fast scroll
 * (a trackpad flick, a dragged scrollbar thumb) moved further than the overscan.
 */
export function bindScrollTopSignal(options: {
  element: HTMLElement;
  ngZone: NgZone;
  scrollTop: WritableSignal<number>;
  onMove?: () => void;
  onCommit?: () => void;
}): () => void {
  const { element, ngZone, scrollTop, onMove, onCommit } = options;

  // The threshold is measured from the signal, which is also set elsewhere (a resize re-reads the
  // offset, programmatic scrolls set it), and from this listener's last commit: those who set the
  // signal don't tell `onCommit`.
  let committed = layoutValue(element.scrollTop);
  const onScroll = () => {
    const currentScrollTop = element.scrollTop;
    const isNear = (position: number) =>
      Math.abs(currentScrollTop - position) < SCROLL_THRESHOLD_PX;
    if (isNear(scrollTop()) && isNear(committed)) {
      return;
    }
    committed = currentScrollTop;
    scrollTop.set(currentScrollTop);
    onMove?.();
    onCommit?.();
  };

  ngZone.runOutsideAngular(() => {
    element.addEventListener('scroll', onScroll, { passive: true });
  });

  scrollTop.set(committed);
  onMove?.();

  return () => {
    element.removeEventListener('scroll', onScroll);
  };
}

/**
 * Keep `height` in step with the height the element shows: its `clientHeight`, which counts its
 * padding (rows scroll through it too). Given `scrollTop`, also re-read the scroll
 * offset on every resize: an element shown again (`display: none` on an ancestor, an inactive
 * tab) or put back in the page gets its offset restored or reset without a `scroll` event, and
 * reads 0 while it has no layout box, so the scroll listener can miss or mis-read it. The
 * observer reports such an element at size 0 and again once it has a box, right after layout,
 * so the read forces no extra layout. The report without a box changes nothing: its height and
 * offset of 0 would render the list empty, and showing it again would create the rows in view
 * anew, their state lost.
 *
 * The observer reports after the frame's layout and before its paint, so whatever `onCommit`
 * renders for a changed height or scroll position shows in that frame. Left to the change
 * detection the signal change schedules, a list shown again paints its first frame with the rows
 * it had while hidden (none in view), and a taller one with no rows where it grew. `onMove` hears of
 * a changed scroll position, as with `bindScrollTopSignal`.
 */
export function bindResizeObserverHeightSignal(options: {
  element: HTMLElement;
  ngZone: NgZone;
  height: WritableSignal<number>;
  scrollTop?: WritableSignal<number>;
  onMove?: () => void;
  onCommit?: () => void;
}): HeightBinding {
  const { element, ngZone, height, scrollTop, onMove, onCommit } = options;
  let observer: ResizeObserver | null = null;
  /** Whether commit() took over something `onCommit` has yet to hear of */
  let isUntold = false;

  /** Take over the height and scroll position the element has now, and tell which changed. */
  const read = (): { isResized: boolean; isScrolled: boolean } => {
    // Hidden from layout: keep what it showed, for when it shows again
    if (element.getClientRects().length === 0) return { isResized: false, isScrolled: false };
    // The height the element shows (its padding box), as the first read below: rows scroll
    // through a scroll container's padding too, which the observer's content rect leaves out
    const nextHeight = layoutValue(element.clientHeight);
    const isResized = Math.abs(nextHeight - height()) > RESIZE_TOLERANCE_PX;
    if (isResized) height.set(nextHeight);
    const isScrolled = scrollTop !== undefined && element.scrollTop !== scrollTop();
    if (isScrolled) {
      scrollTop.set(element.scrollTop);
      onMove?.();
    }
    return { isResized, isScrolled };
  };

  ngZone.runOutsideAngular(() => {
    // Server rendering has none
    if (typeof ResizeObserver === 'undefined') return;
    observer = new ResizeObserver(() => {
      const { isResized, isScrolled } = read();
      if (!isResized && !isScrolled && !isUntold) return;
      isUntold = false;
      onCommit?.();
    });
    observer.observe(element);
  });

  height.set(layoutValue(element.clientHeight));

  return {
    commit: () => {
      const { isResized, isScrolled } = read();
      isUntold ||= isResized || isScrolled;
      if (!isResized) return;
      // The observer says nothing when the element is back at the size it reported last. Observed
      // anew, it reports any. Not right here: in the callback of another observer, the browser
      // would raise a ResizeObserver loop error.
      ngZone.runOutsideAngular(() =>
        requestAnimationFrame(() => {
          observer?.unobserve(element);
          observer?.observe(element);
        }),
      );
    },
    stop: () => {
      observer?.disconnect();
      observer = null;
    },
  };
}
