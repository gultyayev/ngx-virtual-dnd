import { isPlatformBrowser } from '@angular/common';
import {
  afterEveryRender,
  AfterRenderRef,
  ApplicationRef,
  DestroyRef,
  effect,
  inject,
  Injector,
  PLATFORM_ID,
  untracked,
} from '@angular/core';
import { hasLaterScrollCall, noteScrollCall, numberScrollCall } from '../utils/scroll-calls';

/** What a virtual list hands `createScrollRequest`. */
export interface ScrollRequestSource {
  /** The element that scrolls */
  scrollElement: () => HTMLElement;
  /** Where that has to scroll to for a row to start at its top, by the items and heights of now */
  rowTop: (index: number) => number;
  /** Scroll it to `top`, or as near as it goes */
  scrollTo: (top: number) => void;
  /** Take over the position and size it has now: change detection then renders the rows there */
  commit: () => void;
  /** Whether the list has rendered the inputs it has now: before that, its rows are old ones */
  isRendered: () => boolean;
  /** What it rendered its rows from last: another object whenever that changes */
  rendered: () => object;
  /** The version of the heights it goes by now (see `VirtualScrollStrategy.version`) */
  heightsVersion: () => number;
  /** Go by the heights those rows have now (see `RowMeasurer`) */
  measure: () => void;
  /** Run `scroll` and render the rows there, until they are measured (see `RowMeasurer`) */
  scrollUntilMeasured: (scroll: () => void) => void;
}

/** A call of `scrollToIndex()`. */
interface RowCall {
  readonly index: number;
  /** Its place among the calls that scroll (see `noteScrollCall`) */
  readonly number: number;
  /** Whether the list has yet to render and measure the rows there */
  isPending: boolean;
  /** Whether the app or the user has scrolled on since: the rows render where the list is now */
  isScrolledOn: boolean;
  /** How far it scrolled for it last, or null while it had yet to render or had no height */
  reach: number | null;
  /** Where that took it, or null while it had yet to render */
  position: number | null;
}

/** A render that the list asked Angular for. */
interface RenderRequest {
  /** Its last render hook of all there were when the list asked */
  readonly hook: AfterRenderRef;
  /** Whether Angular came to it */
  hasStarted: boolean;
}

/**
 * Makes a virtual list's `scrollToIndex()`. It scrolls right away, by the heights known then, but
 * renders nothing: apps call it from the code of a row too, such as an editor that shows the list
 * from its top when it closes. That can run while the list renders its rows, or Angular checks or
 * destroys them, and must not take the rows from under them.
 *
 * The next change detection renders the rows there, so every render hook of the app finds them.
 * Then a render hook of the list measures them. If the row starts elsewhere by their heights, or by
 * items that came in since, it goes there and renders again, unless the app or the user has
 * scrolled since: the last scroll counts. That hook is in the first phase, before the hooks the app
 * adds to focus the row, say, and rows it brings in run every phase of theirs.
 *
 * An app can also ask for a row in a render hook, even after every render, to always show the same
 * one. Those calls only scroll. After the last of those hooks, the list asks Angular to render once
 * more, unless it already shows the row in its place, by the heights the rows have now: otherwise
 * the page would never come to rest.
 *
 * A list that is gone scrolls nothing. Call it in the injection context of the list.
 * @internal
 */
export function createScrollRequest(source: ScrollRequestSource): (index: number) => void {
  const isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  const destroyRef = inject(DestroyRef);
  const listInjector = inject(Injector);
  const { injector: appInjector } = inject(ApplicationRef);

  let last: RowCall | null = null;
  /** Where the list was once it had shown the row of a call, and what it had rendered there */
  let shown: { position: number; rendered: WeakRef<object>; heightsVersion: number } | null = null;
  /** Whether Angular runs the render hooks between the first and the last of the list */
  let isInHooks = false;
  let request: RenderRequest | null = null;

  /** The last call, unless the list has seen to it or has yet to render */
  const due = (): RowCall | null => (last?.isPending && source.isRendered() ? last : null);

  destroyRef.onDestroy(() => request?.hook.destroy());
  // While the app is destroyed, its lists are not yet, but it takes no more render hooks
  const isGone = (): boolean => destroyRef.destroyed || appInjector.destroyed;

  const position = (): number => source.scrollElement().scrollTop;

  /** How far the list as it is now goes for a row: no further than its end */
  const reachOf = (index: number): number | null => {
    const { clientHeight, scrollHeight } = source.scrollElement();
    return clientHeight > 0 ? Math.min(source.rowTop(index), scrollHeight - clientHeight) : null;
  };

  const scroll = (call: RowCall): void => {
    call.reach = reachOf(call.index);
    source.scrollTo(source.rowTop(call.index));
    // Under its own number: its scroll container has noted a call of the app's
    noteScrollCall(source.scrollElement(), call.number);
    call.position = position();
  };

  /** Whether it scrolled to where the row starts now */
  const isAtRow = ({ index, reach, position }: RowCall): boolean =>
    position !== null && reach === reachOf(index);

  /**
   * See whether the app or the user has scrolled on since. The position tells, but only while the
   * list goes as far as it did.
   */
  const checkIfScrolledOn = (call: RowCall): boolean => {
    // A scroll container of the app's own can take a moment to get to the row
    const hasLeft = position() !== call.position && Math.abs(position() - (call.reach ?? 0)) > 1;
    return (call.isScrolledOn ||= isAtRow(call) && hasLeft);
  };

  /** Check before Angular renders anything, too: new rows change how far the list goes. */
  const checkBeforeRender = (call: RowCall): void => {
    // An effect of the app: it runs before Angular checks any view
    const check = effect(
      () => {
        if (!isGone()) checkIfScrolledOn(call);
        check.destroy();
      },
      { injector: appInjector },
    );
  };

  const showRow = (call: RowCall): void => {
    source.commit();
    const isScrolledOn = checkIfScrolledOn(call);
    source.scrollUntilMeasured(() => {
      // A later call counts wherever it took the list. One of the rows it renders can call, too
      const isOver = isScrolledOn || hasLaterScrollCall(source.scrollElement(), call.number);
      if (!isOver && !isAtRow(call)) scroll(call);
    });
    call.isPending = false;
    // Weakly: it has the items, which the app can replace
    shown = {
      position: position(),
      rendered: new WeakRef(source.rendered()),
      heightsVersion: source.heightsVersion(),
    };
  };

  /** Have Angular render, and run its hooks, even if there is nothing to render. */
  const requestRender = (injector: Injector): void => {
    request?.hook.destroy();
    const next: RenderRequest = {
      hasStarted: false,
      // Kept after that render, as the hook that ends the next ones
      hook: afterEveryRender(
        { earlyRead: () => void (next.hasStarted = true), read: endHooks },
        { injector, manualCleanup: true },
      ),
    };
    request = next;
  };

  /** Once the app's render hooks ran, see to a call from one of them. */
  const endHooks = (): void => {
    isInHooks = false;
    const call = due();
    if (!call) return;
    // A later hook can have scrolled on. Asked before the list measures its rows: their heights
    // move the row
    if (checkIfScrolledOn(call)) call.isPending = false;
    // This render can have changed what is above the row, which the browser reports only later
    source.commit();
    if (!call.isPending) return;
    source.measure();
    if (
      shown?.position === position() &&
      shown.rendered.deref() === source.rendered() &&
      shown.heightsVersion === source.heightsVersion()
    ) {
      // If the hook made a change, Angular renders again before the microtask
      queueMicrotask(() => (call.isPending = false));
      return;
    }
    requestRender(appInjector);
  };

  afterEveryRender({
    earlyRead: () => {
      const call = due();
      if (call) showRow(call);
      isInHooks = last !== null;
    },
    read: () => {
      if (request?.hasStarted) return;
      // Asked for by a hook that ran before the list's, which has shown the row in this render
      if (!last?.isPending) {
        request?.hook.destroy();
        request = null;
      }
      endHooks();
    },
  });

  return (index) => {
    if (!isBrowser || isGone()) return;
    // Untracked: consumers may call this from an effect of theirs
    untracked(() => {
      const call: RowCall = {
        index,
        number: numberScrollCall(),
        isPending: true,
        isScrolledOn: false,
        reach: null,
        position: null,
      };
      last = call;
      // In a view that the app checks by hand, the list can render long after the app does
      if (!source.isRendered()) return requestRender(listInjector);
      scroll(call);
      if (isInHooks) return;
      source.commit();
      checkBeforeRender(call);
      requestRender(appInjector);
    });
  };
}
