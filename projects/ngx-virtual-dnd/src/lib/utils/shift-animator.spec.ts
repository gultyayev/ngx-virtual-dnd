import type { Mock } from 'vitest';
import { ApplicationRef, Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ShiftAnimationEntry, ShiftAnimator, shiftOffsetY } from './shift-animator';
import type { VdndAnimationConfig } from '../tokens/animation-config.token';

interface FakeAnimation {
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
  progress: number | null;
  cancel: Mock;
  effect: { getComputedTiming: () => { progress: number | null } };
  onfinish: (() => void) | null;
}

describe('ShiftAnimator', () => {
  let injector: Injector;
  let appRef: ApplicationRef;
  let tops: Map<HTMLElement, number>;
  let animations: Map<HTMLElement, FakeAnimation[]>;
  let entries: ShiftAnimationEntry[];
  let scrollElement: HTMLElement;
  const originalAnimate = Element.prototype.animate;

  const createElement = (top: number): HTMLElement => {
    const el = document.createElement('div');
    // Connected, so computed style follows inline style changes.
    document.body.appendChild(el);
    tops.set(el, top);
    el.getBoundingClientRect = () => {
      const running = animations.get(el)?.at(-1);
      // Visual position = layout position + in-flight animation offset
      let offset = 0;
      if (running && running.cancel.mock.calls.length === 0 && running.progress !== null) {
        offset = fromY(running) * (1 - running.progress);
      }
      const y = (tops.get(el) ?? 0) + offset;
      const hidden = y < 0;
      return {
        top: y,
        left: 0,
        width: hidden ? 0 : 100,
        height: hidden ? 0 : 50,
      } as DOMRect;
    };
    return el;
  };

  const lastAnimation = (el: HTMLElement): FakeAnimation | undefined => animations.get(el)?.at(-1);
  /** Starting y offset of a `translate: <x>px <y>px` keyframe. */
  const fromY = (animation: FakeAnimation | undefined): number =>
    Number(/^[-\d.]+px ([-\d.]+)px$/.exec(String(animation?.keyframes[0]['translate']))?.[1]);

  const createAnimator = (config: VdndAnimationConfig = { shiftDuration: 200 }): ShiftAnimator =>
    new ShiftAnimator({
      config,
      injector,
      getScrollElement: () => scrollElement,
      getEntries: () => entries,
    });

  /** Render cycle: snapshot, apply layout change, flush afterNextRender. */
  const render = (
    animator: ShiftAnimator,
    isDragging: boolean,
    placeholderIndex: number,
    applyLayout: () => void = () => undefined,
  ): void => {
    animator.beforeUpdate(isDragging, placeholderIndex);
    applyLayout();
    appRef.tick();
  };

  beforeEach(() => {
    tops = new Map();
    animations = new Map();
    entries = [];
    scrollElement = document.createElement('div');
    scrollElement.getBoundingClientRect = () => ({ top: 0, left: 0 }) as DOMRect;

    Element.prototype.animate = function (
      this: HTMLElement,
      keyframes: Keyframe[],
      options: KeyframeAnimationOptions,
    ) {
      const animation: FakeAnimation = {
        keyframes,
        options,
        progress: 0,
        cancel: vi.fn(),
        effect: { getComputedTiming: () => ({ progress: animation.progress }) },
        onfinish: null,
      };
      const list = animations.get(this) ?? [];
      list.push(animation);
      animations.set(this, list);
      return animation as unknown as Animation;
    } as typeof Element.prototype.animate;

    injector = TestBed.inject(Injector);
    appRef = TestBed.inject(ApplicationRef);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Element.prototype.animate = originalAnimate;
    document.body.replaceChildren();
  });

  it('does not animate the drag start render', () => {
    const a = createElement(0);
    entries = [['a', a]];
    const animator = createAnimator();

    render(animator, true, 1, () => tops.set(a, 50));

    expect(animations.size).toBe(0);
  });

  it('slides displaced items from their previous position', () => {
    const a = createElement(0);
    const b = createElement(50);
    entries = [
      ['a', a],
      ['b', b],
    ];
    const animator = createAnimator({ shiftDuration: 150, shiftEasing: 'linear' });
    render(animator, true, 1);

    // Placeholder moves above b: b is pushed down by one item height
    render(animator, true, 2, () => tops.set(b, 100));

    expect(animations.has(a)).toBe(false);
    const animation = lastAnimation(b);
    expect(fromY(animation)).toBe(-50);
    expect(animation?.keyframes[1]['translate']).toBe('0px 0px');
    expect(animation?.options).toEqual(
      expect.objectContaining({ duration: 150, easing: 'linear' }),
    );
  });

  it('slides the rows back when the placeholder leaves the list', () => {
    const b = createElement(50);
    entries = [['b', b]];
    const animator = createAnimator();
    render(animator, true, 1);
    render(animator, true, 0, () => tops.set(b, 100));
    lastAnimation(b)!.progress = null;

    render(animator, true, -1, () => tops.set(b, 50));

    expect(animations.get(b)?.map(fromY)).toEqual([-50, 50]);
  });

  // Rows above it measured at other heights, say
  it('leaves a move to the layout while the placeholder stays where it is', () => {
    const b = createElement(50);
    entries = [['b', b]];
    const animator = createAnimator();
    render(animator, true, 1);

    render(animator, true, 1, () => tops.set(b, 60));

    expect(animations.size).toBe(0);
  });

  // An easing the browser doesn't support (a consumer's shiftEasing) makes animate() throw
  it('leaves the rows in place, warning once, when the browser rejects the animation', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    Element.prototype.animate = () => {
      throw new TypeError("'bounce' is not a valid value for easing");
    };
    const a = createElement(0);
    const b = createElement(50);
    entries = [
      ['a', a],
      ['b', b],
    ];
    const animator = createAnimator({ shiftDuration: 150, shiftEasing: 'bounce' });
    render(animator, true, 1);

    render(animator, true, 2, () => tops.set(b, 100));
    render(animator, true, 1, () => tops.set(b, 50));

    expect(error).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(shiftOffsetY(b)).toBe(0);
  });

  it('animates the translate property with a replace effect so it can run on the compositor', () => {
    const b = createElement(50);
    entries = [['b', b]];
    const animator = createAnimator();
    render(animator, true, 1);

    render(animator, true, 2, () => tops.set(b, 100));

    const animation = lastAnimation(b);
    // `translate` composes with the row's own `transform` without an additive effect;
    // Chromium never composites a keyframe effect with `composite: 'add'`.
    expect(animation?.keyframes.every((keyframe) => !('transform' in keyframe))).toBe(true);
    expect(animation?.options.composite ?? 'replace').toBe('replace');
  });

  it('adds the slide on top of a translate the consumer sets on the row', () => {
    const b = createElement(50);
    b.style.translate = '10px 0px';
    entries = [['b', b]];
    const animator = createAnimator();
    render(animator, true, 1);

    render(animator, true, 2, () => tops.set(b, 100));

    expect(fromY(lastAnimation(b))).toBe(-50);
    expect(lastAnimation(b)?.options.composite).toBe('add');
  });

  it('keeps the consumer translate check when retargeting an in-flight slide', () => {
    const b = createElement(50);
    entries = [['b', b]];
    const animator = createAnimator();
    render(animator, true, 1);
    render(animator, true, 2, () => tops.set(b, 100));
    const first = lastAnimation(b)!;
    first.progress = 0.5;
    // Computed style now includes the running slide's own translate.
    b.style.translate = '0px -25px';

    render(animator, true, 1, () => tops.set(b, 50));

    expect(animations.get(b)?.length).toBe(2);
    expect(lastAnimation(b)?.options.composite ?? 'replace').toBe('replace');
  });

  it('retargets an in-flight animation from the current visual position', () => {
    const b = createElement(50);
    entries = [['b', b]];
    const animator = createAnimator();
    render(animator, true, 1);
    render(animator, true, 2, () => tops.set(b, 100));
    const first = lastAnimation(b)!;
    first.progress = 0.75; // 25% of the -50px offset remains: visually at 87.5

    // Placeholder moves back: b returns to 50
    render(animator, true, 1, () => tops.set(b, 50));

    expect(first.cancel).toHaveBeenCalled();
    // From the current visual spot (87.5) relative to the new layout (50)
    expect(fromY(lastAnimation(b))).toBe(37.5);
  });

  it('leaves a running animation alone when its target did not change', () => {
    const a = createElement(0);
    const b = createElement(50);
    entries = [
      ['a', a],
      ['b', b],
    ];
    const animator = createAnimator();
    render(animator, true, 5);
    render(animator, true, 1, () => tops.set(a, 50));
    const running = lastAnimation(a)!;
    running.progress = 0.5;

    render(animator, true, 2, () => tops.set(b, 100));

    expect(running.cancel).not.toHaveBeenCalled();
    expect(animations.get(a)?.length).toBe(1);
    expect(fromY(lastAnimation(b))).toBe(-50);
  });

  it('checks the consumer translate again once the previous slide no longer applies', () => {
    const b = createElement(50);
    entries = [['b', b]];
    const animator = createAnimator();
    render(animator, true, 1);
    render(animator, true, 2, () => tops.set(b, 100));
    // Cancelled from outside (or finished before its onfinish ran): no longer in effect.
    lastAnimation(b)!.progress = null;
    b.style.translate = '10px 0px';

    render(animator, true, 1, () => tops.set(b, 50));

    expect(animations.get(b)?.length).toBe(2);
    expect(lastAnimation(b)?.options.composite).toBe('add');
  });

  it('ignores scroll offset changes between the two measurements', () => {
    const b = createElement(50);
    entries = [['b', b]];
    const animator = createAnimator();
    render(animator, true, 1);

    render(animator, true, 2, () => {
      // Programmatic scroll by 40px in the same tick moves everything up visually
      scrollElement.style.cssText = 'height:100px; overflow:auto';
      const spacer = document.createElement('div');
      spacer.style.height = '200px';
      scrollElement.append(spacer);
      document.body.append(scrollElement);
      scrollElement.scrollTop = 40;
      scrollElement.getBoundingClientRect = () => ({ top: 0, left: 0 }) as DOMRect;
      tops.set(b, 100 - 40);
    });

    expect(fromY(lastAnimation(b))).toBe(-50);
  });

  it('cancels instead of animating an element recycled for another item', () => {
    const el = createElement(50);
    entries = [['b', el]];
    const animator = createAnimator();
    render(animator, true, 1);
    render(animator, true, 2, () => tops.set(el, 100));
    const running = lastAnimation(el)!;

    render(animator, true, 3, () => {
      entries = [['z', el]];
      tops.set(el, 300);
    });

    expect(running.cancel).toHaveBeenCalled();
    expect(animations.get(el)?.length).toBe(1);
  });

  it('skips hidden elements such as the dragged item', () => {
    const hidden = createElement(-1);
    entries = [['dragged', hidden]];
    const animator = createAnimator();
    render(animator, true, 1);

    render(animator, true, 2, () => tops.set(hidden, 100));

    expect(animations.has(hidden)).toBe(false);
  });

  it('slides displaced rows back when the drag ends with them out of place', () => {
    const b = createElement(50);
    entries = [['b', b]];
    const animator = createAnimator();
    render(animator, true, 1);
    render(animator, true, 2, () => tops.set(b, 100));
    const running = lastAnimation(b)!;
    running.progress = 1; // the displacement finished: b sits at 100

    // Cancel: the placeholder leaves and b returns to its original slot
    render(animator, false, -1, () => tops.set(b, 50));

    expect(running.cancel).toHaveBeenCalled();
    expect(animations.get(b)?.length).toBe(2);
    expect(fromY(lastAnimation(b))).toBe(50);
  });

  it('lets an in-flight slide finish when the drop leaves the row in place', () => {
    const b = createElement(50);
    entries = [['b', b]];
    const animator = createAnimator();
    render(animator, true, 1);
    render(animator, true, 2, () => tops.set(b, 100));
    const running = lastAnimation(b)!;
    running.progress = 0.5;

    // Drop: the item takes the placeholder's slot, so b's layout does not change
    render(animator, false, -1);

    expect(running.cancel).not.toHaveBeenCalled();
    expect(animations.get(b)?.length).toBe(1);
  });

  it('snaps running animations on drag end when animation is turned off mid-drag', () => {
    const b = createElement(50);
    entries = [['b', b]];
    const config: VdndAnimationConfig = { shiftDuration: 200 };
    const animator = createAnimator(config);
    render(animator, true, 1);
    render(animator, true, 2, () => tops.set(b, 100));
    const running = lastAnimation(b)!;

    config.shiftDuration = 0;
    render(animator, false, -1, () => tops.set(b, 50));

    expect(running.cancel).toHaveBeenCalled();
    expect(animations.get(b)?.length).toBe(1);
  });

  it('does not animate a drag end render when nothing was being dragged', () => {
    const b = createElement(50);
    entries = [['b', b]];
    const animator = createAnimator();

    render(animator, false, -1, () => tops.set(b, 100));

    expect(animations.size).toBe(0);
  });

  it('does nothing when the duration is 0', () => {
    const b = createElement(50);
    entries = [['b', b]];
    const animator = createAnimator({ shiftDuration: 0 });
    render(animator, true, 1);

    render(animator, true, 2, () => tops.set(b, 100));

    expect(animations.size).toBe(0);
  });

  it('respects prefers-reduced-motion', () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockReturnValue({ matches: true });
    try {
      const b = createElement(50);
      entries = [['b', b]];
      const animator = createAnimator();
      render(animator, true, 1);

      render(animator, true, 2, () => tops.set(b, 100));

      expect(animations.size).toBe(0);
      expect(window.matchMedia).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)');
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it('measures the "before" state once when several updates land in the same render', () => {
    const b = createElement(50);
    entries = [['b', b]];
    const animator = createAnimator();
    render(animator, true, 1);

    animator.beforeUpdate(true, 2);
    tops.set(b, 100);
    animator.beforeUpdate(true, 3);
    tops.set(b, 150);
    appRef.tick();

    expect(animations.get(b)?.length).toBe(1);
    expect(fromY(lastAnimation(b))).toBe(-100);
  });

  describe('shiftOffsetY', () => {
    it('reports how far a running slide draws the row from its slot', () => {
      const b = createElement(50);
      entries = [['b', b]];
      const animator = createAnimator();
      render(animator, true, 1);
      render(animator, true, 2, () => tops.set(b, 100));

      expect(shiftOffsetY(b)).toBe(-50);
      lastAnimation(b)!.progress = 0.5;
      expect(shiftOffsetY(b)).toBe(-25);
    });

    it('is 0 without a slide, and once the slide finished or was cancelled', () => {
      const b = createElement(50);
      const c = createElement(100);
      entries = [
        ['b', b],
        ['c', c],
      ];
      const animator = createAnimator();
      expect(shiftOffsetY(b)).toBe(0);

      render(animator, true, 1);
      render(animator, true, 2, () => {
        tops.set(b, 100);
        tops.set(c, 150);
      });
      lastAnimation(b)!.onfinish?.();
      animator.cancel(c);

      expect(shiftOffsetY(b)).toBe(0);
      expect(shiftOffsetY(c)).toBe(0);
    });
  });
});
