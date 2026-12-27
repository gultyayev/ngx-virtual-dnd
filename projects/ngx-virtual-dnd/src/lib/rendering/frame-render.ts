import { computed, effect, inject, NgZone, untracked } from '@angular/core';
import type { VirtualScrollStrategy } from '../models/virtual-scroll-strategy';

/** What a virtual list hands `createFrameRender`. */
export interface FrameRenderSource {
  /** The scroll position the list renders its rows for */
  scrollTop: () => number;
  /** The height of the scroll container it renders them for */
  viewportHeight: () => number;
  /** The strategy with the heights of the rows; replaced when the list's height inputs change */
  strategy: () => VirtualScrollStrategy;
  /** Render them */
  render: () => void;
}

/**
 * Makes what a virtual list calls when the browser tells a new scroll position or size, in the
 * scroll event or the ResizeObserver callback: it renders the rows there, before the browser paints
 * the frame that first shows it. Rendered later (the list's effect runs in the change detection the
 * new position schedules, after that frame), a fast scroll would paint blank space wherever it
 * moved past the overscan, and a list shown again or grown taller would paint where it has no rows.
 * The effect then finds nothing left to render.
 *
 * It renders in Angular's zone, as change detection does: the listeners of the rows it creates run
 * there. With zone.js, that has Angular check the whole app. So it does nothing for a position or
 * size that change detection came to the list with before the browser told it: after a scroll of
 * the library's own. Unless the rows have other heights since: the browser tells those of a frame
 * before the size of the list.
 *
 * Call it in the injection context of the list.
 * @internal
 */
export function createFrameRender(source: FrameRenderSource): () => void {
  const ngZone = inject(NgZone);
  /** Another object with each new position, size or height of a row */
  const view = computed(() => [
    source.scrollTop(),
    source.viewportHeight(),
    source.strategy().version(),
  ]);
  /** The one that change detection last came to the list with */
  let checked: readonly number[] | null = null;

  // An effect of the list's, so it runs along with those that render its rows
  effect(() => {
    checked = view();
  });

  return () => {
    if (untracked(view) === checked) return;
    ngZone.run(() => untracked(source.render));
  };
}
