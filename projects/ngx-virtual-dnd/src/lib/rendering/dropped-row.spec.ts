import { TestBed } from '@angular/core/testing';
import { DragStateService } from '../services/drag-state.service';
import { useListOfRows } from '../services/keyboard-drag-lists.harness';

interface Drag {
  /** How far the list is scrolled: to its end by default (20 rows of 50px, of which 200px show) */
  scrollTop?: number;
  /** The row that moves within the list, or null for an item from another list */
  from?: number | null;
  /** The slot it ends at: before which row of the list */
  to: number;
  /** The height of the dragged item */
  height?: number;
  /** The list the drag ends over */
  over?: string;
  cancel?: boolean;
  /** Whether the app leaves an item from another list where it was */
  refused?: boolean;
  /** What the app does while the item is held there */
  meanwhile?: () => void;
  /** What else the app does in its drop handler */
  thenDo?: () => void;
}

describe.each(['vdnd-sortable-list', 'vdnd-virtual-viewport'])(
  'How far %s is scrolled after a drop into it (#117)',
  (kind) => {
    const { nextFrame, render, scroller, settle } = useListOfRows();

    type List = Awaited<ReturnType<typeof render>>;

    /** Drag an item over the list and end the drag there: the app moves it right away */
    const drag = async (
      list: List,
      {
        scrollTop = 800,
        from = null,
        to,
        height = 50,
        over = 'list',
        cancel = false,
        refused = false,
        meanwhile,
        thenDo,
      }: Drag,
    ): Promise<number> => {
      scroller().scrollTop = scrollTop;
      await settle();
      const dragState = TestBed.inject(DragStateService);
      dragState.startDrag(
        {
          draggableId: from === null ? 'guest' : `row-${from}`,
          droppableId: from === null ? 'other' : 'list',
          element: document.createElement('div'),
          height,
          width: 100,
        },
        { x: 0, y: 0 },
        { x: 0, y: 0 },
        null,
        over,
        to,
        from ?? 0,
      );
      await settle();
      meanwhile?.();
      await settle();
      expect(scroller().scrollTop).toBe(scrollTop);

      if (cancel) {
        dragState.cancelDrag();
      } else {
        // The list's own handler moves a row within it
        dragState.endDrag();
        if (from === null && !refused) {
          const guest = { id: 'guest', height };
          list.rows.update((rows) => [...rows.slice(0, to), guest, ...rows.slice(to)]);
        }
      }
      thenDo?.();
      TestBed.tick();
      const scrolledTo = scroller().scrollTop;
      await settle();
      expect(scroller().scrollTop).toBe(scrolledTo);
      return scrolledTo;
    };

    it('stays, so the row shows where the placeholder was', async () => {
      expect(await drag(await render(kind), { to: 17 })).toBe(800);
    });

    it.each([800, 795])('shows a row dropped after the last one, from %s', async (scrollTop) => {
      expect(await drag(await render(kind), { scrollTop, to: 20 })).toBe(850);
    });

    it('goes just far enough to show all of a row that is partly cut off', async () => {
      // At 950-1000px, with 780-980px in view
      expect(await drag(await render(kind), { scrollTop: 780, to: 19 })).toBe(800);
      expect(await drag(await render(kind), { scrollTop: 120, to: 2 })).toBe(100);
    });

    it('goes there at once in a list that scrolls smoothly', async () => {
      const list = await render(kind);
      scroller().scrollTop = 800;
      scroller().style.scrollBehavior = 'smooth';

      expect(await drag(list, { to: 20 })).toBe(850);
    });

    it('shows the row clear of what covers the edge of the list', async () => {
      const list = await render(kind);
      list.covered.set(40);
      await settle();

      // 160px show, the rows from 840px on
      expect(await drag(list, { scrollTop: 840, to: 20 })).toBe(890);
      expect(await drag(list, { scrollTop: 120, to: 2 })).toBe(100);
    });

    it('stays when the row is far out of view, as its slot was', async () => {
      expect(await drag(await render(kind), { scrollTop: 0, to: 20 })).toBe(0);
      expect(await drag(await render(kind), { scrollTop: 800, to: 2 })).toBe(800);
      // However tall the row is: it starts 800px below the view
      const list = await render(kind, Array(20).fill(50));
      expect(await drag(list, { scrollTop: 0, to: 20, height: 900 })).toBe(0);
    });

    it('goes by the height a measured row from another list has', async () => {
      const list = await render(kind, Array(20).fill(50));

      expect(await drag(list, { to: 20, height: 120 })).toBe(920);
    });

    it('finds a row that moved down within the list', async () => {
      const list = await render(kind, Array(20).fill(50));

      expect(await drag(list, { scrollTop: 780, from: 5, to: 20 })).toBe(800);
    });

    it('stays after a cancelled drag', async () => {
      expect(
        await drag(await render(kind), { scrollTop: 780, from: 19, to: 20, cancel: true }),
      ).toBe(780);
    });

    it('stays after a drop into another list', async () => {
      // The app leaves the row in this list, at the same index and partly cut off
      const drop = { scrollTop: 780, from: 19, to: 19, over: 'elsewhere' };
      expect(await drag(await render(kind), drop)).toBe(780);
    });

    it('opens at its start when it is shown again after that drop', async () => {
      const list = await render(kind);
      expect(await drag(list, { scrollTop: 0, to: 4 })).toBe(50);

      list.kind.set('');
      await nextFrame();
      list.kind.set(kind);
      await settle();

      expect(scroller().scrollTop).toBe(0);
    });

    it.runIf(kind === 'vdnd-virtual-viewport')(
      'stays where the app scrolls it in its drop handler',
      async () => {
        const list = await render(kind);
        // A call from before the drag does not count
        list.scrollToIndex(5);
        await settle();
        expect(await drag(list, { scrollTop: 0, to: 4 })).toBe(50);

        const thenDo = (): void => list.scrollToIndex(0);

        expect(await drag(list, { scrollTop: 0, to: 4, thenDo })).toBe(0);
        expect(await drag(list, { scrollTop: 100, to: 6, thenDo })).toBe(0);
      },
    );

    it('shows the row also when the app scrolled the list during the drag', async () => {
      const list = await render(kind);
      const meanwhile = (): void => list.scrollToIndex(16);

      expect(await drag(list, { scrollTop: 800, to: 20, meanwhile })).toBe(850);
    });

    it('stays when the app does not insert the item', async () => {
      expect(await drag(await render(kind), { scrollTop: 780, to: 19, refused: true })).toBe(780);
    });
  },
);
