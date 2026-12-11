/**
 * Whether an element's style lets it show: not `visibility: hidden` or `collapse` (itself or an
 * ancestor) and, where `checkVisibility()` exists, not `display: none` or skipped by
 * `content-visibility` either. Reads style, never layout. The hit-test skips a droppable that
 * doesn't show, and so does every other lookup of the droppable or container on top.
 */
export function isStyleVisible(element: Element): boolean {
  if (typeof element.checkVisibility === 'function') {
    return element.checkVisibility({ visibilityProperty: true });
  }
  // Fallback where checkVisibility() is unavailable (older browsers, jsdom)
  const visibility = getComputedStyle(element).visibility;
  return visibility !== 'hidden' && visibility !== 'collapse';
}
