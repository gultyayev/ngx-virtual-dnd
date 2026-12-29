import { closestAcrossShadow, parentAcrossShadow } from './composed-dom';

/** The `data-draggable-id` `vdnd-placeholder` marks itself with: a slot, not an item */
export const PLACEHOLDER_DRAGGABLE_ID = 'placeholder';

/**
 * The items of a list in page order: its descendants carrying `data-draggable-id`, however deeply
 * each is wrapped (row markup, a component rendering the draggable inside its host), but not those
 * of a list nested inside it, nor a `vdnd-placeholder` it renders among them, which would shift the
 * indexes after it.
 */
export function listItems(list: HTMLElement): HTMLElement[] {
  return Array.from(list.querySelectorAll<HTMLElement>('[data-draggable-id]')).filter(
    (draggable) =>
      draggable.getAttribute('data-draggable-id') !== PLACEHOLDER_DRAGGABLE_ID &&
      isOwnDraggable(list, draggable),
  );
}

/**
 * The list an item is in: the nearest one around it, past shadow roots. Not the item itself, which
 * can be a list too (a folder). Null for an item in no list.
 */
export function listAround(item: Element): HTMLElement | null {
  const parent = parentAcrossShadow(item);
  return parent && closestAcrossShadow<HTMLElement>(parent, '[data-droppable-id]');
}

/** The placeholder rendered in a list's drop slot: its own, or a `vdnd-placeholder` among the rows */
export function listPlaceholder(list: HTMLElement): HTMLElement | null {
  const placeholders = list.querySelectorAll<HTMLElement>(
    `.vdnd-drag-placeholder, [data-draggable-id="${PLACEHOLDER_DRAGGABLE_ID}"]`,
  );
  return Array.from(placeholders).find((element) => isOwnDraggable(list, element)) ?? null;
}

function isOwnDraggable(list: HTMLElement, draggable: HTMLElement): boolean {
  // A row is most often the list's child: no walk up for it (a drag counts rows every frame)
  return (
    draggable.parentElement === list ||
    draggable.parentElement?.closest('[data-droppable-id]') === list
  );
}

/**
 * The `vdnd-virtual-viewport` or `vdnd-sortable-list` that scrolls a list's rows: the list itself,
 * or the first one inside it, however deeply wrapped (the column of a board that takes the drops
 * with its header and footer), that is not a list nested inside it, nor in one, nor in one of its
 * rows. Null when it has none, and for another element that is no list (no `data-droppable-id`).
 */
export function listViewport(list: Element): HTMLElement | null {
  return list.matches('[data-virtual-viewport]')
    ? (list as HTMLElement)
    : ownScroller(list, '[data-virtual-viewport]');
}

/** The `vdnd-virtual-scroll` that scrolls a list's rows, as `listViewport` finds a viewport. */
export function listVirtualScroll(list: Element): HTMLElement | null {
  return ownScroller(list, 'vdnd-virtual-scroll');
}

function ownScroller(list: Element, selector: string): HTMLElement | null {
  for (const scroller of Array.from(list.querySelectorAll<HTMLElement>(selector))) {
    if (scroller.closest('[data-droppable-id], [data-draggable-id]') === list) {
      return scroller;
    }
  }
  return null;
}
