import { afterNextRender, inject, Injector, isDevMode } from '@angular/core';
import {
  DEFAULT_SHIFT_DURATION,
  DEFAULT_SHIFT_EASING,
  VDND_ANIMATION_CONFIG,
  type VdndAnimationConfig,
} from '../tokens/animation-config.token';
import { MotionPreference } from './motion-preference';

/** A rendered element and the identity it currently represents (its item's ID). */
export type ShiftAnimationEntry = readonly [key: unknown, element: HTMLElement];

/** What a list hands its shift animator. */
export interface ShiftAnimatorSource {
  /** The element the rows scroll in: their positions are measured from its content */
  getScrollElement: () => HTMLElement | null;
  /** The rendered rows' elements and the placeholder */
  getEntries: () => Iterable<ShiftAnimationEntry>;
}

interface MeasuredPosition {
  key: unknown;
  x: number;
  y: number;
}

interface RunningShift {
  animation: Animation;
  /** Starting offset of the animation (it eases from here to 0) */
  x: number;
  y: number;
  /** The row has its own `translate`, so the slide is added to it (see `#hasOwnTranslate`). */
  additive: boolean;
}

interface PendingShift {
  element: HTMLElement;
  x: number;
  y: number;
  additive: boolean;
}

/** Layout changes smaller than this are ignored (sub-pixel rounding noise). */
const MIN_SHIFT_PX = 0.5;

/** The running slide of every element, whichever list animates it (see `shiftOffsetY`). */
const runningShifts = new WeakMap<Element, RunningShift>();

/** The list's own slide. Unrelated CSS animations should not keep the keyboard preview awake. */
export function shiftAnimation(element: Element): Animation | undefined {
  return runningShifts.get(element)?.animation;
}

/**
 * How far a running slide draws `element` below its layout position, in px (0 when it has
 * none), so a measurement can find the slot the element actually sits in.
 * @internal
 */
export function shiftOffsetY(element: Element): number {
  const shift = runningShifts.get(element);
  const progress = shift?.animation.effect?.getComputedTiming().progress;
  if (!shift || progress === null || progress === undefined) {
    return 0;
  }
  return shift.y * (1 - progress);
}

/**
 * FLIP animator for items displaced by the drag placeholder.
 *
 * Call `beforeUpdate()` before the DOM reflects a new drag/placeholder state. When the
 * placeholder moved (or the drag ended), it snapshots every rendered element's visual position, then after
 * the render measures again and plays a `translate` animation from the old position to the
 * new one.
 *
 * The slide animates the individual `translate` property with a replace effect, so it runs
 * on the compositor (Chromium never composites a `composite: 'add'` keyframe effect) and
 * composes with any `transform` the consumer sets on the row. `translate` applies before
 * `transform`, in the parent's coordinate space, where the deltas are measured. A row
 * that sets its own `translate` gets an additive effect instead, which keeps that value
 * but is ticked on the main thread.
 *
 * Positions are measured relative to the scroll content, so scrolling (including
 * programmatic scroll in the same tick) never animates. Measurements include any
 * in-flight animation, so a new displacement retargets from where the item currently
 * is instead of stacking or jumping. Elements whose target did not change keep their
 * running animation untouched.
 * @internal
 */
export class ShiftAnimator {
  readonly #config: VdndAnimationConfig;
  readonly #injector: Injector;
  readonly #getScrollElement: () => HTMLElement | null;
  readonly #getEntries: () => Iterable<ShiftAnimationEntry>;

  readonly #running = new Map<HTMLElement, RunningShift>();
  #snapshot: Map<HTMLElement, MeasuredPosition> | null = null;
  readonly #motion = new MotionPreference();

  /** Whether a failed animation was reported (once per animator, not per row and frame) */
  #warned = false;
  #wasDragging = false;
  #lastPlaceholderIndex = -1;

  constructor(options: ShiftAnimatorSource & { config: VdndAnimationConfig; injector: Injector }) {
    this.#config = options.config;
    this.#injector = options.injector;
    this.#getScrollElement = options.getScrollElement;
    this.#getEntries = options.getEntries;
  }

  /**
   * Notify the animator of the drag state about to be rendered.
   * @param placeholderIndex placeholder index in this list, or -1 when not shown here
   */
  beforeUpdate(isDragging: boolean, placeholderIndex: number): void {
    const wasDragging = this.#wasDragging;
    const previousIndex = this.#lastPlaceholderIndex;
    this.#wasDragging = isDragging;
    this.#lastPlaceholderIndex = placeholderIndex;

    if (!isDragging) {
      // Drop/cancel: one last pass slides rows from their drag layout into the committed
      // order. After a drop the rows usually already sit in their final slots, so in-flight
      // slides simply finish; after a cancel the displaced rows slide back.
      // A pending snapshot already holds this tick's "before".
      if (!wasDragging || this.#snapshot) {
        return;
      }
      if (!this.#isEnabled()) {
        this.cancelAll();
        return;
      }
      this.#snapshot = this.#measure();
      afterNextRender(() => this.#play(), { injector: this.#injector });
      return;
    }

    // Drag start renders the placeholder in the hidden item's slot — nothing moves.
    // A pending snapshot means another update already captured this tick's "before".
    if (!wasDragging || placeholderIndex === previousIndex || this.#snapshot) {
      return;
    }
    if (!this.#isEnabled()) {
      return;
    }

    this.#snapshot = this.#measure();
    afterNextRender(() => this.#play(), { injector: this.#injector });
  }

  /** Stop the shift animation on an element (e.g. before its view is recycled). */
  cancel(element: HTMLElement): void {
    const running = this.#running.get(element);
    if (!running) return;
    this.#forget(element);
    running.animation.cancel();
  }

  /** Stop every running shift animation. */
  cancelAll(): void {
    for (const [element, running] of this.#running) {
      running.animation.cancel();
      runningShifts.delete(element);
    }
    this.#running.clear();
  }

  #isEnabled(): boolean {
    return this.#motion.allows(this.#duration());
  }

  #duration(): number {
    return this.#config.shiftDuration ?? DEFAULT_SHIFT_DURATION;
  }

  /** Scroll-content origin, so positions are independent of the scroll offset. */
  #origin(): { x: number; y: number } {
    const scrollElement = this.#getScrollElement();
    if (!scrollElement) return { x: 0, y: 0 };
    const rect = scrollElement.getBoundingClientRect();
    return { x: rect.left - scrollElement.scrollLeft, y: rect.top - scrollElement.scrollTop };
  }

  #measure(): Map<HTMLElement, MeasuredPosition> {
    const origin = this.#origin();
    const positions = new Map<HTMLElement, MeasuredPosition>();
    for (const [key, element] of this.#getEntries()) {
      const rect = element.getBoundingClientRect();
      // Hidden (display: none) elements, such as the dragged item, have no box.
      if (rect.width === 0 && rect.height === 0) continue;
      positions.set(element, { key, x: rect.left - origin.x, y: rect.top - origin.y });
    }
    return positions;
  }

  #play(): void {
    const first = this.#snapshot;
    this.#snapshot = null;
    if (!first) return;

    const last = this.#measure();
    const stale: HTMLElement[] = [];
    const shifts: PendingShift[] = [];

    // Read phase — no writes until every element is measured.
    for (const [element, to] of last) {
      const from = first.get(element);
      if (!from || !Object.is(from.key, to.key)) {
        // Newly rendered or recycled for another item: must not animate from a stale offset.
        stale.push(element);
        continue;
      }

      const dx = from.x - to.x;
      const dy = from.y - to.y;
      if (Math.abs(dx) < MIN_SHIFT_PX && Math.abs(dy) < MIN_SHIFT_PX) {
        continue;
      }

      // Both measurements include the in-flight offset, so the new animation must
      // start from that offset plus the layout delta to continue from the current spot.
      const active = this.#activeShift(element);
      const remaining = active ? 1 - active.progress : 0;
      shifts.push({
        element,
        x: dx + (active?.shift.x ?? 0) * remaining,
        y: dy + (active?.shift.y ?? 0) * remaining,
        // While a slide applies, computed style includes it: keep the decision it was made with.
        additive: active?.shift.additive ?? this.#hasOwnTranslate(element),
      });
    }

    // Write phase
    for (const element of stale) {
      this.cancel(element);
    }
    for (const shift of shifts) {
      this.#start(shift);
    }
  }

  /**
   * Whether the row sets its own `translate` (which a replace effect would hide while it
   * runs). Only read while no slide runs on the element: the computed value would include it.
   */
  #hasOwnTranslate(element: HTMLElement): boolean {
    const translate = getComputedStyle(element).translate;
    return !!translate && translate !== 'none';
  }

  /** The element's running slide and its progress, or null when none is in effect. */
  #activeShift(element: HTMLElement): { shift: RunningShift; progress: number } | null {
    const shift = this.#running.get(element);
    // Effect-level easing makes `progress` the eased progress, i.e. the fraction travelled.
    // It is null once the animation was cancelled or finished (even before `onfinish` ran).
    const progress = shift?.animation.effect?.getComputedTiming().progress;
    if (!shift || progress === null || progress === undefined) {
      return null;
    }
    return { shift, progress };
  }

  #start({ element, x, y, additive }: PendingShift): void {
    this.#running.get(element)?.animation.cancel();

    let animation: Animation;
    try {
      animation = element.animate([{ translate: `${x}px ${y}px` }, { translate: '0px 0px' }], {
        duration: this.#duration(),
        easing: this.#config.shiftEasing ?? DEFAULT_SHIFT_EASING,
        composite: additive ? 'add' : 'replace',
      });
    } catch (error) {
      // The browser rejected the animation (an easing it doesn't support, for example). The row
      // is in its slot already (layout moved it), so it just doesn't slide.
      this.#forget(element);
      if (!this.#warned && isDevMode()) {
        this.#warned = true;
        console.warn('[ngx-virtual-dnd] The shift animation failed; rows move without it', error);
      }
      return;
    }
    const shift = { animation, x, y, additive };
    this.#running.set(element, shift);
    runningShifts.set(element, shift);
    animation.onfinish = () => {
      if (this.#running.get(element)?.animation === animation) {
        this.#forget(element);
      }
    };
  }

  #forget(element: HTMLElement): void {
    this.#running.delete(element);
    runningShifts.delete(element);
  }
}

/** A list's shift animator, or null without VDND_ANIMATION_CONFIG. Call it in an injection context. */
export function injectShiftAnimator(source: ShiftAnimatorSource): ShiftAnimator | null {
  const config = inject(VDND_ANIMATION_CONFIG, { optional: true });
  return config && new ShiftAnimator({ ...source, config, injector: inject(Injector) });
}
