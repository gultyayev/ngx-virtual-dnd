import { EmbeddedViewRef, TemplateRef, untracked, ViewContainerRef } from '@angular/core';
import type { ShiftAnimationEntry, ShiftAnimator } from '../utils/shift-animator';
import { revealDropTargetIn } from '../utils/drop-animator';
import type { MeasurableRow } from './row-measurer';
import { longestIncreasingRun, moveViewAfter } from './row-order';

/** What a row's template shows, with the index of its item. */
interface RowContext {
  index: number;
}

/** A row to render: its track key and what its template shows. */
export interface RowEntry<C> {
  readonly key: unknown;
  /** A view created for the row takes it as its own context, which later renders write to */
  readonly context: C;
}

/** A rendered row: a view of the template and the track key it renders. */
export interface RenderedRow<C> {
  key: unknown;
  readonly view: EmbeddedViewRef<C>;
}

/** What the renderer asks of the list that owns it. */
export interface RowRendererHost<C> {
  /** Slides displaced rows; a pooled row's animation is cancelled */
  readonly shiftAnimator: ShiftAnimator | null;
  /** The dragged element, if any: the row that holds it is never pooled */
  draggedElement(): HTMLElement | undefined;
  /** Whether a row shows the dragged item, for a list that can tell without the element */
  showsDraggedItem?(context: C): boolean;
}

/**
 * How many views of rows that left a list stay pooled for rows that come in. A scroll step reuses
 * the views it pools right away; the pool keeps the rest, for example when fewer rows render after
 * the list shrinks.
 */
const MAX_POOLED_ROWS = 10;

/** `Node.DOCUMENT_POSITION_FOLLOWING`, without the `Node` global (servers have none) */
const DOCUMENT_POSITION_FOLLOWING = 4;

/**
 * The node that comes first in the DOM. A view's `rootNodes` list a control flow block's anchor
 * before the nodes rendered in it, which the DOM puts before the anchor.
 */
function firstInDocumentOrder(nodes: Node[]): Node | null {
  let first: Node | null = null;
  for (const node of nodes) {
    if (first === null || node.compareDocumentPosition(first) & DOCUMENT_POSITION_FOLLOWING) {
      first = node;
    }
  }
  return first;
}

/** Copy the fields of `next` that differ into `context`. Returns whether any did. */
function updateContext<C extends object>(context: C, next: C): boolean {
  let changed = false;
  for (const field in next) {
    if (!Object.is(context[field], next[field])) {
      context[field] = next[field];
      changed = true;
    }
  }
  return changed;
}

/** The root elements of a row's view (its other root nodes are text and comments). */
export function rootElements(view: EmbeddedViewRef<unknown>): HTMLElement[] {
  return view.rootNodes.filter((node: Node): node is HTMLElement => node instanceof HTMLElement);
}

/**
 * The element whose height is the row's: its draggable, or its first root element without one. When
 * that is a component's host the browser reports no height for (hosts are inline unless styled
 * otherwise), the draggable inside it.
 */
function measuredElement(view: EmbeddedViewRef<unknown>): HTMLElement | undefined {
  let first: HTMLElement | undefined;
  for (const node of view.rootNodes) {
    if (!(node instanceof HTMLElement)) continue;
    if (node.hasAttribute('data-draggable-id')) return node;
    first ??= node;
  }
  const inside = first?.querySelector<HTMLElement>('[data-draggable-id]');
  return first && inside && /^(inline|contents)$/.test(getComputedStyle(first).display)
    ? inside
    : first;
}

/**
 * The rows of a virtual list (`vdnd-virtual-scroll` or `*vdndVirtualFor`): a view of its template
 * per entry, keyed by track key. Which rows those are, and their layout and measuring, is up to
 * the list. The renderer's rules:
 * - Identity: a row keeps its view (and the components in it) while its track key stays rendered,
 *   as with `@for`. A new template renders every row anew.
 * - Duplicate keys: every entry renders, a view each (an entry takes the first view left for its
 *   key).
 * - Order: only the rows out of order move, around a longest increasing run that stays in place.
 * - Checks: only new, pooled and changed rows are checked, with `detectChanges()`:
 *   `markForCheck()` would mark every ancestor view up to the root too.
 * - Recycling: a row that leaves is destroyed, or pooled for a row that comes in. Never the
 *   dragged item's (destroying it cancels the drag) or one a leave animation keeps in the DOM.
 */
export class RowRenderer<C extends RowContext> {
  readonly #host: RowRendererHost<C>;

  /** Rendered rows, in DOM order */
  #rows: RenderedRow<C>[] = [];

  /** The entries the rendered rows show */
  #entries: readonly RowEntry<C>[] | null = null;

  /** The template the rendered rows were created from */
  #template: TemplateRef<C> | null = null;

  /** Views of rows that left, detached, to render rows that come in */
  #pool: EmbeddedViewRef<C>[] = [];

  /** The placeholder while it renders among the rows */
  #placeholder: HTMLElement | null = null;

  constructor(host: RowRendererHost<C>) {
    this.#host = host;
  }

  /** Rendered rows, in DOM order */
  get rows(): readonly RenderedRow<C>[] {
    return this.#rows;
  }

  /**
   * Give each entry a view of the template, in order: its own, one from the pool or a new one.
   * With `recycle`, the views of the rows that leave are pooled. With `viewCheckPending`, no row
   * is checked: the view the rows are in is checked later in this pass, and that checks them all.
   *
   * Returns whether there was anything to render: with the entries and template of the last render,
   * as on a placeholder move, the rows stay as they are.
   */
  render(
    outlet: ViewContainerRef,
    template: TemplateRef<C> | null,
    entries: readonly RowEntry<C>[],
    { recycle, viewCheckPending }: { recycle: boolean; viewCheckPending: boolean },
  ): boolean {
    if (!recycle) {
      this.#destroyPool();
    }

    if (entries === this.#entries && template === this.#template) return false;

    // A new template renders every row anew; without one there is no row (as ngTemplateOutlet)
    if (template !== this.#template) {
      for (const { view } of this.#rows) {
        this.#takeOut(outlet, view, false);
      }
      this.#rows = [];
      this.#destroyPool();
      this.#template = template;
    }
    if (!template) return true;

    // The last render's rows by key, in order: an entry takes the first one left for its key
    const previous = new Map<unknown, RenderedRow<C>[]>();
    for (const row of this.#rows) {
      if (row.view.destroyed) continue;
      const sameKey = previous.get(row.key);
      if (sameKey) {
        sameKey.push(row);
      } else {
        previous.set(row.key, [row]);
      }
    }
    const rows = entries.map(({ key }) => previous.get(key)?.shift());

    // Take out the rows that left, then keep in place the longest run of kept rows that is
    // already in order (their positions in the outlet, which now holds only kept rows)
    for (const left of previous.values()) {
      for (const { view } of left) {
        this.#takeOut(outlet, view, recycle);
      }
    }
    const positions = new Map<unknown, number>();
    for (let i = 0; i < outlet.length; i++) {
      positions.set(outlet.get(i), i);
    }
    const inPlace = longestIncreasingRun(
      rows.map((row) => (row ? (positions.get(row.view) ?? -1) : -1)),
    );

    // From the first row down, so each row goes right after the previous one, already in place.
    // Top down because hydration gives each view the outlet creates the first server-rendered
    // row left: created bottom up, the last row would take the first one's nodes.
    const toCheck: EmbeddedViewRef<C>[] = [];
    let previousView: EmbeddedViewRef<C> | null = null;
    try {
      for (let i = 0; i < entries.length; i++) {
        const { key, context } = entries[i];
        let row = rows[i];
        if (row) {
          if (!inPlace[i]) {
            moveViewAfter(outlet, row.view, previousView);
          }
          if (updateContext(row.view.context, context)) {
            toCheck.push(row.view);
          }
        } else {
          const index: number = previousView ? outlet.indexOf(previousView) + 1 : 0;
          // A pooled view is checked whatever its context: nothing checked it while detached
          let view = this.#pool.pop();
          if (view) {
            updateContext(view.context, context);
            outlet.insert(view, index);
          } else {
            view = outlet.createEmbeddedView(template, context, index);
          }
          row = rows[i] = { key, view };
          toCheck.push(view);
        }
        previousView = row.view;
      }
    } finally {
      // Also when creating a row throws, so that the next render takes over the rows there are
      this.#rows = rows.filter((row) => row !== undefined);
      if (!viewCheckPending) {
        // Untracked: the signals the rows read must not become dependencies of the list's effect
        untracked(() => {
          for (const view of toCheck) {
            view.detectChanges();
          }
        });
      }
    }
    while (this.#pool.length > MAX_POOLED_ROWS) {
      this.#pool.pop()!.destroy();
    }
    this.#entries = entries;
    return true;
  }

  /** Give the rendered rows the keys of a new track function: they keep their views. */
  rekey(keyOf: (context: C) => unknown): void {
    for (const row of this.#rows) {
      row.key = keyOf(row.view.context);
    }
  }

  /**
   * Put the placeholder before the item at `index`: its row, or the next one that renders (after
   * the last row without one). Unless it is there already.
   */
  placePlaceholder(outlet: ViewContainerRef, index: number, placeholder: HTMLElement): void {
    this.#placeholder = placeholder;
    // Rows are inserted before the outlet's anchor, so the anchor follows the last of them
    const anchor: Node = outlet.element.nativeElement;
    const parent = anchor.parentNode;
    if (!parent) return;
    const before = this.#firstNodeFrom(index, parent) ?? anchor;
    if (placeholder.nextSibling !== before) {
      parent.insertBefore(placeholder, before);
    }
  }

  /** Take the placeholder out of the DOM. */
  removePlaceholder(): void {
    this.#placeholder?.remove();
    this.#placeholder = null;
  }

  /**
   * The root elements of the rows and the placeholder, for the shift animations. Rows by their
   * track keys: a recycled view renders another item, so its element is no identity.
   */
  *shiftEntries(): Iterable<ShiftAnimationEntry> {
    for (const { key, view } of this.#rows) {
      for (const element of rootElements(view)) {
        yield [key, element];
      }
    }
    if (this.#placeholder) {
      yield [this.#placeholder, this.#placeholder];
    }
  }

  /** The rows for the row measurer, each with the key `keyOf` gives it. */
  *measurableRows(keyOf: (row: RenderedRow<C>) => unknown): Iterable<MeasurableRow> {
    for (const row of this.#rows) {
      const element = measuredElement(row.view);
      if (element) yield [keyOf(row), element];
    }
  }

  /**
   * Clean up with the list. Its rendered rows are destroyed with its view: destroying them here
   * would take them out of the page before a leave animation that still shows them.
   */
  destroy(): void {
    this.#host.shiftAnimator?.cancelAll();
    this.#destroyPool();
    this.removePlaceholder();
  }

  /** Destroy the pooled views: they are detached, so not destroyed with the outlet. */
  #destroyPool(): void {
    for (const view of this.#pool) {
      view.destroy();
    }
    this.#pool = [];
  }

  /** The first node in `parent` of the rows for the items from `index` on (null without one). */
  #firstNodeFrom(index: number, parent: Node): Node | null {
    for (const { view } of this.#rows) {
      if (view.context.index < index) continue;
      const node = firstInDocumentOrder(view.rootNodes.filter((n) => n.parentNode === parent));
      if (node) return node;
    }
    return null;
  }

  /**
   * Take the view of a row that left out of the outlet: destroyed, or with `recycle` pooled. A
   * pooled view keeps its element, so its shift animation is cancelled (the item it renders next
   * must not slide from this one's position), and a drop animation that hides it shows it again.
   */
  #takeOut(outlet: ViewContainerRef, view: EmbeddedViewRef<C>, recycle: boolean): void {
    // The dragged item's view is destroyed, as without recycling: that cancels the drag instead
    // of handing it to another item
    if (!recycle || this.#rendersDraggedItem(view)) {
      view.destroy();
      return;
    }
    outlet.detach(outlet.indexOf(view));
    const nodes: Node[] = view.rootNodes;
    // A leave animation (`animate.leave`) keeps the row in the DOM, and Angular removes it when
    // the animation ends: in the row of another item by then, if the view were reused
    if (nodes.some((node) => node.parentNode !== null)) {
      view.destroy();
      return;
    }
    for (const element of rootElements(view)) {
      this.#host.shiftAnimator?.cancel(element);
    }
    revealDropTargetIn(nodes);
    this.#pool.push(view);
  }

  /**
   * Whether a row's view renders the dragged item: the list says so, or the view holds the dragged
   * element (its draggable ID need not be the row's key or item ID).
   */
  #rendersDraggedItem(view: EmbeddedViewRef<C>): boolean {
    if (this.#host.showsDraggedItem?.(view.context)) return true;
    const element = this.#host.draggedElement();
    return element !== undefined && view.rootNodes.some((node: Node) => node.contains(element));
  }
}
