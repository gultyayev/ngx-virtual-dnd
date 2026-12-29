import { afterNextRender, Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { insertAt } from '../utils/drop-helpers';
import {
  OWN_SCROLL_LIST,
  PLAIN_LISTS,
  rowHooks,
  useListOfRows,
  VIRTUAL_LISTS,
} from './keyboard-drag-lists.harness';

describe('KeyboardDragService (in each kind of list)', () => {
  const {
    expectSlotInView,
    focused,
    moveToIndex,
    nextFrame,
    pickUp,
    pickUpItem,
    press,
    render,
    scroller,
    settle,
    slot,
    targetIndex,
  } = useListOfRows();

  // Rows of 80, 20 and 110px, estimated at 50px until they render
  const uneven = Array.from({ length: 60 }, (_, i) => [80, 20, 110][i % 3]);

  /** Expect the focus on the item, and all of it in view. */
  const expectFocusInView = (id: string): void => {
    const { top, bottom, ...item } = focused();
    expect(item.id).toBe(id);
    expect(top).toBeGreaterThanOrEqual(0);
    expect(bottom).toBeLessThanOrEqual(200);
  };

  it.each(VIRTUAL_LISTS)(
    'shows the slot in %s, whose rows get measured on the way',
    async (kind) => {
      await pickUp(kind, uneven);

      for (const index of [59, 55, 30, 0, 12]) {
        moveToIndex(index);
        await settle();
        expectSlotInView(`slot ${index}`);
      }
    },
  );

  it.each([...VIRTUAL_LISTS, ...PLAIN_LISTS])(
    'keeps the slot in view while the items of %s change',
    async (kind) => {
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
      expect(targetIndex()).toBe(39);
      expect(scroller().scrollTop).toBe(scroller().scrollHeight - scroller().clientHeight);
    },
  );

  it.each([...VIRTUAL_LISTS, ...PLAIN_LISTS])(
    'keeps the slot in view when %s gets shorter',
    async (kind) => {
      const { height } = await pickUp(kind);
      moveToIndex(10);
      await settle();
      expect(slot()!.top).toBe(150);

      height.set(120);
      await settle();

      expectSlotInView();
    },
  );

  it.each([...VIRTUAL_LISTS, OWN_SCROLL_LIST])(
    'opens and shows a slot as tall as the rows of %s, not as the lower item from another list',
    async (kind) => {
      const host = await render(kind);
      host.estimate.set(80);
      host.rows.update((rows) => rows.map((row) => ({ ...row, height: 80 })));
      await pickUpItem('guest');

      press('ArrowRight');
      await settle();

      expect(slot()).toEqual({ top: 0, bottom: 80 });

      press('ArrowDown');
      press('ArrowDown');
      await settle();

      expect(slot()).toEqual({ top: 120, bottom: 200 });
    },
  );

  // Rows that scroll themselves have no room there without a placeholder
  it.each([...VIRTUAL_LISTS, 'rows in a page that scrolls'])(
    'shows the slot at the end of %s to an item from another list',
    async (kind) => {
      await render(kind);
      await pickUpItem('guest');
      press('ArrowRight');
      await settle();

      expect(press('End')).toBe(20);
      await settle();

      expectSlotInView();
    },
  );

  it.each([...VIRTUAL_LISTS, ...PLAIN_LISTS])(
    'keeps the top of an item taller than %s in view',
    async (kind) => {
      await render(
        kind,
        Array.from({ length: 20 }, (_, i) => (i === 2 ? 300 : 50)),
      );
      await pickUpItem('row-2');
      expect(slot()!.top).toBe(0);

      for (const key of ['ArrowDown', 'ArrowDown', 'ArrowUp']) {
        press(key);
        // From the first frame on: it does not go back and forth
        for (let i = 0; i < 4; i++) {
          await nextFrame();
          expect(slot()?.top, `${key}, frame ${i}`).toBe(0);
        }
      }
    },
  );

  it.each([...VIRTUAL_LISTS, ...PLAIN_LISTS])(
    'stays where the user scrolls %s to',
    async (kind) => {
      const { rows, covered } = await pickUp(kind, uneven);
      press('ArrowDown');
      await settle();

      scroller().scrollTop = 1500;
      await settle();
      expect(scroller().scrollTop).toBe(1500);

      // Nor does a live update or a header that comes in bring the slot back
      rows.update((items) => [{ id: 'new', height: 50 }, ...items]);
      covered.set(40);
      await settle();
      expect(scroller().scrollTop).toBeGreaterThanOrEqual(1500);
    },
  );

  // The browser scrolls the page with it (scroll anchoring), which is no scroll of the user
  it.each([...VIRTUAL_LISTS, ...PLAIN_LISTS])(
    'keeps the slot in view after a banner came in above %s',
    async (kind) => {
      const banner = document.body.insertBefore(
        document.createElement('div'),
        document.body.firstChild,
      );
      onTestFinished(() => {
        banner.remove();
        document.body.style.height = '';
        window.scrollTo(0, 0);
      });
      banner.style.height = '1500px';
      document.body.style.height = '5000px';
      const { rows } = await pickUp(kind);
      window.scrollBy(0, banner.getBoundingClientRect().bottom);
      moveToIndex(15);
      await settle();

      const before = window.scrollY;
      banner.style.height = '1580px';
      await settle();
      expect(window.scrollY).toBe(before + 80);

      rows.update(([first, ...others]) => [
        first,
        ...Array.from({ length: 12 }, (_, i) => ({ id: `new-${i}`, height: 50 })),
        ...others,
      ]);
      await settle();
      expect(targetIndex()).toBe(27);
      expectSlotInView();
    },
  );

  it.each([...VIRTUAL_LISTS, ...PLAIN_LISTS])(
    'focuses the item again after a far move in %s was cancelled',
    async (kind) => {
      await pickUp(kind, uneven);
      moveToIndex(40);
      await settle();

      press('Escape');
      await settle();

      expect(focused()).toEqual({ id: 'row-0', top: 0, bottom: 80 });
    },
  );

  // Rows that measure their text and then write its width
  it('runs each phase of the render hooks of the rows a cancelled far move brings back', async () => {
    await pickUp('vdnd-sortable-list', uneven);
    press('End');
    await settle();
    rowHooks.clear();

    press('Escape');
    await settle();

    expect(focused().id).toBe('row-0');
    const handed = [...rowHooks].filter(([row]) => row.isConnected).map(([, value]) => value);
    expect(new Set(handed)).toEqual(new Set(['read']));
  });

  // It renders the item once it hears of the scroll, in the next frame
  it('focuses the item again after a far move in a scroll container of the app was cancelled', async () => {
    await pickUp(OWN_SCROLL_LIST);
    press('End');
    await settle();

    press('Escape');

    // Left to Angular, without the ticks of settle()
    await expect.poll(() => focused()).toEqual({ id: 'row-0', top: 0, bottom: 50 });
  });

  // In a render hook as that list renders the item: an editor that the app opens by then, say
  it.each(['before', 'as'])(
    'leaves the focus with what the app gave it %s that list rendered the item',
    async (when) => {
      await pickUp(OWN_SCROLL_LIST);
      press('End');
      await settle();
      press('Escape');
      TestBed.tick();
      expect(focused().id).toBeNull();

      const focus = (): void =>
        document.querySelector<HTMLElement>('[data-draggable-id="guest"]')!.focus();
      const focusOnceRendered = (): void =>
        void afterNextRender({ write: focus }, { injector: TestBed.inject(Injector) });
      if (when === 'before') focus();
      else requestAnimationFrame(focusOnceRendered);
      await settle();

      expect(focused().id).toBe('guest');
    },
  );

  // An editor that opens for the dropped item, say: in the listener or once Angular renders it
  it.each(['the drop listener', 'a render hook before it'])(
    'leaves the focus with what the app gives it in %s',
    async (where) => {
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

      expect(focused().id).toBe('guest');
    },
  );

  it('leaves the list where it is when the app takes the focus as the drag is cancelled', async () => {
    await pickUp('vdnd-virtual-viewport');
    press('End');
    await settle();
    const { scrollTop } = scroller();
    expect(scrollTop).toBeGreaterThan(0);

    press('Escape');
    document.querySelector<HTMLElement>('[data-draggable-id="guest"]')!.focus();
    await settle();

    expect(focused().id).toBe('guest');
    expect(scroller().scrollTop).toBe(scrollTop);
  });

  // Before the browser takes the focus from the item, which the drag hides
  describe.each(['Enter', 'Escape'])('%s in the frame of the pick-up', (key) => {
    it.each([...VIRTUAL_LISTS, ...PLAIN_LISTS])('focuses the item in %s', async (kind) => {
      await render(kind);
      const item = document.querySelector<HTMLElement>('[data-draggable-id="row-0"]')!;
      item.focus();

      for (const next of [' ', 'End', key]) {
        press(next, item);
        TestBed.tick();
      }
      await settle();

      expectFocusInView('row-0');
    });
  });

  it.each([...VIRTUAL_LISTS, ...PLAIN_LISTS])(
    'focuses the item dropped in %s where the user had scrolled away from',
    async (kind) => {
      await pickUp(kind, uneven);
      moveToIndex(40);
      await settle();
      scroller().scrollTop = 0;
      await settle();

      press(' ');
      await settle();

      expectFocusInView('row-0');
    },
  );

  // It deletes the item, say, or adds it to the list once the server has answered
  it.each([...VIRTUAL_LISTS, ...PLAIN_LISTS])(
    'keeps %s where it is, with the focus on a row in view, when the app takes the dropped item out',
    async (kind) => {
      const host = await render(kind);
      host.onDrop = ({ source }) =>
        host.rows.update((rows) => rows.filter((_, i) => i !== source.index));
      await pickUpItem('row-0');
      moveToIndex(10);
      await settle();
      const { scrollTop } = scroller();
      expect(scrollTop).toBeGreaterThan(0);

      press(' ');
      await settle();

      expect(scroller().scrollTop).toBe(scrollTop);
      expectFocusInView(focused().id!);
    },
  );

  it.each([...VIRTUAL_LISTS, ...PLAIN_LISTS])(
    'focuses the row that covers all of %s when the app takes the dropped item out',
    async (kind) => {
      const host = await render(kind, [...Array(12).fill(50), 420]);
      host.onDrop = ({ source }) =>
        host.rows.update((rows) => rows.filter((_, i) => i !== source.index));
      await pickUpItem('row-3');
      press('End');
      await settle();

      press(' ');
      await settle();

      expect(focused()).toEqual({ id: 'row-12', top: -220, bottom: 200 });
    },
  );

  it.each([...VIRTUAL_LISTS, ...PLAIN_LISTS, OWN_SCROLL_LIST])(
    'leaves %s in place when the row that gets the focus instead ends below it',
    async (kind) => {
      const host = await render(kind, [150, 150, 150, 150, 180, 150, 150, 150]);
      host.onDrop = ({ source }) =>
        host.rows.update((rows) => rows.filter((_, i) => i !== source.index));
      await pickUpItem('row-0');
      moveToIndex(3);
      await settle();

      press(' ');
      await settle();

      expect(focused()).toEqual({ id: 'row-4', top: 50, bottom: 230 });
    },
  );

  // The rows there are only measured after the drop, at more than twice the 50px estimated
  it.each(
    [...VIRTUAL_LISTS, OWN_SCROLL_LIST, ...PLAIN_LISTS].flatMap((kind) =>
      [['End'], ['End', 'PageUp']].map((keys) => [keys, kind] as const),
    ),
  )('focuses the item dropped right after %j in %s, in view', async (keys, kind) => {
    await pickUp(
      kind,
      Array.from({ length: 40 }, (_, i) => (i < 30 ? 50 : 120)),
    );

    for (const key of [...keys, 'Enter']) press(key);
    await settle();

    expectFocusInView('row-0');
  });

  it.each([...VIRTUAL_LISTS, ...PLAIN_LISTS])(
    'shows the top of an item taller than %s once it is dropped',
    async (kind) => {
      await pickUp(
        kind,
        Array.from({ length: 20 }, (_, i) => (i === 0 ? 260 : 50)),
      );

      press('End');
      press('Enter');
      await settle();

      expect(focused()).toEqual({ id: 'row-0', top: 0, bottom: 260 });
    },
  );

  // At the 100px estimated, its row there would end below the view
  it.each([...VIRTUAL_LISTS, ...PLAIN_LISTS])(
    'does not scroll %s when an item from another list is dropped in view',
    async (kind) => {
      const host = await render(kind, Array(40).fill(30));
      host.estimate.set(100);
      host.onDrop = ({ destination }) =>
        host.rows.update((rows) => insertAt(rows, { id: 'guest', height: 50 }, destination.index));
      await pickUpItem('guest');
      press('ArrowRight');
      for (let i = 0; i < 5; i++) press('ArrowDown');
      await settle();
      expect(slot()).toEqual({ top: 150, bottom: 200 });

      press('Enter');
      await settle();

      expect(focused()).toEqual({ id: 'guest', top: 150, bottom: 200 });
    },
  );

  // As a dialog that closes, or a tab: the page stays where it is
  it.each([...VIRTUAL_LISTS, ...PLAIN_LISTS])(
    'does not scroll to the item when the drop hides %s',
    async (kind) => {
      onTestFinished(() => {
        document.body.style.height = '';
        window.scrollTo(0, 0);
      });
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

      expect(window.scrollY).toBe(0);
    },
  );

  // As Bootstrap sets it on the page, and some apps on everything
  it.each([...VIRTUAL_LISTS, ...PLAIN_LISTS])(
    'shows the slot and focuses the item in %s that scrolls smoothly',
    async (kind) => {
      await pickUp(kind, uneven);
      scroller().style.scrollBehavior = 'smooth';

      moveToIndex(40);
      await settle();
      expectSlotInView();

      press('Escape');
      await settle();
      expect(focused().id).toBe('row-0');
      expect(scroller().scrollTop).toBe(0);
    },
  );

  it.each([...VIRTUAL_LISTS, ...PLAIN_LISTS])('starts with the whole slot in %s', async (kind) => {
    await render(kind);
    scroller().scrollTop = 20;
    await settle();

    await pickUpItem('row-0');

    expect(scroller().scrollTop).toBe(0);
  });
});
