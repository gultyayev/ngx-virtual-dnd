import { test } from './fixture';
for (const [kind, scrollTop] of ['vdnd-sortable-list', 'vdnd-virtual-viewport in a panel'].map(
  (kind) => [kind, 795] as const,
)) {
  test(`${kind} shows a row dropped after the last one, from ${scrollTop}`, async ({ app }) => {
    await app.evaluate(
      async ({ kind, scrollTop }) => {
        const { expect } = window.vdnd;
        const { render, drag } = window.vdnd.rows;
        expect(await drag(await render(kind), { scrollTop, to: 20 })).to.equal(850);
      },
      { kind, scrollTop },
    );
  });
}
test(`vdnd-sortable-list goes just far enough to show all of a row that is partly cut off`, async ({
  app,
}) => {
  await app.evaluate(async () => {
    const kind = 'vdnd-sortable-list';
    const { expect } = window.vdnd;
    const { render, drag } = window.vdnd.rows;
    // At 950-1000px, with 780-980px in view
    expect(await drag(await render(kind), { scrollTop: 780, to: 19 })).to.equal(800);
    expect(await drag(await render(kind), { scrollTop: 120, to: 2 })).to.equal(100);
  });
});
test(`vdnd-sortable-list goes there at once in a list that scrolls smoothly`, async ({ app }) => {
  await app.evaluate(async () => {
    const kind = 'vdnd-sortable-list';
    const { expect } = window.vdnd;
    const { scroller, render, drag } = window.vdnd.rows;
    const list = await render(kind);
    scroller().scrollTop = 800;
    scroller().style.scrollBehavior = 'smooth';

    expect(await drag(list, { to: 20 })).to.equal(850);
  });
});
for (const kind of ['vdnd-sortable-list', 'vdnd-virtual-viewport in a panel']) {
  test(`${kind} shows the row clear of what covers the edge of the list`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { settle, render, drag } = window.vdnd.rows;
      const list = await render(kind);
      list.covered.set(40);
      await settle();

      // 160px show, the rows from 840px on
      expect(await drag(list, { scrollTop: 840, to: 20 })).to.equal(890);
      expect(await drag(list, { scrollTop: 120, to: 2 })).to.equal(100);
    }, kind);
  });
}
test(`vdnd-sortable-list stays when the row is far out of view, as its slot was`, async ({
  app,
}) => {
  await app.evaluate(async () => {
    const kind = 'vdnd-sortable-list';
    const { expect } = window.vdnd;
    const { render, drag } = window.vdnd.rows;
    expect(await drag(await render(kind), { scrollTop: 0, to: 20 })).to.equal(0);
    expect(await drag(await render(kind), { scrollTop: 800, to: 2 })).to.equal(800);
    // However tall the row is: it starts 800px below the view
    const list = await render(kind, Array(20).fill(50));
    expect(await drag(list, { scrollTop: 0, to: 20, height: 900 })).to.equal(0);
  });
});
test(`vdnd-sortable-list goes by the height a measured row from another list has`, async ({
  app,
}) => {
  await app.evaluate(async () => {
    const kind = 'vdnd-sortable-list';
    const { expect } = window.vdnd;
    const { render, drag } = window.vdnd.rows;
    const list = await render(kind, Array(20).fill(50));

    expect(await drag(list, { to: 20, height: 120 })).to.equal(920);
  });
});
for (const kind of ['vdnd-sortable-list', 'vdnd-virtual-viewport in a panel']) {
  test(`${kind} finds a row that moved down within the list`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { render, drag } = window.vdnd.rows;
      const list = await render(kind, Array(20).fill(50));

      expect(await drag(list, { scrollTop: 780, from: 5, to: 20 })).to.equal(800);
    }, kind);
  });
}
test(`vdnd-sortable-list stays after a cancelled drag`, async ({ app }) => {
  await app.evaluate(async () => {
    const kind = 'vdnd-sortable-list';
    const { expect } = window.vdnd;
    const { render, drag } = window.vdnd.rows;
    expect(
      await drag(await render(kind), { scrollTop: 780, from: 19, to: 20, cancel: true }),
    ).to.equal(780);
  });
});
test(`vdnd-sortable-list stays after a drop into another list`, async ({ app }) => {
  await app.evaluate(async () => {
    const kind = 'vdnd-sortable-list';
    const { expect } = window.vdnd;
    const { render, drag } = window.vdnd.rows;
    // The app leaves the row in this list, at the same index and partly cut off
    const drop = { scrollTop: 780, from: 19, to: 19, over: 'elsewhere' };
    expect(await drag(await render(kind), drop)).to.equal(780);
  });
});
test(`vdnd-sortable-list opens at its start when it is shown again after that drop`, async ({
  app,
}) => {
  await app.evaluate(async () => {
    const kind = 'vdnd-sortable-list';
    const { expect } = window.vdnd;
    const { scroller, nextFrame, settle, render, drag } = window.vdnd.rows;
    const list = await render(kind);
    expect(await drag(list, { scrollTop: 0, to: 4 })).to.equal(50);

    list.kind.set('');
    await nextFrame();
    list.kind.set(kind);
    await settle();

    expect(scroller().scrollTop).to.equal(0);
  });
});
for (const kind of ['vdnd-sortable-list', 'vdnd-virtual-viewport in a panel']) {
  test(`${kind} stays where the app scrolls it in its drop handler`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { settle, render, drag } = window.vdnd.rows;
      const list = await render(kind);
      // A call from before the drag does not count
      list.scrollToIndex(5);
      await settle();
      expect(await drag(list, { scrollTop: 0, to: 4 })).to.equal(50);

      const thenDo = (): void => list.scrollToIndex(0);

      expect(await drag(list, { scrollTop: 0, to: 4, thenDo })).to.equal(0);
      expect(await drag(list, { scrollTop: 100, to: 6, thenDo })).to.equal(0);
    }, kind);
  });
}
test(`vdnd-sortable-list shows the row also when the app scrolled the list during the drag`, async ({
  app,
}) => {
  await app.evaluate(async () => {
    const kind = 'vdnd-sortable-list';
    const { expect } = window.vdnd;
    const { render, drag } = window.vdnd.rows;
    const list = await render(kind);
    const meanwhile = (): void => list.scrollToIndex(16);

    expect(await drag(list, { scrollTop: 800, to: 20, meanwhile })).to.equal(850);
  });
});
test(`vdnd-sortable-list stays when the app does not insert the item`, async ({ app }) => {
  await app.evaluate(async () => {
    const kind = 'vdnd-sortable-list';
    const { expect } = window.vdnd;
    const { render, drag } = window.vdnd.rows;
    expect(await drag(await render(kind), { scrollTop: 780, to: 19, refused: true })).to.equal(780);
  });
});
