/**
 * Scroll `element` to a position (px) at once. Where its CSS makes scrolling smooth
 * (`scroll-behavior: smooth`: Bootstrap sets it on the page), assigning `scrollTop` only starts an
 * animation, and a drag that goes on from the position it scrolled to would go on from the old one.
 */
export function scrollAtOnce(
  element: Element,
  { top, left }: { top?: number; left?: number },
): void {
  if (getComputedStyle(element).scrollBehavior === 'smooth') {
    element.scrollTo({ top, left, behavior: 'instant' });
    return;
  }
  // In Safari, an assignment scrolled at once where scrollBy() did not (see .claude/history/safari-autoscroll.md)
  if (top !== undefined) element.scrollTop = top;
  if (left !== undefined) element.scrollLeft = left;
}
