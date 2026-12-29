import { NgZone, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { bindScrollTopSignal, bindResizeObserverHeightSignal } from './dom-signal-bindings';

// Controlled ResizeObserver — captures callback so tests can simulate resize events
let lastResizeCallback: ResizeObserverCallback | null = null;
const observe = vi.fn();

class MockResizeObserver {
  constructor(callback: ResizeObserverCallback) {
    lastResizeCallback = callback;
  }

  observe = observe;
  unobserve = vi.fn();
  disconnect = vi.fn();
}

describe('DOM signal bindings', () => {
  let ngZone: NgZone;
  let originalResizeObserver: typeof ResizeObserver;
  let element: HTMLElement;
  let offset: number;
  let shownHeight: number;
  let hasBox: boolean;

  beforeAll(() => {
    originalResizeObserver = globalThis.ResizeObserver;
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
  });

  afterAll(() => {
    globalThis.ResizeObserver = originalResizeObserver;
  });

  beforeEach(() => {
    ngZone = TestBed.inject(NgZone);
    lastResizeCallback = null;
    offset = 0;
    shownHeight = 0;
    hasBox = true;
    element = document.createElement('div');
    // scrollTop reads whatever the test last scrolled to, and clientHeight
    // the height the last resize gave the element
    Object.defineProperty(element, 'scrollTop', { get: () => offset, configurable: true });
    Object.defineProperty(element, 'clientHeight', { get: () => shownHeight, configurable: true });
    // No box while hidden from layout (display: none on it or around it)
    element.getClientRects = () => ({ length: hasBox ? 1 : 0 }) as DOMRectList;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /**
   * A resize the observer reports for the element: it now shows `height` px (its padding box,
   * `clientHeight`), `padding` px of which are its vertical padding (the observer reports the
   * content box, without them).
   */
  function resize(height: number, padding = 0): void {
    shownHeight = height;
    lastResizeCallback?.(
      [
        {
          target: element,
          contentRect: { height: height - padding },
        } as unknown as ResizeObserverEntry,
      ],
      {} as ResizeObserver,
    );
  }

  /** Scroll the element as a browser does: move it, then dispatch its scroll event. */
  function scrollTo(top: number): void {
    offset = top;
    element.dispatchEvent(new Event('scroll'));
  }

  describe('bindResizeObserverHeightSignal', () => {
    it('should re-read the scroll offset on a resize', () => {
      // A re-attached element is back at the top, and the browser fires no scroll event
      const height = signal(0);
      const scrollTop = signal(1000);
      offset = 1000;
      bindResizeObserverHeightSignal({ element, ngZone, height, scrollTop });

      offset = 0;
      resize(300);

      expect(scrollTop()).toBe(0);
    });

    it('should keep the height and offset of an element hidden from layout', () => {
      // A list in an inactive tab reads 0 for both: rendering that would destroy the rows in
      // view, and showing it again would create them anew, their state lost
      const height = signal(0);
      const scrollTop = signal(1200);
      const onCommit = vi.fn();
      shownHeight = 300;
      offset = 1200;
      bindResizeObserverHeightSignal({ element, ngZone, height, scrollTop, onCommit });

      hasBox = false;
      offset = 0;
      resize(0);

      expect(height()).toBe(300);
      expect(scrollTop()).toBe(1200);
      expect(onCommit).not.toHaveBeenCalled();
    });

    it('should pick up an offset restored without a scroll event', () => {
      // The element read 0 while hidden; shown again, the browser restored its offset silently
      const height = signal(0);
      const scrollTop = signal(0);
      bindResizeObserverHeightSignal({ element, ngZone, height, scrollTop });

      offset = 1200;
      resize(300);

      expect(scrollTop()).toBe(1200);
      expect(height()).toBe(300);
    });

    it('should measure the height the element shows, its vertical padding included', () => {
      // Rows scroll through the padding of a scroll container too: a height without it renders
      // too few of them
      const height = signal(0);
      bindResizeObserverHeightSignal({ element, ngZone, height });

      resize(300, 180);

      expect(height()).toBe(300);
    });

    it('should commit a new height in the observer callback', () => {
      // The observer reports after layout, before paint: what onCommit renders shows in that frame
      const height = signal(0);
      const onCommit = vi.fn(() => expect(height()).toBe(700));
      offset = 0;
      bindResizeObserverHeightSignal({ element, ngZone, height, onCommit });

      resize(700);

      expect(onCommit).toHaveBeenCalledTimes(1);
    });

    it('should commit a scroll offset restored without a scroll event', () => {
      const height = signal(300);
      const scrollTop = signal(0);
      const onCommit = vi.fn(() => expect(scrollTop()).toBe(1200));
      bindResizeObserverHeightSignal({ element, ngZone, height, scrollTop, onCommit });
      height.set(300);

      offset = 1200;
      resize(300);

      expect(onCommit).toHaveBeenCalledTimes(1);
    });

    it('should not commit a resize that changes neither the height nor the scroll offset', () => {
      const height = signal(0);
      const scrollTop = signal(0);
      const onCommit = vi.fn();
      bindResizeObserverHeightSignal({ element, ngZone, height, scrollTop, onCommit });
      resize(300);
      onCommit.mockClear();

      // A width change, or a height change within the tolerance
      resize(300.5);

      expect(onCommit).not.toHaveBeenCalled();
    });

    it('should hand on a resize that was committed before the observer reports it', () => {
      const height = signal(0);
      const onCommit = vi.fn();
      const binding = bindResizeObserverHeightSignal({ element, ngZone, height, onCommit });

      shownHeight = 300;
      binding.commit();
      expect(height()).toBe(300);
      expect(onCommit).not.toHaveBeenCalled();
      resize(300);
      resize(300);

      expect(onCommit).toHaveBeenCalledTimes(1);
    });

    it('should observe the element anew only after it committed a new height', async () => {
      // Back at the height the observer reported last, the element would not be reported again
      const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
      const timesObserved = () =>
        observe.mock.calls.filter(([target]) => target === element).length;
      const height = signal(0);
      const binding = bindResizeObserverHeightSignal({ element, ngZone, height });

      binding.commit();
      await nextFrame();
      expect(timesObserved()).toBe(1);

      shownHeight = 300;
      binding.commit();
      await nextFrame();
      expect(timesObserved()).toBe(2);
    });

    it('should not touch a scroll offset it was not given', () => {
      const height = signal(0);
      const scrollTop = signal(500);
      bindResizeObserverHeightSignal({ element, ngZone, height });

      offset = 0;
      resize(300);

      expect(scrollTop()).toBe(500);
      expect(height()).toBe(300);
    });
  });

  describe('bindScrollTopSignal', () => {
    it('should commit a scroll of at least the threshold in its scroll event', () => {
      // The frame that dispatches the event paints the position: rows rendered for it any later
      // leave that frame blank where the scroll moved past them
      const requestFrame = vi.spyOn(window, 'requestAnimationFrame');
      const scrollTop = signal(-1);
      const onCommit = vi.fn();
      bindScrollTopSignal({ element, ngZone, scrollTop, onCommit });

      scrollTo(400);

      expect(scrollTop()).toBe(400);
      expect(onCommit).toHaveBeenCalledTimes(1);
      expect(requestFrame).not.toHaveBeenCalled();
    });

    it('should hand onCommit the committed position, already in the signal', () => {
      const scrollTop = signal(-1);
      let committed: number | null = null;
      bindScrollTopSignal({
        element,
        ngZone,
        scrollTop,
        onCommit: () => (committed = scrollTop()),
      });

      scrollTo(400);

      expect(committed).toBe(400);
    });

    it('should hand on a scroll that was committed before its event', () => {
      // By the library, which scrolled it. Lists the app checks by hand render only when told
      const scrollTop = signal(-1);
      const onCommit = vi.fn();
      bindScrollTopSignal({ element, ngZone, scrollTop, onCommit });

      scrollTop.set(400);
      scrollTo(400);
      scrollTo(402);

      expect(onCommit).toHaveBeenCalledTimes(1);
    });

    it('should not commit a scroll below the threshold', () => {
      const scrollTop = signal(-1);
      const onCommit = vi.fn();
      bindScrollTopSignal({ element, ngZone, scrollTop, onCommit });

      scrollTo(3);

      expect(scrollTop()).toBe(0);
      expect(onCommit).not.toHaveBeenCalled();
    });

    it('should stop committing once cleaned up', () => {
      const scrollTop = signal(-1);
      const onCommit = vi.fn();
      const cleanup = bindScrollTopSignal({ element, ngZone, scrollTop, onCommit });

      cleanup();
      scrollTo(400);

      expect(scrollTop()).toBe(0);
      expect(onCommit).not.toHaveBeenCalled();
    });

    it('should measure the threshold from the signal when it was set elsewhere', () => {
      const scrollTop = signal(-1);
      bindScrollTopSignal({ element, ngZone, scrollTop });
      scrollTo(1000);

      // A resize re-read the offset of a re-attached element (back at the top)
      scrollTop.set(0);
      scrollTo(1002);

      expect(scrollTop()).toBe(1002);
    });
  });
});
