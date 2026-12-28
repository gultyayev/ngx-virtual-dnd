import { computed, effect, inject, NgZone, untracked } from '@angular/core';
import type { VirtualScrollStrategy } from '../models/virtual-scroll-strategy';
import type { ViewportListener } from '../utils/viewport-changes';
import type { RowWindow } from './row-window';

/** What a virtual list hands `createFrameRender`. */
export interface FrameRenderSource {
  readonly rowWindow: RowWindow;
  readonly strategy: () => VirtualScrollStrategy;
  /** Render the rows in view, as the list's effect does */
  readonly render: () => void;
}

/**
 * Makes what a virtual list does when the browser tells a new scroll position or size, in the
 * scroll event or the ResizeObserver callback: it renders the rows there, before the browser paints
 * the frame that first shows it. Rendered later (the list's effect runs in the change detection the
 * new rows schedule, after that frame), a fast scroll would paint blank space wherever it moved
 * past the overscan, and a list shown again or grown taller would paint where it has no rows. The
 * effect then finds nothing left to render.
 *
 * It renders in Angular's zone, as change detection does: the listeners of the rows it creates run
 * there. With zone.js, that has Angular check the whole app. So it does nothing for a scroll that
 * leaves the rows in view as they are, as most do, nor for rows that change detection came to the
 * list with before the browser told it: after a scroll of the library's own. Unless rows were
 * measured since: a window made larger both ways, where the text of the rows wraps less.
 *
 * Call it in the injection context of the list.
 * @internal
 */
export function createFrameRender(source: FrameRenderSource): ViewportListener {
  const ngZone = inject(NgZone);
  const { range, followScroll } = source.rowWindow;
  /** Another object with other rows in view, and with a new height of a row */
  const view = computed(() => [range(), source.strategy().version()]);
  /** The one that change detection last came to the list with */
  let checked: readonly unknown[] | null = null;

  // An effect of the list's, so it runs along with those that render its rows
  effect(() => {
    checked = view();
  });

  return {
    follow: followScroll,
    render: () => {
      if (untracked(view) === checked) return;
      ngZone.run(() => untracked(source.render));
    },
  };
}
