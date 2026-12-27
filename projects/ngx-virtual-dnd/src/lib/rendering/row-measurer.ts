import { isPlatformBrowser } from '@angular/common';
import { effect, inject, NgZone, PLATFORM_ID, untracked } from '@angular/core';
import type { VirtualScrollStrategy } from '../models/virtual-scroll-strategy';

/** A rendered row to measure: the key the strategy knows it by, and its element. */
export type MeasurableRow = readonly [key: unknown, element: HTMLElement];

/** What a virtual list hands `createRowMeasurer`. */
export interface RowMeasurerSource {
  /** The strategy that gets the heights; replaced when the list's height inputs change */
  strategy: () => VirtualScrollStrategy;
  /** Whether the strategy goes by measured heights */
  enabled: () => boolean;
  /** The rendered rows */
  rows: () => Iterable<MeasurableRow>;
  /** Give the browser the scroll range of all the rows now, by the strategy's heights */
  updateScrollRange: () => void;
}

/** Measures the rendered rows of a virtual list while its heights are dynamic. */
export interface RowMeasurer {
  /**
   * Measure the rows rendered now, and only those. Call it right after each render of the rows, not
   * a change detection later:
   * - A row taken out of the DOM reports a size of 0 at a shallow depth. When the render runs in a
   *   ResizeObserver callback (a resize), the browser can't deliver that in the same frame and
   *   raises a ResizeObserver loop error.
   * - The browser can report a row recycled for another item before that change detection, as the
   *   item it showed before.
   */
  update(): void;
  /**
   * Give the strategy the heights the rendered rows have now, before their ResizeObserver reports
   * them. While heights are fixed, it does nothing.
   */
  measure(): void;
  /**
   * Run `scroll`, which scrolls to a row by the strategy's offsets and renders the rows there. While
   * heights are dynamic, rows that just rendered have their estimates until their ResizeObserver
   * reports them, and their real heights move that row: measure them right away, before the first
   * scroll and after each, and go again until it stays.
   *
   * Call it in a render hook only: a call of the app's can come from the code of a row, while the
   * list renders it (see `createScrollRequest`). In `earlyRead`: rows that come in later miss the
   * phases of their own render hooks that are over.
   */
  scrollUntilMeasured(scroll: () => void): void;
}

/** How often `scrollUntilMeasured` goes again at most: near a list's end, more rows can come in */
const MAX_SCROLL_PASSES = 5;

/**
 * The height the browser will report for a row, in layout pixels: not scaled by a transform (a
 * dialog that zooms in). Without one it is exact, while `offsetHeight` is rounded.
 */
function layoutHeight(element: HTMLElement): number {
  const { height } = element.getBoundingClientRect();
  const rounded = element.offsetHeight;
  return Math.abs(height - rounded) < 1 ? height : rounded;
}

/**
 * Give a virtual list's strategy the heights of the rendered rows (their border boxes): when a row
 * comes in, and whenever its height changes. Call it in an injection context.
 * @internal
 */
export function createRowMeasurer(source: RowMeasurerSource): RowMeasurer {
  const ngZone = inject(NgZone);
  const isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  let observer: ResizeObserver | null = null;
  /** The observed elements, each with the key of its row */
  const observed = new Map<HTMLElement, unknown>();

  const setHeight = (strategy: VirtualScrollStrategy, key: unknown, height: number): void => {
    // Hidden (the dragged item): it keeps the height it had
    if (height > 0) strategy.setMeasuredHeight(key, height);
  };

  const observeRows = (current: ResizeObserver): void => {
    const rendered = new Set<HTMLElement>();
    for (const [key, element] of source.rows()) {
      rendered.add(element);
      if (observed.has(element)) {
        if (Object.is(observed.get(element), key)) continue;
        // Observed anew for the item it shows now, it is reported whether or not its size changed
        current.unobserve(element);
      }
      observed.set(element, key);
      current.observe(element, { box: 'border-box' });
    }
    if (observed.size === rendered.size) return;
    for (const element of observed.keys()) {
      if (rendered.has(element)) continue;
      current.unobserve(element);
      observed.delete(element);
    }
  };

  const update = (): void => {
    const current = observer;
    // Untracked: lists call this from the effect that renders them
    if (current) untracked(() => observeRows(current));
  };

  const measure = (): void => {
    if (!observer) return;
    const strategy = source.strategy();
    for (const [element, key] of observed) setHeight(strategy, key, layoutHeight(element));
  };

  const scrollUntilMeasured = (scroll: () => void): void => {
    const strategy = source.strategy();
    let scrolledBy: number | null = null;
    for (let pass = 0; pass < MAX_SCROLL_PASSES; pass++) {
      measure();
      if (strategy.version() === scrolledBy) return;
      scrolledBy = strategy.version();
      // Those heights changed it, and the browser scrolls no further
      source.updateScrollRange();
      scroll();
    }
  };

  // Heights can become dynamic (or fixed) at runtime, and the strategy is replaced when the height
  // inputs change. A new observer reports every rendered row, so a new strategy gets their heights.
  effect((onCleanup) => {
    const strategy = source.strategy();
    // No ResizeObserver during server rendering
    if (!source.enabled() || !isBrowser) return;

    const current = ngZone.runOutsideAngular(
      () =>
        new ResizeObserver((entries) => {
          for (const { target, borderBoxSize } of entries) {
            const element = target as HTMLElement;
            if (!observed.has(element)) continue;
            const height = borderBoxSize?.[0]?.blockSize ?? element.offsetHeight;
            setHeight(strategy, observed.get(element), height);
          }
        }),
    );
    observer = current;
    update();
    onCleanup(() => {
      current.disconnect();
      observer = null;
      observed.clear();
    });
  });

  return {
    update,
    measure,
    // The listeners of a row run in the zone it is created in, and render hooks run outside
    // Angular's
    scrollUntilMeasured: (scroll) => ngZone.run(() => scrollUntilMeasured(scroll)),
  };
}
