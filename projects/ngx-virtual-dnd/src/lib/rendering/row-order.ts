import type { EmbeddedViewRef, ViewContainerRef } from '@angular/core';

/**
 * Which values belong to a longest increasing subsequence of `values` (negative values never
 * do). For rows: the views that can stay where they are while the others move around them, as
 * few as possible. A moved row loses focus and replays its leave and enter animations.
 */
export function longestIncreasingRun(values: number[]): boolean[] {
  // tails[k]: the index of the smallest value that ends an increasing run of length k + 1
  const tails: number[] = [];
  const previous = new Array<number>(values.length).fill(-1);
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    if (value < 0) continue;
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (values[tails[middle]] < value) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    previous[i] = low > 0 ? tails[low - 1] : -1;
    tails[low] = i;
  }

  const inRun = new Array<boolean>(values.length).fill(false);
  for (let i = tails.length > 0 ? tails[tails.length - 1] : -1; i >= 0; i = previous[i]) {
    inRun[i] = true;
  }
  return inRun;
}

/** Move a row's view right after `previous` (first without one), unless it is there already. */
export function moveViewAfter(
  container: ViewContainerRef,
  view: EmbeddedViewRef<unknown>,
  previous: EmbeddedViewRef<unknown> | null,
): void {
  const target = previous ? container.indexOf(previous) + 1 : 0;
  const current = container.indexOf(view);
  if (current === target) return;
  // move() takes the view out before inserting it, which shifts the views after it
  container.move(view, current < target ? target - 1 : target);
}
