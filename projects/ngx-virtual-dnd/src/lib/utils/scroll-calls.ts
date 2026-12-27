/**
 * The calls an app scrolls with, numbered in their order: `scrollTo()` and `scrollBy()` of what
 * scrolls, and `scrollToIndex()` of the lists in it. The last one counts, also when it leaves the
 * list where one before it took it.
 */
let count = 0;

/** The last of them that scrolled each element */
const lastCalls = new WeakMap<Element, number>();

/** The number of a call that is made now. */
export function numberScrollCall(): number {
  return ++count;
}

/** Note that a call scrolled `element`: the one with that number, or one made now. */
export function noteScrollCall(element: Element, call = numberScrollCall()): void {
  lastCalls.set(element, call);
}

/** Whether a call made after `call` has scrolled `element`. */
export function hasLaterScrollCall(element: Element, call: number): boolean {
  return (lastCalls.get(element) ?? 0) > call;
}
