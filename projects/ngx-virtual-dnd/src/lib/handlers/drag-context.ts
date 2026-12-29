import { EnvironmentInjector, inject, NgZone } from '@angular/core';
import type { DragEndEvent, DragStartEvent } from '../models/drag-drop.models';
import { AutoScrollService } from '../services/auto-scroll.service';
import { DragIndexCalculatorService } from '../services/drag-index-calculator.service';
import { DragSchedulerService } from '../services/drag-scheduler.service';
import { DragStateService } from '../services/drag-state.service';
import { ElementCloneService } from '../services/element-clone.service';
import { KeyboardDragService } from '../services/keyboard-drag.service';
import { OverlayContainerService } from '../services/overlay-container.service';
import { PositionCalculatorService } from '../services/position-calculator.service';
import { VDND_PREVIEW_TOP_LAYER } from '../tokens/preview-top-layer.token';

/**
 * What a draggable hands its gestures: itself, as they see it. Read live: an input can change
 * during a press or a drag, and a recycled row renders another item.
 */
export interface DragHost {
  readonly element: HTMLElement;
  readonly draggableId: () => string;
  readonly data: () => unknown;
  /** Null when the item is in no list and no `vdndGroup` is on or around it: it can't be dragged */
  readonly groupName: () => string | null;
  readonly disabled: () => boolean;
  readonly dragHandle: () => string | undefined;
  readonly dragThreshold: () => number;
  /**
   * How long a touch must hold the item before it drags it (ms); the mouse never waits.
   * `hasTapAction`: whether it is on a drag handle that a tap works, such as a button.
   */
  readonly dragDelay: (hasTapAction: boolean) => number;
  readonly lockAxis: () => 'x' | 'y' | null;
  /** Show the item as ready to drag, or not */
  readonly setPending: (pending: boolean) => void;
  readonly onDragStart: (event: DragStartEvent) => void;
  readonly onDragEnd: (event: DragEndEvent) => void;
}

/** The services the gestures use */
export interface DragServices {
  readonly dragState: DragStateService;
  readonly keyboardDrag: KeyboardDragService;
  readonly positionCalculator: PositionCalculatorService;
  readonly dragIndexCalculator: DragIndexCalculatorService;
  readonly scheduler: DragSchedulerService;
  readonly autoScroll: AutoScrollService;
  readonly elementClone: ElementCloneService;
  readonly overlayContainer: OverlayContainerService;
  readonly previewTopLayer: boolean;
  readonly ngZone: NgZone;
  readonly envInjector: EnvironmentInjector;
}

/** Inject them, in the draggable's own injection context: a component can provide its own. */
export function injectDragServices(): DragServices {
  return {
    dragState: inject(DragStateService),
    keyboardDrag: inject(KeyboardDragService),
    positionCalculator: inject(PositionCalculatorService),
    dragIndexCalculator: inject(DragIndexCalculatorService),
    scheduler: inject(DragSchedulerService),
    autoScroll: inject(AutoScrollService),
    elementClone: inject(ElementCloneService),
    overlayContainer: inject(OverlayContainerService),
    previewTopLayer: inject(VDND_PREVIEW_TOP_LAYER, { optional: true }) ?? false,
    ngZone: inject(NgZone),
    envInjector: inject(EnvironmentInjector),
  };
}
