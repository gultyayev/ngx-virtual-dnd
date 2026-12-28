import type { CursorPosition, GrabOffset } from '../models/drag-drop.models';
import { constraintElementOf, constraintRectOf } from '../utils/constraint-rect';
import type { ItemIndex } from '../utils/index-semantics';
import type { DragHost, DragServices } from './drag-context';
import { DragSession } from './drag-session';
import { createDraggedItem, measureDragSource } from './drag-source';

/** The press that picks an item up */
export interface PointerPickUp {
  /** Where the pointer is now, past the drag threshold */
  readonly position: CursorPosition;
  /** Where it was pressed */
  readonly startPosition: CursorPosition;
  /** Whether a finger pressed: a touch drag shows no cursor, so it gets no grabbing cursor */
  readonly isTouch: boolean;
  /** Called once when the drag ends, whoever ends it: the press is over with it */
  readonly onEnd: () => void;
}

/** What a hit test needs of the dragged item */
interface HitTestItem {
  /** Where the pointer is, no further than the edge of the area the item is kept inside, if any */
  readonly pointerY?: number;
  readonly grabOffset: GrabOffset | null;
  readonly draggedItemHeight: number;
  readonly sourceDroppableId: string | null;
  readonly sourceIndex: ItemIndex | null;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(value, max));

/**
 * A drag by mouse or touch. It follows the pointer that `PointerDragHandler` reports: once per
 * frame, it hit-tests the lists where the item is (the axis lock and the container constraint
 * applied) and moves the drag state there, also when the lists moved under a pointer held still.
 */
export class PointerDragSession extends DragSession {
  readonly #pickUp: PointerPickUp;

  /** Where the pointer is, before the axis lock and the constraint */
  #pointer: CursorPosition;

  /** The group whose lists the position calculator has the rects of (see `#group`) */
  #groupName = '';

  /** With `constrainToContainer` on the item's list, the element whose shown part it stays in */
  #constraintElement: HTMLElement | null = null;

  constructor(services: DragServices, host: DragHost, pickUp: PointerPickUp) {
    super(services, host);
    this.#pickUp = pickUp;
    this.#pointer = pickUp.position;
  }

  override start(): boolean {
    const { services, host } = this;
    const { autoScroll, dragState, positionCalculator, scheduler } = services;
    const { position, startPosition, isTouch } = this.#pickUp;
    const { element } = host;
    const groupName = host.groupName();
    if (!groupName) {
      return false;
    }
    this.#groupName = groupName;

    // Measured and cloned before the drag state changes, which hides the item (`display: none`): a
    // hidden element's rect is all zeros
    const source = measureDragSource(services, element);
    const { rect, sourceIndex } = source;
    const item = createDraggedItem(services, host, source);

    // From where the pointer was pressed, not from where it passed the threshold: the preview stays
    // where the user grabbed it
    const grabOffset = { x: startPosition.x - rect.left, y: startPosition.y - rect.top };

    // Takes the lists' rects, so that hit-testing is geometry: `elementFromPoint` would lay the page
    // out on every move
    positionCalculator.beginDragSession(groupName);

    // The list under the pointer and the first slot, set before the item is hidden
    const list = positionCalculator.findDroppableAtPoint(position.x, position.y, groupName);
    const slot =
      list &&
      this.#slotIn(list, position, {
        grabOffset,
        draggedItemHeight: rect.height,
        sourceDroppableId: source.droppableId,
        sourceIndex,
      });

    // The item's own list decides: the move that starts the drag can already be outside it, or over
    // content pinned over its scroll container's edge, which is not part of any list
    const constraintSource = source.droppableElement ?? list;
    if (constraintSource?.hasAttribute('data-constrain-to-container')) {
      this.#constraintElement = constraintElementOf(constraintSource);
    }

    const lockAxis = host.lockAxis();
    dragState.startDrag(
      item,
      position,
      grabOffset,
      lockAxis,
      list ? positionCalculator.getDroppableId(list) : source.droppableId,
      slot,
      sourceIndex,
      undefined,
      lockAxis ? startPosition : undefined,
      isTouch,
    );
    this.begin(source);

    scheduler.start((_cursor, hasMoved) => {
      // The lists move under a pointer held still, too: a wheel scroll, a resize, a list added or
      // removed
      if (this.isActive() && (hasMoved || positionCalculator.hasStaleRects())) {
        this.#update();
      }
    });
    // In the frame of the autoscroll step (no RAF delay: Safari drifts with one). The scroll moved
    // the lists under the pointer, and can have brought another one there.
    autoScroll.startMonitoring(() => {
      if (this.isActive()) {
        this.#updateInCurrentRects();
      }
    });

    this.emitStart(item, sourceIndex, position);
    return true;
  }

  /** The pointer moved to `position`: the next frame moves the drag there */
  move(position: CursorPosition): void {
    this.#pointer = position;
    this.services.scheduler.queueCursorUpdate(position);
  }

  override drop(): void {
    // Where the pointer is now: the release can come right after it entered another (or a disabled)
    // list, before a frame processed the move
    if (this.isActive()) {
      this.#updateInCurrentRects();
    }
    // Hit-testing skips disabled lists, so a list under the pointer takes the drop
    this.end({
      cancelled: false,
      hasTarget: this.services.dragState.activeDroppableId() !== null,
    });
  }

  protected override actionFor(event: KeyboardEvent): (() => void) | null {
    return event.key === 'Escape' ? () => this.cancel() : null;
  }

  protected override stop(): void {
    const { autoScroll, positionCalculator, scheduler } = this.services;
    scheduler.stop();
    autoScroll.stopMonitoring();
    positionCalculator.endDragSession();
    this.#pickUp.onEnd();
  }

  /** `#update`, never against rects taken earlier: a scroll marks them stale only with its event */
  #updateInCurrentRects(): void {
    this.services.positionCalculator.invalidateDroppableRects();
    this.#update();
  }

  /** Move the drag to where the pointer is */
  #update(): void {
    const { autoScroll, dragState, positionCalculator } = this.services;
    const pointer = this.#onFreeAxis(this.#pointer);
    let position = pointer;
    let pointerY = pointer.y;
    if (this.#constraintElement) {
      // The part of the container that shows: content pinned over its edges (scroll insets) and the
      // scroll containers around it can hide part of it
      const shown = constraintRectOf(this.#constraintElement);
      // Autoscroll goes by the pointer, not by the item: its edge zones must be in reach wherever
      // the user grabbed the item
      pointerY = clamp(pointer.y, shown.top, shown.bottom);
      autoScroll.setCursorOverride({ x: clamp(pointer.x, shown.left, shown.right), y: pointerY });
      position = this.#withItemInside(shown, pointer);
    }

    const list = positionCalculator.findDroppableAtPoint(position.x, position.y, this.#group());
    const slot =
      list &&
      this.#slotIn(list, position, {
        pointerY,
        grabOffset: dragState.grabOffset(),
        draggedItemHeight: dragState.draggedItem()?.height ?? 50,
        sourceDroppableId: dragState.sourceDroppableId(),
        sourceIndex: dragState.sourceIndex(),
      });

    dragState.updateDragPosition({
      cursorPosition: position,
      activeDroppableId: list && positionCalculator.getDroppableId(list),
      placeholderIndex: slot,
    });
  }

  /** The group the drag goes by: that of the item's list, which the app can rename meanwhile */
  #group(): string {
    const groupName = this.host.groupName() ?? this.#groupName;
    if (groupName !== this.#groupName) {
      this.#groupName = groupName;
      this.services.positionCalculator.beginDragSession(groupName);
    }
    return groupName;
  }

  /**
   * The slot of `list` the item is over. By geometry, not by the elements under the pointer, which
   * the placeholder moves.
   */
  #slotIn(list: HTMLElement, position: CursorPosition, item: HitTestItem): number {
    return this.services.dragIndexCalculator.calculatePlaceholderIndex({
      droppableElement: list,
      position,
      ...item,
    });
  }

  /** `position`, on the locked axis where the pointer was pressed */
  #onFreeAxis(position: CursorPosition): CursorPosition {
    const lockAxis = this.host.lockAxis();
    const { startPosition } = this.#pickUp;
    return {
      x: lockAxis === 'x' ? startPosition.x : position.x,
      y: lockAxis === 'y' ? startPosition.y : position.y,
    };
  }

  /** `position`, moved so that the item stays inside `area` */
  #withItemInside(area: DOMRect, position: CursorPosition): CursorPosition {
    const { dragState } = this.services;
    const item = dragState.draggedItem();
    const grabOffset = dragState.grabOffset();
    if (!item || !grabOffset) {
      return position;
    }
    const { x, y } = grabOffset;
    return {
      x: clamp(position.x, area.left + x + 1, area.right - (item.width - x) - 1),
      y: clamp(position.y, area.top + y + 1, area.bottom - (item.height - y) - 1),
    };
  }
}
