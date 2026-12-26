import {
  afterEveryRender,
  afterNextRender,
  afterRenderEffect,
  computed,
  inject,
  Injectable,
  Injector,
  NgZone,
  signal,
  untracked,
} from '@angular/core';
import { DragStateService } from './drag-state.service';
import { DragIndexCalculatorService } from './drag-index-calculator.service';
import { DragSchedulerService } from './drag-scheduler.service';
import { DroppableRegistryService } from './droppable-registry.service';
import { CursorPosition, DraggedItem, END_OF_LIST, GrabOffset } from '../models/drag-drop.models';
import {
  followInsertionIndex,
  type InsertionIndex,
  insertionToPlaceholderIndex,
  type ItemIndex,
  type PlaceholderIndex,
} from '../utils/index-semantics';
import { shadowRootsAround } from '../utils/composed-dom';
import { listPlaceholder } from '../utils/list-draggables';
import { shiftAnimation } from '../utils/shift-animator';
import { noteScrollPositions, overflowClippers, revealSideways } from '../utils/scroll-insets';

/** The items of the list a keyboard drag is in, as rendered */
interface TargetListItems {
  droppableId: string;
  keys: () => readonly unknown[];
  /** The dragged item's index among them, or null in a list other than its own */
  sourceIndex: ItemIndex | null;
}

/** How far `inner` is right of and below `outer` (0 when it is not) */
function insetFrom(outer: CursorPosition, inner: CursorPosition): GrabOffset {
  return { x: Math.max(0, inner.x - outer.x), y: Math.max(0, inner.y - outer.y) };
}

/** The slot of a keyboard drag, as last rendered */
interface RenderedSlot {
  list: HTMLElement;
  index: PlaceholderIndex;
  /** Whether it is the slot the item was picked up from */
  isSource: boolean;
}

/**
 * Service for managing keyboard-initiated drag operations.
 * Works in conjunction with DragStateService to provide keyboard drag functionality.
 */
@Injectable({
  providedIn: 'root',
})
export class KeyboardDragService {
  readonly #dragState = inject(DragStateService);
  readonly #dragIndexCalculator = inject(DragIndexCalculatorService);
  readonly #registry = inject(DroppableRegistryService);
  readonly #scheduler = inject(DragSchedulerService);
  readonly #injector = inject(Injector);
  readonly #zone = inject(NgZone);
  readonly #slotRevision = signal(0);

  /**
   * Item count of the current droppable, as given at drag start or on a move to another list.
   * Only a fallback for a list that is not registered: a registered list's count is read live,
   * since its data can change during the drag.
   */
  readonly #totalItemCount = signal<number>(0);

  /** Per-droppable callbacks that scroll the placeholder into view (see `registerRevealer`) */
  readonly #revealers = new Map<string, () => void>();

  /** Whether to keep the slot in view: from each key on, until the user scrolls */
  #keepsSlotInView = false;

  /** Whether the list is scrolled to where it was for the slot (see `noteScrollPositions`) */
  #isAsRevealed = (): boolean => true;

  /** Whether a keyboard drag is currently active */
  readonly isActive = computed(
    () => this.#dragState.isKeyboardDrag() && this.#dragState.isDragging(),
  );

  /** Current target index during keyboard navigation */
  readonly targetIndex = computed(() => this.#dragState.keyboardTargetIndex());

  /** Source index where the drag started */
  readonly sourceIndex = computed(() => this.#dragState.sourceIndex());

  /** Current active droppable ID */
  readonly activeDroppableId = computed(() => this.#dragState.activeDroppableId());

  /**
   * Start a keyboard drag operation.
   */
  startKeyboardDrag(
    item: DraggedItem,
    sourceIndex: number,
    totalItemCount: number,
    activeDroppableId: string,
  ): void {
    this.#totalItemCount.set(totalItemCount);

    // For keyboard drag, we position the preview at the element's location
    // We use a grab offset of 0,0 since we're not grabbing at a specific point
    const grabOffset: GrabOffset = { x: 0, y: 0 };

    // Get the element's position for the cursor position
    // This positions the preview at the element's original location
    const rect = item.element.getBoundingClientRect();
    const cursorPosition = { x: rect.left, y: rect.top };

    // The drag starts with the item where it is: its insertion index is its source index, and the
    // placeholder renders right after the hidden source
    const initialPlaceholderIndex = insertionToPlaceholderIndex(sourceIndex, sourceIndex, true);

    this.#dragState.startDrag(
      item,
      cursorPosition,
      grabOffset,
      null, // no axis lock for keyboard drag
      activeDroppableId,
      END_OF_LIST,
      initialPlaceholderIndex,
      sourceIndex,
      true, // isKeyboardDrag
    );
    this.#keepsSlotInView = true;
    this.#followItems();
    this.#followSlot(item, cursorPosition);
  }

  /**
   * Move to a specific index during keyboard drag.
   * Returns the clamped target index.
   */
  moveToIndex(targetIndex: number): number {
    if (!this.isActive()) {
      return targetIndex;
    }

    const maxIndex = this.#maxTargetIndex(this.activeDroppableId());
    const clampedIndex = Math.max(0, Math.min(targetIndex, maxIndex));

    this.#dragState.setKeyboardTargetIndex(clampedIndex);
    this.#revealActivePlaceholder();

    return clampedIndex;
  }

  /**
   * Move up by one position (ArrowUp).
   * Returns the new target index.
   */
  moveUp(): number {
    const currentTarget = this.targetIndex() ?? 0;
    return this.moveToIndex(currentTarget - 1);
  }

  /**
   * Move down by one position (ArrowDown).
   * Returns the new target index.
   */
  moveDown(): number {
    const currentTarget = this.targetIndex() ?? 0;
    return this.moveToIndex(currentTarget + 1);
  }

  /**
   * Move up by a page (PageUp): see `movePageDown`.
   * Returns the new target index.
   */
  movePageUp(): number {
    return this.#movePage(-1);
  }

  /**
   * Move down by a page (PageDown): as many positions as the list shows at once, so the last row
   * shown becomes the first, and at least one.
   * Returns the new target index.
   */
  movePageDown(): number {
    return this.#movePage(1);
  }

  /**
   * Move to the start of the list (Home).
   * Returns the new target index.
   */
  moveToStart(): number {
    return this.moveToIndex(0);
  }

  /**
   * Move to the end of the list (End).
   * Returns the new target index.
   */
  moveToEnd(): number {
    return this.moveToIndex(Infinity);
  }

  /**
   * Move to an adjacent droppable (ArrowLeft/ArrowRight).
   * The droppable registry is managed externally.
   */
  moveToDroppable(droppableId: string, targetIndex: number, totalItemCount: number): void {
    if (!this.isActive()) {
      return;
    }

    this.#totalItemCount.set(totalItemCount);
    const clampedIndex = Math.max(0, Math.min(targetIndex, this.#maxTargetIndex(droppableId)));
    this.#dragState.setKeyboardActiveDroppable(droppableId, clampedIndex);
    this.#revealActivePlaceholder();
  }

  /**
   * Register the callback that scrolls a droppable's placeholder into view. It runs
   * synchronously on every keyboard move into or within that droppable, so a drop that
   * follows before the next render still lands inside the rendered range.
   */
  registerRevealer(droppableId: string, reveal: () => void): void {
    this.#revealers.set(droppableId, reveal);
  }

  /**
   * Unregister a droppable's reveal callback. Ignored if another callback has since been
   * registered under the same ID.
   */
  unregisterRevealer(droppableId: string, reveal: () => void): void {
    if (this.#revealers.get(droppableId) === reveal) {
      this.#revealers.delete(droppableId);
    }
  }

  /**
   * Keep the active droppable's placeholder in view when the space covered in a scroll container
   * around it changed. A no-op without a keyboard drag.
   * @internal
   */
  revealPlaceholder(): void {
    if (!this.isActive()) {
      return;
    }
    this.#slotRevision.update((n) => n + 1);
    this.#keepSlotInView();
  }

  /**
   * Clamp the target index to the items the active list has now. Its data can change during
   * the drag, so a target chosen before can lie past its end. A no-op without a keyboard drag.
   * @internal
   */
  clampTargetIndex(): void {
    const targetIndex = this.targetIndex();
    if (!this.isActive() || targetIndex === null) {
      return;
    }
    const maxIndex = this.#maxTargetIndex(this.activeDroppableId());
    if (targetIndex > maxIndex) {
      this.#dragState.setKeyboardTargetIndex(maxIndex);
    }
  }

  /**
   * Complete the keyboard drag (Space or Enter to drop).
   */
  completeKeyboardDrag(): void {
    if (!this.isActive()) {
      return;
    }

    this.clampTargetIndex();
    this.endKeyboardDrag();
  }

  /**
   * End the keyboard drag at its target as it stands, without clamping it again: for a caller
   * that settled the target (`clampTargetIndex`) before it emitted `dragEnd`. A `dragEnd`
   * listener can change the list's data, and the drop must report the destination `dragEnd`
   * did. A no-op without a keyboard drag.
   * @internal
   */
  endKeyboardDrag(): void {
    if (!this.isActive()) {
      return;
    }

    this.#dragState.endDrag();
  }

  /**
   * Cancel the keyboard drag (Escape).
   */
  cancelKeyboardDrag(): void {
    if (!this.isActive()) {
      return;
    }

    this.#dragState.cancelDrag();
  }

  #movePage(step: 1 | -1): number {
    const from = this.targetIndex() ?? 0;
    let target = from + step;
    const droppableId = this.activeDroppableId();
    const list = droppableId !== null ? this.#registry.getById(droppableId) : null;
    if (list) {
      const { height, distance } = this.#dragIndexCalculator.getPage(list);
      const isSourceList = droppableId === this.#dragState.sourceDroppableId();
      const slotOf = (index: InsertionIndex): number =>
        insertionToPlaceholderIndex(index, this.sourceIndex(), isSourceList);
      // As far as the item still shows in the page it leaves (a pixel of slack: heights can be
      // fractional)
      const room = height - (this.#dragState.draggedItem()?.height ?? 0) + 1;
      const isInPage = (index: InsertionIndex): boolean =>
        distance(slotOf(Math.min(from, index)), slotOf(Math.max(from, index))) <= room;
      const last = this.#maxTargetIndex(droppableId);
      while (target + step >= 0 && target + step <= last && isInPage(target + step)) {
        target += step;
      }
    }
    return this.moveToIndex(target);
  }

  /**
   * Update the total item count (when navigating to a new list). Used only while the list is
   * not registered: a registered list's count is read live.
   */
  setTotalItemCount(count: number): void {
    this.#totalItemCount.set(count);
  }

  /**
   * Keep the target between the same items while the drag lasts: a live update can add, remove or
   * sort items of the list it is in, and nothing hit-tests a keyboard drag again. The items are
   * compared after each render, when the source index is on the dragged item again
   * (`DragStateService.updateSourceIndex`).
   */
  #followItems(): void {
    const item = this.#dragState.draggedItem();
    let rendered = this.#targetListItems();
    const follower = afterEveryRender(
      {
        read: () => {
          if (this.#dragState.draggedItem() !== item) {
            follower.destroy();
            return;
          }
          const previous = rendered;
          rendered = this.#targetListItems();
          if (previous && rendered && previous.droppableId === rendered.droppableId) {
            this.#followChange(previous, rendered);
          }
        },
      },
      { injector: this.#injector },
    );
  }

  #followChange(previous: TargetListItems, current: TargetListItems): void {
    const target = this.targetIndex();
    if (target === null || previous.keys === current.keys) {
      return;
    }
    const before = previous.keys();
    const after = current.keys();
    if (before.length === after.length && before.every((key, i) => key === after[i])) {
      return;
    }
    // New items next to an item that has not moved leave it where it is
    const preferred = target === previous.sourceIndex ? current.sourceIndex : null;
    this.#slotRevision.update((n) => n + 1);
    const followed = followInsertionIndex(
      target,
      before.filter((_, i) => i !== previous.sourceIndex),
      after.filter((_, i) => i !== current.sourceIndex),
      preferred ?? target,
    );
    if (followed !== target) {
      this.#dragState.setKeyboardTargetIndex(followed);
      // Items added above it can move it out of view. The list moves its placeholder in the next
      // render: only then is the slot where it stays.
      afterNextRender(() => this.#slotRevision.update((n) => n + 1), { injector: this.#injector });
    }
  }

  #targetListItems(): TargetListItems | null {
    const droppableId = this.activeDroppableId();
    const element = droppableId !== null ? this.#registry.getById(droppableId) : null;
    const keys = element ? this.#dragIndexCalculator.getKeySnapshot(element) : null;
    if (droppableId === null || !keys) {
      return null;
    }
    const isSourceList = droppableId === this.#dragState.sourceDroppableId();
    return { droppableId, keys, sourceIndex: isSourceList ? this.sourceIndex() : null };
  }

  /**
   * A new slot is measured after rendering. Scrolling and resizing move the existing slot,
   * and only a running placeholder slide needs consecutive frames.
   */
  #followSlot(item: DraggedItem, pickedUpAt: CursorPosition): void {
    const sourceList = this.#registry.getById(item.droppableId);
    const pickedUpInList = sourceList && this.#toListPosition(sourceList, pickedUpAt);
    let rendered: RenderedSlot | null = null;
    // The item's place inside a placeholder, which takes the slot of its whole row: the row's
    // margins, or the padding of markup around the draggable
    let inset: GrabOffset | null = null;

    const follow = (): void => {
      if (!rendered) {
        slide = undefined;
        return;
      }
      const placeholder = listPlaceholder(rendered.list);
      slide = placeholder ? shiftAnimation(placeholder) : undefined;
      const slot = this.#dragIndexCalculator.getShownSlot(
        rendered.list,
        rendered.index,
        placeholder,
      );
      if (!slot?.isPlaceholder) {
        this.#dragState.setKeyboardPosition(slot?.corner ?? null);
        return;
      }
      // Measured in the slot the item left, relative to the list: what an app shows or hides above
      // the list when a drag starts moves it in the same render
      inset ??=
        rendered.isSource && pickedUpInList
          ? insetFrom(this.#toListPosition(rendered.list, slot.corner), pickedUpInList)
          : { x: 0, y: 0 };
      const { x, y } = slot.corner;
      this.#dragState.setKeyboardPosition({ x: x + inset.x, y: y + inset.y });
    };

    let frame: number | null = null;
    let slide: Animation | undefined;
    let listeners: AbortController | undefined;
    let observer: ResizeObserver | undefined;
    const schedule = (): void => {
      if (frame === null) {
        frame = requestAnimationFrame(() => {
          frame = null;
          paint();
        });
      }
    };
    const resized = (): void => {
      this.#keepSlotInView();
      schedule();
    };
    const scrolled = (): void => {
      // By the user: the event of a scroll of ours finds the list where that left it. So does that
      // of a scroll the browser did for a change of the list, as the slot is revealed again before,
      // or for one above it, which leaves the list in place.
      if (!this.#isAsRevealed()) this.#keepsSlotInView = false;
      schedule();
    };
    const paint = (): void => {
      follow();
      this.#scheduler.runFrameWriters();
      if (slide?.playState === 'running') {
        schedule();
      }
    };

    const watch = (list: HTMLElement | undefined): void => {
      listeners?.abort();
      observer?.disconnect();
      if (!list) return;
      listeners = new AbortController();
      const options = { capture: true, passive: true, signal: listeners.signal };
      // Scroll events do not bubble and do not leave their shadow root.
      for (const root of [window, ...shadowRootsAround(list)]) {
        root.addEventListener('scroll', scrolled, options);
      }
      window.addEventListener('resize', resized, options);
      if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(resized);
        // What hides some of the list, too: a panel around rows that don't scroll themselves
        const scrollElement = this.#dragIndexCalculator.getScrollElement(list);
        for (const element of [list, scrollElement, ...overflowClippers(list)]) {
          observer.observe(element);
        }
      }
    };

    const follower = afterRenderEffect(
      {
        read: () => {
          if (this.#dragState.draggedItem() !== item) {
            stop();
            return;
          }
          this.#slotRevision();
          const slot = this.#renderedSlot();
          untracked(() =>
            this.#zone.runOutsideAngular(() => {
              if (slot?.list !== rendered?.list) watch(slot?.list);
              rendered = slot;
              this.#keepSlotInView();
              paint();
            }),
          );
        },
      },
      { injector: this.#injector },
    );
    const stop = (): void => {
      follower.destroy();
      watch(undefined);
      this.#keepsSlotInView = false;
      this.#isAsRevealed = () => true;
      if (frame !== null) cancelAnimationFrame(frame);
    };
    this.#dragState.onDragEnded(stop);
  }

  /**
   * The slot the drag is in, or null in a list that is not registered. Tracks what moves it: the
   * heights its rows are measured at, too.
   */
  #renderedSlot(): RenderedSlot | null {
    const droppableId = this.activeDroppableId();
    const list = droppableId !== null ? this.#registry.getById(droppableId) : null;
    const index = this.#dragState.placeholderIndex();
    if (droppableId === null || !list || index === null) {
      return null;
    }
    this.#dragIndexCalculator.getStrategyForDroppable(droppableId)?.version();
    const isSource =
      droppableId === this.#dragState.sourceDroppableId() &&
      this.targetIndex() === this.sourceIndex();
    return { list, index, isSource };
  }

  /** `position` (viewport px) relative to where the rows of `list` start. */
  #toListPosition(list: HTMLElement, { x, y }: CursorPosition): CursorPosition {
    const { rect, scrollTop } = this.#dragIndexCalculator.getScrollGeometry(list);
    return { x: x - rect.left, y: y - rect.top + scrollTop };
  }

  /**
   * Scroll the slot a key moved the drag to into view: now, so a drop that follows lands in the
   * rendered range, and again after the render, when the list has room for the placeholder
   * (before, its scroll range can be one placeholder short at the end).
   */
  #revealActivePlaceholder(): void {
    const droppableId = this.activeDroppableId();
    const list = droppableId !== null ? this.#registry.getById(droppableId) : null;
    if (list) {
      // The column of a board that scrolls sideways
      revealSideways(list);
    }
    this.#revealSlot();
    this.#keepsSlotInView = true;
    this.#slotRevision.update((n) => n + 1);
  }

  /**
   * Scroll the slot back into view when the list changed under it: its rows were measured (a key
   * can go to rows whose heights are still estimates), items came in, or it was resized. Not once
   * the user has scrolled.
   */
  #keepSlotInView(): void {
    if (this.#keepsSlotInView) {
      this.#revealSlot();
    }
  }

  /** Through the list's own reveal (`vdnd-virtual-scroll` registers one), or that of every other. */
  #revealSlot(): void {
    const droppableId = this.activeDroppableId();
    if (droppableId === null) {
      return;
    }
    const list = this.#registry.getById(droppableId);
    const reveal = this.#revealers.get(droppableId);
    const index = this.#dragState.placeholderIndex();
    const height = this.#dragState.draggedItem()?.height ?? 0;
    if (reveal) {
      reveal();
    } else if (list && index !== null && height > 0) {
      this.#dragIndexCalculator.revealSlot(list, index, height);
    }
    if (list) {
      const scroller = this.#dragIndexCalculator.getScrollElement(list);
      this.#isAsRevealed = noteScrollPositions(scroller, list);
    }
  }

  /**
   * Last valid target index in the given droppable. Targets use the drop convention (the item's
   * final index after it leaves its source), so the source list ends at `totalItemCount - 1`,
   * while any other list can be appended to at `totalItemCount`.
   */
  #maxTargetIndex(droppableId: string | null): number {
    const isSourceList =
      droppableId !== null && droppableId === this.#dragState.sourceDroppableId();
    const totalItems = this.#itemCount(droppableId, isSourceList);
    return isSourceList ? Math.max(0, totalItems - 1) : totalItems;
  }

  /**
   * The number of items in the droppable now, read from the list (its strategy, or what it
   * renders) rather than the count given when the drag got there: its data can change during
   * the drag. Falls back to that count when the list is not registered.
   */
  #itemCount(droppableId: string | null, isSameList: boolean): number {
    const element = droppableId !== null ? this.#registry.getById(droppableId) : null;
    if (!element) {
      return this.#totalItemCount();
    }
    return this.#dragIndexCalculator.getTotalItemCount({
      droppableElement: element,
      isSameList,
      draggedItemHeight: this.#dragState.draggedItem()?.height ?? 0,
    });
  }
}
