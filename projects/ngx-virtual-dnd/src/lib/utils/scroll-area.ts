import { isPlatformBrowser } from '@angular/common';
import {
  DestroyRef,
  inject,
  NgZone,
  PLATFORM_ID,
  signal,
  type Signal,
  type Type,
} from '@angular/core';
import { AutoScrollConfig, AutoScrollService } from '../services/auto-scroll.service';
import { createAutoScrollRegistration } from './auto-scroll-registration';
import {
  bindResizeObserverHeightSignal,
  bindScrollTopSignal,
  type HeightBinding,
} from './dom-signal-bindings';
import { noteScrollCall } from './scroll-calls';
import { refreshDragOnScrollInsetChange } from './scroll-insets-refresh';
import { untrackedInZone, ViewportChangeListeners } from './viewport-changes';

/**
 * A scroll container: the element that scrolls, the scroll position it gives and the inputs for its
 * part in a drag. Read each member when it is needed, never ahead: a subclass can override it with a
 * field, which it initializes only after the base class called `createScrollArea`.
 */
interface ScrollAreaHost {
  readonly nativeElement: HTMLElement;
  scrollTop: () => number;
  scrollContainerId: () => string | undefined;
  autoScrollEnabled: () => boolean;
  autoScrollConfig: () => Partial<AutoScrollConfig>;
  scrollInsetTop: () => number;
  scrollInsetBottom: () => number;
}

/** The element of a built-in scroll container as the lists inside it see it. */
export interface ScrollArea {
  /** The scroll position */
  readonly scrollTop: Signal<number>;
  /** The one the container gives, for the lists inside: `viewportChanges` tells them each new one */
  scrollTopForRows(): number;
  /** The measured height */
  readonly containerHeight: Signal<number>;
  /** Told about each scroll and resize before the browser paints it */
  readonly viewportChanges: ViewportChangeListeners;
  /** Start to follow the element. Call it in `ngOnInit`: the first render needs its height. */
  follow(): void;
  /** Take over the position and height the element has now (see `HeightBinding`). */
  commit(): void;
  /** Scroll. The lists inside render the rows there in its scroll event, before they are painted. */
  scrollTo(options: ScrollToOptions): void;
  /** Scroll by `delta` px, no further than the scroll range. */
  scrollBy(delta: number): void;
}

/**
 * What `vdndScrollable` and `vdnd-virtual-viewport` have in common: the scroll position and height
 * of their element, autoscroll near its edges, and a drag that follows its scroll insets. Call it in
 * an injection context. `idPrefix` starts the ID that registers the element for autoscroll when the
 * consumer gives none. `hostClass` is the class of `host` that the consumer may have extended.
 */
export function createScrollArea<T extends ScrollAreaHost>(
  idPrefix: string,
  host: T,
  hostClass: Type<T>,
): ScrollArea {
  const ngZone = inject(NgZone);
  const destroyRef = inject(DestroyRef);
  const isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  const scrollTop = signal(0);
  const containerHeight = signal(0);
  const scrollTopForRows = untrackedInZone(scrollTop);
  const viewportChanges = new ViewportChangeListeners();
  const onMove = (): void => viewportChanges.follow();
  const generatedId = `${idPrefix}-${Math.random().toString(36).slice(2, 9)}`;
  let heightBinding: HeightBinding | undefined;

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

  const scrollTo = (options: ScrollToOptions): void => {
    // The elements of server rendering have no scrollTo()
    if (!isBrowser) return;
    host.nativeElement.scrollTo(options);
    noteScrollCall(host.nativeElement);
  };

  return {
    scrollTop: scrollTop.asReadonly(),
    scrollTopForRows: () => {
      // A subclass can work out its own from other signals too, which nothing tells the lists about
      const isOverridden = host.scrollTop !== hostClass.prototype.scrollTop;
      return isOverridden ? host.scrollTop() : scrollTopForRows();
    },
    containerHeight: containerHeight.asReadonly(),
    viewportChanges,
    follow: () => {
      const element = host.nativeElement;
      destroyRef.onDestroy(
        bindScrollTopSignal({
          element,
          ngZone,
          scrollTop,
          onMove,
          onCommit: () => viewportChanges.render(false),
        }),
      );
      heightBinding = bindResizeObserverHeightSignal({
        element,
        ngZone,
        height: containerHeight,
        scrollTop,
        onMove,
        onCommit: () => viewportChanges.render(true),
      });
      destroyRef.onDestroy(heightBinding.stop);
    },
    commit: () => heightBinding?.commit(),
    scrollTo,
    scrollBy: (delta) => {
      // The element's position, not scrollTop(): that signal is the rendered position, which lags
      // behind the user's scroll until its event, and by less than 5px after it
      const element = host.nativeElement;
      const top = Math.min(element.scrollTop + delta, element.scrollHeight - element.clientHeight);
      scrollTo({ top: Math.max(0, top) });
    },
  };
}
