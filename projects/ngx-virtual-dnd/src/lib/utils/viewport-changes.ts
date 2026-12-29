import { inject, NgZone, untracked } from '@angular/core';
import type { VdndScrollContainer } from '../tokens/scroll-container.token';

/** A virtual list, as its scroll container tells it about the viewport (see `createFrameRender`). */
export interface ViewportListener {
  /** Go by the scroll position there is now: change detection then renders the rows there. */
  follow(): void;
  /** Go by the heights the rows have now that the browser has laid out the frame. */
  measure(): void;
  /**
   * Render the rows in view right away, before the browser paints them. `isLaidOut` when it has laid
   * out the frame already, as it has when it tells a new size.
   */
  render(isLaidOut: boolean): void;
}

/**
 * A scroll container that tells the lists inside it right away when what they show changes: a
 * scroll position committed in its scroll event, or a size or restored scroll position its
 * ResizeObserver reports. Both arrive before the browser paints the frame that shows them, so a
 * list can render its rows for them in that frame (see `bindScrollTopSignal`). The built-in
 * containers implement it; `*vdndVirtualFor` listens when its container does, and renders from its
 * effect otherwise (a frame later). They implement it without declaring it, so it stays out of
 * the package's types (as VdndOffsetRowsViewport does).
 * @internal
 */
export interface VdndViewportChanges {
  /** Tell `listener` about each change of what the container shows. Returns the unsubscribe. */
  onViewportChange(listener: ViewportListener): () => void;
  /**
   * Take over the scroll position and size the element has now, before the browser tells them. For
   * a list that scrolled it: the effects of all the lists inside render their rows there with the
   * next change detection. They render right away as ever, when the browser tells.
   */
  commitViewport(): void;
  /** scrollTop() for the lists inside, which are told each new position (see `untrackedInZone`) */
  scrollTopForRows(): number;
}

/** Whether a scroll container tells about the changes of what it shows (the built-in ones do). */
export function hasViewportChanges(
  container: VdndScrollContainer,
): container is VdndScrollContainer & VdndViewportChanges {
  return typeof (container as Partial<VdndViewportChanges>).onViewportChange === 'function';
}

/**
 * How a list reads a scroll position it is told about (see `ViewportListener`): with zone.js, it
 * doesn't track it. Most scrolls leave the rows in view as they are. Tracked, each would have
 * Angular come to the list, and so check the whole app, to find nothing to render.
 *
 * Without zone.js, it does: that costs next to nothing there, and a drag that scrolls its list
 * needs it. Angular comes in the animation frame after the scroll event, right after the hit test
 * of the drag, so the placeholder shows in the frame that moved it, not in the next one.
 *
 * Call it in an injection context.
 */
export function untrackedInZone(scrollTop: () => number): () => number {
  // An app without zone.js has another class in its place
  const hasZone = inject(NgZone) instanceof NgZone;
  return hasZone ? () => untracked(scrollTop) : scrollTop;
}

/**
 * The scroll position a list goes by to render its rows. It tracks those of a scroll container of
 * the app's own, which has nothing but signals to tell them by.
 */
export function scrollTopForRows(container: VdndScrollContainer): number {
  return hasViewportChanges(container) ? container.scrollTopForRows() : container.scrollTop();
}

/** The lists that a scroll container tells about its viewport. */
export class ViewportChangeListeners {
  readonly #listeners = new Set<ViewportListener>();

  onViewportChange(listener: ViewportListener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Have every list go by the scroll position there is now. */
  follow(): void {
    for (const listener of this.#listeners) listener.follow();
  }

  /**
   * Have every list render the rows in view. After `follow()`: with zone.js, the first one to
   * render has Angular check the app, which then renders the others too. For the same reason all
   * measure their rows before that: the others would find new rows to measure after it, and each
   * have Angular check the app again.
   */
  render(isLaidOut: boolean): void {
    if (isLaidOut) for (const listener of this.#listeners) listener.measure();
    for (const listener of this.#listeners) listener.render(isLaidOut);
  }
}
