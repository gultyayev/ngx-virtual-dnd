import { inject, Injectable } from '@angular/core';
import { CursorPosition } from '../models/drag-drop.models';
import { DragStateService } from './drag-state.service';
import { PositionCalculatorService } from './position-calculator.service';
import { DragSchedulerService } from './drag-scheduler.service';
import { DroppableRegistryService } from './droppable-registry.service';
import {
  compareAcrossShadow,
  containsAcrossShadow,
  depthAcrossShadow,
} from '../utils/composed-dom';
import {
  clipToScrollContainers,
  intersectRects,
  scrollAncestors,
  uncoveredRect,
} from '../utils/scroll-insets';
import { isStyleVisible } from '../utils/style-visibility';

/**
 * Configuration for auto-scroll behavior.
 */
export interface AutoScrollConfig {
  /** Distance from edge to start scrolling (in pixels) */
  threshold: number;
  /** Maximum scroll speed in pixels per 60fps frame (about 16.67ms) */
  maxSpeed: number;
  /** Whether to accelerate scroll based on distance from edge */
  accelerate: boolean;
}

/**
 * Default auto-scroll configuration.
 */
const DEFAULT_CONFIG: AutoScrollConfig = {
  threshold: 50,
  maxSpeed: 15,
  accelerate: true,
};

const BASE_FRAME_DURATION_MS = 1000 / 60;
const MIN_SCROLL_FRAME_SCALE = 1;
const MAX_SCROLL_FRAME_SCALE = 6;

/**
 * A container the tick asked to scroll that had no room: the axes it was asked to scroll, and its
 * scroll position and maximum then, to tell when it may have gained room.
 */
interface ExhaustedContainer {
  element: HTMLElement;
  vertical: boolean;
  horizontal: boolean;
  scrollTop: number;
  scrollLeft: number;
  maxScrollTop: number;
  maxScrollLeft: number;
}

/** A candidate container, with what the tick needs of it (see #getOrderedContainers). */
interface OrderedContainer {
  id: string;
  element: HTMLElement;
  config: AutoScrollConfig;
  /** Depth in the DOM, to order nested containers innermost first */
  depth: number;
  /**
   * The scroll containers around it, which can hide part of it (see `scrollAncestors`). Collected
   * the first time it has room to scroll: most registered lists never do.
   */
  ancestors: Element[] | null;
  /**
   * Whether it had nothing to scroll when the tick last checked it. Such a candidate is checked
   * again only while it is around or in the drop target (see #participantTick), or once the list
   * is rebuilt.
   */
  unscrollable: boolean;
}

/** Both axes, to record a container with no room to scroll at all (see #participantTick) */
const BOTH_AXES = { x: 1, y: 1 };

/**
 * Service that handles auto-scrolling when dragging near container edges.
 */
@Injectable({
  providedIn: 'root',
})
export class AutoScrollService {
  readonly #dragState = inject(DragStateService);
  readonly #positionCalculator = inject(PositionCalculatorService);
  readonly #scheduler = inject(DragSchedulerService);
  readonly #registry = inject(DroppableRegistryService);

  /**
   * Currently registered scrollable containers, by ID and element. Containers can share an ID for
   * a while: two that swap theirs do, as each registers on its own, and so does a page that stays
   * below another of its kind.
   */
  readonly #scrollableContainers = new Map<string, Map<HTMLElement, AutoScrollConfig>>();

  /**
   * Candidate containers ordered innermost (deepest in the DOM) first, so a
   * nested scrollable wins over its ancestors under the cursor. Rebuilt lazily
   * whenever registrations change (containers rarely move mid-drag) and once per
   * drag (see startMonitoring), not per frame. Every registration is a candidate, also one
   * with nothing to scroll yet: the tick checks the scroll range first (see #participantTick).
   */
  #orderedContainers: OrderedContainer[] | null = null;

  /** Bound reference to #participantTick for stable add/remove with the scheduler. */
  readonly #boundParticipantTick: () => void = () => this.#participantTick();

  /** Callback to invoke when scrolling occurs (for placeholder recalculation) */
  #onScrollCallback: (() => void) | null = null;

  /** Optional cursor position override for edge detection (bypasses DragState read) */
  #cursorOverride: CursorPosition | null = null;

  /** Last tick cursor position for stationary detection */
  #lastTickCursorX = NaN;
  #lastTickCursorY = NaN;

  /** The drop target (`activeDroppableId`) when the last tick ran (see #participantTick) */
  #lastTickTargetId: string | null = null;

  /**
   * The containers the last tick that ran asked to scroll but had no room left, and those around
   * or in the drop target it skipped because they had nothing to scroll on either axis: the first
   * #exhaustedCount entries (the objects are reused from tick to tick). A resting cursor skips the
   * tick only while they stay as they were on the axes it asked for: content that grows (rows
   * measured taller, items added), a resize or a scroll can give one room, and the scroll resumes.
   */
  readonly #exhausted: ExhaustedContainer[] = [];
  #exhaustedCount = 0;

  /**
   * Last timestamp used to scale per-frame autoscroll distance by elapsed frame time.
   * Scale is intentionally floored at 1 to preserve the existing feel on 60fps+ displays while
   * compensating slower frames that would otherwise under-scroll.
   */
  #lastScrollTimestamp = 0;

  /** Reusable direction object for tick loop (avoids per-frame allocation) */
  readonly #tickDirection = { x: 0, y: 0 };

  /** Current scroll state */
  readonly #scrollState: {
    containerId: string | null;
    direction: { x: number; y: number };
    speed: number;
  } = {
    containerId: null,
    direction: { x: 0, y: 0 },
    speed: 0,
  };

  /**
   * Register a scrollable container for auto-scrolling.
   */
  registerContainer(
    id: string,
    element: HTMLElement,
    config: Partial<AutoScrollConfig> = {},
  ): void {
    const containers =
      this.#scrollableContainers.get(id) ?? new Map<HTMLElement, AutoScrollConfig>();
    containers.set(element, { ...DEFAULT_CONFIG, ...config });
    this.#scrollableContainers.set(id, containers);
    // A list rendered mid-drag under a resting cursor is checked on the next tick
    this.refresh();
  }

  /**
   * Unregister the scrollable container with this ID: `element`, or without it every one.
   */
  unregisterContainer(id: string, element?: HTMLElement): void {
    const containers = this.#scrollableContainers.get(id);
    if (element) {
      containers?.delete(element);
    }
    if (!element || containers?.size === 0) {
      this.#scrollableContainers.delete(id);
    }
    this.refresh();
  }

  /**
   * Build (or reuse) the candidate list ordered innermost-first by DOM depth.
   *
   * Sorting by absolute DOM depth (descending) is a *total* order, unlike an
   * `element.contains()` comparator which returns 0 for unrelated pairs and so
   * violates transitivity — with ≥3 containers a nested pair separated by an
   * unrelated one in registration order could end up never compared, leaving the
   * ancestor ahead of its descendant. Of equal-depth containers, the one later in the page goes
   * first: it is painted over one it overlaps (a page opened above another of its kind), as the
   * hit-test assumes too. Containers that don't overlap are never both under the cursor.
   */
  #getOrderedContainers(): OrderedContainer[] {
    if (this.#orderedContainers) {
      return this.#orderedContainers;
    }

    const entries: OrderedContainer[] = [];
    for (const [id, containers] of this.#scrollableContainers) {
      for (const [element, config] of containers) {
        // Registration is unconditional (directives can't expose DOM size as a signal, so
        // gating registration on it goes stale — see #27), and so is candidacy: a list can
        // grow scrollable mid-drag (rows arrive or are measured taller). The tick checks the
        // live scroll range of each candidate before it measures it (see #participantTick).
        entries.push({
          id,
          element,
          config,
          depth: this.#domDepth(element),
          ancestors: null,
          unscrollable: false,
        });
      }
    }

    // Deepest first, then the last in the page
    entries.sort((a, b) => b.depth - a.depth || compareAcrossShadow(b.element, a.element));

    this.#orderedContainers = entries;
    return entries;
  }

  /**
   * Whether the element currently has room to scroll on either axis. Read fresh on each
   * tick that evaluates it — never cached — so it reflects the live layout.
   */
  #isScrollable(element: HTMLElement): boolean {
    return element.scrollHeight > element.clientHeight || element.scrollWidth > element.clientWidth;
  }

  /** Whether `element` is the drop target's element, around it or in it (no layout read). */
  #isAroundTarget(element: HTMLElement, target: HTMLElement | null): boolean {
    return (
      target !== null &&
      (containsAcrossShadow(element, target) || containsAcrossShadow(target, element))
    );
  }

  /**
   * Number of ancestor elements — the element's absolute depth in the DOM tree, counting a shadow
   * host as the parent of its shadow tree (a list in a shadow root nests in the page's scroller).
   */
  #domDepth(element: HTMLElement): number {
    return depthAcrossShadow(element);
  }

  /**
   * Start monitoring for auto-scroll.
   * Registers this service as a tick participant in DragSchedulerService.
   * The scheduler drives the RAF loop; this service handles scroll logic each frame.
   * @param onScroll Optional callback to invoke when scrolling occurs (for placeholder recalculation)
   */
  startMonitoring(onScroll?: () => void): void {
    this.#onScrollCallback = onScroll ?? null;
    // Recompute containment ordering fresh per drag: a registered container may have
    // been reparented (portal/DOM move) since the cache was built, which register/
    // unregister alone wouldn't catch.
    this.#orderedContainers = null;
    this.#scheduler.addParticipant(this.#boundParticipantTick);
  }

  /**
   * Stop monitoring for auto-scroll.
   * Removes this service from the scheduler's participant list.
   * Call this when a drag ends.
   */
  stopMonitoring(): void {
    this.#scheduler.removeParticipant(this.#boundParticipantTick);
    this.#onScrollCallback = null;
    this.#cursorOverride = null;
    this.#lastTickCursorX = NaN;
    this.#lastTickCursorY = NaN;
    this.#lastTickTargetId = null;
    this.#exhausted.length = 0;
    this.#exhaustedCount = 0;
    this.#lastScrollTimestamp = 0;
    this.#scrollState.containerId = null;
    this.#scrollState.direction.x = 0;
    this.#scrollState.direction.y = 0;
    this.#scrollState.speed = 0;
  }

  /**
   * Override the cursor position used for edge detection.
   * When set, #tick() uses this instead of DragStateService.cursorPosition().
   * Used by constrainToContainer to provide a position without grabOffset distortion.
   * @internal
   */
  setCursorOverride(position: CursorPosition): void {
    this.#cursorOverride = position;
  }

  /**
   * Check the containers again on the next tick even if the cursor rests: their geometry
   * changed (a scroll container's covered space) or a container was (un)registered. Collects
   * them again too: an element that gets insets becomes a scroll container around the lists in it.
   * @internal
   */
  refresh(): void {
    this.#orderedContainers = null;
    this.#lastTickCursorX = NaN;
    this.#lastTickCursorY = NaN;
  }

  /**
   * Participant tick — called by DragSchedulerService each RAF frame.
   *
   * Runs the edge-scroll check and, if a scroll is performed, synchronously
   * invokes #onScrollCallback (the placeholder recalculator) in the same frame.
   * No RAF scheduling here — the scheduler owns the loop.
   */
  #participantTick(): void {
    const cursor = this.#cursorOverride ?? this.#dragState.cursorPosition();

    // No cursor yet — nothing to scroll toward.
    if (!cursor) {
      return;
    }

    // Skip the container iteration when the cursor hasn't moved and scroll is idle, unless the
    // hit-test found another target under it or a container it asked to scroll without room has
    // changed since (see #exhausted).
    const targetId = this.#dragState.activeDroppableId();
    if (
      cursor.x === this.#lastTickCursorX &&
      cursor.y === this.#lastTickCursorY &&
      targetId === this.#lastTickTargetId &&
      !this.isScrolling() &&
      !this.#exhaustedChanged()
    ) {
      return;
    }
    this.#lastTickCursorX = cursor.x;
    this.#lastTickCursorY = cursor.y;
    this.#lastTickTargetId = targetId;
    this.#exhaustedCount = 0;
    // The drop target's element: the cursor is over it, and so over the containers around it
    const target = targetId ? this.#registry.getById(targetId) : null;

    let scrollPerformed = false;
    // Frame scale is shared across candidates within a tick; computed lazily on
    // the first scroll attempt so stationary/idle frames don't advance the clock.
    let frameScale = 0;

    // Candidates are ordered innermost-first: when the deepest container under the
    // cursor is exhausted at its boundary, the loop falls through to its ancestors.
    for (const candidate of this.#getOrderedContainers()) {
      const { id, element, config } = candidate;
      // A candidate that had nothing to scroll is read again only while it is around or in the
      // drop target, which the cursor is over: with many lists, checking every one each frame
      // would be most of the tick's work. Any other one that grows is found when the hit-test
      // makes it (or a list in it) the target, or the candidates are collected again.
      const checkedAgain = candidate.unscrollable;
      if (checkedAgain && !this.#isAroundTarget(element, target)) {
        continue;
      }
      // Nothing to scroll on either axis: skip it without measuring. One around or in the target
      // is recorded as exhausted on both axes, so a resting cursor retries once it grows.
      candidate.unscrollable = !this.#isScrollable(element);
      if (candidate.unscrollable) {
        if (checkedAgain || this.#isAroundTarget(element, target)) {
          this.#recordExhausted(element, BOTH_AXES);
        }
        continue;
      }
      const ancestors = (candidate.ancestors ??= scrollAncestors(element));
      const rect = element.getBoundingClientRect();
      // The part of the container that shows: the scroll containers around it, and content
      // pinned over their edges (a page's sticky header), can hide part of it. A cursor over that
      // content is over the outer container, which scrolls instead.
      const shown = clipToScrollContainers(rect, ancestors);

      if (!shown || !this.#positionCalculator.isInsideContainer(cursor, shown)) {
        continue;
      }
      // Hidden by its style (a page kept below another of its kind), as the hit-test skips it
      if (!isStyleVisible(element)) {
        continue;
      }

      // The edge zones start at the edges of the part that shows and that content pinned over
      // the container's own edges (its scroll insets) doesn't cover. A cursor over that content
      // is deeper in the zone than the edge, so it scrolls at full speed.
      const uncovered = uncoveredRect(element, rect);
      const edges = uncovered === rect ? shown : intersectRects(uncovered, shown);
      // All of what shows is covered: no edge to scroll from (an outer container may scroll)
      if (!edges) {
        continue;
      }
      const nearEdge = this.#positionCalculator.getNearEdge(cursor, edges, config.threshold);

      // Reuse the per-frame direction object to avoid allocation.
      const direction = this.#tickDirection;
      direction.x = 0;
      direction.y = 0;
      let maxDistance = 0;

      // In a container shorter (or narrower) than both zones together, the cursor can be in both:
      // the edge it is nearer to (or has passed) wins, the start edge on a tie.
      const toTop = cursor.y - edges.top;
      const toBottom = edges.bottom - cursor.y;
      if (nearEdge.top && (!nearEdge.bottom || toTop <= toBottom)) {
        direction.y = -1;
        maxDistance = Math.max(maxDistance, config.threshold - toTop);
      } else if (nearEdge.bottom) {
        direction.y = 1;
        maxDistance = Math.max(maxDistance, config.threshold - toBottom);
      }

      const toLeft = cursor.x - edges.left;
      const toRight = edges.right - cursor.x;
      if (nearEdge.left && (!nearEdge.right || toLeft <= toRight)) {
        direction.x = -1;
        maxDistance = Math.max(maxDistance, config.threshold - toLeft);
      } else if (nearEdge.right) {
        direction.x = 1;
        maxDistance = Math.max(maxDistance, config.threshold - toRight);
      }

      if (direction.x !== 0 || direction.y !== 0) {
        let speed = config.maxSpeed;
        if (config.accelerate) {
          const distanceRatio = maxDistance / config.threshold;
          speed = Math.min(config.maxSpeed, Math.max(1, config.maxSpeed * distanceRatio));
        }

        if (frameScale === 0) {
          frameScale = this.#getFrameScale();
        }

        // #performScroll reports whether it actually moved the element. Only claim the
        // tick (and stop descending the candidate list) when a scroll really happened —
        // an exhausted container must not block its ancestors from scrolling.
        //
        // Axis independence is per-container: if this container scrolls on *either* axis
        // it claims the whole tick, so a corner where the inner container's Y is exhausted
        // but its X still moves will not additionally apply an ancestor's available Y that
        // same frame. This matches the issue's "break once a container scrolled" contract;
        // cross-container axis handoff is intentionally out of scope.
        const scrolled = this.#performScroll(element, direction, frameScale, speed);
        if (scrolled) {
          this.#scrollState.containerId = id;
          this.#scrollState.direction.x = direction.x;
          this.#scrollState.direction.y = direction.y;
          this.#scrollState.speed = speed;
          scrollPerformed = true;

          // Notify callback IMMEDIATELY in the same frame (no RAF delay)
          // Delaying via RAF causes cumulative drift during continuous autoscroll
          // because multiple scrolls happen before each delayed callback runs.
          // Note: No ngZone.run() needed here - the callback (DraggableDirective.#recalculatePlaceholder)
          // updates signals and plain fields, and enters the zone itself to emit dragEnd if it ends
          // the drag.
          // It runs after the scroll state is recorded: it may end the drag, and the reset of
          // stopMonitoring() must not be overwritten.
          this.#onScrollCallback?.();
          break;
        }
        // No room in any requested direction: a resting cursor retries it once it changes
        this.#recordExhausted(element, direction);
      }
    }

    if (!scrollPerformed) {
      this.#lastScrollTimestamp = 0;
      this.#scrollState.containerId = null;
      this.#scrollState.direction.x = 0;
      this.#scrollState.direction.y = 0;
      this.#scrollState.speed = 0;
    }
  }

  /**
   * Perform the actual scroll operation.
   *
   * Each axis is evaluated independently: a boundary-exhausted axis is skipped
   * while the other axis still scrolls (e.g. at a corner where vertical is
   * maxed out but horizontal is available).
   *
   * @returns `true` when at least one axis actually scrolled, `false` when the
   *   element was already at its boundary in every requested direction. The
   *   caller uses this to fall through to ancestor containers.
   */
  #performScroll(
    element: HTMLElement,
    direction: { x: number; y: number },
    frameScale: number,
    speed: number,
  ): boolean {
    const scrollX = direction.x * speed * frameScale;
    const scrollY = direction.y * speed * frameScale;

    // Integer bounds used only as a cheap fast path to skip the assignment.
    // scrollHeight/clientHeight are rounded integers while scrollTop is fractional on
    // WebKit and any non-integer zoom/DPR, so this max can overstate the true one by
    // up to ~1px. It must NOT decide whether a scroll happened — the browser clamps the
    // assignment, so a before/after comparison is the only reliable truth signal.
    // Without it, an element pinned at its fractional max reports `scrolled = true`,
    // permanently claims the tick (blocking ancestor fall-through) and fires the callback
    // every frame against unchanged offsets (the WebKit placeholder-drift family).
    const maxScrollY = element.scrollHeight - element.clientHeight;
    const maxScrollX = element.scrollWidth - element.clientWidth;

    let scrolled = false;

    // Use direct property assignment for guaranteed synchronous scroll
    // scrollBy() with 'instant' behavior may have async issues in Safari
    if (scrollY !== 0) {
      const canScrollUp = direction.y < 0 && element.scrollTop > 0;
      const canScrollDown = direction.y > 0 && element.scrollTop < maxScrollY;
      if (canScrollUp || canScrollDown) {
        const before = element.scrollTop;
        element.scrollTop += scrollY;
        if (element.scrollTop !== before) {
          scrolled = true;
        }
      }
    }

    if (scrollX !== 0) {
      const canScrollLeft = direction.x < 0 && element.scrollLeft > 0;
      const canScrollRight = direction.x > 0 && element.scrollLeft < maxScrollX;
      if (canScrollLeft || canScrollRight) {
        const before = element.scrollLeft;
        element.scrollLeft += scrollX;
        if (element.scrollLeft !== before) {
          scrolled = true;
        }
      }
    }

    return scrolled;
  }

  /** Record a container that had no room in `direction` (see #exhausted). */
  #recordExhausted(element: HTMLElement, direction: { x: number; y: number }): void {
    const exhausted = (this.#exhausted[this.#exhaustedCount] ??= {
      element,
      vertical: false,
      horizontal: false,
      scrollTop: 0,
      scrollLeft: 0,
      maxScrollTop: 0,
      maxScrollLeft: 0,
    });
    exhausted.element = element;
    exhausted.vertical = direction.y !== 0;
    exhausted.horizontal = direction.x !== 0;
    exhausted.scrollTop = element.scrollTop;
    exhausted.scrollLeft = element.scrollLeft;
    exhausted.maxScrollTop = element.scrollHeight - element.clientHeight;
    exhausted.maxScrollLeft = element.scrollWidth - element.clientWidth;
    this.#exhaustedCount++;
  }

  /**
   * Whether a container in #exhausted has scrolled or changed size on an axis it was asked to
   * scroll, so it may have room now.
   */
  #exhaustedChanged(): boolean {
    for (let i = 0; i < this.#exhaustedCount; i++) {
      const exhausted = this.#exhausted[i];
      const { element } = exhausted;
      if (
        (exhausted.vertical &&
          (element.scrollTop !== exhausted.scrollTop ||
            element.scrollHeight - element.clientHeight !== exhausted.maxScrollTop)) ||
        (exhausted.horizontal &&
          (element.scrollLeft !== exhausted.scrollLeft ||
            element.scrollWidth - element.clientWidth !== exhausted.maxScrollLeft))
      ) {
        return true;
      }
    }
    return false;
  }

  #getFrameScale(): number {
    const now = performance.now();
    const elapsedMs =
      this.#lastScrollTimestamp === 0 ? BASE_FRAME_DURATION_MS : now - this.#lastScrollTimestamp;

    this.#lastScrollTimestamp = now;

    return Math.min(
      Math.max(elapsedMs / BASE_FRAME_DURATION_MS, MIN_SCROLL_FRAME_SCALE),
      MAX_SCROLL_FRAME_SCALE,
    );
  }

  /**
   * Check if auto-scrolling is currently active.
   */
  isScrolling(): boolean {
    return (
      this.#scrollState.containerId !== null &&
      (this.#scrollState.direction.x !== 0 || this.#scrollState.direction.y !== 0)
    );
  }

  /**
   * Get the current scroll direction.
   */
  getScrollDirection(): { x: number; y: number } {
    return this.#scrollState.direction;
  }
}
