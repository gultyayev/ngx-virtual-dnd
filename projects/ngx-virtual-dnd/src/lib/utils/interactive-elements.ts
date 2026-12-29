import { closestAcrossShadow } from './composed-dom';

/**
 * Editable elements. `contenteditable="false"` (in any letter case) marks an element as not
 * editable, so it doesn't count.
 */
const EDITABLE_SELECTOR = '[contenteditable]:not([contenteditable="false" i])';

/**
 * The roles of ARIA widgets that a press or Space operates. Links and what composite widgets are
 * made of (options, tabs, menu items) are left out: so are the rows of many lists.
 */
const WIDGET_ROLES = [
  'button',
  'checkbox',
  'combobox',
  'radio',
  'searchbox',
  'slider',
  'spinbutton',
  'switch',
  'textbox',
];

/**
 * Elements inside a draggable that keep their own interaction: pressing one never starts a
 * pointer drag, and Space pressed on one never starts a keyboard drag. A draggable in a draggable
 * doesn't count by its role: it tells how the item is picked up (`role="button"`).
 */
const INTERACTIVE_ELEMENT_SELECTOR = [
  'button, input, textarea, select, summary',
  EDITABLE_SELECTOR,
  ...WIDGET_ROLES.map((role) => `[role~="${role}"]:not([data-draggable-id])`),
].join(', ');

/**
 * Native controls that a press focuses, opens, toggles or places the caret in: all but buttons and
 * the inputs that are buttons.
 */
const TEXT_ENTRY_SELECTOR =
  'input:not([type="button" i], [type="submit" i], [type="reset" i], [type="image" i]), ' +
  `textarea, select, ${EDITABLE_SELECTOR}`;

/** Elements a tap works */
const TAP_SELECTOR = `a, ${INTERACTIVE_ELEMENT_SELECTOR}`;

/** Elements that take the focus without a `tabindex` */
const FOCUSABLE_SELECTOR = `a, button, input, select, summary, textarea, ${EDITABLE_SELECTOR}`;

/** Class that excludes the element carrying it, and everything inside it, from starting a drag. */
export const NO_DRAG_CLASS = 'no-drag';

/**
 * The `no-drag` element inside `draggable` (the draggable itself included) that contains
 * `target`, or null. A `no-drag` ancestor of the draggable does not count.
 */
export function findNoDragElement(target: Element, draggable: Element): Element | null {
  const noDrag = target.closest(`.${NO_DRAG_CLASS}`);
  return noDrag !== null && draggable.contains(noDrag) ? noDrag : null;
}

/**
 * Whether a press or Space on `draggable` must keep its default action instead of starting a drag
 * because `draggable` is itself a text field, a select, a checkbox or an editable element (a
 * press focuses it, opens it, toggles it or places the caret; Space types, toggles or opens it).
 * The drag `handle` they are on, such as a `contenteditable="false"` grip, still starts a drag,
 * unless it is the draggable itself. A `<button vdndDraggable>` or an `<input type="button">` is
 * not such a control: it drags.
 */
export function isInTextEntryDraggable(draggable: Element, handle: Element | null): boolean {
  return draggable.matches(TEXT_ENTRY_SELECTOR) && (handle === null || handle === draggable);
}

/** Whether `draggable` is in a `[contenteditable]` editor, or is one */
export function isInEditor(draggable: Element): boolean {
  return closestAcrossShadow(draggable, EDITABLE_SELECTOR) !== null;
}

/** Whether `element` is in the tab order without a `tabindex`, such as a button or a link */
export function isFocusableByItself(element: Element): boolean {
  return element.matches(FOCUSABLE_SELECTOR);
}

/**
 * Whether a key goes to a field, a select, a checkbox or an editable element elsewhere on the page
 * than `draggable`. An editor around the draggable is not elsewhere: its keys are the drag's.
 */
export function isTypedElsewhere(event: KeyboardEvent, draggable: Element): boolean {
  // Not `event.target`: for a field inside a shadow root, that is the shadow host at the document
  const target = event.composedPath()[0];
  const control = target instanceof Element ? target.closest(TEXT_ENTRY_SELECTOR) : null;
  return control !== null && !control.contains(draggable);
}

/**
 * Whether the event is for a control nested inside `draggable` (see `findNestedControl`). When it
 * comes from the drag `handle` too, the inner one of the two has it: a control in the content of a
 * handle does, and one that is the handle, or is around it, such as a `<summary>` with a grip in
 * it, does not.
 */
export function isFromNestedControl(
  event: Event,
  draggable: Element,
  handle: Element | null,
): boolean {
  const control = findNestedControl(event, draggable);
  return control !== null && !(handle !== null && control.contains(handle));
}

/**
 * Whether a tap does something on the drag `handle` that a press comes from: the handle is a
 * control or a link, or renders one in its shadow DOM, or the press is on a link in it. For a press
 * on no control in the content of the handle (see `isFromNestedControl`).
 */
export function hasTapAction(press: Event, handle: Element): boolean {
  const path = press.composedPath();
  return path
    .slice(0, path.indexOf(handle) + 1)
    .some((node) => node instanceof Element && node.matches(TAP_SELECTOR));
}

/**
 * The innermost control (see `INTERACTIVE_ELEMENT_SELECTOR`) inside `draggable` that the event
 * comes from, or null. For one in the open shadow DOM of a web component, that component. These
 * don't count:
 * - the draggable itself, and a control around it, such as an editor;
 * - what the draggable renders in its own shadow DOM: an `<ion-item button>` renders a button
 *   around its content. Text fields and the like (see `TEXT_ENTRY_SELECTOR`) do count there.
 *
 * Call it in a listener: an event has its path only while it is dispatched.
 */
function findNestedControl(event: Event, draggable: Element): Element | null {
  for (const node of event.composedPath()) {
    if (node === draggable) {
      return null;
    }
    if (node instanceof Element && node.matches(INTERACTIVE_ELEMENT_SELECTOR)) {
      const control = seenFrom(draggable, node);
      if (control !== draggable) {
        return control;
      }
      if (node.matches(TEXT_ENTRY_SELECTOR)) {
        return node;
      }
    }
  }
  return null;
}

/** `element`, or the web component in the same tree as `draggable` whose shadow DOM it is in */
function seenFrom(draggable: Element, element: Element): Element {
  const tree = draggable.getRootNode();
  let root = element.getRootNode();
  while (root !== tree && root instanceof ShadowRoot) {
    element = root.host;
    root = element.getRootNode();
  }
  return element;
}

/**
 * The element matching `handleSelector` inside `draggable` (the draggable itself included) that
 * contains `target`, or null, also without a selector. An ancestor of the draggable that matches
 * does not count, so it can't turn the whole row into a handle.
 */
export function findDragHandle(
  target: Element,
  draggable: Element,
  handleSelector: string | undefined,
): Element | null {
  const handle = handleSelector ? target.closest(handleSelector) : null;
  return handle !== null && draggable.contains(handle) ? handle : null;
}
