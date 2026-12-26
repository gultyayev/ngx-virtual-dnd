import { computed, inject, Injectable, signal } from '@angular/core';
import { CursorPosition, DraggedItem, DragState, GrabOffset } from '../models/drag-drop.models';
import { DroppableRegistryService } from './droppable-registry.service';
import { bindDragCursor } from '../utils/drag-cursor';
import {
  type InsertionIndex,
  insertionToPlaceholderIndex,
  type ItemIndex,
  type PlaceholderIndex,
  placeholderToInsertionIndex,
} from '../utils/index-semantics';

/**
 * Internal state type without high-frequency fields.
 * `cursorPosition`, `keyboardTargetIndex`, `activeDroppableId`, `placeholderId`
 * and `placeholderIndex` are split into dedicated signals so that high-frequency
 * pointer/placeholder updates don't trigger re-evaluation of rarely-changing
 * computeds (or rebuild the core state object every frame).
 */
type CoreDragState = Omit<
  DragState,
  | 'cursorPosition'
  | 'keyboardTargetIndex'
  | 'activeDroppableId'
  | 'placeholderId'
  | 'placeholderIndex'
>;

const INITIAL_CORE_STATE: CoreDragState = {
  isDragging: false,
  draggedItem: null,
  sourceDroppableId: null,
  sourceIndex: null,
  grabOffset: null,
  initialPosition: null,
  lockAxis: null,
  isKeyboardDrag: false,
};

/**
 * Central service for managing drag-and-drop state.
 * Uses signals for reactive state management.
 *
 * Architecture: High-frequency fields (`cursorPosition`, `keyboardTargetIndex`,
 * `activeDroppableId`, `placeholderId`, `placeholderIndex`) are stored in dedicated
 * signals, separate from the core state. This prevents 60fps cursor and
 * placeholder updates from rebuilding the core state object or re-evaluating the
 * 8+ computeds that only depend on rarely-changing properties (isDragging,
 * draggedItem, etc.).
 */
@Injectable({
  providedIn: 'root',
})
export class DragStateService {
  readonly #droppableRegistry = inject(DroppableRegistryService);

  /** Run once when the drag in progress ends, whoever ends it (see `onDragEnded`) */
  #dragEndedHooks: (() => void)[] = [];

  /** Core state signal — contains all rarely-changing properties */
  readonly #state = signal<CoreDragState>(INITIAL_CORE_STATE);

  /** High-frequency cursor position — updated at 60fps during pointer drag */
  readonly #cursorPosition = signal<CursorPosition | null>(null);

  /** High-frequency keyboard target index — updated on each arrow key press */
  readonly #keyboardTargetIndex = signal<number | null>(null);

  /** ID of the droppable currently being hovered over — changes on droppable crossings */
  readonly #activeDroppableId = signal<string | null>(null);

  /** `END_OF_LIST` while a droppable is targeted, otherwise null; see placeholderIndex */
  readonly #placeholderId = signal<string | null>(null);

  /** Index where the placeholder should be inserted — updated on each placeholder move */
  readonly #placeholderIndex = signal<number | null>(null);

  /** Whether the drag in progress is a touch drag (no cursor shows, so no grabbing cursor) */
  readonly #isTouchDrag = signal(false);

  /** Snapshot captured synchronously immediately before the last drag state reset. */
  readonly #endedDragState = signal<DragState | null>(null);

  /** Flag indicating if the last drag was cancelled (not dropped) */
  readonly #wasCancelled = signal<boolean>(false);

  /** Whether the last drag was cancelled (a cancelled drag delivers no drop) */
  readonly wasCancelled = this.#wasCancelled.asReadonly();

  /** Snapshot captured synchronously before the last drag reset. */
  readonly endedDragState = this.#endedDragState.asReadonly();

  /** Whether a drag operation is in progress */
  readonly isDragging = computed(() => this.#state().isDragging);

  /** The currently dragged item, or null */
  readonly draggedItem = computed(() => this.#state().draggedItem);

  /** ID of the currently dragged item, or null (convenience signal for filtering) */
  readonly draggedItemId = computed(() => this.#state().draggedItem?.draggableId ?? null);

  /** ID of the droppable where the drag started */
  readonly sourceDroppableId = computed(() => this.#state().sourceDroppableId);

  /** Index of the dragged item in the source list (see `DragState.sourceIndex`) */
  readonly sourceIndex = computed(() => this.#state().sourceIndex);

  /** ID of the droppable currently being hovered over */
  readonly activeDroppableId = this.#activeDroppableId.asReadonly();

  /**
   * `END_OF_LIST` while a droppable is targeted, otherwise null.
   * @deprecated It never identifies an item. Use `placeholderIndex`. Will be removed in the next
   * major version.
   */
  readonly placeholderId = this.#placeholderId.asReadonly();

  /** Index where the placeholder should be inserted */
  readonly placeholderIndex = this.#placeholderIndex.asReadonly();

  /**
   * Current cursor position. During a keyboard drag, the item's top-left corner in the slot it
   * would drop into, or null while that slot is out of view.
   */
  readonly cursorPosition = this.#cursorPosition.asReadonly();

  /** Offset from cursor to element top-left (for maintaining grab position) */
  readonly grabOffset = computed(() => this.#state().grabOffset);

  /** Position when drag started (for axis locking) */
  readonly initialPosition = computed(() => this.#state().initialPosition);

  /** Axis to lock movement to */
  readonly lockAxis = computed(() => this.#state().lockAxis);

  /** Whether this is a keyboard-initiated drag */
  readonly isKeyboardDrag = computed(() => this.#state().isKeyboardDrag);

  /** Target index during keyboard navigation */
  readonly keyboardTargetIndex = this.#keyboardTargetIndex.asReadonly();

  constructor() {
    bindDragCursor(
      () => this.isDragging(),
      () => this.#isTouchDrag(),
    );
  }

  /**
   * Start a drag operation.
   * `placeholderId` is deprecated with the `placeholderId` signal; the library passes `END_OF_LIST`.
   * `isTouchDrag` marks a drag started by touch, which gets no grabbing cursor.
   */
  startDrag(
    item: DraggedItem,
    cursorPosition?: CursorPosition,
    grabOffset?: GrabOffset,
    lockAxis?: 'x' | 'y' | null,
    activeDroppableId?: string | null,
    placeholderId?: string | null,
    placeholderIndex?: number | null,
    sourceIndex?: number | null,
    isKeyboardDrag?: boolean,
    axisLockPosition?: CursorPosition,
    isTouchDrag?: boolean,
  ): void {
    // A drag this one replaces is over, too
    this.#runDragEndedHooks();
    // Reset terminal drag metadata at start of new drag
    this.#endedDragState.set(null);
    this.#wasCancelled.set(false);
    this.#isTouchDrag.set(isTouchDrag ?? false);
    this.#cursorPosition.set(cursorPosition ?? null);
    this.#keyboardTargetIndex.set(isKeyboardDrag ? (sourceIndex ?? 0) : null);
    this.#activeDroppableId.set(activeDroppableId ?? null);
    this.#placeholderId.set(placeholderId ?? null);
    this.#placeholderIndex.set(placeholderIndex ?? null);
    this.#state.set({
      isDragging: true,
      draggedItem: item,
      sourceDroppableId: item.droppableId,
      sourceIndex: sourceIndex ?? null,
      grabOffset: grabOffset ?? null,
      initialPosition: axisLockPosition ?? cursorPosition ?? null,
      lockAxis: lockAxis ?? null,
      isKeyboardDrag: isKeyboardDrag ?? false,
    });
  }

  /**
   * Update the drag position and targets.
   * `placeholderId` is deprecated with the `placeholderId` signal; the library passes `END_OF_LIST`.
   */
  updateDragPosition(update: {
    cursorPosition: CursorPosition;
    activeDroppableId: string | null;
    placeholderId: string | null;
    placeholderIndex: number | null;
  }): void {
    if (!this.#state().isDragging) {
      return;
    }

    // Write cursor to dedicated high-frequency signal
    this.#cursorPosition.set(update.cursorPosition);

    // Each target lives in its own signal, so a placeholder-only frame never
    // rebuilds the core state object or re-fires the rarely-changing computeds.
    // Signals already no-op on identical values, so unconditional sets are safe.
    this.#activeDroppableId.set(update.activeDroppableId);
    this.#placeholderId.set(update.placeholderId);
    this.#placeholderIndex.set(update.placeholderIndex);
  }

  /**
   * Move the source index to where the source list has the dragged item now: items added or
   * removed above it during the drag (a live update) moved it. The drop reports this index, and
   * the placeholder is placed by it.
   *
   * The placeholder index in that list counts the hidden source, so it moves too: the insertion
   * index stays. A pointer held still is over the same one (the rows moved under it), and a
   * keyboard drag moves it on with the items around it (`KeyboardDragService`).
   * @internal
   */
  updateSourceIndex(sourceIndex: ItemIndex): void {
    const state = this.#state();
    const previousIndex = state.sourceIndex;
    if (!state.isDragging || previousIndex === sourceIndex) {
      return;
    }

    this.#state.set({ ...state, sourceIndex });

    const slot = this.#placeholderIndex();
    const activeDroppableId = this.#activeDroppableId();
    if (
      previousIndex === null ||
      slot === null ||
      activeDroppableId === null ||
      activeDroppableId !== state.sourceDroppableId
    ) {
      return;
    }

    const insertionIndex = placeholderToInsertionIndex({
      sourceIndex: previousIndex,
      placeholderIndex: slot,
      sourceDroppableId: state.sourceDroppableId,
      activeDroppableId,
    });
    this.#placeholderIndex.set(insertionToPlaceholderIndex(insertionIndex, sourceIndex, true));
  }

  /**
   * Update just the active droppable.
   */
  setActiveDroppable(droppableId: string | null): void {
    if (!this.#state().isDragging) {
      return;
    }

    this.#activeDroppableId.set(droppableId);
  }

  /**
   * Update just the placeholder ID.
   * @deprecated Sets only the deprecated `placeholderId`. Will be removed in the next major
   * version.
   */
  setPlaceholder(placeholderId: string | null): void {
    if (!this.#state().isDragging) {
      return;
    }

    this.#placeholderId.set(placeholderId);
  }

  /**
   * Update only the placeholder signals without touching cursor position or active droppable.
   * Skipping the cursor and active-droppable writes avoids re-evaluating computeds that read
   * those signals.
   * `placeholderId` is deprecated with the `placeholderId` signal; the library passes `END_OF_LIST`.
   */
  updateScrollOnlyPlaceholder(placeholderId: string | null, placeholderIndex: number | null): void {
    if (!this.#state().isDragging) {
      return;
    }

    this.#placeholderId.set(placeholderId);
    this.#placeholderIndex.set(placeholderIndex);
  }

  /**
   * End the drag operation and reset state (normal drop), then deliver the drop: the target
   * droppable (`activeDroppableId`) emits `drop` before this returns.
   */
  endDrag(): void {
    // Only a drag in progress ends. Again (e.g. from a drop handler) it would overwrite the
    // ended drag, which the drop animation reads, with an empty one.
    if (!this.#state().isDragging) {
      return;
    }

    this.#runDragEndedHooks();
    const endedState = this.getStateSnapshot();
    this.#endedDragState.set(endedState);
    this.#wasCancelled.set(false);
    this.#resetSignalsOutsideCoreState();
    this.#state.set(INITIAL_CORE_STATE);

    // After the reset, so the drop handler sees the drag as over. Delivered here rather than
    // from a droppable effect on the next change detection: by then the target may already
    // be destroyed or re-created (a drop zone rendered only while dragging, a list replaced
    // by a (dragEnd) handler), and every other droppable would have to tell a new drop from
    // an old one.
    this.#droppableRegistry.deliverDrop(endedState);
  }

  /**
   * Cancel the drag operation (escape key, disabled, etc.).
   */
  cancelDrag(): void {
    if (!this.#state().isDragging) {
      return;
    }

    this.#runDragEndedHooks();
    this.#endedDragState.set(this.getStateSnapshot());
    this.#wasCancelled.set(true);
    this.#resetSignalsOutsideCoreState();
    this.#state.set(INITIAL_CORE_STATE);
  }

  /**
   * Run `hook` once when the drag in progress ends, by `endDrag()`, `cancelDrag()` or a
   * `startDrag()` that replaces it, from anywhere, before its state is reset and its drop
   * delivered. What runs for the drag stops there when something else ends it: its session
   * (listeners, frame loop, autoscroll, hit-testing), and the slot a keyboard drag follows.
   * @internal
   */
  onDragEnded(hook: () => void): void {
    if (this.#state().isDragging) {
      this.#dragEndedHooks.push(hook);
    }
  }

  #runDragEndedHooks(): void {
    const hooks = this.#dragEndedHooks;
    this.#dragEndedHooks = [];
    for (const hook of hooks) {
      hook();
    }
  }

  /**
   * Reset the signals kept outside the core state (high-frequency fields, touch flag) to idle.
   */
  #resetSignalsOutsideCoreState(): void {
    this.#cursorPosition.set(null);
    this.#keyboardTargetIndex.set(null);
    this.#activeDroppableId.set(null);
    this.#placeholderId.set(null);
    this.#placeholderIndex.set(null);
    this.#isTouchDrag.set(false);
  }

  /**
   * Check if a specific droppable is currently active.
   */
  isDroppableActive(droppableId: string): boolean {
    return this.#activeDroppableId() === droppableId;
  }

  /**
   * Get the current state snapshot (for event creation).
   */
  getStateSnapshot(): DragState {
    return {
      ...this.#state(),
      activeDroppableId: this.#activeDroppableId(),
      placeholderId: this.#placeholderId(),
      placeholderIndex: this.#placeholderIndex(),
      cursorPosition: this.#cursorPosition(),
      keyboardTargetIndex: this.#keyboardTargetIndex(),
    };
  }

  /**
   * Update the keyboard target index (for keyboard drag navigation).
   * Also updates placeholder position to match, applying same-list adjustment.
   */
  setKeyboardTargetIndex(targetIndex: number): void {
    if (!this.#state().isDragging || !this.#state().isKeyboardDrag) {
      return;
    }

    this.#keyboardTargetIndex.set(targetIndex);
    this.#placeholderIndex.set(
      this.#keyboardPlaceholderIndex(this.#activeDroppableId(), targetIndex),
    );
  }

  /**
   * Update the active droppable during keyboard navigation (for cross-list moves).
   */
  setKeyboardActiveDroppable(droppableId: string | null, targetIndex: number): void {
    if (!this.#state().isDragging || !this.#state().isKeyboardDrag) {
      return;
    }

    this.#keyboardTargetIndex.set(targetIndex);
    this.#activeDroppableId.set(droppableId);
    this.#placeholderIndex.set(this.#keyboardPlaceholderIndex(droppableId, targetIndex));
  }

  /**
   * Move a keyboard drag's position (it has no cursor) to the item's top-left corner in the slot
   * it is in, or to null while that slot is out of view.
   * @internal
   */
  setKeyboardPosition(position: CursorPosition | null): void {
    if (!this.#state().isDragging || !this.#state().isKeyboardDrag) {
      return;
    }

    const current = this.#cursorPosition();
    if (current?.x !== position?.x || current?.y !== position?.y) {
      this.#cursorPosition.set(position);
    }
  }

  /**
   * Where the placeholder renders for a keyboard target (an insertion index) in `droppableId`:
   * in the source list, a target at or after the source counts the hidden item in.
   */
  #keyboardPlaceholderIndex(
    droppableId: string | null,
    targetIndex: InsertionIndex,
  ): PlaceholderIndex {
    const state = this.#state();
    const isSameList = state.draggedItem?.droppableId === droppableId;
    return insertionToPlaceholderIndex(targetIndex, state.sourceIndex, isSameList);
  }
}
