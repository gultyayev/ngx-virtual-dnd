import { test } from './fixture';

// The demo covers scrolling past a field from above. Start below it here.
for (const list of ['vdndScrollable', 'vdnd-virtual-viewport', 'vdnd-virtual-content'] as const) {
  test(`keeps focus when a sticky field leaves below ${list} and comes back`, async ({ app }) => {
    await app.evaluate(async (list) => {
      const { expect, sticky } = window.vdnd;
      const { row, scrollTo, scroller } = await sticky(list);
      await scrollTo(20);
      const field = row('22')!.querySelector<HTMLElement>('[data-field]')!;
      field.focus({ preventScroll: true });
      const { scrollHeight } = scroller;
      for (let i = 18; i >= 2; i -= 2) await scrollTo(i, 22);
      expect(document.activeElement).to.equal(field);
      expect(scroller.scrollHeight).to.equal(scrollHeight);
      await scrollTo(20);
      expect(document.activeElement).to.equal(field);
    }, list);
  });
  test(`keeps a tall slot above a sticky row in ${list}`, async ({ app }) => {
    await app.evaluate(async (list) => {
      const { expect, sticky, nextLayout } = window.vdnd;
      for (const [id, source, top] of [
        ['x', 'other', 22 * 50 + 250],
        ['2', 'list', 21 * 50 + 250],
      ] as const) {
        const { fixture, scrollTo, startDrag, topOf, row } = await sticky(list);
        fixture.componentInstance.estimate.set(50);
        await scrollTo(0, 22);
        await startDrag(id, source, { height: 250, before: 3 });
        await nextLayout();
        expect(topOf(row('22')!)).to.equal(top);
        window.vdnd.TestBed.inject(window.vdnd.DragStateService).endDrag();
        fixture.destroy();
      }
    }, list);
  });
}
for (const recycle of [true, false]) {
  test(`releases sticky rows before a resize (recycling ${recycle})`, async ({ app }) => {
    await app.evaluate(async (recycle) => {
      const { sticky, expect, nextLayout } = window.vdnd;
      const { fixture, scroller, scrollTo, rows, inPlace, range } =
        await sticky('vdnd-virtual-viewport');
      fixture.componentInstance.recycleRows.set(recycle);
      await scrollTo(20);
      await scrollTo(40, 22);
      fixture.componentInstance.stickyIds.set([]);
      await nextLayout();
      expect(rows()).to.deep.equal(inPlace(...range(37, 49)));
      scroller.style.height = '350px';
      await nextLayout();
      expect(rows()).to.deep.equal(inPlace(...range(37, 50)));
    }, recycle);
  });
}
test('positions multiple sticky items before and after the visible rows', async ({ app }) => {
  await app.evaluate(async () => {
    const { sticky, expect } = window.vdnd;
    const { fixture, scrollTo, rows, inPlace, range } = await sticky('vdnd-virtual-content');
    await scrollTo(40, 22);
    fixture.componentInstance.stickyIds.set(['70', '3', '22', 'none']);
    await fixture.whenStable();
    expect(rows()).to.deep.equal(inPlace(3, 22, ...range(37, 49), 70));
    fixture.componentInstance.ids.update(([first, ...others]) => [...others, first]);
    await fixture.whenStable();
    expect(rows()).to.deep.include(['22', 21 * 50]);
  });
});
test('uses measured heights above the sticky row', async ({ app }) => {
  await app.evaluate(async () => {
    const { sticky, expect, nextLayout } = window.vdnd;
    const { fixture, topOf, row } = await sticky('vdnd-virtual-viewport');
    fixture.componentInstance.estimate.set(52);
    // Rows 0-9 render, and 12 more are before it. The list renders at the estimate, and again once
    // the browser reports the heights: how many frames that takes differs
    const top = 10 * 50 + 12 * 52;
    for (let i = 0; i < 10 && topOf(row('22')!) !== top; i++) await nextLayout();
    expect(topOf(row('22')!)).to.equal(top);
  });
});
test('preserves a top offset set while the row is sticky', async ({ app }) => {
  await app.evaluate(async () => {
    const { sticky, expect, nextLayout } = window.vdnd;
    const { scrollTo, row, scroller } = await sticky('vdnd-virtual-content');
    await scrollTo(20);
    await scrollTo(40, 22);
    row('22')!.style.top = '7px';
    scroller.scrollTop = 60 * 50;
    await nextLayout();
    expect(row('60')).not.to.equal(null);
    expect(row('22')!.style.top).to.equal('7px');
    await scrollTo(20);
    expect(row('22')!.getAttribute('style')).to.equal('top: 7px;');
  });
});
test('uses logical first and last for sticky rows', async ({ app }) => {
  await app.evaluate(async () => {
    const { sticky, expect } = window.vdnd;
    const { fixture, scrollTo, scroller } = await sticky('vdndScrollable');
    fixture.componentInstance.stickyIds.set(['0', '20', '99']);
    await scrollTo(40, 0, 20, 99);
    expect(
      Array.from(
        scroller.querySelectorAll<HTMLElement>('[data-edge="true"]'),
        (edge) => edge.dataset['draggableId'],
      ),
    ).to.deep.equal(['0', '99']);
  });
});
test('renders a dragged sticky row once', async ({ app }) => {
  await app.evaluate(async () => {
    const { sticky, expect, nextLayout } = window.vdnd;
    const { scrollTo, startDrag, scroller, row } = await sticky('vdnd-virtual-viewport');
    await scrollTo(20);
    await startDrag('22', 'list');
    scroller.scrollTop = 3000;
    await nextLayout();
    expect(row('60')).not.to.equal(null);
    expect(row('21')).to.equal(null);
    expect(scroller.querySelectorAll('[data-draggable-id="22"]').length).to.equal(1);
  });
});
test('leaves the placeholder among the rows in view', async ({ app }) => {
  await app.evaluate(async () => {
    const { sticky, expect } = window.vdnd;
    const { scrollTo, startDrag, row, topOf } = await sticky('vdnd-virtual-viewport');
    await scrollTo(20);
    await scrollTo(30, 22);
    await startDrag('x', 'other');
    const placeholder = row('31')!.nextElementSibling!;
    expect(placeholder.nextElementSibling).to.equal(row('32'));
    expect([row('22')!, row('31')!, placeholder, row('32')!].map(topOf)).to.deep.equal([
      1100, 1550, 1600, 1650,
    ]);
  });
});
test('a deleted sticky row fades out where it is, not among the rows in view', async ({ app }) => {
  await app.evaluate(async () => {
    const { TestBed, expect, FadingRowsHostComponent, nextLayout } = window.vdnd;
    TestBed.configureTestingModule({ animationsEnabled: true });
    const fixture = TestBed.createComponent(FadingRowsHostComponent);
    const host = fixture.componentInstance;
    fixture.autoDetectChanges();
    await fixture.whenStable();
    const scroller: HTMLElement = fixture.nativeElement.querySelector('[data-scroller]');
    const topOf = (id: string): number =>
      scroller.querySelector(`[data-draggable-id="${id}"]`)!.getBoundingClientRect().top -
      scroller.getBoundingClientRect().top;
    scroller.scrollTop = 2000;
    await nextLayout();
    expect(scroller.querySelector('[data-draggable-id="49"]')).not.to.equal(null);

    host.deleted.set('2');
    host.stickyIds.set([]);
    host.ids.update((ids) => ids.filter((id) => id !== '2'));
    await fixture.whenStable();

    expect(scroller.querySelector('[data-draggable-id="2"]')?.classList.contains('fade')).to.equal(
      true,
    );
    expect([topOf('2'), topOf('41')]).to.deep.equal([2 * 50 - 2000, 0]);
    fixture.destroy();
  });
});
