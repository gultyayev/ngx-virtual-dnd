import { test } from './fixture';
const VIRTUAL_LISTS = ['vdnd-sortable-list', 'vdnd-virtual-content', 'vdndScrollable'];
for (const kind of VIRTUAL_LISTS) {
  // Held near its bottom edge, the card is probed far above the pointer, and with fixed heights
  // the list makes room for one row, not for the card
  test(`lets a card of three rows reach each of the last slots of ${kind}`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { render, holdOverEnd, slotsOnTheWayDown } = window.vdnd.rows;
      await render(kind);
      await holdOverEnd(150);

      expect(slotsOnTheWayDown(150, 140)).to.deep.equal([14, 15, 16, 17, 18, 19, 20]);
    }, kind);
  });
}
for (const [kind, itself] of VIRTUAL_LISTS.flatMap((kind) =>
  [true, false].map((itself) => [kind, itself] as const),
)) {
  // Held near its top edge, the card stops there while the pointer goes on to the end of the list
  test(`lets a card that is kept inside ${kind} reach the last slots too (constrained itself: ${itself})`, async ({
    app,
  }) => {
    await app.evaluate(
      async ({ kind, itself }) => {
        const { expect } = window.vdnd;
        const { render, holdOverEnd, slotsOnTheWayDown } = window.vdnd.rows;
        await render(kind);
        document
          .querySelector('[data-droppable-id="list"]')!
          .toggleAttribute('data-constrain-to-container', itself);
        await holdOverEnd(150);

        expect(slotsOnTheWayDown(150, 10, true).slice(-4)).to.deep.equal([17, 18, 19, 20]);
      },
      { kind, itself },
    );
  });
}
for (const kind of VIRTUAL_LISTS) {
  // Both rows and the slot below them are within one estimate of the end
  test(`lets an item go between the last rows of ${kind} when they are lower than the estimate`, async ({
    app,
  }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { settle, render, holdOverEnd, slotsOnTheWayDown } = window.vdnd.rows;
      const list = await render(kind, Array(20).fill(40));
      list.estimate.set(100);
      await settle();
      await holdOverEnd(40);

      expect(slotsOnTheWayDown(40, 20).slice(-3)).to.deep.equal([18, 19, 20]);
    }, kind);
  });
}
