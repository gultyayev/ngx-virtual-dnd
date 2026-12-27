import { NgZone, untracked, type WritableSignal } from '@angular/core';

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
   * the height it had before. A hidden element has a height of 0, and keeps what it showed.
   *
   * Render the rows right after this: those reports then find nothing changed, and render nothing.
   */
  commit(): void;
  /** Stop following the element. */
  stop(): void;
}

/**
 * Keep `scrollTop` in step with the element's scroll position: committed in the scroll event
 * itself, after a move of `thresholdPx` or more, and handed to `onCommit` right away.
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
  thresholdPx?: number;
  onCommit?: (scrollTop: number) => void;
}): () => void {
  const { element, ngZone, scrollTop, thresholdPx = 5, onCommit } = options;

  // The threshold is measured from the signal, not from this listener's last commit: the
  // signal is also set elsewhere (a resize re-reads the offset, programmatic scrolls set it).
  const onScroll = () => {
    const currentScrollTop = element.scrollTop;
    if (Math.abs(currentScrollTop - scrollTop()) < thresholdPx) {
      return;
    }
    scrollTop.set(currentScrollTop);
    onCommit?.(currentScrollTop);
  };

  ngZone.runOutsideAngular(() => {
    element.addEventListener('scroll', onScroll, { passive: true });
  });

  scrollTop.set(layoutValue(element.scrollTop));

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
 * it had while hidden (none in view), and a taller one with no rows where it grew.
 */
export function bindResizeObserverHeightSignal(options: {
  element: HTMLElement;
  ngZone: NgZone;
  height: WritableSignal<number>;
  minDeltaPx?: number;
  scrollTop?: WritableSignal<number>;
  onCommit?: () => void;
}): HeightBinding {
  const { element, ngZone, height, minDeltaPx = 1, scrollTop, onCommit } = options;
  let observer: ResizeObserver | null = null;

  ngZone.runOutsideAngular(() => {
    // Server rendering has none
    if (typeof ResizeObserver === 'undefined') return;
    observer = new ResizeObserver(() => {
      // Hidden from layout: keep what it showed, for when it shows again
      if (element.getClientRects().length === 0) {
        return;
      }
      let changed = false;
      // The height the element shows (its padding box), as the first read below: rows scroll
      // through a scroll container's padding too, which the entry's content rect leaves out.
      // Read right after the layout the observer reports, as the scroll offset below.
      const nextHeight = layoutValue(element.clientHeight);
      if (Math.abs(nextHeight - height()) > minDeltaPx) {
        height.set(nextHeight);
        changed = true;
      }
      if (scrollTop && element.scrollTop !== scrollTop()) {
        scrollTop.set(element.scrollTop);
        changed = true;
      }
      if (changed) {
        onCommit?.();
      }
    });
    observer.observe(element);
  });

  height.set(layoutValue(element.clientHeight));

  return {
    commit: () => {
      scrollTop?.set(element.scrollTop);
      const { clientHeight } = element;
      // Untracked: consumers may call this from an effect of theirs
      if (clientHeight === 0 || clientHeight === untracked(height)) return;
      height.set(clientHeight);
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
