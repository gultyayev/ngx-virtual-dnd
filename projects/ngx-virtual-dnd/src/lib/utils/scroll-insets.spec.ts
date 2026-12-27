import {
  noteScrollPositions,
  pageHeight,
  readScrollInset,
  revealRange,
  revealRangeAround,
  revealSideways,
  scrollAncestors,
  showsIn,
  uncoveredRect,
  visibleRect,
} from './scroll-insets';

describe('scroll insets', () => {
  let element: HTMLElement;

  beforeEach(() => {
    element = document.createElement('div');
  });

  describe('readScrollInset', () => {
    it('should read the space covered at each edge', () => {
      element.setAttribute('data-scroll-inset-top', '64');
      element.setAttribute('data-scroll-inset-bottom', '48.5');

      expect(readScrollInset(element, 'top')).toBe(64);
      expect(readScrollInset(element, 'bottom')).toBe(48.5);
    });

    it.each(['', 'abc', '-20', 'Infinity'])('should read %p as nothing covered', (value) => {
      element.setAttribute('data-scroll-inset-top', value);

      expect(readScrollInset(element, 'top')).toBe(0);
    });

    it('should read an unmarked element as nothing covered', () => {
      expect(readScrollInset(element, 'top')).toBe(0);
      expect(readScrollInset(element, 'bottom')).toBe(0);
    });
  });

  describe('uncoveredRect', () => {
    const rect = new DOMRect(10, 100, 200, 400);

    it('should return the rect itself while nothing is covered', () => {
      expect(uncoveredRect(element, rect)).toBe(rect);
    });

    it('should shrink the rect by the space covered at its edges', () => {
      element.setAttribute('data-scroll-inset-top', '60');
      element.setAttribute('data-scroll-inset-bottom', '40');

      const uncovered = uncoveredRect(element, rect);

      expect([uncovered?.left, uncovered?.top, uncovered?.right, uncovered?.bottom]).toEqual([
        10, 160, 210, 460,
      ]);
    });

    it('should be null when the insets cover all of it', () => {
      element.setAttribute('data-scroll-inset-top', '250');
      element.setAttribute('data-scroll-inset-bottom', '150');

      expect(uncoveredRect(element, rect)).toBeNull();
    });

    it('should read the element rect when none is given', () => {
      element.getBoundingClientRect = () => rect;
      element.setAttribute('data-scroll-inset-top', '60');

      expect(uncoveredRect(element)?.top).toBe(160);
    });
  });
});

describe('visible part of an element', () => {
  const created: HTMLElement[] = [];

  /** An element in `parent` with a stubbed rect (left 0, width 200) and optional classes/insets */
  function box(
    parent: Node,
    top: number,
    bottom: number,
    options: { tag?: string; scroller?: boolean; insetTop?: number; insetBottom?: number } = {},
  ): HTMLElement {
    const el = document.createElement(options.tag ?? 'div');
    if (options.scroller) el.classList.add('vdnd-scrollable');
    if (options.insetTop) el.setAttribute('data-scroll-inset-top', String(options.insetTop));
    if (options.insetBottom)
      el.setAttribute('data-scroll-inset-bottom', String(options.insetBottom));
    el.getBoundingClientRect = () => new DOMRect(0, top, 200, bottom - top);
    parent.appendChild(el);
    created.push(el);
    return el;
  }

  const edges = (r: DOMRect | null): number[] | null => (r ? [r.top, r.bottom] : null);

  afterEach(() => {
    created.forEach((el) => el.remove());
    created.length = 0;
  });

  it('should be the element rect itself when nothing clips or covers it', () => {
    const el = box(document.body, 0, 500);
    const rect = el.getBoundingClientRect();

    expect(visibleRect(el, rect)).toBe(rect);
  });

  it('should clip to every scroll container around it, minus the space covered in each', () => {
    // A page scroller (0..800) with a 100px sticky header, holding a column scroller (50..600)
    // with a 30px sticky footer, holding a list taller than both
    const page = box(document.body, 0, 800, { scroller: true, insetTop: 100 });
    const column = box(page, 50, 600, { scroller: true, insetBottom: 30 });
    const list = box(column, -400, 2000);

    expect(edges(visibleRect(list))).toEqual([100, 570]);
  });

  it('should take its own covered space when it is a scroll container itself', () => {
    const scroller = box(document.body, 0, 400, { scroller: true, insetTop: 60, insetBottom: 40 });

    expect(edges(visibleRect(scroller))).toEqual([60, 360]);
  });

  it('should take the covered space of the vdnd-virtual-scroll inside it', () => {
    // vdnd-sortable-list's droppable wraps the vdnd-virtual-scroll that scrolls its rows
    const droppable = box(document.body, 0, 400);
    droppable.setAttribute('data-droppable-id', 'list');
    box(droppable, 0, 400, { tag: 'vdnd-virtual-scroll', insetTop: 40 });

    expect(edges(visibleRect(droppable))).toEqual([40, 400]);
  });

  it('should take the covered space of a vdnd-virtual-scroll inside layout wrappers', () => {
    const droppable = box(document.body, 0, 400);
    droppable.setAttribute('data-droppable-id', 'list');
    const layout = box(droppable, 0, 400);
    box(layout, 0, 400, { tag: 'vdnd-virtual-scroll', insetTop: 40 });

    expect(edges(visibleRect(droppable))).toEqual([40, 400]);
  });

  it('should ignore the covered space of a vdnd-virtual-scroll inside one of its rows', () => {
    // A plain list of cards, one of which scrolls content of its own
    const board = box(document.body, 0, 1000);
    board.setAttribute('data-droppable-id', 'board');
    const card = box(board, 300, 400);
    card.setAttribute('data-draggable-id', 'card-3');
    box(card, 300, 400, { tag: 'vdnd-virtual-scroll', insetTop: 40 });

    expect(edges(visibleRect(board))).toEqual([0, 1000]);
  });

  it('should ignore the covered space of a vdnd-virtual-scroll in no list at all', () => {
    // A vdndScrollable is no list: a scroller in it covers nothing of it
    const scroller = box(document.body, 0, 800, { scroller: true });
    box(scroller, 0, 200, { tag: 'vdnd-virtual-scroll', insetTop: 40 });

    expect(edges(visibleRect(scroller))).toEqual([0, 800]);
  });

  it('should move only the edges its vdnd-virtual-scroll covers', () => {
    // A droppable with a title bar (0..100) above the vdnd-virtual-scroll (100..500) it wraps
    const droppable = box(document.body, 0, 500);
    droppable.setAttribute('data-droppable-id', 'list');
    const scroller = box(droppable, 100, 500, { tag: 'vdnd-virtual-scroll', insetBottom: 20 });

    // A footer over the rows covers nothing of the title bar
    expect(edges(visibleRect(droppable))).toEqual([0, 480]);

    // A header over the rows covers the droppable down to its lower edge
    scroller.setAttribute('data-scroll-inset-top', '40');
    expect(edges(visibleRect(droppable))).toEqual([140, 480]);
  });

  it('should ignore the covered space of a vdnd-virtual-scroll in a list nested inside it', () => {
    const droppable = box(document.body, 0, 400);
    droppable.setAttribute('data-droppable-id', 'outer');
    const row = box(droppable, 0, 200);
    const nested = box(row, 0, 200);
    nested.setAttribute('data-droppable-id', 'inner');
    box(nested, 0, 200, { tag: 'vdnd-virtual-scroll', insetTop: 40 });
    const nestedScroller = box(row, 0, 200, { tag: 'vdnd-virtual-scroll', insetTop: 30 });
    nestedScroller.setAttribute('data-droppable-id', 'scroller');

    expect(edges(visibleRect(droppable))).toEqual([0, 400]);
  });

  it('should clip to a scroll container outside the shadow root it renders in', () => {
    const page = box(document.body, 0, 800, { scroller: true, insetTop: 100 });
    const host = box(page, 0, 800);
    const list = box(host.attachShadow({ mode: 'open' }), -200, 2000);

    expect(edges(visibleRect(list))).toEqual([100, 800]);
  });

  it('should read each rect through the given reader', () => {
    const page = box(document.body, 0, 800, { scroller: true, insetTop: 100 });
    const list = box(page, -200, 2000);
    const read = vi.fn((el: Element) => el.getBoundingClientRect());

    visibleRect(list, undefined, read);

    expect(read.mock.calls.map(([el]) => el)).toEqual([list, page]);
  });

  it('should be null when a scroll container around it hides all of it', () => {
    // The scroller shows 160..300; the list (100..130) is scrolled out above it. A DOMRect with
    // a negative height would normalize to 130..160, between them.
    const scroller = box(document.body, 160, 300, { scroller: true });
    const list = box(scroller, 100, 130);

    expect(visibleRect(list)).toBeNull();
  });

  it('should be null when it is behind what a scroll container around it covers', () => {
    const scroller = box(document.body, 100, 300, { scroller: true, insetTop: 60 });
    const list = box(scroller, 100, 130);

    expect(visibleRect(list)).toBeNull();
  });

  it('should tell whether a box shows in a scroller and the containers around it', () => {
    // The page shows 60..300 below its header; the list scrolls in 100..400
    const page = box(document.body, 0, 300, { scroller: true, insetTop: 60 });
    const list = box(page, 100, 400);
    list.style.overflowY = 'auto';
    Object.defineProperty(list, 'scrollHeight', { value: 1000 });
    Object.defineProperty(list, 'clientHeight', { value: 300 });
    const shows = (top: number, width = 200): boolean =>
      showsIn(list, new DOMRect(0, top, width, 50));

    expect([shows(120), shows(60), shows(290)]).toEqual([true, true, true]);
    // Out of the list, out of the page, or only a rounding error inside
    expect([shows(40), shows(310), shows(50.5), shows(299.5)]).toEqual([
      false,
      false,
      false,
      false,
    ]);
    // An empty placeholder that its container doesn't stretch
    expect(shows(120, 0)).toBe(true);
  });

  it('should not show a box that an element around the list hides with its overflow', () => {
    // A board the page scrolls sideways, which no scroll container of the library marks
    const board = box(document.body, 0, 300);
    board.style.overflowX = 'auto';
    const list = box(board, 100, 300);
    const shows = (left: number): boolean => showsIn(list, new DOMRect(left, 120, 200, 50));

    // Scrolled out to the left, partly in view, in view
    expect([shows(-400), shows(-150), shows(0)]).toEqual([false, true, true]);
  });

  it('should not show a box outside the viewport', () => {
    const list = box(document.body, 0, 2000);
    const shows = (top: number): boolean => showsIn(list, new DOMRect(0, top, 200, 50));

    expect([shows(innerHeight - 100), shows(innerHeight + 10)]).toEqual([true, false]);
  });

  it('should not clip a box to an element its list is positioned out of', () => {
    const hideOverflow = (el: HTMLElement): void => {
      Object.assign(el.style, { overflowX: 'hidden', overflowY: 'hidden' });
    };
    // A fixed panel's list, in an element that hides its overflow
    const clipped = box(document.body, 0, 100);
    hideOverflow(clipped);
    const fixed = box(clipped, 200, 400);
    fixed.style.position = 'fixed';
    // An absolute list, out of the static element around it, not out of its containing block
    const frame = box(document.body, 0, 500);
    frame.style.position = 'relative';
    hideOverflow(frame);
    const panel = box(frame, 0, 100);
    hideOverflow(panel);
    const absolute = box(panel, 200, 400);
    absolute.style.position = 'absolute';
    const shows = (list: HTMLElement, top: number): boolean =>
      showsIn(list, new DOMRect(0, top, 200, 50));

    expect([shows(fixed, 250), shows(absolute, 250), shows(absolute, 600)]).toEqual([
      true,
      true,
      false,
    ]);
  });

  it('should not clip a box to an element that does not scroll', () => {
    const list = box(document.body, 100, 200);

    expect(showsIn(list, new DOMRect(0, 200, 200, 50))).toBe(true);
  });

  it('should count no more of a list into a page than the window shows', () => {
    const list = document.createElement('div');
    list.style.cssText = 'height: 5000px; overflow: auto';
    list.innerHTML = '<div style="height: 9000px"></div>';
    document.body.append(list);
    created.push(list);

    expect(pageHeight(list)).toBe(document.documentElement.clientHeight);

    list.style.height = '300px';
    expect(pageHeight(list)).toBe(300);
  });

  describe('a list in a page that scrolls', () => {
    const page = document.documentElement;
    const reveals = [
      { name: 'revealRange', reveal: revealRange },
      { name: 'revealRangeAround', reveal: revealRangeAround },
    ];

    /** Rows of `rowsHeight` px in a list of 200 by 200px, in a panel 2000px down the page */
    function listInPage(rowsHeight: number) {
      const content = document.body.appendChild(document.createElement('div'));
      created.push(content);
      content.style.width = '5000px';
      content.innerHTML = `
        <div style="height: 2000px"></div>
        <div>
          <div style="height: 200px; width: 200px; overflow: auto">
            <div style="height: ${rowsHeight}px"></div>
          </div>
        </div>
        <div style="height: 2000px"></div>`;
      const [above, panel] = Array.from(content.children) as HTMLElement[];
      return { above, panel, list: panel.firstElementChild as HTMLElement };
    }

    afterEach(() => window.scrollTo(0, 0));

    it.each(reveals.flatMap((by) => [50, 400].map((height) => ({ ...by, height }))))(
      'should be scrolled into view as far as it shows a slot of $height px ($name)',
      ({ reveal, height }) => {
        const { list } = listInPage(250);
        list.scrollTop = 50;
        window.scrollBy(0, list.getBoundingClientRect().bottom - page.clientHeight - 80);

        // The slot after its last row, for which it has no room before the placeholder renders
        const { top, bottom } = list.getBoundingClientRect();
        const slotTop = Math.max(top, bottom + 50 - height);
        reveal(list, slotTop, slotTop + height);

        expect(list.getBoundingClientRect().bottom).toBe(page.clientHeight);
      },
    );

    it.each(reveals)('should not scroll the page behind a panel it is in ($name)', ({ reveal }) => {
      const { list, panel } = listInPage(900);
      // Half out of the window at its lower right corner
      const { clientWidth, clientHeight } = page;
      panel.style.cssText = `position: fixed; left: ${clientWidth - 100}px; top: ${clientHeight - 100}px`;
      window.scrollTo(300, 500);

      const { bottom } = list.getBoundingClientRect();
      reveal(list, bottom - 50, bottom);
      revealSideways(list);

      expect([window.scrollX, window.scrollY]).toEqual([300, 500]);
    });

    // Such as a page that slides in: what is fixed in it moves along, and scrolls with it, too
    it.each(reveals)(
      'should scroll the page for a panel that a transformed element holds ($name)',
      ({ reveal }) => {
        const { list, panel } = listInPage(900);
        panel.parentElement!.style.transform = 'translateX(0)';
        const { clientWidth, clientHeight } = page;
        panel.style.cssText = `position: fixed; left: ${clientWidth - 100}px; top: ${clientHeight - 100}px`;

        const { bottom } = list.getBoundingClientRect();
        reveal(list, bottom - 50, bottom);
        revealSideways(list);

        const shown = list.getBoundingClientRect();
        expect([shown.right, shown.bottom]).toEqual([clientWidth, clientHeight]);
      },
    );

    it('should tell a scroll of the user from one that keeps it in place', () => {
      const { list, above } = listInPage(900);
      window.scrollTo(0, 1800);
      const rowsInList = noteScrollPositions(list, list);
      const rowsInPage = noteScrollPositions(page, list);

      // As the browser does for content that comes in above it (scroll anchoring)
      above.style.height = '2080px';
      window.scrollBy(0, 80);
      expect([rowsInList(), rowsInPage()]).toEqual([true, true]);

      window.scrollBy(0, 40);
      expect([rowsInList(), rowsInPage()]).toEqual([false, false]);

      window.scrollBy(0, -40);
      list.scrollTop = 40;
      expect(rowsInList()).toBe(false);
    });
  });

  describe('revealSideways', () => {
    /** A scroller showing `width` px of its 2000px from x = 100, with a list at `left` in it */
    function board(
      width: number,
      left: number,
      listWidth: number,
    ): { scroller: HTMLElement; list: HTMLElement } {
      const scroller = box(document.body, 0, 500);
      scroller.style.overflowX = 'auto';
      scroller.getBoundingClientRect = () => new DOMRect(100, 0, width, 500);
      stubSideways(scroller, width, 2000);
      const list = box(box(scroller, 0, 500), 0, 500);
      list.getBoundingClientRect = () =>
        new DOMRect(100 + left - scroller.scrollLeft, 0, listWidth, 500);
      return { scroller, list };
    }

    function stubSideways(element: Element, clientWidth: number, scrollWidth: number): void {
      let scrollLeft = 0;
      Object.defineProperties(element, {
        clientWidth: { configurable: true, value: clientWidth },
        scrollWidth: { configurable: true, value: scrollWidth },
        scrollLeft: {
          configurable: true,
          get: () => scrollLeft,
          set: (value: number) =>
            (scrollLeft = Math.max(0, Math.min(value, scrollWidth - clientWidth))),
        },
      });
    }

    it.each([
      { name: 'off to the right', from: 0, to: 300 },
      { name: 'partly off to the right', from: 250, to: 300 },
      { name: 'off to the left', from: 1200, to: 600 },
      { name: 'partly off to the left', from: 650, to: 600 },
      { name: 'in view', from: 450, to: 450 },
    ])('should scroll no further than it takes to show a list $name', ({ from, to }) => {
      // 200px wide, at 600..800 of a scroller that shows 500px
      const { scroller, list } = board(500, 600, 200);
      scroller.scrollLeft = from;

      revealSideways(list);

      expect(scroller.scrollLeft).toBe(to);
    });

    it.each([
      { name: 'its left part coming from the left', from: 0, to: 600 },
      { name: 'its right part coming from the right', from: 1500, to: 900 },
      { name: 'what already fills the scroller', from: 700, to: 700 },
    ])('should show $name of a list wider than its scroller', ({ from, to }) => {
      // 800px wide, at 600..1400
      const { scroller, list } = board(500, 600, 800);
      scroller.scrollLeft = from;

      revealSideways(list);

      expect(scroller.scrollLeft).toBe(to);
    });

    it('should show a list at once in a board that scrolls smoothly', () => {
      const scroller = document.createElement('div');
      scroller.style.cssText = 'width: 500px; overflow-x: auto; scroll-behavior: smooth';
      scroller.innerHTML = '<div style="width: 200px; height: 10px; margin-left: 600px"></div>';
      document.body.append(scroller);
      created.push(scroller);

      revealSideways(scroller.firstElementChild!);

      expect(scroller.scrollLeft).toBe(300);
    });

    it('should leave a container alone that clips its content without scrolling', () => {
      const { scroller, list } = board(500, 600, 200);
      scroller.style.overflowX = 'hidden';

      revealSideways(list);

      expect(scroller.scrollLeft).toBe(0);
    });

    describe('on a page that overflows sideways', () => {
      const page = document.documentElement;

      beforeEach(() => {
        Object.defineProperty(document, 'scrollingElement', { configurable: true, value: page });
        stubSideways(page, 400, 1000);
      });

      afterEach(() => {
        document.body.style.overflowX = '';
        for (const property of ['clientWidth', 'scrollWidth', 'scrollLeft']) {
          Reflect.deleteProperty(page, property);
        }
        Reflect.deleteProperty(document, 'scrollingElement');
      });

      it('should scroll the page by what the scroller in it leaves', () => {
        const { scroller, list } = board(500, 600, 200);

        revealSideways(list);

        // The scroller shows it at 400..600 of the page, which shows 0..400
        expect([scroller.scrollLeft, page.scrollLeft]).toEqual([300, 200]);
      });

      it('should not scroll a page that hides what overflows', () => {
        document.body.style.overflowX = 'hidden';

        revealSideways(board(500, 600, 200).list);

        expect(page.scrollLeft).toBe(0);
      });
    });
  });

  it('should list the scroll containers around an element, nearest first', () => {
    const page = box(document.body, 0, 800, { scroller: true });
    const column = box(page, 0, 800, { scroller: true });
    const plain = box(column, 0, 800);
    const inset = box(plain, 0, 800, { tag: 'vdnd-virtual-viewport', insetTop: 10 });
    const list = box(inset, 0, 800);

    expect(scrollAncestors(list)).toEqual([inset, column, page]);
  });
});
