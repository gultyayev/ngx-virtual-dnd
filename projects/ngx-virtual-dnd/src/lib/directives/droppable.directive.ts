import {
  afterNextRender,
  computed,
  Directive,
  effect,
  ElementRef,
  inject,
  input,
  isDevMode,
  NgZone,
  OnDestroy,
  output,
  untracked,
} from '@angular/core';
import { DragStateService } from '../services/drag-state.service';
import { AutoScrollConfig, AutoScrollService } from '../services/auto-scroll.service';
import { DroppableRegistryService } from '../services/droppable-registry.service';
import {
  DraggedItem,
  DragState,
  DropEvent,
  PlaceholderMoveEvent,
} from '../models/drag-drop.models';
import { VDND_GROUP_TOKEN } from './droppable-group.directive';
import { createAutoScrollRegistration } from '../utils/auto-scroll-registration';
import { parentAcrossShadow } from '../utils/composed-dom';
import { placeholderToInsertionIndex } from '../utils/index-semantics';
import { listItems } from '../utils/list-draggables';
import { noteScrollCall } from '../utils/scroll-calls';

/** The group an attribute of the element names: `vdndGroup`, or one of those that did in 3.x */
function groupNamedOn(element: Element): string | null {
  return (
    element.getAttribute('vdndGroup') ||
    element.getAttribute('vdndDroppableGroup') ||
    (element.localName === 'vdnd-sortable-list' && element.getAttribute('group')) ||
    null
  );
}

/**
 * Makes an element a list: its draggables can be moved in it, and dropped in the other lists of its
 * group (see `vdndGroup`).
 *
 * @example
 * ```html
 * <div vdndDroppable="list-1" (itemDrop)="onDrop($event)">
 *   <!-- Draggable items here -->
 * </div>
 * ```
 */
@Directive({
  selector: '[vdndDroppable]',
  host: {
    '[attr.data-droppable-id]': 'resolvedId()',
    '[attr.data-droppable-group]': 'group()',
    '[attr.data-droppable-disabled]': 'disabled() || null',
    '[attr.data-constrain-to-container]': 'constrainToContainer() || null',
    '[class.vdnd-droppable]': 'true',
    '[class.vdnd-droppable-disabled]': 'disabled()',
  },
})
export class VdndDroppable implements OnDestroy {
  readonly #elementRef = inject(ElementRef<HTMLElement>);
  readonly #dragState = inject(DragStateService);
  readonly #autoScroll = inject(AutoScrollService);
  readonly #registry = inject(DroppableRegistryService);
  readonly #ngZone = inject(NgZone);
  readonly #namedGroup = inject(VDND_GROUP_TOKEN, { optional: true });

  /** Optional list name for drop events and helpers that address lists by ID. */
  vdndDroppable = input('');

  readonly #generatedId = this.#registry.createId();
  /** The identity shared by this list, its scroller and its drag events. */
  readonly resolvedId = computed(() => this.vdndDroppable() || this.#generatedId);

  /**
   * The group its items move in: that of the `vdndGroup` on this element or around it. Without one,
   * a group of its own.
   */
  protected readonly group = computed(() => this.#namedGroup?.group() || this.#generatedId);

  /** Optional data associated with this droppable */
  vdndDroppableData = input<unknown>();

  /** Whether this droppable is disabled */
  disabled = input<boolean>(false);

  /** Enable auto-scroll when dragging near edges */
  autoScrollEnabled = input<boolean>(true);

  /** Auto-scroll configuration */
  autoScrollConfig = input<Partial<AutoScrollConfig>>({});

  /** Constrain drag preview and placeholder to container boundaries */
  constrainToContainer = input<boolean>(false);

  /** Emits when an item is dropped on this droppable: at release, right after its `dragEnd` */
  itemDrop = output<DropEvent>();

  /**
   * Emits each time the placeholder moves within this droppable during a drag
   * (every item displacement) — e.g. to trigger haptic feedback.
   */
  placeholderMove = output<PlaceholderMoveEvent>();

  /** Whether this droppable is currently being targeted */
  readonly isActive = computed(() => {
    const activeId = this.#dragState.activeDroppableId();
    return activeId === this.resolvedId() && !this.disabled();
  });

  /**
   * The placeholder's insertion index in this droppable (DropEvent convention),
   * or null when the placeholder is not here.
   */
  readonly #placeholderInsertionIndex = computed(() => {
    if (!this.isActive() || !this.#dragState.isDragging()) {
      return null;
    }
    const sourceIndex = this.#dragState.sourceIndex();
    return placeholderToInsertionIndex({
      sourceIndex: sourceIndex ?? -1,
      placeholderIndex: this.#dragState.placeholderIndex(),
      // Without a known source index there is no hidden-source adjustment to undo
      sourceDroppableId: sourceIndex === null ? null : this.#dragState.sourceDroppableId(),
      activeDroppableId: this.resolvedId(),
    });
  });

  /** Last insertion index reported via placeholderMove (null when not here) */
  #lastPlaceholderIndex: number | null = null;

  /** Drag whose initial placeholder position has already been seen by this droppable */
  #placeholderTrackedDrag: DraggedItem | null = null;

  /** Whether this droppable has rendered, so its inputs have values */
  #rendered = false;

  constructor() {
    createAutoScrollRegistration({
      autoScrollService: this.#autoScroll,
      getElement: () => this.#elementRef.nativeElement,
      getId: () => this.resolvedId(),
      enabled: () => this.autoScrollEnabled(),
      // Also while the list doesn't scroll: it can later (async data, a resize), and its size is
      // no signal. AutoScrollService checks the live scroll range each tick.
      config: () => this.autoScrollConfig(),
    });

    afterNextRender(() => {
      this.#rendered = true;
      this.#warnIfGroupIsMissed();
    });

    // Register with the droppable registry, and again under the new key when the ID or group
    // changes. Drag code finds drop targets through the registry instead of querying the
    // document; a registration during an active drag makes this droppable a target from the
    // next hit-test. The registry also calls #handleDrop when a drag ends on this droppable.
    // The cleanup unregisters it, including on destroy.
    //
    // Not deferred to afterNextRender: this runs in the change detection that creates the
    // droppable (inputs are set by then), so afterNextRender hooks of that same render (drop
    // animation, keyboard focus restore) already find it, and so does a view refreshed only
    // by its own detectChanges(). Nothing reads the registry before change detection ends.
    effect((onCleanup) => {
      onCleanup(
        this.#registry.register(
          this.#elementRef.nativeElement,
          this.resolvedId(),
          this.group(),
          (endedState) => this.#handleDrop(endedState),
        ),
      );
    });

    // Written, not bound: Angular would check the component this element is in, and every row of
    // the lists in it, each time a drag comes over one of them or leaves it
    effect(() => {
      const { classList }: HTMLElement = this.#elementRef.nativeElement;
      classList.toggle('vdnd-droppable-active', this.isActive());
    });

    effect(() => {
      const currentIndex = this.#placeholderInsertionIndex();
      untracked(() => this.#handlePlaceholderMove(currentIndex));
    });
  }

  ngOnDestroy(): void {
    // Destroyed before it rendered: its inputs may have no values yet and it never became the
    // active drop target. (Not an ngOnInit flag: a subclass with its own ngOnInit would skip
    // it.) A registry registration, if any, is removed by its effect's cleanup.
    if (!this.#rendered) {
      return;
    }

    // Clean up if this droppable is destroyed while being active
    if (this.isActive()) {
      this.#dragState.setActiveDroppable(null);
    }

    // Auto-scroll and the droppable registry unregister through their effects' cleanup.
  }

  /**
   * In dev mode, warn about a group named for this list that it doesn't get. An attribute without its
   * directive is nothing to Angular, nor is one of 3.x, and a list whose template is declared elsewhere
   * gets no group from where it is rendered.
   */
  #warnIfGroupIsMissed(): void {
    if (!isDevMode()) {
      return;
    }
    const element: HTMLElement = this.#elementRef.nativeElement;
    const { parentElement } = element;
    const host = parentElement?.localName === 'vdnd-sortable-list' ? parentElement : element;
    let name = groupNamedOn(host);
    // Around a list that has a group, a bound [vdndGroup] can be nearer: it leaves no attribute. And
    // a list in the rows of another keeps to itself when its template is declared outside that one.
    let around = this.#namedGroup ? null : parentAcrossShadow(host);
    while (!name && around && !around.hasAttribute('data-droppable-id')) {
      name = groupNamedOn(around);
      around = parentAcrossShadow(around);
    }
    if (name && name !== this.group()) {
      console.warn(
        `[ngx-virtual-dnd] The list "${this.resolvedId()}" doesn't get the group "${name}" named on ` +
          `or around it, so it exchanges no items with that group's lists. Name the group with ` +
          `vdndGroup, import VdndGroup in the component that does, and declare the list's template ` +
          `in that element.`,
      );
    }
  }

  /**
   * Emit placeholderMove when the placeholder moved within (or entered) this droppable.
   */
  #handlePlaceholderMove(currentIndex: number | null): void {
    let previousIndex = this.#lastPlaceholderIndex;
    this.#lastPlaceholderIndex = currentIndex;

    const draggedItem = this.#dragState.draggedItem();
    if (currentIndex === null || currentIndex === previousIndex || !draggedItem) {
      return;
    }

    // The drag's first placement in the source list starts from the item's own slot:
    // nothing is displaced when the placeholder simply takes the hidden item's place.
    const isFirstPlacement = this.#placeholderTrackedDrag !== draggedItem;
    this.#placeholderTrackedDrag = draggedItem;
    const sourceDroppableId = this.#dragState.sourceDroppableId();
    const sourceIndex = this.#dragState.sourceIndex();
    if (isFirstPlacement && sourceDroppableId === this.resolvedId() && sourceIndex !== null) {
      if (currentIndex === sourceIndex) {
        return;
      }
      previousIndex = sourceIndex;
    }

    this.placeholderMove.emit({
      draggableId: draggedItem.draggableId,
      sourceDroppableId: sourceDroppableId ?? '',
      droppableId: this.resolvedId(),
      previousIndex,
      currentIndex,
      data: draggedItem.data,
    });
  }

  /**
   * Emit `itemDrop` for a drag that ended on this droppable. Called by the registry from
   * `DragStateService.endDrag()`, with the state captured just before the reset. Returns
   * whether it emitted.
   */
  #handleDrop(state: DragState): boolean {
    // A target disabled at release is not a valid drop (dragEnd reports no destination).
    if (this.disabled() || !state.draggedItem || state.activeDroppableId !== this.resolvedId()) {
      return false;
    }

    const sourceDroppableId = state.sourceDroppableId ?? '';

    // Use the stored source index from drag state
    // This is critical for virtual scrolling where the original element may no longer
    // be in the DOM after autoscroll (it gets virtualized out of view)
    const sourceIndex =
      state.sourceIndex ?? this.#getItemIndex(state.draggedItem.draggableId, sourceDroppableId);

    // Without a placeholder, the item goes after the rendered ones. The event reports the same
    // insertion index as DragEndEvent.
    const placeholderIndex =
      state.placeholderIndex ?? listItems(this.#elementRef.nativeElement).length;
    const destinationIndex = placeholderToInsertionIndex({
      sourceIndex,
      placeholderIndex,
      sourceDroppableId,
      activeDroppableId: this.resolvedId(),
    });

    const event: DropEvent = {
      source: {
        draggableId: state.draggedItem.draggableId,
        droppableId: sourceDroppableId,
        index: sourceIndex,
        data: state.draggedItem.data,
      },
      destination: {
        droppableId: this.resolvedId(),
        index: destinationIndex,
        data: this.vdndDroppableData(),
      },
    };
    // Delivered from the pointer/keyboard listener, which runs outside Angular's zone. With
    // zone.js a template listener marks its view dirty without scheduling a render, so emit
    // inside the zone for the consumer's handler (and async work it starts) to render. A
    // no-op when zoneless.
    this.#ngZone.run(() => this.itemDrop.emit(event));
    return true;
  }

  /**
   * Get the index of an item in a droppable.
   * This is a simplified implementation - in practice, the consumer would track this.
   */
  #getItemIndex(draggableId: string, droppableId: string): number {
    // Find all draggables in the source droppable
    const droppable = this.#registry.getById(droppableId);
    if (!droppable) {
      return 0;
    }

    const index = listItems(droppable).findIndex(
      (draggable) => draggable.getAttribute('data-draggable-id') === draggableId,
    );
    return Math.max(index, 0);
  }

  /**
   * Get the element reference (for external use).
   */
  getElement(): HTMLElement {
    return this.#elementRef.nativeElement;
  }

  /**
   * Manually scroll this droppable.
   */
  scrollBy(delta: number): void {
    const element = this.#elementRef.nativeElement;
    element.scrollTop += delta;
    noteScrollCall(element);
  }

  /**
   * Get the current scroll position.
   */
  getScrollTop(): number {
    return this.#elementRef.nativeElement.scrollTop;
  }

  /**
   * Get the scroll height.
   */
  getScrollHeight(): number {
    return this.#elementRef.nativeElement.scrollHeight;
  }
}
