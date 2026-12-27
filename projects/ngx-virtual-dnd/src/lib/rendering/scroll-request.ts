import { afterNextRender, type AfterRenderRef, DestroyRef, inject, Injector } from '@angular/core';

/**
 * Makes the function that runs the scrolls of a virtual list's `scrollToIndex()`: at once, or
 * right after the list has rendered the inputs it has now (`isRendered`), as there are no rows to
 * go by before. The last call counts: one that waits gives way to it, even when a render hook of
 * the app's makes it just before the waiting one would run. For a list that is gone, nothing
 * happens: `afterNextRender` would throw.
 *
 * Call it in the injection context of the list.
 * @internal
 */
export function createScrollRequest(isRendered: () => boolean): (scroll: () => void) => void {
  const injector = inject(Injector);
  const destroyRef = inject(DestroyRef);
  let waiting: AfterRenderRef | null = null;

  return (scroll) => {
    waiting?.destroy();
    if (destroyRef.destroyed) return;
    if (isRendered()) scroll();
    else waiting = afterNextRender(scroll, { injector });
  };
}
