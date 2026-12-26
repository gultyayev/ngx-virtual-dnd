import type { CursorPosition, DraggedItem } from '../models/drag-drop.models';
import { isTypedElsewhere } from '../utils/interactive-elements';
import type { DragHost, DragServices } from './drag-context';
import { type DragEnd, endDrag } from './drag-end';
import { createDragStartEvent, type DragSource, followSourceIndex } from './drag-source';

/**
 * One drag, from picking the item up to its end: what a pointer and a keyboard drag share. A
 * draggable makes a new one for each drag. It ends once, whoever ends it:
 *
 * - `drop()` and `cancel()`, for a release, a key, a lost pointer or an item that left its list,
 *   emit `dragEnd`, then end the drag state, which delivers the drop;
 * - `destroy()`, for a draggable that is destroyed, is a cancel that leaves the focus alone;
 * - when the app ends the drag state itself (`DragStateService.endDrag()` or `cancelDrag()`), or
 *   replaces the drag with one of its own (`startDrag()`), the session only stops what it runs.
 */
export abstract class DragSession {
  /** The item it picked up, as the drag state holds it. Null before its start and after its end. */
  #item: DraggedItem | null = null;

  constructor(
    protected readonly services: DragServices,
    protected readonly host: DragHost,
  ) {}

  /**
   * Pick the item up. Returns false, with nothing started, when it can't be. `dragStart` is emitted
   * last: a listener can end the drag already, or destroy the draggable.
   */
  abstract start(): boolean;

  /** Drop the item where it is */
  abstract drop(): void;

  /** What `event` does to the drag, or null when the key isn't the drag's */
  protected abstract actionFor(event: KeyboardEvent): (() => void) | null;

  /** Stop what the gesture runs. Called once, however the drag ends. */
  protected stop(): void {
    // A keyboard drag runs nothing of its own
  }

  /**
   * Whether the drag in progress is this one. It goes by the item it picked up: the draggable can
   * render another one mid-drag, and drags of an item with the same ID elsewhere are others.
   */
  isActive(): boolean {
    return this.#item !== null && this.services.dragState.draggedItem() === this.#item;
  }

  /** Cancel the drag: the item stays where it was */
  cancel(): void {
    this.end({ cancelled: true, hasTarget: false });
  }

  /** Cancel the drag of a draggable that is destroyed: it would go on without one */
  destroy(): void {
    this.end({ cancelled: true, hasTarget: false });
  }

  /**
   * Handle a key pressed during the drag. Returns whether it was the drag's: then nothing else gets
   * it. The dragged element can still have the focus right after the pick-up (Angular hides it in
   * the next render), and must not handle the key again.
   */
  handleKey(event: KeyboardEvent): boolean {
    const action = this.isActive() ? this.actionFor(event) : null;
    if (!action) {
      return false;
    }
    event.preventDefault();
    event.stopPropagation();
    action();
    return true;
  }

  /** Take on the drag the drag state just started from `source` */
  protected begin(source: DragSource): void {
    const { dragState, ngZone } = this.services;
    this.#item = dragState.draggedItem();
    dragState.onDragEnded(() => this.#release());
    // Its item leaving the list cancels the drag, as Escape does
    followSourceIndex(this.services, source, this.host.element, () => this.cancel());
    // On the document: the dragged element is hidden, so it gets no keys. In the capture phase, so
    // the page's own listeners don't get the drag's: Escape would close a dialog around the list.
    ngZone.runOutsideAngular(() =>
      document.addEventListener('keydown', this.#onKeydown, { capture: true }),
    );
  }

  /**
   * Emit `dragStart`, in Angular's zone. The gestures' listeners run outside it, and with zone.js a
   * template listener marks its view dirty but schedules no render.
   */
  protected emitStart(item: DraggedItem, sourceIndex: number, position: CursorPosition): void {
    const event = createDragStartEvent(item, sourceIndex, position);
    this.services.ngZone.run(() => this.host.onDragStart(event));
  }

  /** End the drag (see `endDrag`), then run `after`. A no-op once it has ended. */
  protected end(end: DragEnd, after?: () => void): void {
    if (this.isActive()) {
      endDrag(this.services, this.host, { ...end, release: () => this.#release(), after });
    }
  }

  /** Give the drag up and stop what it runs */
  #release(): void {
    if (this.#item === null) {
      return;
    }
    this.#item = null;
    document.removeEventListener('keydown', this.#onKeydown, { capture: true });
    this.stop();
    // The metadata of the lists it was in
    this.services.dragIndexCalculator.clearCache();
  }

  readonly #onKeydown = (event: KeyboardEvent): void => {
    // The user went on to a field outside the item: what they type there is not the drag's
    if (event.key !== 'Escape' && isTypedElsewhere(event, this.host.element)) {
      return;
    }
    this.handleKey(event);
  };
}
