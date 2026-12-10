import { inject, Injectable, NgZone } from '@angular/core';
import { CursorPosition } from '../models/drag-drop.models';

/**
 * Callback invoked each RAF frame with the latest cursor and a dirty flag.
 *
 * @param cursor  — Latest cursor position queued via `queueCursorUpdate()`, or null if none.
 * @param cursorDirty — True when cursor was updated since the previous frame.
 */
export type SchedulerTickFn = (cursor: CursorPosition | null, cursorDirty: boolean) => void;

/**
 * Single RAF loop that coordinates all drag-frame work in ordered phases:
 *
 *   1. Participant phase (READ+WRITE): registered participants run first.
 *      AutoScrollService registers here to perform edge-scroll + immediate
 *      placeholder recalculation in the same synchronous frame — preserving
 *      the Safari synchronous-callback constraint.
 *   2. Main compute phase (COMPUTE+WRITE): onTick is called every frame with the
 *      latest cursor and a `cursorDirty` flag. Callers skip their hit-test when
 *      the flag is false, unless the lists moved under the cursor held still
 *      (`PositionCalculatorService.hasStaleRects()`: a scroll, a resize, a list
 *      added or removed), so frames that change neither incur zero hit-test work.
 *   3. Frame writer phase (WRITE): registered writers apply the state computed this
 *      frame to the DOM. DragPreviewComponent writes the preview transform here, so
 *      the preview moves in the frame that processed the pointer instead of waiting
 *      for a change detection tick, which Angular schedules after this frame.
 *
 * PointerDragHandler calls `queueCursorUpdate()` instead of managing its own
 * RAF per pointermove. This coalesces all moves within a frame into one update
 * and ensures pointer-move work always runs after participant work.
 *
 * KeyboardDragService runs just the writers when its slot moves. It needs no pointer loop.
 */
@Injectable({
  providedIn: 'root',
})
export class DragSchedulerService {
  readonly #ngZone = inject(NgZone);

  #rafId: number | null = null;
  #onTick: SchedulerTickFn | null = null;

  /** Latest cursor queued from pointer move events. */
  #pendingCursor: CursorPosition | null = null;
  /** True when a new cursor was queued since the last frame. */
  #cursorDirty = false;

  /** Tick participants called before the main compute phase each frame. */
  readonly #participants: (() => void)[] = [];

  /** Frame writers called after the main compute phase each frame. */
  readonly #frameWriters: (() => void)[] = [];

  /**
   * Start the scheduler RAF loop. Already running, the loop goes on with `onTick`: the latest
   * drag to start owns it, even when the previous one ended without stopping it.
   */
  start(onTick: SchedulerTickFn): void {
    this.#onTick = onTick;
    if (this.#rafId !== null) {
      return;
    }
    this.#ngZone.runOutsideAngular(() => {
      this.#scheduleNextTick();
    });
  }

  /**
   * Stop the scheduler and cancel the pending RAF.
   * Safe to call when not running.
   */
  stop(): void {
    if (this.#rafId !== null) {
      cancelAnimationFrame(this.#rafId);
      this.#rafId = null;
    }
    // Null out onTick so that any in-flight RAF callback (race between cancel
    // and the browser delivering the frame) is a no-op.
    this.#onTick = null;
    this.#pendingCursor = null;
    this.#cursorDirty = false;
  }

  /**
   * Queue a cursor update from a pointer move event.
   * Multiple calls between frames are coalesced — only the latest matters.
   */
  queueCursorUpdate(position: CursorPosition): void {
    this.#pendingCursor = position;
    this.#cursorDirty = true;
  }

  /**
   * Run the next tick's main compute again for the last queued cursor, as if the pointer had
   * moved: the geometry it is computed against changed (a scroll container's covered space).
   * No-op while the scheduler is stopped.
   */
  requestUpdate(): void {
    if (this.#onTick) {
      this.#cursorDirty = true;
    }
  }

  /**
   * Register a function to be called at the start of each frame, before the main tick.
   * AutoScrollService registers here to perform edge-scroll within the same frame.
   * No-op if the same function reference is already registered.
   */
  addParticipant(fn: () => void): void {
    if (!this.#participants.includes(fn)) {
      this.#participants.push(fn);
    }
  }

  /**
   * Unregister a previously added participant.
   * No-op if the function was not registered.
   */
  removeParticipant(fn: () => void): void {
    const idx = this.#participants.indexOf(fn);
    if (idx !== -1) {
      this.#participants.splice(idx, 1);
    }
  }

  /**
   * Register a function to be called at the end of each frame, after the main tick.
   * DragPreviewComponent registers here to move the preview within the same frame.
   * No-op if the same function reference is already registered.
   */
  addFrameWriter(fn: () => void): void {
    if (!this.#frameWriters.includes(fn)) {
      this.#frameWriters.push(fn);
    }
  }

  /**
   * Unregister a previously added frame writer.
   * No-op if the function was not registered.
   */
  removeFrameWriter(fn: () => void): void {
    const idx = this.#frameWriters.indexOf(fn);
    if (idx !== -1) {
      this.#frameWriters.splice(idx, 1);
    }
  }

  /**
   * Run the frame writers now: a render changed what they write, and it can come after the tick
   * of the frame that paints it.
   */
  runFrameWriters(): void {
    for (const writer of this.#frameWriters) {
      writer();
    }
  }

  #scheduleNextTick(): void {
    this.#rafId = requestAnimationFrame(() => this.#tick());
  }

  #tick(): void {
    this.#rafId = null;

    // Guard against the race where stop() was called but the browser already
    // queued the callback before cancelAnimationFrame() could prevent delivery.
    if (!this.#onTick) {
      return;
    }

    // Snapshot and reset dirty flag before participants run so that any cursor
    // update they trigger (theoretically possible in future extensions) is
    // picked up in the NEXT frame, not folded into this one's compute phase.
    const cursorDirty = this.#cursorDirty;
    this.#cursorDirty = false;

    // Phase 1 — participants (autoscroll scroll + synchronous placeholder update)
    for (const participant of this.#participants) {
      participant();
    }

    // A participant can end the drag (the autoscroll callback may cancel it), which stops
    // the scheduler and clears onTick.
    const onTick = this.#onTick;
    if (!onTick) {
      return;
    }

    // Phase 2 — main compute (cursor-based hit-test + signal write)
    onTick(this.#pendingCursor, cursorDirty);

    // stop() may have been called by onTick (the drag ended): nothing left to write.
    if (this.#onTick === null) {
      return;
    }

    // Phase 3 — frame writers (apply this frame's state to the DOM)
    this.runFrameWriters();

    // Reschedule only if still active (a writer is not expected to stop it, but may).
    if (this.#onTick !== null) {
      this.#scheduleNextTick();
    }
  }
}
