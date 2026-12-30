import { test } from './fixture';
const VIRTUAL_LISTS = [
  'vdnd-sortable-list',
  'vdnd-virtual-viewport',
  'vdnd-virtual-viewport in a panel',
  'vdnd-virtual-content',
  'vdndScrollable',
];
const PLAIN_LISTS = ['rows that scroll themselves', 'rows in a page that scrolls'];
const OWN_SCROLL_LIST = 'a scroll container of the app';
for (const kind of VIRTUAL_LISTS) {
  test(`shows the slot in ${kind}, whose rows get measured on the way`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expectSlotInView, settle, pickUp, moveToIndex, uneven } = window.vdnd.rows;
      await pickUp(kind, uneven);

      for (const index of [59, 55, 30, 0, 12]) {
        moveToIndex(index);
        await settle();
        expectSlotInView(`slot ${index}`);
      }
    }, kind);
  });
}
for (const kind of [...VIRTUAL_LISTS, ...PLAIN_LISTS]) {
  test(`keeps the slot in view while the items of ${kind} change`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { scroller, expectSlotInView, settle, pickUp, moveToIndex, targetIndex, uneven } =
        window.vdnd.rows;
      const { rows } = await pickUp(kind, uneven);
      moveToIndex(55);
      await settle();

      // Near its end, where the list gets shorter than it is scrolled
      rows.update((items) => items.filter((_, i) => i === 0 || i > 20));
      await settle();
      expectSlotInView('items above it left');

      rows.update((items) => {
        const after = targetIndex()! + 1;
        return [items[after], ...items.filter((_, i) => i !== after)];
      });
      await settle();
      expectSlotInView('the item after it moved to the top');

      // Sorted the other way round: the slot goes to the end, for which rows that scroll themselves
      // have no room without a placeholder
      rows.update((items) => [...items].reverse());
      await settle();
      expect(targetIndex()).to.equal(39);
      expect(scroller().scrollTop).to.equal(scroller().scrollHeight - scroller().clientHeight);
    }, kind);
  });
}
for (const kind of [...VIRTUAL_LISTS, ...PLAIN_LISTS]) {
  test(`keeps the slot in view when ${kind} gets shorter`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { slot, expectSlotInView, settle, pickUp, moveToIndex } = window.vdnd.rows;
      const { height } = await pickUp(kind);
      moveToIndex(10);
      await settle();
      expect(slot()!.top).to.equal(150);

      height.set(120);
      await settle();

      expectSlotInView();
    }, kind);
  });
}
for (const kind of [...VIRTUAL_LISTS, OWN_SCROLL_LIST]) {
  test(`opens and shows a slot as tall as the rows of ${kind}, not as the lower item from another list`, async ({
    app,
  }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { press, slot, settle, render, pickUpItem } = window.vdnd.rows;
      const host = await render(kind);
      host.estimate.set(80);
      host.rows.update((rows) => rows.map((row) => ({ ...row, height: 80 })));
      await pickUpItem('guest');

      press('ArrowRight');
      await settle();

      expect(slot()).to.deep.equal({ top: 0, bottom: 80 });

      press('ArrowDown');
      press('ArrowDown');
      await settle();

      expect(slot()).to.deep.equal({ top: 120, bottom: 200 });
    }, kind);
  });
}
for (const kind of [...VIRTUAL_LISTS, 'rows in a page that scrolls']) {
  // Rows that scroll themselves have no room there without a placeholder
  test(`shows the slot at the end of ${kind} to an item from another list`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { press, expectSlotInView, settle, render, pickUpItem } = window.vdnd.rows;
      await render(kind);
      await pickUpItem('guest');
      press('ArrowRight');
      await settle();

      expect(press('End')).to.equal(20);
      await settle();

      expectSlotInView();
    }, kind);
  });
}
for (const kind of [...VIRTUAL_LISTS, ...PLAIN_LISTS]) {
  test(`keeps the top of an item taller than ${kind} in view`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { press, slot, nextFrame, render, pickUpItem } = window.vdnd.rows;
      await render(
        kind,
        Array.from({ length: 20 }, (_, i) => (i === 2 ? 300 : 50)),
      );
      await pickUpItem('row-2');
      expect(slot()!.top).to.equal(0);

      for (const key of ['ArrowDown', 'ArrowDown', 'ArrowUp']) {
        press(key);
        // From the first frame on: it does not go back and forth
        for (let i = 0; i < 4; i++) {
          await nextFrame();
          expect(slot()?.top, `${key}, frame ${i}`).to.equal(0);
        }
      }
    }, kind);
  });
}
for (const kind of [...VIRTUAL_LISTS, ...PLAIN_LISTS]) {
  test(`stays where the user scrolls ${kind} to`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { press, scroller, settle, pickUp, uneven } = window.vdnd.rows;
      const { rows, covered } = await pickUp(kind, uneven);
      press('ArrowDown');
      await settle();

      scroller().scrollTop = 1500;
      await settle();
      expect(scroller().scrollTop).to.equal(1500);

      // Nor does a live update or a header that comes in bring the slot back
      rows.update((items) => [{ id: 'new', height: 50 }, ...items]);
      covered.set(40);
      await settle();
      expect(scroller().scrollTop).to.be.at.least(1500);
    }, kind);
  });
}
for (const kind of [...VIRTUAL_LISTS, ...PLAIN_LISTS]) {
  // The browser scrolls the page with it (scroll anchoring), which is no scroll of the user
  test(`keeps the slot in view after a banner came in above ${kind}`, async ({ app }) => {
    test.skip(
      !(await app.evaluate(() => CSS.supports('overflow-anchor', 'auto'))),
      'Requires browser scroll anchoring',
    );
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { expectSlotInView, settle, pickUp, moveToIndex, targetIndex } = window.vdnd.rows;
      const banner = document.body.insertBefore(
        document.createElement('div'),
        document.body.firstChild,
      );

      banner.style.height = '1500px';
      document.body.style.height = '5000px';
      const { rows } = await pickUp(kind);
      window.scrollBy(0, banner.getBoundingClientRect().bottom);
      moveToIndex(15);
      await settle();

      const before = window.scrollY;
      banner.style.height = '1580px';
      await settle();
      expect(window.scrollY).to.equal(before + 80);

      rows.update(([first, ...others]) => [
        first,
        ...Array.from({ length: 12 }, (_, i) => ({ id: `new-${i}`, height: 50 })),
        ...others,
      ]);
      await settle();
      expect(targetIndex()).to.equal(27);
      expectSlotInView();
    }, kind);
  });
}
for (const kind of [...VIRTUAL_LISTS, ...PLAIN_LISTS]) {
  test(`focuses the item again after a far move in ${kind} was cancelled`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { press, focused, settle, pickUp, moveToIndex, uneven } = window.vdnd.rows;
      await pickUp(kind, uneven);
      moveToIndex(40);
      await settle();

      press('Escape');
      await settle();

      expect(focused()).to.deep.equal({ id: 'row-0', top: 0, bottom: 80 });
    }, kind);
  });
}
// Rows that measure their text and then write its width
test(`runs each phase of the render hooks of the rows a cancelled far move brings back`, async ({
  app,
}) => {
  await app.evaluate(async () => {
    const { expect } = window.vdnd;
    const { press, focused, settle, pickUp, uneven, rowHooks } = window.vdnd.rows;
    await pickUp('vdnd-sortable-list', uneven);
    press('End');
    await settle();
    rowHooks.clear();

    press('Escape');
    await settle();

    expect(focused().id).to.equal('row-0');
    const handed = [...rowHooks].filter(([row]) => row.isConnected).map(([, value]) => value);
    expect(new Set(handed)).to.deep.equal(new Set(['read']));
  });
});
// It renders the item once it hears of the scroll, in the next frame
test(`focuses the item again after a far move in a scroll container of the app was cancelled`, async ({
  app,
}) => {
  await app.evaluate(async () => {
    const { expect, OWN_SCROLL_LIST } = window.vdnd;
    const { press, focused, settle, pickUp } = window.vdnd.rows;
    await pickUp(OWN_SCROLL_LIST);
    press('End');
    await settle();

    press('Escape');

    // Left to Angular, without the ticks of settle()
    for (let frame = 0; frame < 10 && focused().id !== 'row-0'; frame++)
      await new Promise(requestAnimationFrame);
    expect(focused()).to.deep.equal({ id: 'row-0', top: 0, bottom: 50 });
  });
});
for (const when of ['before', 'as']) {
  // In a render hook as that list renders the item: an editor that the app opens by then, say
  test(`leaves the focus with what the app gave it ${when} that list rendered the item`, async ({
    app,
  }) => {
    await app.evaluate(async (when) => {
      const { expect, afterNextRender, Injector, TestBed, OWN_SCROLL_LIST } = window.vdnd;
      const { press, focused, settle, pickUp } = window.vdnd.rows;
      await pickUp(OWN_SCROLL_LIST);
      press('End');
      await settle();
      press('Escape');
      TestBed.tick();
      expect(focused().id).to.equal(null);

      const focus = (): void =>
        document.querySelector<HTMLElement>('[data-draggable-id="guest"]')!.focus();
      const focusOnceRendered = (): void =>
        void afterNextRender({ write: focus }, { injector: TestBed.inject(Injector) });
      if (when === 'before') focus();
      else requestAnimationFrame(focusOnceRendered);
      await settle();

      expect(focused().id).to.equal('guest');
    }, when);
  });
}
for (const where of ['the drop listener', 'a render hook before it']) {
  // An editor that opens for the dropped item, say: in the listener or once Angular renders it
  test(`leaves the focus with what the app gives it in ${where}`, async ({ app }) => {
    await app.evaluate(async (where) => {
      const { expect, afterNextRender, Injector, TestBed, insertAt } = window.vdnd;
      const { press, focused, settle, render, pickUpItem } = window.vdnd.rows;
      const host = await render('vdnd-virtual-viewport');
      const focus = (): void =>
        document.querySelector<HTMLElement>('[data-draggable-id="guest"]')!.focus();
      host.onDrop = (event) => {
        host.rows.update((rows) => insertAt(rows.slice(1), rows[0], event.destination.index));
        if (where === 'the drop listener') focus();
        else afterNextRender({ write: focus }, { injector: TestBed.inject(Injector) });
      };
      await pickUpItem('row-0');

      press('End');
      press('Enter');
      await settle();

      expect(focused().id).to.equal('guest');
    }, where);
  });
}
test(`leaves the list where it is when the app takes the focus as the drag is cancelled`, async ({
  app,
}) => {
  await app.evaluate(async () => {
    const { expect } = window.vdnd;
    const { press, scroller, focused, settle, pickUp } = window.vdnd.rows;
    await pickUp('vdnd-virtual-viewport');
    press('End');
    await settle();
    const { scrollTop } = scroller();
    expect(scrollTop).to.be.above(0);

    press('Escape');
    document.querySelector<HTMLElement>('[data-draggable-id="guest"]')!.focus();
    await settle();

    expect(focused().id).to.equal('guest');
    expect(scroller().scrollTop).to.equal(scrollTop);
  });
});
for (const [key, kind] of ['Enter', 'Escape'].flatMap((key) =>
  [...VIRTUAL_LISTS, ...PLAIN_LISTS].map((kind) => [key, kind] as const),
)) {
  test(`${key} in the pickup frame focuses the item in ${kind}`, async ({ app }) => {
    await app.evaluate(
      async ({ key, kind }) => {
        const { TestBed } = window.vdnd;
        const { press, expectFocusInView, settle, render } = window.vdnd.rows;
        await render(kind);
        const item = document.querySelector<HTMLElement>('[data-draggable-id="row-0"]')!;
        item.focus();

        for (const next of [' ', 'End', key]) {
          press(next, item);
          TestBed.tick();
        }
        await settle();

        expectFocusInView('row-0');
      },
      { key, kind },
    );
  });
}
for (const kind of [...VIRTUAL_LISTS, ...PLAIN_LISTS]) {
  test(`focuses the item dropped in ${kind} where the user had scrolled away from`, async ({
    app,
  }) => {
    await app.evaluate(async (kind) => {
      const { press, scroller, expectFocusInView, settle, pickUp, moveToIndex, uneven } =
        window.vdnd.rows;
      await pickUp(kind, uneven);
      moveToIndex(40);
      await settle();
      scroller().scrollTop = 0;
      await settle();

      press(' ');
      await settle();

      expectFocusInView('row-0');
    }, kind);
  });
}
for (const kind of [...VIRTUAL_LISTS, ...PLAIN_LISTS]) {
  // It deletes the item, say, or adds it to the list once the server has answered
  test(`keeps ${kind} where it is, with the focus on a row in view, when the app takes the dropped item out`, async ({
    app,
  }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const {
        press,
        scroller,
        focused,
        expectFocusInView,
        settle,
        render,
        pickUpItem,
        moveToIndex,
      } = window.vdnd.rows;
      const host = await render(kind);
      host.onDrop = ({ source }) =>
        host.rows.update((rows) => rows.filter((_, i) => i !== source.index));
      await pickUpItem('row-0');
      moveToIndex(10);
      await settle();
      const { scrollTop } = scroller();
      expect(scrollTop).to.be.above(0);

      press(' ');
      await settle();

      expect(scroller().scrollTop).to.equal(scrollTop);
      expectFocusInView(focused().id!);
    }, kind);
  });
}
for (const kind of [...VIRTUAL_LISTS, ...PLAIN_LISTS]) {
  test(`focuses the row that covers all of ${kind} when the app takes the dropped item out`, async ({
    app,
  }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { press, focused, settle, render, pickUpItem } = window.vdnd.rows;
      const host = await render(kind, [...Array(12).fill(50), 420]);
      host.onDrop = ({ source }) =>
        host.rows.update((rows) => rows.filter((_, i) => i !== source.index));
      await pickUpItem('row-3');
      press('End');
      await settle();

      press(' ');
      await settle();

      expect(focused()).to.deep.equal({ id: 'row-12', top: -220, bottom: 200 });
    }, kind);
  });
}
for (const kind of [...VIRTUAL_LISTS, ...PLAIN_LISTS, OWN_SCROLL_LIST]) {
  test(`leaves ${kind} in place when the row that gets the focus instead ends below it`, async ({
    app,
  }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { press, focused, settle, render, pickUpItem, moveToIndex } = window.vdnd.rows;
      const host = await render(kind, [150, 150, 150, 150, 180, 150, 150, 150]);
      host.onDrop = ({ source }) =>
        host.rows.update((rows) => rows.filter((_, i) => i !== source.index));
      await pickUpItem('row-0');
      moveToIndex(3);
      await settle();

      press(' ');
      await settle();

      expect(focused()).to.deep.equal({ id: 'row-4', top: 50, bottom: 230 });
    }, kind);
  });
}
for (const [keys, kind] of [...VIRTUAL_LISTS, OWN_SCROLL_LIST, ...PLAIN_LISTS].flatMap((kind) =>
  [['End'], ['End', 'PageUp']].map((keys) => [keys, kind] as const),
)) {
  // The rows there are only measured after the drop, at more than twice the 50px estimated
  test(`focuses the item dropped right after ${keys} in ${kind}, in view`, async ({ app }) => {
    await app.evaluate(
      async ({ keys, kind }) => {
        const { press, expectFocusInView, settle, pickUp } = window.vdnd.rows;
        await pickUp(
          kind,
          Array.from({ length: 40 }, (_, i) => (i < 30 ? 50 : 120)),
        );

        for (const key of [...keys, 'Enter']) press(key);
        await settle();

        expectFocusInView('row-0');
      },
      { keys, kind },
    );
  });
}
for (const kind of [...VIRTUAL_LISTS, ...PLAIN_LISTS]) {
  test(`shows the top of an item taller than ${kind} once it is dropped`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { press, focused, settle, pickUp } = window.vdnd.rows;
      await pickUp(
        kind,
        Array.from({ length: 20 }, (_, i) => (i === 0 ? 260 : 50)),
      );

      press('End');
      press('Enter');
      await settle();

      expect(focused()).to.deep.equal({ id: 'row-0', top: 0, bottom: 260 });
    }, kind);
  });
}
for (const kind of [...VIRTUAL_LISTS, ...PLAIN_LISTS]) {
  // At the 100px estimated, its row there would end below the view
  test(`does not scroll ${kind} when an item from another list is dropped in view`, async ({
    app,
  }) => {
    await app.evaluate(async (kind) => {
      const { expect, insertAt } = window.vdnd;
      const { press, slot, focused, settle, render, pickUpItem } = window.vdnd.rows;
      const host = await render(kind, Array(40).fill(30));
      host.estimate.set(100);
      host.onDrop = ({ destination }) =>
        host.rows.update((rows) => insertAt(rows, { id: 'guest', height: 50 }, destination.index));
      await pickUpItem('guest');
      press('ArrowRight');
      for (let i = 0; i < 5; i++) press('ArrowDown');
      await settle();
      expect(slot()).to.deep.equal({ top: 150, bottom: 200 });

      press('Enter');
      await settle();

      expect(focused()).to.deep.equal({ id: 'guest', top: 150, bottom: 200 });
    }, kind);
  });
}
for (const kind of [...VIRTUAL_LISTS, ...PLAIN_LISTS]) {
  // As a dialog that closes, or a tab: the page stays where it is
  test(`does not scroll to the item when the drop hides ${kind}`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { press, scroller, settle, pickUp, uneven } = window.vdnd.rows;

      document.body.style.height = '5000px';
      const host = await pickUp(kind, uneven);
      host.covered.set(30);
      const { onDrop } = host;
      host.onDrop = (event) => {
        onDrop(event);
        scroller().style.display = 'none';
      };
      press('End');
      await settle();

      press('Enter');
      await settle();

      expect(window.scrollY).to.equal(0);
    }, kind);
  });
}
for (const kind of [...VIRTUAL_LISTS, ...PLAIN_LISTS]) {
  // As Bootstrap sets it on the page, and some apps on everything
  test(`shows the slot and focuses the item in ${kind} that scrolls smoothly`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { press, scroller, focused, expectSlotInView, settle, pickUp, moveToIndex, uneven } =
        window.vdnd.rows;
      await pickUp(kind, uneven);
      scroller().style.scrollBehavior = 'smooth';

      moveToIndex(40);
      await settle();
      expectSlotInView();

      press('Escape');
      await settle();
      expect(focused().id).to.equal('row-0');
      expect(scroller().scrollTop).to.equal(0);
    }, kind);
  });
}
for (const kind of [...VIRTUAL_LISTS, ...PLAIN_LISTS]) {
  test(`starts with the whole slot in ${kind}`, async ({ app }) => {
    await app.evaluate(async (kind) => {
      const { expect } = window.vdnd;
      const { scroller, settle, render, pickUpItem } = window.vdnd.rows;
      await render(kind);
      scroller().scrollTop = 20;
      await settle();

      await pickUpItem('row-0');

      expect(scroller().scrollTop).to.equal(0);
    }, kind);
  });
}
