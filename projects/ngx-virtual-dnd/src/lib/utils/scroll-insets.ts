import { closestAcrossShadow, parentAcrossShadow } from './composed-dom';
import { listViewport, listVirtualScroll } from './list-draggables';
import { scrollAtOnce } from './scroll-at-once';

/**
 * The space (px) content pinned over a scroll container's top and bottom edges covers, such as a
 * sticky header or footer inside it. `vdndScrollable`, `vdnd-virtual-scroll` and
 * `vdnd-virtual-viewport` mark their element with their `scrollInsetTop` and `scrollInsetBottom`
 * inputs while they are not 0.
 */
export const SCROLL_INSET_TOP_ATTR = 'data-scroll-inset-top';
export const SCROLL_INSET_BOTTOM_ATTR = 'data-scroll-inset-bottom';

/**
 * The scroll containers a drag clips lists to: `vdndScrollable` elements, and any element with
 * scroll insets (a `vdnd-virtual-scroll` or `vdnd-virtual-viewport` that sets them).
 */
const SCROLL_CONTAINER_SELECTOR = `.vdnd-scrollable, [${SCROLL_INSET_TOP_ATTR}], [${SCROLL_INSET_BOTTOM_ATTR}]`;

/** Reads an element's viewport rect (lets a caller read each element once per pass). */
export type RectReader = (element: Element) => DOMRect;

const readRect: RectReader = (element) => element.getBoundingClientRect();

/** A scroll inset as drag code reads it: the value, or 0 when negative or invalid. */
export function validScrollInset(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** The space covered at an edge of a scroll container, or 0 (unmarked, negative or invalid). */
export function readScrollInset(element: Element, edge: 'top' | 'bottom'): number {
  return validScrollInset(
    parseFloat(
      element.getAttribute(edge === 'top' ? SCROLL_INSET_TOP_ATTR : SCROLL_INSET_BOTTOM_ATTR) ?? '',
    ),
  );
}

/** Whether content pinned over either edge of a scroll container covers part of it. */
export function hasScrollInsets(element: Element): boolean {
  return readScrollInset(element, 'top') > 0 || readScrollInset(element, 'bottom') > 0;
}

/**
 * Rect results here are null when no area is left. A rect with a negative height would not do:
 * DOMRect normalizes it (its `top` is the lesser of `y` and `y + height`), so it would cover the
 * gap between the two rects it came from.
 */

/**
 * The part of a scroll container nothing pinned over its edges covers: its rect (`rect`, read
 * when not given) shrunk by its scroll insets. The rect itself when it has none; null when they
 * cover all of it.
 */
export function uncoveredRect(
  element: Element,
  rect = element.getBoundingClientRect(),
): DOMRect | null {
  const top = readScrollInset(element, 'top');
  const bottom = readScrollInset(element, 'bottom');
  if (top === 0 && bottom === 0) {
    return rect;
  }
  const uncoveredTop = rect.top + top;
  const uncoveredBottom = rect.bottom - bottom;
  if (uncoveredBottom <= uncoveredTop) {
    return null;
  }
  return new DOMRect(
    rect.left,
    uncoveredTop,
    rect.right - rect.left,
    uncoveredBottom - uncoveredTop,
  );
}

/** The overlap of two rects, or null when they don't overlap (or either is null). */
export function intersectRects(a: DOMRect | null, b: DOMRect | null): DOMRect | null {
  if (!a || !b) {
    return null;
  }
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right = Math.min(a.right, b.right);
  const bottom = Math.min(a.bottom, b.bottom);
  if (right <= left || bottom <= top) {
    return null;
  }
  return new DOMRect(left, top, right - left, bottom - top);
}

/**
 * The scroll containers around `element` (not itself), nearest first, looking past shadow roots
 * (see `SCROLL_CONTAINER_SELECTOR`).
 */
export function scrollAncestors(element: Element): Element[] {
  const containers: Element[] = [];
  let parent = parentAcrossShadow(element);
  while (parent) {
    const container = closestAcrossShadow(parent, SCROLL_CONTAINER_SELECTOR);
    if (!container) {
      break;
    }
    containers.push(container);
    parent = parentAcrossShadow(container);
  }
  return containers;
}

/**
 * `rect` clipped to the uncovered part of each of `containers`: `rect` itself without any, null
 * when they hide all of it.
 */
export function clipToScrollContainers(
  rect: DOMRect | null,
  containers: readonly Element[],
  read: RectReader = readRect,
): DOMRect | null {
  let clipped = rect;
  for (const container of containers) {
    if (!clipped) {
      return null;
    }
    clipped = intersectRects(clipped, uncoveredRect(container, read(container)));
  }
  return clipped;
}

/**
 * The part of `element` the space covered in it leaves: its rect (`rect`, read when not given)
 * minus its own scroll insets and those of the element inside it that scrolls its rows when it is a
 * list (see `listViewport`). That scroller's insets move only the edges they cover: a header over
 * its rows covers the list down to its lower edge, and leaves what the list shows below the rows.
 * The rect itself without any, null when they cover all of it.
 */
export function ownUncoveredRect(
  element: Element,
  rect?: DOMRect,
  read: RectReader = readRect,
): DOMRect | null {
  const uncovered = uncoveredRect(element, rect ?? read(element));
  const scroller = listViewport(element) ?? listVirtualScroll(element);
  if (!uncovered || !scroller || scroller === element || !hasScrollInsets(scroller)) {
    return uncovered;
  }
  const scrollerRect = read(scroller);
  const insetTop = readScrollInset(scroller, 'top');
  const insetBottom = readScrollInset(scroller, 'bottom');
  const top = insetTop > 0 ? Math.max(uncovered.top, scrollerRect.top + insetTop) : uncovered.top;
  const bottom =
    insetBottom > 0
      ? Math.min(uncovered.bottom, scrollerRect.bottom - insetBottom)
      : uncovered.bottom;
  if (bottom <= top) {
    return null;
  }
  return new DOMRect(uncovered.left, top, uncovered.right - uncovered.left, bottom - top);
}

/**
 * The part of `element` that shows: its own uncovered part (see `ownUncoveredRect`), clipped to
 * the uncovered part of every scroll container around it. The rect itself when nothing clips or
 * covers it, null when nothing of it shows.
 */
export function visibleRect(
  element: Element,
  rect?: DOMRect,
  read: RectReader = readRect,
): DOMRect | null {
  return clipToScrollContainers(
    ownUncoveredRect(element, rect, read),
    scrollAncestors(element),
    read,
  );
}

/** Whether `element` scrolls its content vertically (an overflow that scrolls, and content to). */
function scrollsVertically(element: Element): boolean {
  if (element.scrollHeight <= element.clientHeight) {
    return false;
  }
  if (element === element.ownerDocument.scrollingElement) {
    return true;
  }
  const { overflowY } = getComputedStyle(element);
  return overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay';
}

/** Overflow values that clip what overflows the element (all but `visible`) */
const CLIPPING_OVERFLOW = new Set(['hidden', 'clip', 'auto', 'scroll', 'overlay']);

/**
 * `element` and the elements around it that clip it with their overflow, nearest first, looking
 * past shadow roots: a board that scrolls sideways, a panel that hides what it can't fit. Not the
 * root element or the body, whose overflow goes to the viewport, nor one an element is positioned
 * out of: `position: fixed` leaves all of them, as does the top layer (see inTopLayer), and
 * `absolute` those up to the nearest positioned one (a transform, which holds such an element too,
 * is not looked at).
 */
export function overflowClippers(element: Element): Element[] {
  const { documentElement, body } = element.ownerDocument;
  const clippers: Element[] = [];
  let outOfStatic = false;
  for (let current: Element | null = element; current; current = parentAcrossShadow(current)) {
    if (current === documentElement || current === body) {
      continue;
    }
    const { overflowX, overflowY, position } = getComputedStyle(current);
    const positioned = position !== '' && position !== 'static';
    if (outOfStatic && !positioned) {
      continue;
    }
    outOfStatic = false;
    if (CLIPPING_OVERFLOW.has(overflowX) || CLIPPING_OVERFLOW.has(overflowY)) {
      clippers.push(current);
    }
    if (position === 'fixed' || inTopLayer(current)) {
      break;
    }
    outOfStatic = position === 'absolute';
  }
  return clippers;
}

/**
 * Whether the browser shows `element` in its top layer, where no element around it clips it: a
 * modal dialog, or a popover that shows. Positioned `absolute`, as a positioning library may place
 * one, it still is.
 */
function inTopLayer(element: Element): boolean {
  const selector =
    element.localName === 'dialog'
      ? ':modal'
      : element.hasAttribute('popover')
        ? ':popover-open'
        : null;
  if (selector === null) {
    return false;
  }
  try {
    return element.matches(selector);
  } catch {
    // A browser without the selector shows no such element in a top layer
    return false;
  }
}

/**
 * What shows of the box `rect` (viewport px), laid out in `scroller`: the part that neither that
 * element, when it scrolls, nor a scroll container around it hides, nor an element that clips its
 * overflow, from `inside` (the list the box is in) out, nor the viewport. Null when nothing does.
 */
export function shownPart(
  scroller: Element,
  rect: DOMRect,
  inside: Element = scroller,
): DOMRect | null {
  const ancestors = scrollAncestors(scroller);
  let shown = clipToScrollContainers(
    // An empty placeholder has no width in a flex column that doesn't stretch it
    new DOMRect(rect.left, rect.top, Math.max(1, rect.width), rect.height),
    scrollsVertically(scroller) ? [scroller, ...ancestors] : ancestors,
  );
  for (const clipper of overflowClippers(inside)) {
    shown = intersectRects(shown, clipper.getBoundingClientRect());
  }
  const view = scroller.ownerDocument.defaultView;
  if (view) {
    shown = intersectRects(shown, new DOMRect(0, 0, view.innerWidth, view.innerHeight));
  }
  return shown;
}

/**
 * Whether the box `rect` shows (see `shownPart`), with more than a sliver: a row that ends right at
 * an edge can reach a fraction of a pixel past it.
 */
export function showsIn(scroller: Element, rect: DOMRect, inside: Element = scroller): boolean {
  const shown = shownPart(scroller, rect, inside);
  return shown !== null && shown.height > 1;
}

/** `uncoveredRect` of what shows of a scroll container: for the page, the viewport. */
function shownUncoveredRect(container: Element): DOMRect | null {
  return uncoveredRect(
    container,
    container === container.ownerDocument.scrollingElement
      ? new DOMRect(0, 0, container.clientWidth, container.clientHeight)
      : container.getBoundingClientRect(),
  );
}

/**
 * How much of a list a user sees at once (px), whatever is scrolled into view now: the height of
 * the nearest element around `element` (itself included) that scrolls vertically which nothing
 * pinned over its edges covers, and no more than the window's. The window's without one.
 */
export function pageHeight(element: Element): number {
  const windowHeight = element.ownerDocument.documentElement.clientHeight;
  for (
    let container: Element | null = element;
    container;
    container = parentAcrossShadow(container)
  ) {
    if (scrollsVertically(container)) {
      return Math.min(shownUncoveredRect(container)?.height ?? 0, windowHeight);
    }
  }
  return windowHeight;
}

/**
 * How far to scroll (px) so a range shows that starts `top` px below the top of a view and ends
 * `bottom` px below its bottom: no further than it takes. A range that doesn't fit shows its top.
 */
export function revealDelta(top: number, bottom: number): number {
  return top < 0 ? top : bottom > 0 ? Math.min(top, bottom) : 0;
}

/**
 * The element around `element` whose scrolling can move it. One with `position: fixed` (a modal
 * dialog) stays where it is when the page behind it scrolls, unless an element around it holds it
 * (by a transform, say): its `offsetParent`.
 */
function parentItScrollsWith(element: Element): Element | null {
  return getComputedStyle(element).position === 'fixed'
    ? ((element as Partial<HTMLElement>).offsetParent ?? null)
    : parentAcrossShadow(element);
}

/**
 * The part of the range `top`..`bottom` to show in what is around a list that shows `view`, once
 * the list has scrolled. What is still below the view (a slot after the last row, before the
 * placeholder makes room for it) shows once the list can scroll there, and not before.
 */
function rangeInView(view: DOMRect | null, top: number, bottom: number): [number, number] {
  return view && bottom > view.bottom
    ? [Math.max(view.top, top - (bottom - view.bottom)), view.bottom]
    : [top, bottom];
}

/**
 * Scroll the containers around `element` (itself included), nearest first and the page last, so
 * the vertical range `top`..`bottom` (viewport px) shows in the part of each nothing pinned over
 * its edges covers (see `uncoveredRect`), and of the scroll containers around it as far as they
 * can't scroll it there themselves (a header over it in one that doesn't scroll). A range longer
 * than that part shows its top (see `revealDelta`).
 */
export function revealRange(element: Element, top: number, bottom: number): void {
  for (
    let container: Element | null = element;
    container;
    container = parentItScrollsWith(container)
  ) {
    if (!scrollsVertically(container)) {
      continue;
    }
    const own = shownUncoveredRect(container);
    if (!own) {
      continue;
    }
    // Clear of what each scroll container around it covers, as far as that one can't scroll the
    // range out from under it on its own pass (top and bottom only: this scrolls vertically)
    let shownTop = own.top;
    let shownBottom = own.bottom;
    for (const ancestor of scrollAncestors(container)) {
      const uncovered = shownUncoveredRect(ancestor);
      if (!uncovered) {
        continue;
      }
      const scrolls = scrollsVertically(ancestor);
      const roomUp = scrolls ? ancestor.scrollTop : 0;
      const roomDown = scrolls
        ? ancestor.scrollHeight - ancestor.clientHeight - ancestor.scrollTop
        : 0;
      shownTop = Math.max(shownTop, uncovered.top - roomUp);
      shownBottom = Math.min(shownBottom, uncovered.bottom + roomDown);
    }
    // Too little of it left: reveal it in its own uncovered part
    if (shownBottom - shownTop < bottom - top) {
      shownTop = own.top;
      shownBottom = own.bottom;
    }
    const delta = revealDelta(top - shownTop, bottom - shownBottom);
    if (delta !== 0) {
      const before = container.scrollTop;
      scrollAtOnce(container, { top: before + delta });
      const moved = container.scrollTop - before;
      top -= moved;
      bottom -= moved;
    }
    [top, bottom] = rangeInView(own, top, bottom);
  }
}

/** Whether the user can scroll `element` sideways. */
function scrollsSideways(element: Element): boolean {
  if (element.scrollWidth <= element.clientWidth) {
    return false;
  }
  const { body, documentElement, scrollingElement } = element.ownerDocument;
  if (element === scrollingElement) {
    // The page does by default, but pages often hide what overflows them sideways
    return [documentElement, body].every(
      (root) => !['hidden', 'clip'].includes(getComputedStyle(root).overflowX),
    );
  }
  return ['auto', 'scroll', 'overlay'].includes(getComputedStyle(element).overflowX);
}

/**
 * Scroll the containers around `list` (not itself) sideways, nearest first and the page last, until
 * its whole width shows, or as much of it as fits.
 */
export function revealSideways(list: Element): void {
  let { left, right } = list.getBoundingClientRect();
  for (
    let container = parentItScrollsWith(list);
    container;
    container = parentItScrollsWith(container)
  ) {
    if (!scrollsSideways(container)) {
      continue;
    }
    const shownLeft =
      container === container.ownerDocument.scrollingElement
        ? 0
        : container.getBoundingClientRect().left + container.clientLeft;
    const start = left - shownLeft;
    const end = right - (shownLeft + container.clientWidth);
    // Both edges off to one side: the nearer one goes to the container's edge
    const delta =
      start > 0 && end > 0 ? Math.min(start, end) : start < 0 && end < 0 ? Math.max(start, end) : 0;
    if (delta === 0) {
      continue;
    }
    const before = container.scrollLeft;
    scrollAtOnce(container, { left: before + delta });
    const moved = container.scrollLeft - before;
    left -= moved;
    right -= moved;
  }
}

/**
 * Note where `scroller`, in which the rows of `list` scroll, and everything around it is scrolled
 * to. The function returned tells whether nobody has scrolled the list since: all of it is still
 * there, or at the end of a scroll range that got shorter, or the list still shows where it did,
 * because the browser scrolled the page with what came in above it (scroll anchoring).
 */
export function noteScrollPositions(scroller: Element, list: Element): () => boolean {
  const noted: [Element, number][] = [];
  for (let current: Element | null = scroller; current; current = parentAcrossShadow(current)) {
    noted.push([current, current.scrollTop]);
  }
  const { top } = list.getBoundingClientRect();
  const scrollsList = scroller !== list && scroller.contains(list);

  const isThere = ([element, scrollTop]: [Element, number]): boolean => {
    const end = Math.max(0, element.scrollHeight - element.clientHeight);
    return Math.abs(element.scrollTop - Math.min(scrollTop, end)) <= 1;
  };
  return () =>
    noted.every(isThere) ||
    (Math.abs(list.getBoundingClientRect().top - top) <= 1 && (scrollsList || isThere(noted[0])));
}

/**
 * `revealRange` through the containers around `element` (not itself): for a list that scrolled
 * the range as far as its own scroll range lets it, when something over the part of it that
 * shows still covers the range (a page's sticky header over the list's first slot).
 */
export function revealRangeAround(element: Element, top: number, bottom: number): void {
  const parent = parentItScrollsWith(element);
  if (parent) {
    revealRange(parent, ...rangeInView(uncoveredRect(element), top, bottom));
  }
}
