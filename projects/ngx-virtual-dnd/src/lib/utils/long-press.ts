/** What a browser asks the page before its long press selects text, opens a menu or drags a link */
const LONG_PRESS_EVENTS = ['selectstart', 'contextmenu', 'dragstart'];

/** iOS goes by these styles instead: whether text can be selected, and links have a menu */
const LONG_PRESS_STYLES = ['-webkit-user-select', '-webkit-touch-callout'];

/**
 * Keep the browser's own long press from taking a touch on `element`, until `signal` aborts. Half
 * a second into a touch it selects the text under the finger, or opens the menu of a link or an
 * image there, and the page gets no more moves.
 */
export function blockLongPress(element: HTMLElement, signal: AbortSignal): void {
  const preventDefault = (event: Event): void => event.preventDefault();
  // Not the document: a text selection's event stays in its shadow tree
  const root = element.getRootNode();
  for (const type of LONG_PRESS_EVENTS) {
    root.addEventListener(type, preventDefault, { signal });
  }

  const { style } = element;
  for (const property of LONG_PRESS_STYLES) {
    const value = style.getPropertyValue(property);
    const priority = style.getPropertyPriority(property);
    style.setProperty(property, 'none', 'important');
    signal.addEventListener('abort', () => {
      // Without the priority it is a value the app has set since
      if (style.getPropertyPriority(property) === 'important') {
        style.setProperty(property, value, priority);
      }
    });
  }
}
