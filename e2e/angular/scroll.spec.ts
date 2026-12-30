import { test } from './fixture';
// vdnd-sortable-list has its rows in the view of a component of its own, the others in the view of
// the app: Angular checks them at different times.
const LISTS = [
  'vdnd-sortable-list',
  'vdnd-virtual-viewport',
  'vdnd-virtual-content',
  'vdndScrollable',
];
const OFFSET_LISTS = ['vdnd-virtual-viewport', 'vdnd-virtual-content'];
for (const kind of LISTS) {
  test(`brings a row ${kind} did not render to its top, rendered`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { render, show, topOf } = window.vdnd.scroll;
      await render(kind);
      expect(topOf(30)).to.equal(null);

      show(30);

      expect(topOf(30)).to.equal(0);
      expect(topOf(33)).to.equal(150);
    }, kind);
  });
}
for (const kind of LISTS) {
  // To focus it, say. The hooks of a service run before those of components
  test(`has the row of ${kind} in its place for the app's next render hooks`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect, afterNextRender, Injector, TestBed } = window.vdnd;
      const { state, render, scrollToIndex, topOf } = window.vdnd.scroll;
      await render(kind, { rowHeight: 70 });
      const tops: (number | null)[] = [];
      const look = (): unknown => tops.push(topOf(30));
      const lookInEachPhase = (injector: import('@angular/core').Injector): void => {
        const phases = { earlyRead: look, write: look, mixedReadWrite: look, read: look };
        afterNextRender(phases, { injector });
      };

      lookInEachPhase(TestBed.inject(Injector));
      scrollToIndex(30);
      lookInEachPhase(state.fixture!.debugElement.injector);
      TestBed.tick();

      expect(tops).to.deep.equal(Array(8).fill(0));
    }, kind);
  });
}
// Rows that measure their text and then write its width. More of them fit in than estimated
for (const kind of LISTS) {
  test(`runs each phase of the render hooks of the rows it renders in ${kind}`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { state, render, show, viewOf, rowAt, topOf, settle } = window.vdnd.scroll;
      await render(kind, { rowHeight: 30 });
      state.rowHooks = new Map();

      show(30);
      await settle();

      const shown = [...state.rowHooks]
        .filter(([row]) => row.isConnected)
        .map(([, handed]) => handed);
      expect(topOf(30)).to.equal(0);
      expect(shown.length).to.be.above(0);
      expect(shown).to.deep.equal(shown.map(() => ({ hook: 'read', effect: 'read' })));
      // Without errors when those rows leave again
      viewOf(rowAt(30)!).scrollTop = 0;
      await settle();
      expect(topOf(0)).to.equal(0);
    }, kind);
  });
}
// Other search results, shown from the top
for (const kind of LISTS) {
  test(`renders the new rows of ${kind} only where it goes`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { state, render, show, rowIds, topOf, settle } = window.vdnd.scroll;
      await render(kind);
      show(30);
      await settle();
      const rendered = new Set<string>();
      state.onRow = (id) => rendered.add(id);

      state.fixture!.componentInstance.rows.set(
        Array.from({ length: 60 }, (_, i) => `row-${100 + i}`),
      );
      show(0);

      expect([...rendered]).to.deep.equal(rowIds());
      expect(topOf(100)).to.equal(0);
    }, kind);
  });
}
// The app has put the list elsewhere since, and brings it back when it renders
for (const kind of LISTS) {
  test(`has the row of ${kind} in its place when a render hook goes back`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect, afterNextRender, TestBed } = window.vdnd;
      const { state, render, scrollToIndex, viewOf, rowAt, topOf } = window.vdnd.scroll;
      await render(kind, { rowHeight: 70 });
      const view = viewOf(rowAt(0)!);

      scrollToIndex(30);
      view.scrollTop = 0;
      afterNextRender(() => scrollToIndex(30), { injector: state.fixture!.debugElement.injector });
      TestBed.tick();

      expect(topOf(30)).to.equal(0);
    }, kind);
  });
}
// Below a header the app lays over the list, say
for (const kind of LISTS) {
  test(`leaves ${kind} where the app scrolls it on to from there`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { render, scrollToIndex, viewOf, rowAt, topOf, settle } = window.vdnd.scroll;
      await render(kind, { rowHeight: 50 });
      const view = viewOf(rowAt(0)!);

      scrollToIndex(30);
      view.scrollTop -= 20;
      await settle();

      expect(topOf(30)).to.equal(20);
    }, kind);
  });
}
// Rows it measures there move the one it was called for
for (const kind of LISTS) {
  test(`leaves ${kind} where the app scrolls it instead`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect, TestBed } = window.vdnd;
      const { render, scrollToIndex, viewOf, rowAt, topOf, settle } = window.vdnd.scroll;
      await render(kind, { rowHeight: 70 });
      const view = viewOf(rowAt(0)!);

      scrollToIndex(30);
      view.scrollTop = 700;
      TestBed.tick();

      expect(view.scrollTop).to.equal(700);
      expect(topOf(12)).not.to.equal(null);
      await settle();
      expect(view.scrollTop).to.equal(700);
    }, kind);
  });
}
for (const [kind, way, from, rowHeight] of LISTS.flatMap((kind) =>
  ['scrollTo()', 'scrollBy()', 'scrollTop'].flatMap((way) =>
    [
      [500, undefined],
      [2800, 70],
    ].map(([from, rowHeight]) => [kind, way, from as number, rowHeight] as const),
  ),
)) {
  // A chat that goes to its newest message, and then back to where the user left it
  test(`leaves ${kind} where a later ${way} takes it, with new rows (from ${from}, rows of ${rowHeight})`, async ({
    app,
  }) => {
    await app.evaluate(
      async ({ kind, way, from, rowHeight }) => {
        const { expect, TestBed } = window.vdnd;
        const { state, render, scrollToIndex, viewOf, rowAt, settle } = window.vdnd.scroll;
        await render(kind, { rowHeight });
        const lists = state.fixture!.componentInstance;
        const view = viewOf(rowAt(0)!);
        view.scrollTop = from;
        await settle();

        lists.rows.update((ids) => [...ids, 'row-60', 'row-61', 'row-62', 'row-63']);
        scrollToIndex(63);
        if (way === 'scrollTo()') lists.scrollTo(500);
        else if (way === 'scrollBy()') lists.scrollBy(-30);
        else view.scrollTop = 500;
        const { scrollTop } = view;
        TestBed.tick();

        expect(view.scrollTop).to.equal(scrollTop);
        await settle();
        expect(view.scrollTop).to.equal(scrollTop);
      },
      { kind, way, from, rowHeight },
    );
  });
}
for (const [kind, way] of [
  ...LISTS.map((kind) => [kind, 'scrollTo()'] as const),
  ['vdndScrollable', 'scrollBy() of its droppable'] as const,
]) {
  // As above, back to where it is, in an effect that runs before the list renders the new rows
  test(`leaves ${kind} where ${way} takes it before it renders`, async ({ app }) => {
    await app.evaluate(
      async ({ kind, way }) => {
        const { expect, TestBed } = window.vdnd;
        const { state, render, viewOf, rowAt, settle } = window.vdnd.scroll;
        await render(kind);
        const lists = state.fixture!.componentInstance;
        const view = viewOf(rowAt(0)!);
        lists.scrollTo(500);
        await settle();
        state.scrollsIn = 'an effect';
        state.thenDoes = () =>
          way === 'scrollTo()' ? lists.scrollTo(500) : lists.droppable()!.scrollBy(0);

        lists.rows.update((ids) => ['row-60', ...ids]);
        TestBed.tick();

        expect(view.scrollTop).to.equal(500);
        await settle();
        expect(view.scrollTop).to.equal(500);
      },
      { kind, way },
    );
  });
}
// A tab that goes to its newest message, and shows right after: where the user had left it
for (const kind of LISTS) {
  test(`goes to a row of ${kind} that shows right after`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect, TestBed } = window.vdnd;
      const { state, render, scrollToIndex, viewOf, rowAt, topOf, settle } = window.vdnd.scroll;
      await render(kind);
      viewOf(rowAt(0)!).scrollTop = 700;
      await settle();
      state.fixture!.nativeElement.style.display = 'none';
      await settle();

      scrollToIndex(59);
      state.fixture!.nativeElement.style.display = '';
      TestBed.tick();

      expect(topOf(59)).to.equal(150);
      await settle();
      expect(topOf(59)).to.equal(150);
    }, kind);
  });
}
for (const [kind, from, to] of OFFSET_LISTS.flatMap((kind) =>
  [
    [300, 100],
    [100, 300],
  ].map(([from, to]) => [kind, from, to] as const),
)) {
  // What is above the rows gets taller or shorter along with new ones
  test(`goes to a new row of ${kind} as what is above its rows changes (${from} to ${to})`, async ({
    app,
  }) => {
    await app.evaluate(
      async ({ kind, from, to }) => {
        const { expect } = window.vdnd;
        const { state, render, show, topOf, settle } = window.vdnd.scroll;
        await render(kind, { offset: from });
        const { rows, offset } = state.fixture!.componentInstance;

        rows.update((ids) => [...ids, 'row-60', 'row-61', 'row-62', 'row-63']);
        offset.set(to);
        show(63);

        expect(topOf(63)).to.equal(150);
        await settle();
        expect(topOf(63)).to.equal(150);
      },
      { kind, from, to },
    );
  });
}
// An app that checks the page by hand when its data changes. The list renders as it scrolls
for (const kind of LISTS) {
  test(`leaves ${kind} to the user once it went to a row (checked by hand)`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { state, render, scrollToIndex, viewOf, rowAt, topOf, settle } = window.vdnd.scroll;
      await render(kind, { rowHeight: 70 });
      const view = viewOf(rowAt(0)!);
      const page = state.fixture!.componentInstance;
      page.changeDetector.detach();

      scrollToIndex(30);
      await settle();
      expect(topOf(30)).to.equal(0);

      view.scrollTop = 500;
      await settle();
      page.changeDetector.detectChanges();
      await settle();
      expect(view.scrollTop).to.equal(500);
    }, kind);
  });
}
for (const kind of LISTS) {
  test(`renders where scrollTo() of ${kind} goes, checked by hand`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { state, render, topOf, settle } = window.vdnd.scroll;
      await render(kind);
      state.fixture!.componentInstance.changeDetector.detach();

      state.fixture!.componentInstance.scrollTo(1500);
      await settle();
      expect(topOf(30)).to.equal(0);

      state.fixture!.componentInstance.scrollTo(0);
      await settle();
      expect(topOf(0)).to.equal(0);
    }, kind);
  });
}
for (const kind of LISTS) {
  test(`brings a row of ${kind} below what covers its top`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { render, show, topOf } = window.vdnd.scroll;
      await render(kind, { covered: 40 });

      show(30);

      expect(topOf(30)).to.equal(40);
    }, kind);
  });
}
for (const kind of OFFSET_LISTS) {
  test(`counts what is above the rows of ${kind}`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { render, show, topOf } = window.vdnd.scroll;
      await render(kind, { covered: 40, offset: 120 });

      show(30);

      expect(topOf(30)).to.equal(40);
    }, kind);
  });
}
for (const kind of OFFSET_LISTS) {
  // "Load more" below the title of a page, and the first of the new rows
  test(`goes to a new row of ${kind} below what is above its rows`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { state, render, show, topOf } = window.vdnd.scroll;
      await render(kind, { offset: 300 });

      state.fixture!.componentInstance.rows.update((rows) => [
        ...rows,
        ...Array.from({ length: 20 }, (_, i) => `row-${60 + i}`),
      ]);
      show(60);

      expect(topOf(60)).to.equal(0);
    }, kind);
  });
}
for (const [kind, from, to, rowHeight] of OFFSET_LISTS.flatMap((kind) =>
  [
    [300, 100, 70],
    [100, 300, 70],
    [100, 300, undefined],
  ].map(([from, to, rowHeight]) => [kind, from as number, to as number, rowHeight] as const),
)) {
  // A banner in that title opens or closes. The browser reports its size later
  test(`goes to a row of ${kind} as what is above its rows changes (${from} to ${to}, rows of ${rowHeight})`, async ({
    app,
  }) => {
    await app.evaluate(
      async ({ kind, from, to, rowHeight }) => {
        const { expect } = window.vdnd;
        const { state, render, show, topOf, settle } = window.vdnd.scroll;
        await render(kind, { offset: from, rowHeight });

        state.fixture!.componentInstance.offset.set(to);
        show(30);

        expect(topOf(30)).to.equal(0);
        await settle();
        expect(topOf(30)).to.equal(0);
      },
      { kind, from, to, rowHeight },
    );
  });
}
// Taller than the list shows, and it pushes the rows after it down
for (const kind of LISTS) {
  test(`goes to a row of ${kind} below a dragged item's slot`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect, TestBed, DragStateService } = window.vdnd;
      const { render, show, topOf, settle } = window.vdnd.scroll;
      await render(kind);
      const element = document.createElement('div');
      const item = { draggableId: 'x', droppableId: 'other', element, height: 700, width: 100 };
      const drag = TestBed.inject(DragStateService);
      drag.startDrag(item, undefined, undefined, null, 'list', 5, 0);
      await settle();

      show(20);

      expect(topOf(20)).to.equal(0);
      await settle();
      expect(topOf(20)).to.equal(0);
    }, kind);
  });
}
for (const kind of LISTS) {
  test(`goes no further than the ends of ${kind}`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { render, show, topOf } = window.vdnd.scroll;
      await render(kind);

      show(59);
      expect(topOf(59)).to.equal(150);

      show(0);
      expect(topOf(0)).to.equal(0);
    }, kind);
  });
}
for (const [kind, rowHeight] of LISTS.flatMap((kind) =>
  [130, 30].map((rowHeight) => [kind, rowHeight] as const),
)) {
  // The rows rendered above the target turn out taller or shorter than estimated
  test(`goes by the heights the rows of ${kind} have (${rowHeight}px, not 50)`, async ({ app }) => {
    await app.evaluate(
      async ({ kind, rowHeight }) => {
        const { expect } = window.vdnd;
        const { render, show, topOf, settle } = window.vdnd.scroll;
        await render(kind, { rowHeight });

        show(30);
        expect(topOf(30)).to.equal(0);
        await settle();
        expect(topOf(30)).to.equal(0);

        show(59);
        await settle();
        expect(topOf(59)).to.equal(200 - rowHeight);
      },
      { kind, rowHeight },
    );
  });
}
// Measured, the rows make the list longer: it scrolls on to where it ended before
for (const kind of LISTS) {
  test(`brings a row near the end of ${kind} to its top`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { render, show, topOf, settle } = window.vdnd.scroll;
      await render(kind, { view: 600, rowHeight: 200 });

      show(55);
      expect(topOf(55)).to.equal(0);
      await settle();

      expect(topOf(55)).to.equal(0);
    }, kind);
  });
}
for (const [kind, offset] of [
  ...LISTS.map((kind) => [kind, 0] as const),
  ...OFFSET_LISTS.map((k) => [k, 700] as const),
]) {
  // The first call measures rows, which make the list longer
  test(`reaches the last row of ${kind} right after going to another (${offset}px above its rows)`, async ({
    app,
  }) => {
    await app.evaluate(
      async ({ kind, offset }) => {
        const { expect } = window.vdnd;
        const { render, show, topOf, settle } = window.vdnd.scroll;
        await render(kind, { view: 300, rowHeight: 200, offset });

        show(30);
        show(59);

        expect(topOf(59)).to.equal(100);
        await settle();
        expect(topOf(59)).to.equal(100);
      },
      { kind, offset },
    );
  });
}
// The rows it rendered first are still to be measured, as those of new items are
for (const kind of LISTS) {
  test(`reaches the last row of ${kind} right after the first render`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { renderFirst, scrollToIndex, topOf, settle } = window.vdnd.scroll;
      renderFirst(kind, { view: 300, rowHeight: 200 });

      scrollToIndex(59);
      await settle();

      expect(topOf(59)).to.equal(100);
    }, kind);
  });
}
for (const rowHeight of [50, 70]) {
  // A panel with a max-height, opened at its last row: before its rows rendered it had no height
  test(`reaches the last row of a list as tall as its rows right after the first render (${rowHeight}px)`, async ({
    app,
  }) => {
    await app.evaluate(async (rowHeight) => {
      const { expect } = window.vdnd;
      const { renderFirst, show, topOf, settle } = window.vdnd.scroll;
      renderFirst('vdnd-virtual-content', { view: 400, fitsRows: true, rowHeight });

      show(59);

      expect(topOf(59)).to.equal(400 - rowHeight);
      await settle();
      expect(topOf(59)).to.equal(400 - rowHeight);
    }, rowHeight);
  });
}
for (const kind of LISTS) {
  // A tab opened at its last row: it was created hidden, without a height
  test(`reaches the last row of ${kind} right after it is first shown`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { state, renderFirst, show, topOf, settle } = window.vdnd.scroll;
      renderFirst(kind, { view: 400, hidden: true, rowHeight: 70 });
      await settle();

      state.fixture!.nativeElement.style.display = '';
      show(59);

      expect(topOf(59)).to.equal(330);
      await settle();
      expect(topOf(59)).to.equal(330);
    }, kind);
  });
}
// "Loading" above the list while it scrolls to its top, and the answer in the same frame: the
// browser reports no other size
for (const kind of LISTS) {
  test(`fills ${kind} when it is as tall as before again right after`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect, TestBed } = window.vdnd;
      const { state, render, show, topOf, settle } = window.vdnd.scroll;
      await render(kind, { view: 600 });
      const { view } = state.fixture!.componentInstance;

      view.set(200);
      TestBed.tick();
      show(0);
      view.set(600);
      TestBed.tick();
      await settle();

      expect(topOf(11)).to.equal(550);
    }, kind);
  });
}
// An app that keeps a row in place when the list gets another size. Its observer is older than
// the list's, so the browser calls it first
for (const kind of LISTS) {
  test(`raises no error in a ResizeObserver callback (${kind})`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { state, render, scrollToIndex, viewOf, rowAt, topOf, settle } = window.vdnd.scroll;
      const errors: string[] = [];
      const onError = (event: ErrorEvent): void => {
        errors.push(event.message);
        event.preventDefault();
      };
      window.addEventListener('error', onError);
      const observer = new ResizeObserver(() => scrollToIndex(30));
      await render(kind);
      observer.observe(viewOf(rowAt(0)!));

      state.fixture!.componentInstance.view.set(400);
      await settle();
      observer.disconnect();
      window.removeEventListener('error', onError);

      expect(errors).to.deep.equal([]);
      expect(topOf(30)).to.equal(0);
      expect(topOf(37)).to.equal(350);
    }, kind);
  });
}
// In a tab the user has left: it can't scroll, and its rows may hold an editor
for (const kind of LISTS) {
  test(`keeps the rows of ${kind} while it is hidden`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { state, render, show, rowAt, settle } = window.vdnd.scroll;
      await render(kind);
      show(30);
      await settle();
      const row = rowAt(30);
      state.fixture!.nativeElement.style.display = 'none';
      await settle();

      show(0);
      await settle();

      expect(row).not.to.equal(null);
      expect(rowAt(30)).to.equal(row);
    }, kind);
  });
}
// The browser reports the size of the list after the app's animation frame, and then paints
test(`shows the rows scrollTo() goes to in the frame that first shows the list`, async ({
  app,
}) => {
  await app.evaluate(async () => {
    const { expect } = window.vdnd;
    const { state, renderFirst, topOf, settle } = window.vdnd.scroll;
    renderFirst('vdnd-sortable-list', { hidden: true });
    await settle();

    const painted = await new Promise<number | null>((resolve) =>
      requestAnimationFrame(() => {
        state.fixture!.nativeElement.style.display = '';
        state.fixture!.componentInstance.scrollTo(1500);
        // Told after the list's own observer
        new ResizeObserver((_entries, observer) => {
          observer.disconnect();
          resolve(topOf(30));
        }).observe(state.fixture!.nativeElement);
      }),
    );

    expect(painted).to.equal(0);
  });
});
for (const kind of LISTS) {
  test(`goes by fractional heights in ${kind}`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { render, scrollToIndex, topOf, settle } = window.vdnd.scroll;
      await render(kind, { rowHeight: 60.5 });

      scrollToIndex(30);
      await settle();

      // Browsers scroll by whole pixels
      expect(Math.abs(topOf(30)!)).to.be.below(1);
    }, kind);
  });
}
for (const kind of LISTS) {
  // As Bootstrap sets it on the page, and some apps on everything
  test(`does not wait for ${kind} to scroll smoothly`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { render, show, viewOf, rowAt, topOf } = window.vdnd.scroll;
      await render(kind);
      viewOf(rowAt(0)!).style.scrollBehavior = 'smooth';

      show(30);

      expect(topOf(30)).to.equal(0);
    }, kind);
  });
}
for (const [when, kind] of LISTS.flatMap((kind) =>
  ['an effect', 'ngOnInit', 'ngAfterViewInit'].map((when) => [when, kind] as const),
)) {
  test(`called in ${when} before ${kind} has rendered, scrolls after that`, async ({ app }) => {
    await app.evaluate(
      async ({ when, kind }) => {
        const { expect } = window.vdnd;
        const { state, render, topOf } = window.vdnd.scroll;
        state.scrollsIn = when;

        await render(kind, { rowHeight: 60 });

        expect(topOf(30)).to.equal(0);
      },
      { when, kind },
    );
  });
}
for (const [kind, change] of LISTS.flatMap((kind) =>
  ['its first rows', 'other rows', 'another height'].map((change) => [kind, change] as const),
)) {
  // A render hook of a service or of a component next to the list runs before the list's own
  test(`goes where the last call says (${kind} with ${change})`, async ({ app }) => {
    await app.evaluate(
      async ({ kind, change }) => {
        const { expect, afterNextRender, Injector, TestBed } = window.vdnd;
        const { state, renderFirst, render, scrollToIndex, topOf, settle } = window.vdnd.scroll;
        if (change !== 'its first rows') await render(kind);
        state.scrollsIn = 'an effect';

        afterNextRender(() => scrollToIndex(50), { injector: TestBed.inject(Injector) });
        if (change === 'its first rows') renderFirst(kind);
        const lists = state.fixture!.componentInstance;
        if (change === 'other rows') lists.rows.update((rows) => ['new', ...rows]);
        if (change === 'another height') {
          lists.estimate.set(40);
          lists.rowHeight.set(40);
        }
        await settle();

        expect(topOf(change === 'other rows' ? 49 : 50)).to.equal(0);
      },
      { kind, change },
    );
  });
}
for (const [kind, measured] of LISTS.flatMap((kind) =>
  [false, true].map((measured) => [kind, measured] as const),
)) {
  // A chat that goes to its newest message
  test(`goes to a row that has just come in in ${kind} (measured: ${measured})`, async ({
    app,
  }) => {
    await app.evaluate(
      async ({ kind, measured }) => {
        const { expect, TestBed } = window.vdnd;
        const { state, render, topOf, settle } = window.vdnd.scroll;
        await render(kind, measured ? { rowHeight: 70 } : {});
        state.scrollsIn = 'an effect';
        state.scrollsTo = 63;

        state.fixture!.componentInstance.rows.update((rows) => [
          ...rows,
          ...['row-60', 'row-61', 'row-62', 'row-63'],
        ]);
        TestBed.tick();

        const top = measured ? 130 : 150;
        expect(topOf(63)).to.equal(top);
        await settle();
        expect(topOf(63)).to.equal(top);
      },
      { kind, measured },
    );
  });
}
// The user has scrolled on in between
for (const kind of LISTS) {
  test(`goes back to the row ${kind} was at, with new rows`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect, TestBed } = window.vdnd;
      const { state, render, show, viewOf, rowAt, topOf, settle } = window.vdnd.scroll;
      await render(kind);
      show(30);
      await settle();
      viewOf(rowAt(30)!).scrollTop = 0;
      await settle();
      state.scrollsIn = 'an effect';

      state.fixture!.componentInstance.rows.update((rows) => [...rows, 'row-60']);
      TestBed.tick();

      expect(topOf(30)).to.equal(0);
    }, kind);
  });
}
for (const [kind, measured] of LISTS.flatMap((kind) =>
  [false, true].map((measured) => [kind, measured] as const),
)) {
  // Right after the app has changed its items: the list still renders the old ones
  test(`goes by the items ${kind} renders next (measured: ${measured})`, async ({ app }) => {
    await app.evaluate(
      async ({ kind, measured }) => {
        const { expect } = window.vdnd;
        const { state, render, show, topOf, settle } = window.vdnd.scroll;
        await render(kind, measured ? { rowHeight: 70 } : {});
        const { rows } = state.fixture!.componentInstance;
        const rowHeight = measured ? 70 : 50;

        rows.update((ids) => [...ids, 'row-60', 'row-61', 'row-62', 'row-63']);
        show(63);
        expect(topOf(63)).to.equal(200 - rowHeight);

        // Too few to stay there: the browser moves the list to its end
        rows.update((ids) => ids.slice(0, 10));
        show(8);
        expect(topOf(8)).to.equal(200 - 2 * rowHeight);
        await settle();
        expect(topOf(8)).to.equal(200 - 2 * rowHeight);
      },
      { kind, measured },
    );
  });
}
// As a test of an app does, with fixture.detectChanges()
for (const kind of LISTS) {
  test(`goes to and fro between rows of ${kind}, with a render after each`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { render, show, topOf } = window.vdnd.scroll;
      await render(kind, { rowHeight: 70 });

      for (const index of [0, 30, 0, 30, 0, 30]) {
        show(index);

        expect(topOf(index)).to.equal(0);
      }
    }, kind);
  });
}
// A chat at its newest message, which gets the next one in code that also has Angular render
for (const kind of LISTS) {
  test(`goes by the items ${kind} renders later, right after a render`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { state, render, scrollToIndex, show, topOf, settle } = window.vdnd.scroll;
      await render(kind);
      show(59);

      state.fixture!.componentInstance.rows.update((ids) => [...ids, 'row-60']);
      scrollToIndex(60);
      await settle();

      expect(topOf(60)).to.equal(150);
    }, kind);
  });
}
// A chat that shows its newest message, and gets the next one as it renders
for (const kind of LISTS) {
  test(`goes by the items a render hook hands ${kind}, too`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect, afterNextRender, TestBed } = window.vdnd;
      const { state, render, scrollToIndex, topOf } = window.vdnd.scroll;
      await render(kind);
      const { rows } = state.fixture!.componentInstance;

      for (const time of ['first', 'second']) {
        rows.update((ids) => ids.slice(0, 60));
        scrollToIndex(59);
        afterNextRender(
          () => {
            rows.update((ids) => [...ids, 'row-60', 'row-61']);
            scrollToIndex(61);
          },
          { injector: state.fixture!.debugElement.injector },
        );
        TestBed.tick();

        expect(topOf(61), time).to.equal(150);
      }
    }, kind);
  });
}
test(`goes by the heights of rows in a dialog that is zooming in`, async ({ app }) => {
  await app.evaluate(async () => {
    const { expect } = window.vdnd;
    const { state, render, scrollToIndex, topOf, settle } = window.vdnd.scroll;
    await render('vdnd-sortable-list', { rowHeight: 130 });
    state.fixture!.nativeElement.style.transform = 'scale(0.5)';

    scrollToIndex(30);
    await settle();

    expect(topOf(30)).to.equal(0);
  });
});
for (const [kind, measured] of LISTS.flatMap((kind) =>
  [false, true].map((measured) => [kind, measured] as const),
)) {
  // An app that keeps its place in the list while it makes the rows higher or lower
  test(`goes by the new height of the rows before ${kind} renders them (measured: ${measured})`, async ({
    app,
  }) => {
    await app.evaluate(
      async ({ kind, measured }) => {
        const { expect, TestBed } = window.vdnd;
        const { state, render, topOf, settle } = window.vdnd.scroll;
        await render(kind, measured ? { rowHeight: 50 } : {});
        const lists = state.fixture!.componentInstance;

        for (const height of [20, 90]) {
          state.scrollsIn = 'an effect';
          lists.estimate.set(height);
          lists.rowHeight.set(height);
          TestBed.tick();
          state.scrollsIn = '';

          expect(topOf(30)).to.equal(0);
          await settle();
          expect(topOf(30)).to.equal(0);
        }
      },
      { kind, measured },
    );
  });
}
// The rows it did not measure yet have the estimated height, where the list is already
for (const kind of LISTS) {
  test(`shows the row of ${kind} again when a hook asks for it in new items`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect, afterRenderEffect, TestBed } = window.vdnd;
      const { state, render, scrollToIndex, show, topOf, settle } = window.vdnd.scroll;
      await render(kind, { rowHeight: 50 });
      show(30);
      const { rows, rowHeight } = state.fixture!.componentInstance;
      afterRenderEffect(
        () => {
          rows();
          scrollToIndex(30);
        },
        { injector: state.fixture!.debugElement.injector },
      );
      await settle();

      rowHeight.set(70);
      rows.set(Array.from({ length: 60 }, (_, i) => `row-${100 + i}`));
      TestBed.tick();

      expect(topOf(130)).to.equal(0);
    }, kind);
  });
}
for (const [index, kind, from, to] of LISTS.flatMap((kind) =>
  [
    [30, 70, 40],
    [30, 40, 70],
    [59, 40, 70],
  ].map(([index, from, to]) => [index, kind, from, to] as const),
)) {
  // The user switches to compact rows, or back, and the app stays at the match it found: by the
  // heights it knows, the list is there already
  test(`shows row ${index} of ${kind} again when a hook asks for it as the rows change (${from} to ${to})`, async ({
    app,
  }) => {
    await app.evaluate(
      async ({ index, kind, from, to }) => {
        const { expect, afterNextRender, TestBed } = window.vdnd;
        const { state, render, scrollToIndex, show, topOf, settle } = window.vdnd.scroll;
        await render(kind, { rowHeight: from });
        show(index);
        await settle();
        const top = index === 59 ? 200 - to : 0;

        state.fixture!.componentInstance.rowHeight.set(to);
        afterNextRender(() => scrollToIndex(index), {
          injector: state.fixture!.debugElement.injector,
        });
        TestBed.tick();

        expect(topOf(index)).to.equal(top);
        await settle();
        expect(topOf(index)).to.equal(top);
      },
      { index, kind, from, to },
    );
  });
}
for (const [kind, from, to] of OFFSET_LISTS.flatMap((kind) =>
  [
    [0, 120],
    [120, 0],
  ].map(([from, to]) => [kind, from, to] as const),
)) {
  test(`shows the row of ${kind} again when a hook asks for it as what is above changes (${from} to ${to})`, async ({
    app,
  }) => {
    await app.evaluate(
      async ({ kind, from, to }) => {
        const { expect, afterNextRender, TestBed } = window.vdnd;
        const { state, render, scrollToIndex, show, topOf, settle } = window.vdnd.scroll;
        await render(kind, { offset: from });
        show(30);
        await settle();

        state.fixture!.componentInstance.offset.set(to);
        afterNextRender(() => scrollToIndex(30), {
          injector: state.fixture!.debugElement.injector,
        });
        TestBed.tick();

        expect(topOf(30)).to.equal(0);
        await settle();
        expect(topOf(30)).to.equal(0);
      },
      { kind, from, to },
    );
  });
}
for (const [kind, what] of [
  ...LISTS.map((kind) => [kind, 'rowHeight'] as const),
  ...OFFSET_LISTS.map((kind) => [kind, 'offset'] as const),
]) {
  // Nothing else has Angular render the list again there
  test(`shows the row of ${kind} again when a hook asks for it as the ${what} changes, checked by hand`, async ({
    app,
  }) => {
    await app.evaluate(
      async ({ kind, what }) => {
        const { expect, afterNextRender, TestBed } = window.vdnd;
        const { state, render, scrollToIndex, show, topOf, settle } = window.vdnd.scroll;
        await render(kind, { rowHeight: 70 });
        show(30);
        await settle();
        const page = state.fixture!.componentInstance;
        page.changeDetector.detach();

        page[what].set(100);
        page.changeDetector.detectChanges();
        afterNextRender(() => scrollToIndex(30), {
          injector: state.fixture!.debugElement.injector,
        });
        TestBed.tick();

        expect(topOf(30)).to.equal(0);
        await settle();
        expect(topOf(30)).to.equal(0);
      },
      { kind, what },
    );
  });
}
for (const [index, kind] of LISTS.flatMap((kind) =>
  [30, 59].map((index) => [index, kind] as const),
)) {
  // As above, but the browser has told the list the new heights before the hook asks. The end of
  // the list is further down by them
  test(`shows row ${index} of ${kind} again by the heights reported since, checked by hand`, async ({
    app,
  }) => {
    await app.evaluate(
      async ({ index, kind }) => {
        const { expect, afterNextRender, TestBed } = window.vdnd;
        const { state, render, scrollToIndex, show, topOf, settle } = window.vdnd.scroll;
        await render(kind, { rowHeight: 70 });
        show(index);
        await settle();
        const page = state.fixture!.componentInstance;
        page.changeDetector.detach();
        const top = index === 59 ? 100 : 0;

        page.rowHeight.set(100);
        page.changeDetector.detectChanges();
        await settle();
        afterNextRender(() => scrollToIndex(index), {
          injector: state.fixture!.debugElement.injector,
        });
        TestBed.tick();

        expect(topOf(index)).to.equal(top);
        await settle();
        expect(topOf(index)).to.equal(top);
      },
      { index, kind },
    );
  });
}
for (const [kind, what] of LISTS.flatMap((kind) =>
  (['rows', 'row heights'] as const).map((what) => [kind, what] as const),
)) {
  // The app goes to the chosen row whenever the rows change, and to the top for a new filter. The
  // rows it shows, measured then, move the chosen one below them
  test(`leaves ${kind} where a later hook scrolls it as the ${what} change`, async ({ app }) => {
    await app.evaluate(
      async ({ kind, what }) => {
        const { expect, afterNextRender, TestBed } = window.vdnd;
        const { state, render, scrollToIndex, show, viewOf, rowAt, topOf, settle } =
          window.vdnd.scroll;
        await render(kind, { rowHeight: 70 });
        show(20);
        await settle();
        const view = viewOf(rowAt(20)!);
        const { injector } = state.fixture!.debugElement;
        const { rows, rowHeight } = state.fixture!.componentInstance;

        if (what === 'rows') rows.set(Array.from({ length: 60 }, (_, i) => `row-${100 + i}`));
        else rowHeight.set(40);
        afterNextRender(() => scrollToIndex(30), { injector });
        afterNextRender(() => (view.scrollTop = 0), { injector });
        TestBed.tick();
        await settle();

        expect(view.scrollTop).to.equal(0);
        expect(topOf(what === 'rows' ? 100 : 0)).to.equal(0);
      },
      { kind, what },
    );
  });
}
// The app asked for the row in one render, not for whatever is there in the next
for (const kind of LISTS) {
  test(`leaves ${kind} in place as its items change after a hook asked`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect, afterNextRender, TestBed } = window.vdnd;
      const { state, render, scrollToIndex, show, viewOf, rowAt, settle } = window.vdnd.scroll;
      await render(kind, { rowHeight: 70 });
      show(30);
      await settle();
      const view = viewOf(rowAt(30)!);
      const { scrollTop } = view;
      afterNextRender(() => scrollToIndex(30), { injector: state.fixture!.debugElement.injector });
      TestBed.tick();
      await Promise.resolve();

      // Row 15 was never in view: the list has only an estimate of its height
      state.fixture!.componentInstance.rows.update((rows) => rows.filter((id) => id !== 'row-15'));
      await settle();

      expect(view.scrollTop).to.equal(scrollTop);
    }, kind);
  });
}
for (const [kind, mode] of LISTS.flatMap((kind) =>
  ['in view', 'after another row', 'scrolled on from there', 'hidden'].map(
    (state) => [kind, state] as const,
  ),
)) {
  // "Always show the newest message": each render asks for the same again
  test(`called after every render, lets the page come to rest (${kind}, ${mode})`, async ({
    app,
  }) => {
    await app.evaluate(
      async ({ kind, mode }) => {
        const { expect, afterEveryRender } = window.vdnd;
        const { state, render, scrollToIndex, viewOf, rowAt, topOf, settle } = window.vdnd.scroll;
        await render(kind, { rowHeight: 70 });
        const view = viewOf(rowAt(0)!);
        if (mode === 'hidden') state.fixture!.nativeElement.style.display = 'none';
        afterEveryRender(
          () => {
            if (mode === 'after another row') scrollToIndex(5);
            scrollToIndex(30);
            if (mode === 'scrolled on from there') view.scrollTop -= 10;
          },
          { injector: state.fixture!.debugElement.injector },
        );

        // Angular gives up with an error on a page that asks for one render after the other
        await settle();

        if (mode === 'hidden') expect(view.scrollTop).to.equal(0);
        else expect(topOf(30)).to.equal(mode === 'scrolled on from there' ? 10 : 0);
      },
      { kind, mode },
    );
  });
}
for (const phase of ['earlyRead', 'write', 'mixedReadWrite', 'read']) {
  test(`lets the page come to rest when it is called in ${phase} after every render`, async ({
    app,
  }) => {
    await app.evaluate(async (phase) => {
      const { expect, afterEveryRender, Injector, TestBed } = window.vdnd;
      const { render, scrollToIndex, show, viewOf, rowAt, topOf, settle } = window.vdnd.scroll;
      await render('vdnd-sortable-list', { rowHeight: 70 });
      const view = viewOf(rowAt(0)!);
      show(10);
      const show30 = (): void => {
        scrollToIndex(5);
        scrollToIndex(30);
        view.scrollTop -= 10;
      };
      afterEveryRender({ [phase]: show30 }, { injector: TestBed.inject(Injector) });

      await settle();

      expect(topOf(30)).to.equal(10);
    }, phase);
  });
}
for (const kind of LISTS) {
  test(`has a page that asks for the row ${kind} shows rendered once`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect, afterNextRender, afterEveryRender, Injector, TestBed } = window.vdnd;
      const { state, render, scrollToIndex, settle } = window.vdnd.scroll;
      await render(kind, { rowHeight: 70 });
      let calls = 0;
      const askAgain = () => {
        calls++;
        scrollToIndex(59);
      };
      afterEveryRender(askAgain, { injector: state.fixture!.debugElement.injector });
      await settle();
      calls = 0;

      // Something else on the page
      afterNextRender(() => undefined, { injector: TestBed.inject(Injector) });
      TestBed.tick();

      expect(calls).to.equal(1);
    }, kind);
  });
}
for (const phase of ['earlyRead', 'write', 'mixedReadWrite', 'read']) {
  // The hook of a service, or of a component that shows the list later
  test(`lets the page come to rest when a hook from before the list asks for a row in ${phase}`, async ({
    app,
  }) => {
    await app.evaluate(async (phase) => {
      const { expect, afterNextRender, afterEveryRender, Injector, TestBed } = window.vdnd;
      const { state, render, scrollToIndex, topOf } = window.vdnd.scroll;
      let calls = 0;
      const showLast = () => {
        calls++;
        if (state.fixture?.componentInstance.list()) scrollToIndex(59);
      };
      afterEveryRender({ [phase]: showLast }, { injector: TestBed.inject(Injector) });
      await render('vdnd-sortable-list', { rowHeight: 70 });
      expect(topOf(59)).to.equal(130);
      calls = 0;

      afterNextRender(() => undefined, { injector: TestBed.inject(Injector) });
      TestBed.tick();

      expect(calls).to.equal(1);
      expect(topOf(59)).to.equal(130);
    }, phase);
  });
}
// Two logs that show their newest line, and a click in one of them
for (const kind of LISTS) {
  test(`lets a page with two of ${kind} come to rest, too`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect, afterEveryRender, Injector, TestBed } = window.vdnd;
      const { state, render, scrollToIndex, topOf, settle } = window.vdnd.scroll;
      await render(kind);
      const other = state.fixture!.componentInstance;
      await render(kind);
      const showLast = (): void => {
        other.list().scrollToIndex(59);
        scrollToIndex(59);
      };
      afterEveryRender(showLast, { injector: TestBed.inject(Injector) });
      await settle();

      other.list().scrollToIndex(5);
      await settle();

      expect(topOf(59)).to.equal(150);
    }, kind);
  });
}
// An app that shows a list only in the browser, or gets its rows there, and checks itself by hand
for (const kind of LISTS) {
  test(`goes to a row of ${kind} as a render hook shows the list`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect, afterNextRender, TestBed } = window.vdnd;
      const { state, show, topOf, settle, Lists } = window.vdnd.scroll;
      state.scrollsIn = 'an effect';
      state.fixture = TestBed.createComponent(Lists);
      const { componentInstance: lists, debugElement } = state.fixture!;
      state.fixture!.autoDetectChanges();
      const showInHook = (change: () => void): void => {
        afterNextRender(
          () => {
            change();
            lists.changeDetector.detectChanges();
          },
          { injector: debugElement.injector },
        );
        TestBed.tick();
      };

      showInHook(() => lists.kind.set(kind));
      await settle();
      expect(topOf(30)).to.equal(0);

      state.scrollsTo = 40;
      showInHook(() => lists.rows.update((rows) => [...rows, 'row-60']));
      await settle();
      expect(topOf(40)).to.equal(0);

      show(20);
      expect(topOf(20)).to.equal(0);
    }, kind);
  });
}
// Such as a ticker
for (const kind of LISTS) {
  test(`lets the page come to rest when each render scrolls ${kind} on`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect, afterEveryRender } = window.vdnd;
      const { state, render, show, viewOf, rowAt, topOf } = window.vdnd.scroll;
      await render(kind);
      const view = viewOf(rowAt(0)!);
      afterEveryRender(() => (view.scrollTop += 1), {
        injector: state.fixture!.debugElement.injector,
      });

      show(30);

      expect(view.scrollTop).to.be.above(1500);
      expect(topOf(31)).not.to.equal(null);
    }, kind);
  });
}
for (const kind of LISTS) {
  test(`called in an effect, runs again only for what it reads (${kind})`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect, signal, effect } = window.vdnd;
      const { state, render, scrollToIndex, viewOf, rowAt, topOf, settle } = window.vdnd.scroll;
      await render(kind, { rowHeight: 60 });
      const target = signal(30);
      effect(() => scrollToIndex(target()), { injector: state.fixture!.debugElement.injector });
      await settle();
      expect(topOf(30)).to.equal(0);

      // The user scrolls away, and rows with other heights come in
      const view = viewOf(rowAt(30)!);
      view.scrollTop = 600;
      await settle();

      expect(view.scrollTop).to.equal(600);
    }, kind);
  });
}
test(`leaves scrollTo() of the container out of what an effect reads, too`, async ({ app }) => {
  await app.evaluate(async () => {
    const { expect, signal, effect } = window.vdnd;
    const { state, render, topOf, settle } = window.vdnd.scroll;
    await render('vdndScrollable');
    const target = signal(1500);
    const container = state.fixture!.componentInstance.containers().at(-1)!;
    effect(() => container.scrollTo({ top: target() }), {
      injector: state.fixture!.debugElement.injector,
    });
    await settle();
    expect(topOf(30)).to.equal(0);

    container.nativeElement.scrollTop = 600;
    state.fixture!.componentInstance.view.set(300);
    await settle();

    expect(topOf(12)).to.equal(0);
  });
});
for (const [kind, rowHeight, row] of LISTS.flatMap((kind) =>
  [
    [50, 'row-40'],
    [70, 'row-40'],
    [30, 'row-47'],
  ].map(([rowHeight, row]) => [kind, rowHeight as number, row] as const),
)) {
  // More of the lower rows fit in than estimated: row-47 comes in once the others are measured
  test(`can be called by a row while ${kind} renders it (rows of ${rowHeight}px, not 50, by ${row})`, async ({
    app,
  }) => {
    await app.evaluate(
      async ({ kind, rowHeight, row }) => {
        const { expect } = window.vdnd;
        const { state, render, scrollToIndex, rowIds, topOf, settle } = window.vdnd.scroll;
        await render(kind, { rowHeight });
        state.onRow = (id) => {
          if (id !== row) return;
          state.onRow = () => undefined;
          scrollToIndex(10);
        };

        scrollToIndex(38);
        await settle();

        expect(topOf(10)).to.equal(0);
        expect(rowIds()).to.deep.equal(rowIds().map((_, i) => `row-${7 + i}`));
      },
      { kind, rowHeight, row },
    );
  });
}
test(`has the rows of both there after the next render`, async ({ app }) => {
  await app.evaluate(async () => {
    const { expect, TestBed } = window.vdnd;
    const { settle, twoLists } = window.vdnd.scroll;
    const { page, shown } = twoLists();
    page.autoDetectChanges();
    await settle();
    const [first, second] = page.componentInstance.lists();

    second.scrollToIndex(30);
    TestBed.tick();
    expect(shown()).to.deep.equal(['second-30', 'second-31', 'second-32', 'second-33']);

    first.scrollToIndex(58);
    TestBed.tick();
    expect(shown()).to.deep.equal(['first-58', 'first-59', 'second-0', 'second-1']);
  });
});
// "Move to Done": what is above that list gets shorter
test(`goes to a row moved in from the list above`, async ({ app }) => {
  await app.evaluate(async () => {
    const { expect, TestBed } = window.vdnd;
    const { settle, twoLists } = window.vdnd.scroll;
    const { page, shown } = twoLists();
    page.autoDetectChanges();
    await settle();
    const { first, second, lists } = page.componentInstance;

    first.update((ids) => ids.filter((id) => id !== 'first-1'));
    second.update((ids) => [...ids.slice(0, 10), 'first-1', ...ids.slice(10)]);
    lists()[1].scrollToIndex(10);
    TestBed.tick();

    expect(shown()).to.deep.equal(['first-1', 'second-10', 'second-11', 'second-12']);
  });
});
test(`goes where the last call says, in whichever list`, async ({ app }) => {
  await app.evaluate(async () => {
    const { expect, TestBed } = window.vdnd;
    const { settle, twoLists } = window.vdnd.scroll;
    const { page, shown } = twoLists();
    page.autoDetectChanges();
    await settle();
    const { first, second, lists } = page.componentInstance;

    first.update((ids) => [...ids, 'first-60']);
    second.update((ids) => [...ids, 'second-60']);
    lists()[1].scrollToIndex(60);
    lists()[0].scrollToIndex(30);
    TestBed.tick();
    expect(shown()).to.deep.equal(['first-30', 'first-31', 'first-32', 'first-33']);

    first.update((ids) => ids.slice(1));
    lists()[0].scrollToIndex(40);
    lists()[1].scrollToIndex(20);
    TestBed.tick();
    expect(shown()).to.deep.equal(['second-20', 'second-21', 'second-22', 'second-23']);
  });
});
test(`has the rows of the other one there when the app checks that by hand`, async ({ app }) => {
  await app.evaluate(async () => {
    const { expect } = window.vdnd;
    const { settle, twoLists } = window.vdnd.scroll;
    const { page, shown } = twoLists();
    page.componentInstance.second.set(['second-0', 'second-1']);
    page.autoDetectChanges();
    await settle();
    const [first, second] = page.componentInstance.sections();
    first.changeDetector.detach();

    second.list().scrollToIndex(0);
    await settle();

    expect(shown()).to.deep.equal(['first-58', 'first-59', 'second-0', 'second-1']);
  });
});
for (const when of ['once', 'after every render']) {
  // Such as one that the app checks by hand, or adds to its views later
  test(`waits for a page that has yet to render (called ${when})`, async ({ app }) => {
    await app.evaluate(async (when) => {
      const { expect, afterEveryRender, Injector, TestBed } = window.vdnd;
      const { twoLists } = window.vdnd.scroll;
      const { page, shown } = twoLists();
      const { changeDetector, lists } = page.componentInstance;
      const show30 = (): void => lists()[1].scrollToIndex(30);
      changeDetector.detach();
      if (when === 'once') show30();
      else afterEveryRender(show30, { injector: TestBed.inject(Injector) });
      TestBed.tick();
      expect(shown()).to.deep.equal([]);

      changeDetector.detectChanges();
      TestBed.tick();

      expect(shown()).to.deep.equal(['second-30', 'second-31', 'second-32', 'second-33']);
    }, when);
  });
}
test(`does nothing for a page that is gone before it rendered`, async ({ app }) => {
  await app.evaluate(async () => {
    const { expect } = window.vdnd;
    const { twoLists } = window.vdnd.scroll;
    const { page } = twoLists();
    const [first] = page.componentInstance.lists();
    page.destroy();

    expect(() => first.scrollToIndex(30)).not.to.throw();
  });
});
test(`goes to a row before it has its element`, async ({ app }) => {
  await app.evaluate(async () => {
    const { expect } = window.vdnd;
    const { settle, ownScroll } = window.vdnd.scroll;
    const { page, isShown } = ownScroll();
    page.componentInstance.first = () => page.componentInstance.list().scrollToIndex(30);
    page.autoDetectChanges();
    await settle();

    expect(isShown(30)).to.equal(true);
  });
});
for (const way of ['told', 'at once', 'later']) {
  test(`goes to a new row (scrolls: ${way})`, async ({ app }) => {
    await app.evaluate(async (way) => {
      const { expect } = window.vdnd;
      const { settle, ownScroll } = window.vdnd.scroll;
      const { page, own, isShown } = ownScroll();
      page.autoDetectChanges();
      await settle();
      own.way = way;
      const { rows, list } = page.componentInstance;

      rows.update((ids) => [...ids, 'row-60', 'row-61', 'row-62', 'row-63']);
      list().scrollToIndex(60);
      await settle();

      expect(isShown(60)).to.equal(true);
    }, way);
  });
}
test(`has the row there after the next render once scrollTo() has told its position`, async ({
  app,
}) => {
  await app.evaluate(async () => {
    const { expect, TestBed } = window.vdnd;
    const { settle, ownScroll } = window.vdnd.scroll;
    const { page, own, isShown } = ownScroll();
    page.autoDetectChanges();
    await settle();
    own.way = 'told';

    page.componentInstance.list().scrollToIndex(30);
    TestBed.tick();

    expect(isShown(30)).to.equal(true);
  });
});
test(`stays where a later scroll takes it`, async ({ app }) => {
  await app.evaluate(async () => {
    const { expect } = window.vdnd;
    const { settle, ownScroll } = window.vdnd.scroll;
    const { page, own, isShown } = ownScroll();
    page.autoDetectChanges();
    await settle();
    const { rows, list } = page.componentInstance;

    rows.update((ids) => [...ids, 'row-60', 'row-61', 'row-62', 'row-63']);
    list().scrollToIndex(60);
    own.scrollTo({ top: 500 });
    await settle();

    expect(isShown(10)).to.equal(true);
  });
});
for (const [kind, way, call] of LISTS.flatMap((kind) =>
  ['up', 'down'].flatMap((direction) =>
    ['scrollToIndex()', 'scrollTo()'].map((call) => [kind, direction, call] as const),
  ),
)) {
  test(`goes where a row that leaves ${kind} sends it (scrolled ${way}, by ${call})`, async ({
    app,
  }) => {
    await app.evaluate(
      async ({ kind, way, call }) => {
        const { expect, TestBed } = window.vdnd;
        const { state, render, scrollToIndex, show, viewOf, rowAt, rowIds, topOf, settle } =
          window.vdnd.scroll;
        await render(kind);
        show(30);
        const view = viewOf(rowAt(30)!);
        const leaving = way === 'up' ? rowIds().at(-1)! : rowIds()[0];
        const lists = state.fixture!.componentInstance;
        lists.editing.set(leaving);
        TestBed.tick();
        let calls = 0;
        const close = () => {
          calls++;
          if (call === 'scrollToIndex()') scrollToIndex(0);
          else lists.scrollTo(0);
        };
        state.onRowGone = (id) => {
          if (id === `editor of ${leaving}`) close();
        };

        view.scrollTop += way === 'up' ? -100 : 100;
        await settle();

        expect(calls).to.equal(1);
        expect(topOf(0)).to.equal(0);
        expect(rowIds()).to.deep.equal(rowIds().map((_, i) => `row-${i}`));
        // And the list lives on
        view.scrollTop = 1500;
        await settle();
        expect(topOf(30)).to.equal(0);
        expect(rowIds()).to.deep.equal(rowIds().map((_, i) => `row-${27 + i}`));
      },
      { kind, way, call },
    );
  });
}
// "Save and edit the next one": the editor that closes scrolls the list while Angular checks
// the rows, and those after it are still to come
for (const kind of LISTS) {
  test(`leaves no row of ${kind} out when one scrolls it as it changes`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect, TestBed } = window.vdnd;
      const { state, render, scrollToIndex, show, rowAt, topOf, settle } = window.vdnd.scroll;
      await render(kind);
      show(30);
      const { editing } = state.fixture!.componentInstance;
      editing.set('row-31');
      TestBed.tick();
      state.onRowGone = (id) => {
        if (id === 'editor of row-31') scrollToIndex(32);
      };

      editing.set('row-32');
      await settle();

      expect(topOf(32)).to.equal(0);
      expect(rowAt(32)!.querySelector('[data-editor]')).not.to.equal(null);
    }, kind);
  });
}
for (const [caller, kind] of LISTS.flatMap((kind) =>
  ['the first row', 'an editor in the first row', 'an editor in the last row'].map(
    (caller) => [caller, kind] as const,
  ),
)) {
  // The user leaves the page with an editor open. Angular is destroying the rows when it closes:
  // it would never destroy those that render then, or what is below the list
  test(`can be called by ${caller} of ${kind} while its page is destroyed`, async ({ app }) => {
    await app.evaluate(
      async ({ caller, kind }) => {
        const { expect, TestBed } = window.vdnd;
        const { state, render, scrollToIndex, show, rowIds } = window.vdnd.scroll;
        await render(kind);
        show(30);
        const rows = rowIds();
        const row = caller.includes('last') ? rows.at(-1)! : rows[0];
        state.fixture!.componentInstance.editing.set(row);
        TestBed.tick();
        const rendered: string[] = [];
        state.onRow = (id) => rendered.push(id);
        const destroyed: string[] = [];
        state.onRowGone = (id) => {
          destroyed.push(id);
          if (id === (caller.includes('editor') ? `editor of ${row}` : row)) scrollToIndex(0);
        };

        state.fixture!.destroy();

        expect(rendered).to.deep.equal([]);
        expect(destroyed.sort()).to.deep.equal(
          [...rows, `editor of ${row}`, 'below the list'].sort(),
        );
      },
      { caller, kind },
    );
  });
}
for (const kind of LISTS) {
  test(`renders nothing in ${kind} once its page is gone`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect, TestBed } = window.vdnd;
      const { state, render } = window.vdnd.scroll;
      await render(kind);
      const list = state.fixture!.componentInstance.list();
      const rendered: string[] = [];
      state.onRow = (id) => rendered.push(id);

      list.scrollToIndex(20);
      list.scrollToIndex(30);
      state.fixture!.destroy();
      TestBed.tick();
      list.scrollToIndex(40);
      TestBed.tick();

      expect(rendered).to.deep.equal([]);
    }, kind);
  });
}
for (const kind of LISTS) {
  test(`has Angular render nothing for ${kind} once its page is gone`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect, afterEveryRender, Injector, TestBed } = window.vdnd;
      const { state, render, show } = window.vdnd.scroll;
      await render(kind);
      const list = state.fixture!.componentInstance.list();
      show(10);
      state.fixture!.destroy();
      let calls = 0;
      const onRender = () => {
        calls++;
      };
      afterEveryRender(onRender, { injector: TestBed.inject(Injector) });
      TestBed.tick();
      calls = 0;

      list.scrollToIndex(40);
      TestBed.tick();

      expect(calls).to.equal(0);
    }, kind);
  });
}
// Such as a micro frontend that leaves with an editor open
for (const kind of LISTS) {
  test(`can be called by a row of ${kind} while its app is destroyed`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect, bootstrapApplication } = window.vdnd;
      const { state, Lists } = window.vdnd.scroll;
      const element = document.body.appendChild(document.createElement('ng-component'));
      const application = await bootstrapApplication(Lists);
      const lists: InstanceType<typeof Lists> = application.components[0].instance;
      lists.kind.set(kind);
      lists.editing.set('row-0');
      application.tick();
      const destroyed: string[] = [];
      state.onRowGone = (id) => {
        destroyed.push(id);
        if (id === 'editor of row-0') lists.list().scrollToIndex(30);
      };

      application.destroy();
      element.remove();

      expect(destroyed).to.include('editor of row-0');
      expect(destroyed).to.include('below the list');
    }, kind);
  });
}
