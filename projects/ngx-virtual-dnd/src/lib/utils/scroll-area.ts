import { DestroyRef, inject, NgZone, signal, type Signal } from '@angular/core';
import { AutoScrollConfig, AutoScrollService } from '../services/auto-scroll.service';
import { createAutoScrollRegistration } from './auto-scroll-registration';
import { bindResizeObserverHeightSignal, bindScrollTopSignal } from './dom-signal-bindings';
import { refreshDragOnScrollInsetChange } from './scroll-insets-refresh';
import { ViewportChangeListeners } from './viewport-changes';

/**
 * A scroll container: the element that scrolls and the inputs for its part in a drag. Read each
 * member when it is needed, never ahead: a subclass can override it with a field, which it
 * initializes only after the base class called `createScrollArea`.
 */
interface ScrollAreaHost {
  readonly nativeElement: HTMLElement;
  scrollContainerId: () => string | undefined;
  autoScrollEnabled: () => boolean;
  autoScrollConfig: () => Partial<AutoScrollConfig>;
  scrollInsetTop: () => number;
  scrollInsetBottom: () => number;
}

/** The element of a built-in scroll container as the lists inside it see it. */
export interface ScrollArea {
  /** The scroll position the lists render for */
  readonly scrollTop: Signal<number>;
  /** The measured height */
  readonly containerHeight: Signal<number>;
  /** Told about each scroll and resize before the browser paints it */
  readonly viewportChanges: ViewportChangeListeners;
  /** Start to follow the element. Call it in `ngOnInit`: the first render needs its height. */
  follow(): void;
  /** Scroll by `delta` px, no further than the scroll range. */
  scrollBy(delta: number): void;
}

/**
 * What `vdndScrollable` and `vdnd-virtual-viewport` have in common: the scroll position and height
 * of their element, autoscroll near its edges, and a drag that follows its scroll insets. Call it in
 * an injection context. `idPrefix` starts the ID that registers the element for autoscroll when the
 * consumer gives none.
 */
export function createScrollArea(idPrefix: string, host: ScrollAreaHost): ScrollArea {
  const ngZone = inject(NgZone);
  const destroyRef = inject(DestroyRef);
  const scrollTop = signal(0);
  const containerHeight = signal(0);
  const viewportChanges = new ViewportChangeListeners();
  const onCommit = (): void => viewportChanges.notify();
  const generatedId = `${idPrefix}-${Math.random().toString(36).slice(2, 9)}`;

  createAutoScrollRegistration({
    autoScrollService: inject(AutoScrollService),
    getElement: () => host.nativeElement,
    getId: () => host.scrollContainerId() ?? generatedId,
    enabled: () => host.autoScrollEnabled(),
    config: () => host.autoScrollConfig(),
  });
  refreshDragOnScrollInsetChange(
    () => host.scrollInsetTop(),
    () => host.scrollInsetBottom(),
  );

  return {
    scrollTop: scrollTop.asReadonly(),
    containerHeight: containerHeight.asReadonly(),
    viewportChanges,
    follow: () => {
      const element = host.nativeElement;
      destroyRef.onDestroy(bindScrollTopSignal({ element, ngZone, scrollTop, onCommit }));
      destroyRef.onDestroy(
        bindResizeObserverHeightSignal({
          element,
          ngZone,
          height: containerHeight,
          scrollTop,
          onCommit,
        }),
      );
    },
    scrollBy: (delta) => {
      // The element's position, not scrollTop(): that signal is the rendered position, committed
      // in the scroll event and only after a 5px move, so calls in one frame (or after a
      // scrollTo()) would overwrite each other and small steps would never add up.
      const element = host.nativeElement;
      const top = Math.min(element.scrollTop + delta, element.scrollHeight - element.clientHeight);
      element.scrollTo({ top: Math.max(0, top) });
    },
  };
}
