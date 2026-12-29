/** How a click focuses an element: as the browser does it (TypeScript lacks `focusVisible`) */
const CLICK_FOCUS: FocusOptions & { focusVisible: boolean } = {
  preventScroll: true,
  focusVisible: false,
};

/** The element that has the focus, also inside open shadow roots: the body when none has */
export function focusedElement(): Element | null {
  let focused = document.activeElement;
  while (focused?.shadowRoot?.activeElement) {
    focused = focused.shadowRoot.activeElement;
  }
  return focused;
}

/**
 * Whether the app has focused an element since `focused` had the focus, such as an editor it has
 * opened. Not when that one has only lost it.
 */
export function hasFocusMoved(focused: Element | null): boolean {
  const current = focusedElement();
  return current !== null && current !== document.body && current !== focused;
}

/**
 * What gives a draggable the focus for a click on it, called at the release: its press is cancelled,
 * so the browser gives the focus to nothing. It stays where the app has moved it since the press, and
 * in what was pressed in the draggable, such as a handle that has it.
 */
export function clickFocus(press: Event, draggable: HTMLElement): () => void {
  const focused = focusedElement();
  const path = press.composedPath();
  const pressed = path.slice(0, path.indexOf(draggable));
  return () => {
    if (!hasFocusMoved(focused) && !pressed.some((node) => node === focused)) {
      draggable.focus(CLICK_FOCUS);
    }
  };
}
