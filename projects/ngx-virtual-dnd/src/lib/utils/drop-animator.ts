import { isDevMode } from '@angular/core';
import {
  DEFAULT_DROP_DURATION,
  DEFAULT_DROP_EASING,
  type VdndAnimationConfig,
} from '../tokens/animation-config.token';
import { queryByAttribute } from './attribute-selectors';
import { MotionPreference } from './motion-preference';
import { visibleRect } from './scroll-insets';

/** Where the ghost should land, and the element that stands there. */
export interface DropAnimationTarget {
  /** The dropped item's rendered element (hidden until the ghost lands) */
  element: HTMLElement;
  /** Its viewport rect */
  rect: DOMRect;
}

/** The elements drop animations hide, with the animation hiding each */
const hiddenTargets = new Map<Element, Animation>();

/**
 * Show again an element a drop animation hides, if one of these nodes holds it. A virtual list
 * calls it for the row it pools: that row's element renders another item next.
 * @internal
 */
export function revealDropTargetIn(nodes: readonly Node[]): void {
  for (const [element, animation] of hiddenTargets) {
    if (nodes.some((node) => node.contains(element))) {
      hiddenTargets.delete(element);
      animation.cancel();
    }
  }
}

/**
 * Plays the drop ("settle") animation: the drag preview glides from where it was released
 * into the dropped item's final position, while that item stays invisible underneath.
 *
 * Purely visual. The drag state and the drop events are already final when it starts, so it
 * never delays or changes a drop. Without a target (the item is not rendered, or scrolled out
 * of view) the ghost fades out where it was released.
 * @internal
 */
export class DropAnimator {
  readonly #config: VdndAnimationConfig;

  #ghostAnimation: Animation | null = null;
  #hidden: { element: Element; animation: Animation } | null = null;

  readonly #motion = new MotionPreference();

  constructor(config: VdndAnimationConfig) {
    this.#config = config;
  }

  /** Whether a drop animation would play right now (duration, WAAPI, reduced motion). */
  isEnabled(): boolean {
    return this.#motion.allows(this.#duration());
  }

  /**
   * Animate `ghost` onto `target` (or fade it out without one), then call `onDone`.
   * `onDone` is not called when the animation is cancelled.
   */
  play(ghost: HTMLElement, target: DropAnimationTarget | null, onDone: () => void): void {
    this.cancel();

    const timing: KeyframeAnimationOptions = {
      duration: this.#duration(),
      easing: this.#config.dropEasing ?? DEFAULT_DROP_EASING,
      fill: 'forwards',
    };

    let ghostAnimation: Animation;
    try {
      ghostAnimation = this.#animate(ghost, target, timing);
    } catch (error) {
      // The browser rejected the animation (an easing it doesn't support, for example): end
      // the drop now, with the item shown, instead of leaving the ghost on screen
      this.cancel();
      if (isDevMode()) {
        console.warn(
          '[ngx-virtual-dnd] The drop animation failed; the drop ends without it',
          error,
        );
      }
      onDone();
      return;
    }

    ghostAnimation.onfinish = () => {
      if (this.#ghostAnimation !== ghostAnimation) return;
      this.cancel();
      onDone();
    };
  }

  /** Stop the running animation immediately and reveal the real item. */
  cancel(): void {
    const ghostAnimation = this.#ghostAnimation;
    const hidden = this.#hidden;
    this.#ghostAnimation = null;
    this.#hidden = null;
    ghostAnimation?.cancel();
    if (hidden) {
      if (hiddenTargets.get(hidden.element) === hidden.animation) {
        hiddenTargets.delete(hidden.element);
      }
      hidden.animation.cancel();
    }
  }

  /**
   * Start the ghost's animation (and the one hiding the target), recording them so `cancel()`
   * stops them. Throws what `animate()` throws.
   */
  #animate(
    ghost: HTMLElement,
    target: DropAnimationTarget | null,
    timing: KeyframeAnimationOptions,
  ): Animation {
    if (target) {
      const from = ghost.getBoundingClientRect();
      const dx = target.rect.left - from.left;
      const dy = target.rect.top - from.top;
      // Travel on top of the preview's own position transform (width/height must not be
      // composited, so the base transform is repeated instead of using composite: 'add').
      // Not with the `translate` property: these keyframes replace what they animate, and
      // the app may set its own `translate` on the preview (a nudge off the pointer).
      const base = ghost.style.transform;
      const ghostAnimation = ghost.animate(
        [
          {
            transform: `${base} translate(0px, 0px)`,
            width: `${from.width}px`,
            height: `${from.height}px`,
          },
          {
            transform: `${base} translate(${dx}px, ${dy}px)`,
            width: `${target.rect.width}px`,
            height: `${target.rect.height}px`,
          },
        ],
        timing,
      );
      this.#ghostAnimation = ghostAnimation;
      // Keep the real item invisible until the ghost lands on it, so it is never seen twice.
      const hideAnimation = target.element.animate([{ opacity: 0 }, { opacity: 0 }], {
        duration: timing.duration,
      });
      this.#hidden = { element: target.element, animation: hideAnimation };
      hiddenTargets.set(target.element, hideAnimation);
      return ghostAnimation;
    }
    const ghostAnimation = ghost.animate([{ opacity: 1 }, { opacity: 0 }], timing);
    this.#ghostAnimation = ghostAnimation;
    return ghostAnimation;
  }

  #duration(): number {
    return this.#config.dropDuration ?? DEFAULT_DROP_DURATION;
  }
}

/**
 * Find the rendered element of a dropped item: first in the droppable it was dropped on, then
 * in the one it came from (a drop the consumer rejected or has not committed yet leaves it
 * there). Returns null when it is not rendered, or rendered but scrolled out of its list's view.
 *
 * `getDroppable` resolves a droppable ID to its element (the droppable registry lookup).
 */
export function findDropTarget(
  draggableId: string,
  droppableIds: readonly (string | null | undefined)[],
  getDroppable: (droppableId: string) => HTMLElement | null,
): DropAnimationTarget | null {
  for (const droppableId of droppableIds) {
    if (!droppableId) continue;
    const droppable = getDroppable(droppableId);
    const element = droppable
      ? queryByAttribute<HTMLElement>(droppable, 'data-draggable-id', draggableId)
      : null;
    if (!droppable || !element) continue;

    const rect = element.getBoundingClientRect();
    // Hidden, or virtualized/scrolled out of the list's visible box: nowhere to land.
    if (rect.width === 0 && rect.height === 0) return null;
    // Only where the list shows: scroll containers around it, and content pinned over their
    // edges (a sticky header), can hide part of it.
    const shown = visibleRect(droppable);
    const visible = shown !== null && overlaps(rect, shown);
    return visible ? { element, rect } : null;
  }
  return null;
}

/** Whether two rects overlap. */
function overlaps(a: DOMRect, b: DOMRect): boolean {
  return a.bottom > b.top && a.top < b.bottom && a.right > b.left && a.left < b.right;
}
