import { NgZone } from '@angular/core';
import { CursorPosition } from '../models/drag-drop.models';
import { clickFocus } from '../utils/focus';
import {
  findDragHandle,
  findNoDragElement,
  hasTapAction,
  isFromNestedControl,
  isInEditor,
  isInTextEntryDraggable,
} from '../utils/interactive-elements';
import { blockLongPress } from '../utils/long-press';
import type { DragHost } from './drag-context';

/** How far (px) a finger moves before the browser scrolls with it: from 8 to 15 by the browser */
const SCROLL_SLOP = 8;

/** The phase of an event that Angular replays after hydration (its `EventPhase.REPLAY`) */
const REPLAY_PHASE = 101;

/** What a press does to the drag it starts */
export interface PointerDragCallbacks {
  onDragStart: (position: CursorPosition) => void;
  onDragMove: (position: CursorPosition) => void;
  onDragEnd: (cancelled: boolean) => void;
  /** Whether the drag this press started is in progress */
  isDragging: () => boolean;
  /** Whether a drag of another item (pointer or keyboard) is in progress. */
  isOtherDragActive: () => boolean;
}

export interface PointerDragDeps {
  ngZone: NgZone;
  host: DragHost;
  callbacks: PointerDragCallbacks;
}

/**
 * Follows a press on a draggable, by mouse or touch, until its release:
 * - Which presses count: the button, the handle, the controls inside the draggable
 * - The drag threshold, and for a touch the drag delay, after which it starts the drag
 * - The pointer's moves during the drag, and the release that drops
 * - The release without a drag, a click, which gives the item the focus (see `clickFocus`)
 * - A release that can't arrive any more, which cancels: the window loses focus, the page is
 *   hidden, a mouse move arrives with the button already up (the release was missed) or the system
 *   cancels the touch
 *
 * One AbortController removes the document and window listeners of a press.
 */
export class PointerDragHandler {
  readonly #deps: PointerDragDeps;

  /** Starting position of the drag */
  #startPosition: CursorPosition | null = null;

  /** Whether we're currently tracking a potential drag */
  #isTracking = false;

  /** The item the tracked press landed on */
  #pressedId: string | null = null;

  /**
   * Removes the document and window listeners of the tracked press when aborted: they are all
   * added with its signal. Null while none are added.
   */
  #listeners: AbortController | null = null;

  /** Identifier of the finger that pressed, for touch gestures (other fingers are ignored) */
  #touchId: number | null = null;

  /** Whether the tracked press is a touch (which shows no cursor) */
  #isTouch = false;

  /** Moves the focus when the tracked press is released without a drag, unless it stays */
  #focusClicked: (() => void) | null = null;

  /** Timer ID of the drag delay of a touch */
  #delayTimerId: ReturnType<typeof setTimeout> | null = null;

  /** Whether the delay has been satisfied (user held long enough) */
  #delayReady = false;

  constructor(deps: PointerDragDeps) {
    this.#deps = deps;
  }

  /** Where the user pressed: the drag it starts keeps the item under the pointer there. */
  getStartPosition(): CursorPosition | null {
    return this.#startPosition;
  }

  /** Whether the tracked press is a touch. */
  isTouchPress(): boolean {
    return this.#isTouch;
  }

  /**
   * Handle pointer down (mouse or touch).
   */
  onPointerDown(event: MouseEvent | TouchEvent, isTouch: boolean): void {
    const { host } = this.#deps;
    const { element } = host;
    const dragHandle = host.dragHandle();

    // A press from before the page was hydrated, with withEventReplay(): its default action is
    // done, and the pointer can be up by now
    if (event.eventPhase === REPLAY_PHASE) {
      return;
    }

    // Without a group, this draggable can't participate in DnD (fail gracefully).
    if (host.disabled() || !host.groupName()) {
      return;
    }

    // Check for left mouse button only
    if (!isTouch && (event as MouseEvent).button !== 0) {
      return;
    }

    const target = event.target as HTMLElement;

    // Check if click is on drag handle (if specified). Only a handle inside the draggable counts.
    const handle = findDragHandle(target, element, dragHandle);
    if (dragHandle && handle === null) {
      return;
    }

    // Check for elements that should not trigger drag: controls nested inside the draggable (not
    // controls around it), a draggable that is itself a text field, select or editable element
    // (a press focuses it or places the caret; a button draggable drags) unless the press is on
    // a handle inside it, such as the grip of an editable block, and no-drag elements
    if (
      isFromNestedControl(event, element, handle) ||
      isInTextEntryDraggable(element, handle) ||
      findNoDragElement(target, element) !== null
    ) {
      return;
    }

    // Track the finger that pressed this draggable; the others are ignored for the gesture.
    const touch = 'touches' in event ? PointerDragHandler.#pressingTouch(event, element) : null;
    if ('touches' in event && !touch) {
      return;
    }

    // Only a touch waits for the delay. Until it has passed, the touch is the browser's: a tap
    // clicks, and a swipe scrolls. Without one the press is the drag's: a mouse would select text,
    // and iOS may scroll before the first move, which starts the drag, is cancelled.
    const delay = isTouch ? host.dragDelay(handle !== null && hasTapAction(event, handle)) : 0;
    // That keeps the focus where it is, too: a click moves it, at the release. At the press, what
    // closes as it loses the focus could move the rows before the drag starts. An editor around
    // the item keeps it, and so does whatever has it when the app has cancelled the press. (A tap
    // is a mouse press as well, after the touch.)
    const staysFocused = isTouch || event.defaultPrevented || isInEditor(element);
    const focusClicked = staysFocused ? null : clickFocus(event, element);
    if (delay === 0) {
      event.preventDefault();
    }
    event.stopPropagation();

    // A second finger on this draggable while the first is still down: keep following the first.
    if ('touches' in event && touch && this.#isTracking && this.#trackedTouch(event.touches)) {
      return;
    }

    // Only one drag at a time: a second finger or a press during a keyboard drag must not
    // replace the drag in progress. The press keeps the default handling above, so a mouse press
    // still doesn't focus this item (which would take the keys of a keyboard drag).
    if (this.#deps.callbacks.isOtherDragActive()) {
      return;
    }

    this.#isTracking = true;
    this.#pressedId = host.draggableId();
    this.#isTouch = isTouch;
    this.#focusClicked = focusClicked;
    if (touch) {
      this.#touchId = touch.identifier;
      this.#startPosition = { x: touch.clientX, y: touch.clientY };
    } else {
      const mouse = event as MouseEvent;
      this.#startPosition = { x: mouse.clientX, y: mouse.clientY };
    }

    // A repeated press (e.g. after a release the page never saw) restarts the delay; the previous
    // timer must not survive, or it fires after the gesture has ended.
    this.#cancelDelayTimer();
    if (delay > 0) {
      this.#delayTimerId = setTimeout(() => {
        this.#delayTimerId = null;
        // Another drag started while this press was held, or the press no longer applies (see
        // #isStalePress): drop it rather than show it as ready to drag.
        if (this.#deps.callbacks.isOtherDragActive() || this.#isStalePress()) {
          this.cleanup();
          return;
        }
        this.#delayReady = true;
        host.setPending(true);
      }, delay);
    } else {
      this.#delayReady = true;
    }

    // Add document-level event listeners. A repeated press starts over: the listeners of the
    // press before it (a mouse press's, when this one is a touch) go first.
    this.#listeners?.abort();
    this.#listeners = new AbortController();
    const { signal } = this.#listeners;
    this.#deps.ngZone.runOutsideAngular(() => {
      if (isTouch) {
        document.addEventListener('touchmove', this.#onPointerMove, { passive: false, signal });
        document.addEventListener('touchend', this.#onPointerUp, { signal });
        document.addEventListener('touchcancel', this.#onPointerUp, { signal });
        this.#followOutOfPage(event.composedPath()[0] as HTMLElement | undefined, signal);
        blockLongPress(element, signal);
      } else {
        document.addEventListener('mousemove', this.#onPointerMove, { signal });
        document.addEventListener('mouseup', this.#onPointerUp, { signal });
      }
      // Switching windows or tabs mid-drag means the release never reaches this page: cancel
      // instead of leaving the drag active until the next press.
      window.addEventListener('blur', this.#onFocusLost, { signal });
      document.addEventListener('visibilitychange', this.#onVisibilityChange, { signal });
    });
  }

  /**
   * Follow the touch that began on `touched` also once that is out of the page, as when a live
   * update renders what is under the finger anew. The events of a touch go to the element it began
   * on until it ends: from there they don't reach the document any more.
   */
  #followOutOfPage(touched: HTMLElement | undefined, signal: AbortSignal): void {
    const onTouch = (event: TouchEvent): void => {
      if (touched?.isConnected) {
        return;
      }
      if (event.type === 'touchmove') {
        this.#onPointerMove(event);
      } else {
        this.#onPointerUp(event);
      }
    };
    touched?.addEventListener('touchmove', onTouch, { passive: false, signal });
    touched?.addEventListener('touchend', onTouch, { signal });
    touched?.addEventListener('touchcancel', onTouch, { signal });
  }

  /**
   * Remove listeners + cancel timers.
   * Called after pointer up or when cancelling.
   */
  cleanup(): void {
    this.#isTracking = false;
    this.#pressedId = null;
    this.#startPosition = null;
    this.#touchId = null;
    this.#isTouch = false;
    this.#focusClicked = null;
    this.#deps.host.setPending(false);
    this.#cancelDelayTimer();

    // Nothing to remove unless a press added listeners (most draggables are never pressed; a
    // virtual list destroys one each time a row scrolls out). Server rendering adds none.
    this.#listeners?.abort();
    this.#listeners = null;
  }

  /**
   * Teardown when the directive is destroyed: removes listeners and cancels timers.
   */
  destroy(): void {
    this.cleanup();
  }

  /**
   * Handle pointer move (mouse or touch). An arrow function, as the other listeners: added as is.
   */
  readonly #onPointerMove = (event: MouseEvent | TouchEvent): void => {
    if (!this.#isTracking) {
      return;
    }

    let position: CursorPosition;
    if ('touches' in event) {
      // `touches` holds every finger's current position, so the tracked finger's is there even
      // when only another finger moved
      const touch = this.#trackedTouch(event.touches) ?? this.#trackedTouch(event.changedTouches);
      if (!touch) {
        // The tracked finger is gone. While dragging, keep other fingers from scrolling the page.
        if (this.#deps.callbacks.isDragging()) {
          event.preventDefault();
        }
        return;
      }
      position = { x: touch.clientX, y: touch.clientY };
    } else {
      // The left button is up, yet no mouseup arrived: it was released where the page gets no
      // events (over a cross-origin iframe, a browser dialog). Where is unknown, so this is a
      // cancel, as when the window loses focus. Only the browser's own events tell: one a script
      // dispatches reports no buttons unless it sets them.
      if (event.isTrusted && (event.buttons & 1) === 0) {
        this.#onFocusLost();
        return;
      }
      position = { x: event.clientX, y: event.clientY };
    }

    // Check if we've moved past the threshold
    if (!this.#deps.callbacks.isDragging() && this.#startPosition) {
      if (this.#isStalePress()) {
        this.cleanup();
        return;
      }

      const distance = Math.hypot(
        position.x - this.#startPosition.x,
        position.y - this.#startPosition.y,
      );

      // Until the delay has passed, a finger that moves scrolls the page, also below the threshold.
      // Once it has, the touch is the drag's, and must not scroll the page there either.
      const threshold = this.#deps.host.dragThreshold();
      if (distance < (this.#delayReady ? threshold : Math.min(threshold, SCROLL_SLOP))) {
        if (this.#delayReady) {
          event.preventDefault();
        }
        return;
      }

      // If delay is configured and not yet ready, cancel the drag attempt
      // (user moved before the delay was satisfied).
      // DON'T call preventDefault() here - let native scrolling take over.
      if (!this.#delayReady) {
        this.#cancelDelayTimer();
        this.cleanup();
        return;
      }

      // Another press won the race and started its drag first: give up this one.
      if (this.#deps.callbacks.isOtherDragActive()) {
        this.cleanup();
        return;
      }

      // Start the drag - now we can prevent default
      event.preventDefault();
      this.#deps.callbacks.onDragStart(position);
    } else if (this.#deps.callbacks.isDragging()) {
      // Already dragging - prevent default to stop scrolling
      event.preventDefault();
    }

    // Only update drag if we're actually dragging
    if (!this.#deps.callbacks.isDragging()) {
      return;
    }

    // DragSchedulerService coalesces the moves of a frame
    this.#deps.callbacks.onDragMove(position);
  };

  /**
   * Handle pointer up (mouse or touch).
   */
  readonly #onPointerUp = (event: MouseEvent | TouchEvent): void => {
    if (!this.#isTracking) {
      return;
    }

    // Another finger lifted (or was cancelled) while the tracked one is still down. Touches
    // without an identifier (malformed synthetic events) can't be told apart: any release ends.
    if (
      'touches' in event &&
      typeof this.#touchId === 'number' &&
      this.#trackedTouch(event.changedTouches) === null &&
      this.#trackedTouch(event.touches) !== null
    ) {
      return;
    }

    // Another mouse button lifted while the left one (the only one that starts a press) is
    // still down
    if (!('touches' in event) && event.button !== 0) {
      return;
    }

    const isDragging = this.#deps.callbacks.isDragging();
    const focusClicked = isDragging || this.#isStalePress() ? null : this.#focusClicked;

    // Only prevent default if we were actually dragging
    // Otherwise, allow native touch behavior (like scroll momentum) to complete
    // The drag end runs consumer handlers (dragEnd, drop); stop tracking even if one throws
    try {
      if (isDragging) {
        event.preventDefault();
        // The system took the touch (an incoming call, an OS gesture, too many fingers): the
        // user never released, so this is a cancel, not a drop
        this.#deps.callbacks.onDragEnd(event.type === 'touchcancel');
      }
    } finally {
      this.cleanup();
    }

    focusClicked?.();
  };

  /**
   * Whether the tracked press no longer applies to the draggable: it renders another item now, it
   * left the page (a virtual list recycled or pooled its row), or it was disabled since the press
   * (the press only checked it then).
   */
  #isStalePress(): boolean {
    const { host } = this.#deps;
    return host.draggableId() !== this.#pressedId || !host.element.isConnected || host.disabled();
  }

  /**
   * Cancel the delay timer if active.
   */
  #cancelDelayTimer(): void {
    if (this.#delayTimerId !== null) {
      clearTimeout(this.#delayTimerId);
      this.#delayTimerId = null;
    }
    this.#delayReady = false;
  }

  /**
   * Cancel the drag (or drop the pending press) when the release can no longer arrive: the window
   * lost focus, or the button is already up (see #onPointerMove).
   */
  readonly #onFocusLost = (): void => {
    if (!this.#isTracking) {
      return;
    }

    try {
      if (this.#deps.callbacks.isDragging()) {
        this.#deps.callbacks.onDragEnd(true);
      }
    } finally {
      this.cleanup();
    }
  };

  /**
   * Treat the page being hidden (tab switch, app switch on mobile) as focus loss.
   */
  readonly #onVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') {
      this.#onFocusLost();
    }
  };

  /**
   * The tracked finger in `touches`, or null. Synthetic touch events (e.g. from test tools) can
   * leave a list undefined, so a missing list counts as empty. Read by index, without copying the
   * list or creating an iterator: this runs for every touch move.
   */
  #trackedTouch(touches: TouchList | undefined): Touch | null {
    if (!touches) {
      return null;
    }
    // eslint-disable-next-line @typescript-eslint/prefer-for-of -- for...of creates an iterator
    for (let i = 0; i < touches.length; i++) {
      if (touches[i].identifier === this.#touchId) {
        return touches[i];
      }
    }
    return null;
  }

  /**
   * The finger that pressed this draggable: of the touches that started with this event, the
   * one on the draggable (several fingers can land in one touchstart).
   */
  static #pressingTouch(event: TouchEvent, element: HTMLElement): Touch | null {
    // Either list can be undefined on synthetic events
    const started = Array.from((event.changedTouches as TouchList | undefined) ?? []);
    const onElement = started.find(
      (touch) => touch.target instanceof Node && element.contains(touch.target),
    );
    return onElement ?? started[0] ?? Array.from(event.touches ?? [])[0] ?? null;
  }
}
