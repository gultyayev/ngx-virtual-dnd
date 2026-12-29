import {
  computed,
  Directive,
  ElementRef,
  ErrorHandler,
  inject,
  Injector,
  input,
  isDevMode,
  NgZone,
  OnChanges,
  OnDestroy,
  OnInit,
  output,
  runInInjectionContext,
  Signal,
  signal,
  untracked,
} from '@angular/core';
import { DragStateService } from '../services/drag-state.service';
import { DragEndEvent, DragStartEvent } from '../models/drag-drop.models';
import { VDND_GROUP_TOKEN } from './droppable-group.directive';
import { VdndDroppable } from './droppable.directive';
import { injectDragServices } from '../handlers/drag-context';
import { DragGestures } from '../handlers/drag-gestures';
import {
  findDragHandle,
  findNoDragElement,
  isFocusableByItself,
  isFromNestedControl,
  isInTextEntryDraggable,
} from '../utils/interactive-elements';
import { VDND_ITEM_LIST } from '../tokens/item-list.token';
import { listAround } from '../utils/list-draggables';

/** Key names as Angular's `keydown.<key>` bindings spell them, for the `event.key` values that differ */
const KEY_NAMES: Record<string, string> = {
  ' ': 'space',
  Esc: 'escape',
  '\x1B': 'escape',
  Up: 'arrowup',
  Down: 'arrowdown',
  Left: 'arrowleft',
  Right: 'arrowright',
};

/** Whether the event is a keydown that a held key repeats */
const isRepeat = (event: Event): boolean => event instanceof KeyboardEvent && event.repeat;

/** How long (ms) a finger must hold an item without a handle before it drags it, unless told */
const DEFAULT_TOUCH_DELAY = 200;

/** The keys an item handles */
const HANDLED_KEYS = new Set([
  'space',
  'enter',
  'arrowup',
  'arrowdown',
  'arrowleft',
  'arrowright',
  'escape',
]);

/**
 * Makes an element an item: it can be dragged within the list it is in (`vdndDroppable`,
 * `vdnd-sortable-list`), and to the other lists of that list's group.
 *
 * @example
 * ```html
 * <div vdndDraggable="item-1" [vdndDraggableData]="item">Drag me!</div>
 * ```
 */
@Directive({
  selector: '[vdndDraggable]',
  providers: [
    {
      provide: VDND_ITEM_LIST,
      // An item can be a list too
      useFactory: () => inject(VdndDroppable, { optional: true, skipSelf: true }),
    },
  ],
  host: {
    '[attr.data-draggable-id]': 'hostId()',
    '[class.vdnd-draggable]': 'true',
    '[class.vdnd-draggable-dragging]': 'hostDragging()',
    '[class.vdnd-draggable-disabled]': 'hostDisabled()',
    '[class.vdnd-drag-pending]': 'hostPending()',
    '[style.display]': 'hostDragging() ? "none" : null',
    '[attr.tabindex]': 'hostTabindex()',
    '(mousedown)': 'onPointerDown($event, false)',
  },
})
export class VdndDraggable<T = unknown> implements OnChanges, OnInit, OnDestroy {
  readonly #elementRef = inject(ElementRef<HTMLElement>);
  readonly #dragState = inject(DragStateService);
  readonly #ngZone = inject(NgZone);
  readonly #injector = inject(Injector);

  /** Unique identifier for this draggable */
  vdndDraggable = input.required<string>();

  /** Optional data associated with this draggable. Its type is the type of `data` in the events. */
  vdndDraggableData = input<T>(undefined as T);

  /** Whether this draggable is disabled */
  disabled = input<boolean>(false);

  /** CSS selector for drag handle (if not provided, entire element is draggable) */
  dragHandle = input<string>();

  /** Minimum distance to move before drag starts (prevents accidental drags) */
  dragThreshold = input<number>(5);

  /**
   * How long (ms) a finger must hold the item before it drags it: moving earlier scrolls the page,
   * and a tap clicks. With 0 a touch drags as soon as it moves, as the mouse always does.
   * Default: 200, or 0 on a `dragHandle` that is no link, button or other control.
   */
  dragDelay = input<number>();

  /**
   * Lock dragging by freezing one axis. The value names the axis that stays
   * fixed: `'x'` freezes the X coordinate (vertical-only movement), `'y'`
   * freezes the Y coordinate (horizontal-only movement). `null` allows free
   * movement. Note: this is the opposite of Angular CDK's `cdkDragLockAxis`.
   */
  lockAxis = input<'x' | 'y' | null>(null);

  /** Emits when drag starts */
  dragStart = output<DragStartEvent<T>>();

  /** Emits when drag ends */
  dragEnd = output<DragEndEvent<T>>();

  /** The item whose press is ready to drag (its delay has passed) */
  readonly #pendingId = signal<string | null>(null);

  /**
   * Whether this element is in the "ready to drag" state (delay has passed). Tied to the pressed
   * item: a recycled row that renders another item is not ready to drag.
   */
  readonly isPending = computed(() => {
    const pendingId = this.#pendingId();
    return pendingId !== null && pendingId === this.vdndDraggable();
  });

  /** Whether this element is currently being dragged (based on global drag state) */
  readonly isDragging = computed(() => {
    const draggedItem = this.#dragState.draggedItem();
    return draggedItem?.draggableId === this.vdndDraggable();
  });

  /**
   * The ID the host bindings show. They read this draggable's inputs untracked and track only the
   * drag state, so neither the ID nor a computed of it (as `isDragging`) is a signal they read.
   * An input changes only while the view of this element is checked (or `setInput()` marks that
   * view for check), and that check evaluates the host bindings too, so they stay current. When a
   * signal a row's host bindings read is notified, Angular can check the component view the row
   * is in again, every row in it, even when the signal's value ends up the same: a virtual list
   * that reuses a row's view for another item hands it a new ID on each scroll step.
   */
  protected hostId(): string {
    return untracked(this.vdndDraggable);
  }

  /** Whether the host bindings show this draggable disabled (see `hostId`) */
  protected hostDisabled(): boolean {
    return untracked(this.disabled);
  }

  /**
   * A disabled draggable leaves the tab order, unless it does more than drag. A button or a link has
   * its own place there, and so do the controls in the shadow DOM of a component, which -1 would
   * take out with it: those get no tabindex.
   */
  protected hostTabindex(): number | null {
    if (!this.hostDisabled()) {
      return 0;
    }
    const element: HTMLElement = this.#elementRef.nativeElement;
    return isFocusableByItself(element) || element.shadowRoot ? null : -1;
  }

  /** Whether the item of `id` is dragged, for the host bindings (see `hostDragging`) */
  #hostDragged: { id: string; isDragged: Signal<boolean> } | null = null;

  /**
   * `isDragging` for the host bindings, tracking only the drag (see `hostId`): a computed of the
   * dragged item's ID for this draggable's current ID, made anew when the ID changes. A view
   * that reads it is checked again when this draggable's own state flips, not whenever a drag
   * starts or ends, as with a plain read of the dragged item's ID.
   */
  protected hostDragging(): boolean {
    const id = untracked(this.vdndDraggable);
    if (this.#hostDragged?.id !== id) {
      this.#hostDragged = { id, isDragged: computed(() => this.#dragState.draggedItemId() === id) };
    }
    return this.#hostDragged.isDragged();
  }

  /** `isPending` for the host bindings, tracking only the press (see `hostId`) */
  protected hostPending(): boolean {
    const pendingId = this.#pendingId();
    return pendingId !== null && pendingId === untracked(this.vdndDraggable);
  }

  /**
   * This draggable's gestures, and the services they use: made on its first press or pick-up, as a
   * virtual list creates rows on every scroll step and most of them never get one.
   */
  #gestures: DragGestures | null = null;

  #getGestures(): DragGestures {
    this.#gestures ??= new DragGestures(runInInjectionContext(this.#injector, injectDragServices), {
      element: this.#elementRef.nativeElement,
      draggableId: this.vdndDraggable,
      data: this.vdndDraggableData,
      groupName: () => this.#groupName(),
      disabled: this.disabled,
      dragHandle: this.dragHandle,
      dragThreshold: this.dragThreshold,
      dragDelay: (hasTapAction) => this.#touchDelay(hasTapAction),
      lockAxis: this.lockAxis,
      setPending: (pending) => this.#pendingId.set(pending ? this.vdndDraggable() : null),
      // The gestures don't know the type of the data they carry: it is this draggable's own
      onDragStart: (event) => this.dragStart.emit(event as DragStartEvent<T>),
      onDragEnd: (event) => this.dragEnd.emit(event as DragEndEvent<T>),
    });
    return this.#gestures;
  }

  /**
   * The group its drags go by: that of the list the item is in, wherever its template is declared.
   * An item in no list takes that of the `vdndGroup` on or around it. One on an item that is a list
   * too names the group of that list, not the item's.
   */
  #groupName(): string | null {
    const element: HTMLElement = this.#elementRef.nativeElement;
    const list = listAround(element);
    const skipSelf = element.hasAttribute('data-droppable-id');
    const name = list
      ? list.getAttribute('data-droppable-group')
      : this.#injector.get(VDND_GROUP_TOKEN, null, { skipSelf })?.group();
    if (!name && isDevMode()) {
      console.warn(
        `[ngx-virtual-dnd] The item "${this.vdndDraggable()}" can't be dragged: it is in no list ` +
          `(vdndDroppable or vdnd-sortable-list), and no vdndGroup is on or around it.`,
      );
    }
    return name || null;
  }

  /** Set by ngOnInit: until then the inputs have no values (reading a bound ID would throw) */
  #initialized = false;

  /**
   * Keys pressed on the item: one listener, added outside Angular's zone, instead of a
   * `(keydown.<key>)` host binding per key, as Angular adds a listener to every row for each.
   * Like those bindings, it ignores a key pressed with Shift, Ctrl, Alt or Meta, runs the handler
   * of a key it handles in the zone (so zone.js apps still render after it), prevents the key's
   * default action when the handler returns false, and reports what the handler throws to the
   * ErrorHandler. Added in the constructor, so it runs before the element's template listeners,
   * as host listeners do.
   */
  readonly #onKeydown = (event: KeyboardEvent): void => {
    if (!this.#initialized || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) {
      return;
    }
    const key = event.key ? (KEY_NAMES[event.key] ?? event.key.toLowerCase()) : '';
    if (!HANDLED_KEYS.has(key)) {
      return;
    }
    this.#ngZone.run(() => {
      try {
        if (this.#handleKey(key, event) === false) {
          event.preventDefault();
        }
      } catch (error) {
        this.#injector.get(ErrorHandler).handleError(error);
      }
    });
  };

  /**
   * Touch presses on the item. Added programmatically, not as a host binding (which Angular adds
   * without options, so non-passive): a swipe that starts on an element with a non-passive
   * touchstart listener can't scroll until the main thread has run it. With a drag delay the press
   * never cancels the scroll (the page must scroll when the user swipes before the delay passes),
   * so the listener is passive; without one it prevents the default action and is non-passive.
   * Like the keydown listener, it runs the handler in the zone (as the mousedown host binding
   * does) and reports what it throws to the ErrorHandler. Added once the inputs are set, so unlike
   * a host listener it runs after the element's template listeners.
   */
  readonly #onTouchStart = (event: TouchEvent): void => {
    if (!this.#initialized) {
      return;
    }
    this.#ngZone.run(() => {
      try {
        this.onPointerDown(event, true);
      } catch (error) {
        this.#injector.get(ErrorHandler).handleError(error);
      }
    });
  };

  /** Whether the touchstart listener is passive, or null while it isn't added */
  #touchStartPassive: boolean | null = null;

  constructor() {
    this.#ngZone.runOutsideAngular(() =>
      this.#elementRef.nativeElement.addEventListener('keydown', this.#onKeydown),
    );
  }

  ngOnInit(): void {
    this.#initialized = true;
    this.#listenForTouchStart();
  }

  ngOnChanges(): void {
    this.#listenForTouchStart();
  }

  ngOnDestroy(): void {
    this.#elementRef.nativeElement.removeEventListener('keydown', this.#onKeydown);
    this.#elementRef.nativeElement.removeEventListener('touchstart', this.#onTouchStart);
    // A leave animation keeps the element in the page until it ends: it is no item of its list
    this.#elementRef.nativeElement.removeAttribute('data-draggable-id');
    this.#gestures?.destroy();
  }

  /**
   * Add the touchstart listener, or re-add it when the delay of a touch changes whether it can be
   * passive. Lifecycle hooks, not an effect: creating a view effect schedules a change detection
   * that visits every ancestor, and a virtual list creates rows on each scroll step.
   */
  #listenForTouchStart(): void {
    // A touch press cancels the scroll only when there is no delay (see PointerDragHandler)
    const passive = this.#touchDelay(false) !== 0;
    if (passive === this.#touchStartPassive) {
      return;
    }
    const element: HTMLElement = this.#elementRef.nativeElement;
    element.removeEventListener('touchstart', this.#onTouchStart);
    this.#ngZone.runOutsideAngular(() =>
      element.addEventListener('touchstart', this.#onTouchStart, { passive }),
    );
    this.#touchStartPassive = passive;
  }

  /** How long a touch must hold the item before it drags it (see `DragHost.dragDelay`) */
  #touchDelay(hasTapAction: boolean): number {
    // A handle is there to drag by, and the rest of the item to scroll by. One that a tap works, as
    // the header of a panel, does both: without a delay its press would be cancelled, and the tap.
    return this.dragDelay() ?? (this.dragHandle() && !hasTapAction ? 0 : DEFAULT_TOUCH_DELAY);
  }

  /** Run the handler of a key the item handles (see HANDLED_KEYS), returning what it returns. */
  #handleKey(key: string, event: KeyboardEvent): unknown {
    switch (key) {
      case 'space':
        return this.onKeyboardActivate(event);
      case 'enter':
        return this.onEnterKey(event);
      case 'escape':
        return this.onEscape();
      default:
        return this.onArrowKey(event);
    }
  }

  /**
   * Handle pointer down (mouse or touch).
   */
  protected onPointerDown(event: MouseEvent | TouchEvent, isTouch: boolean): void {
    this.#getGestures().onPointerDown(event, isTouch);
  }

  /**
   * Handle keyboard activation (space key).
   * Starts a keyboard drag if not dragging, or drops if already in keyboard drag mode.
   */
  protected onKeyboardActivate(event: Event): void {
    if (this.disabled()) {
      return;
    }
    const keyboardDrag = this.#gestures?.keyboardDrag;

    // Space in a draggable that is itself a text field, select or editable element types into
    // it (or toggles or opens it); such an item picks up with Space on a drag handle inside it.
    // While this item's keyboard drag runs, Space still drops it.
    if (!keyboardDrag && this.#isInTextEntryHost(event)) {
      return;
    }

    // Space on a control inside the item types into it or clicks it, just as a press on
    // one never starts a pointer drag.
    if (this.#isLeftToNested(event)) {
      return;
    }

    event.preventDefault();

    // A held key repeats its keydown: only the first one picks the item up or drops it, so
    // holding Space doesn't drop the item and pick it up again on every repeat. The repeats
    // stop here, like a first keydown that picks up or drops.
    if (isRepeat(event)) {
      event.stopPropagation();
      return;
    }

    // If we're in a keyboard drag, Space drops the item
    if (keyboardDrag) {
      event.stopPropagation();
      keyboardDrag.drop();
      return;
    }

    // Another drag is in progress: don't replace it.
    if (this.#dragState.isDragging()) {
      return;
    }

    // Start keyboard drag. Its keys, this one included, are not the page's.
    event.stopPropagation();
    this.#getGestures().startKeyboardDrag();
  }

  /** Whether the event goes to this draggable being a text-entry control (see isInTextEntryDraggable) */
  #isInTextEntryHost(event: Event): boolean {
    const host = this.#elementRef.nativeElement;
    const target = event.target;
    return (
      target instanceof Element &&
      isInTextEntryDraggable(host, findDragHandle(target, host, this.dragHandle()))
    );
  }

  /**
   * Whether the event is one for a control nested inside this draggable (see isFromNestedControl),
   * or for what is inside a `no-drag` element: the class on the draggable itself stops only the
   * pointer when the item has the focus.
   */
  #isLeftToNested(event: Event): boolean {
    const host = this.#elementRef.nativeElement;
    const target = event.target;
    return (
      target instanceof Element &&
      ((target !== host && findNoDragElement(target, host) !== null) ||
        isFromNestedControl(event, host, findDragHandle(target, host, this.dragHandle())))
    );
  }

  /**
   * Handle Enter key (alternative to Space for dropping during keyboard drag).
   */
  protected onEnterKey(event: Event): void {
    const keyboardDrag = this.#gestures?.keyboardDrag;
    if (keyboardDrag) {
      event.preventDefault();
      // A held Enter repeats: only its first keydown drops
      if (!isRepeat(event)) {
        keyboardDrag.drop();
      }
    }
  }

  /**
   * Handle arrow keys during keyboard drag.
   */
  protected onArrowKey(event: Event): void {
    this.#gestures?.keyboardDrag?.handleKey(event as KeyboardEvent);
  }

  /**
   * Handle the Escape key on the item. A drag this draggable started gets the key first (see
   * `DragSession`), so this cancels one the app started itself, with `DragStateService.startDrag()`.
   */
  protected onEscape(): boolean {
    if (!this.isDragging()) {
      return true;
    }
    this.#getGestures().cancel();
    return false; // Prevents default
  }
}
