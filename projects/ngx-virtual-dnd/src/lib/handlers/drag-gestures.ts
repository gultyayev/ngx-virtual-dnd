import type { CursorPosition } from '../models/drag-drop.models';
import type { DragHost, DragServices } from './drag-context';
import { endDrag } from './drag-end';
import { KeyboardDragSession } from './keyboard-drag.session';
import { PointerDragHandler } from './pointer-drag.handler';
import { PointerDragSession } from './pointer-drag.session';

/**
 * The gestures of one draggable: the press it tracks, and the drags it starts. The draggable makes
 * them on its first press or key, as most rows of a list never get one.
 */
export class DragGestures {
  readonly #services: DragServices;
  readonly #host: DragHost;
  readonly #press: PointerDragHandler;

  /** The last drag of each gesture */
  #pointerSession: PointerDragSession | null = null;
  #keyboardSession: KeyboardDragSession | null = null;

  constructor(services: DragServices, host: DragHost) {
    this.#services = services;
    this.#host = host;
    this.#press = new PointerDragHandler({
      ngZone: services.ngZone,
      host,
      callbacks: {
        onDragStart: (position) => this.#startPointerDrag(position),
        onDragMove: (position) => this.#pointerSession?.move(position),
        onDragEnd: (cancelled) =>
          cancelled ? this.#pointerSession?.cancel() : this.#pointerSession?.drop(),
        isDragging: () => this.#isPointerDrag(),
        isOtherDragActive: () => services.dragState.isDragging() && !this.#isPointerDrag(),
      },
    });
  }

  /** The keyboard drag this draggable started, while it lasts */
  get keyboardDrag(): KeyboardDragSession | null {
    return this.#keyboardSession?.isActive() ? this.#keyboardSession : null;
  }

  /** Whether the drag in progress is a pointer drag this draggable started */
  #isPointerDrag(): boolean {
    return this.#pointerSession?.isActive() ?? false;
  }

  onPointerDown(event: MouseEvent | TouchEvent, isTouch: boolean): void {
    this.#press.onPointerDown(event, isTouch);
  }

  startKeyboardDrag(): void {
    // Picked up during a press that went pending
    this.#takeOffPendingLook();
    this.#keyboardSession = new KeyboardDragSession(this.#services, this.#host);
    this.#keyboardSession.start();
  }

  /** Cancel the drag of this item, also one the app started (`DragStateService.startDrag()`) */
  cancel(): void {
    if (this.keyboardDrag) {
      this.keyboardDrag.cancel();
    } else if (this.#isPointerDrag()) {
      this.#pointerSession?.cancel();
    } else {
      endDrag(this.#services, this.#host, { cancelled: true, hasTarget: false });
    }
  }

  /** The draggable is destroyed: cancel its drag and forget its press */
  destroy(): void {
    this.#pointerSession?.destroy();
    this.#keyboardSession?.destroy();
    this.#press.destroy();
  }

  #startPointerDrag(position: CursorPosition): void {
    this.#takeOffPendingLook();
    const press = this.#press;
    this.#pointerSession = new PointerDragSession(this.#services, this.#host, {
      position,
      startPosition: press.getStartPosition() ?? position,
      isTouch: press.isTouchPress(),
      onEnd: () => press.cleanup(),
    });
    if (!this.#pointerSession.start()) {
      press.cleanup();
    }
  }

  /** The host binding updates after the pick-up: take the class off before the row is cloned */
  #takeOffPendingLook(): void {
    this.#host.setPending(false);
    const { classList } = this.#host.element;
    if (classList.contains('vdnd-drag-pending')) {
      classList.remove('vdnd-drag-pending');
    }
  }
}
