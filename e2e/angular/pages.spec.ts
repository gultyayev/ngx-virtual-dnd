import { test } from './fixture';
const VIRTUAL_LISTS = [
  'vdnd-sortable-list',
  'vdnd-virtual-viewport',
  'vdnd-virtual-viewport in a panel',
  'vdnd-virtual-content',
  'vdndScrollable',
];
const PLAIN_LISTS = ['rows that scroll themselves', 'rows in a page that scrolls'];
for (const kind of [...VIRTUAL_LISTS, ...PLAIN_LISTS]) {
  // Four rows of 50px show at once: the last one shown comes to the top
  test(`moves by what ${kind} shows at once`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { press, settle, pickUp } = window.vdnd.rows;
      await pickUp(kind);

      expect(press('PageDown')).to.equal(3);
      await settle();
      expect(press('PageDown')).to.equal(6);
      expect(press('PageUp')).to.equal(3);
      expect(press('PageUp')).to.equal(0);
      expect(press('PageUp')).to.equal(0);
    }, kind);
  });
}
for (const kind of [...VIRTUAL_LISTS, ...PLAIN_LISTS]) {
  test(`moves to the ends of ${kind}`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { press, settle, pickUp } = window.vdnd.rows;
      await pickUp(kind);

      expect(press('End')).to.equal(19);
      expect(press('PageDown')).to.equal(19);
      await settle();
      expect(press('PageUp')).to.equal(16);
      expect(press('Home')).to.equal(0);
    }, kind);
  });
}
for (const kind of VIRTUAL_LISTS) {
  test(`leaves what a header covers of ${kind} out of a page`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { press, settle, pickUp } = window.vdnd.rows;
      const { covered } = await pickUp(kind);
      covered.set(50);
      await settle();

      expect(press('PageDown')).to.equal(2);
    }, kind);
  });
}
// Eight rows of 50px, estimated at 20px, are a page
for (const kind of VIRTUAL_LISTS) {
  test(`skips no row taller than its estimate in ${kind}`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { press, settle, render, pickUpItem } = window.vdnd.rows;
      const { height, estimate } = await render(kind, Array(60).fill(50));
      height.set(400);
      estimate.set(20);
      await settle();
      await pickUpItem('row-0');

      for (const index of [7, 14, 21, 28]) {
        expect(press('PageDown')).to.equal(index);
        await settle();
      }
    }, kind);
  });
}
for (const kind of [...VIRTUAL_LISTS, ...PLAIN_LISTS]) {
  test(`counts rows of a fractional height into a page of ${kind}`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { press, settle, pickUp } = window.vdnd.rows;
      await pickUp(kind, Array(20).fill(200 / 3));

      expect(press('PageDown')).to.equal(2);
      await settle();
      expect(press('PageDown')).to.equal(4);
    }, kind);
  });
}
for (const kind of PLAIN_LISTS) {
  // 60px from row to row
  test(`counts the gaps between ${kind}`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { press, settle, pickUp } = window.vdnd.rows;
      const { gap } = await pickUp(kind);
      gap.set(10);
      await settle();

      expect(press('PageDown')).to.equal(2);
      await settle();
      expect(press('PageDown')).to.equal(4);
      expect(press('PageUp')).to.equal(2);
    }, kind);
  });
}
