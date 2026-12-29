import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { VdndVirtualContent } from '../components/virtual-content.component';
import { VdndVirtualViewport } from '../components/virtual-viewport.component';
import { VdndScrollable } from '../directives/scrollable.directive';
import { VdndVirtualFor } from '../directives/virtual-for.directive';
import { DragStateService } from '../services/drag-state.service';

const LISTS = ['vdndScrollable', 'vdnd-virtual-viewport', 'vdnd-virtual-content'] as const;

/** 100 rows of 50px, 6 in view, each with a field */
@Component({
  template: `
    @switch (list()) {
      @case ('vdndScrollable') {
        <div class="scroller" vdndScrollable>
          <div
            *vdndVirtualFor="
              let id of ids();
              let first = first;
              let last = last;
              itemHeight: estimate() ?? 50;
              dynamicItemHeight: estimate() !== null;
              itemIdFn: idOf;
              stickyItemIds: stickyIds();
              recycleRows: recycleRows();
              droppableId: 'list'
            "
            class="row"
            [class.edge]="first || last"
            [attr.data-draggable-id]="id"
          >
            <input />
          </div>
        </div>
      }
      @case ('vdnd-virtual-viewport') {
        <vdnd-virtual-viewport
          class="scroller"
          [itemHeight]="estimate() ?? 50"
          [dynamicItemHeight]="estimate() !== null"
        >
          <ng-container
            *vdndVirtualFor="
              let id of ids();
              itemIdFn: idOf;
              stickyItemIds: stickyIds();
              recycleRows: recycleRows();
              droppableId: 'list'
            "
          >
            <!-- The root of the row is there once the row is checked -->
            @if (id) {
              <div class="row" [attr.data-draggable-id]="id">
                <input />
              </div>
            }
          </ng-container>
        </vdnd-virtual-viewport>
      }
      @case ('vdnd-virtual-content') {
        <div class="scroller" vdndScrollable>
          <vdnd-virtual-content
            [itemHeight]="estimate() ?? 50"
            [dynamicItemHeight]="estimate() !== null"
          >
            <div
              *vdndVirtualFor="
                let id of ids();
                itemIdFn: idOf;
                stickyItemIds: stickyIds();
                recycleRows: recycleRows();
                droppableId: 'list'
              "
              class="row"
              [attr.data-draggable-id]="id"
            >
              <input />
            </div>
          </vdnd-virtual-content>
        </div>
      }
    }
  `,
  styles: `
    .scroller {
      height: 300px;
      overflow: auto;
    }
    .row {
      height: 50px;
    }
  `,
  imports: [VdndScrollable, VdndVirtualContent, VdndVirtualFor, VdndVirtualViewport],
})
class StickyRowsHostComponent {
  readonly list = signal<(typeof LISTS)[number]>('vdnd-virtual-viewport');
  readonly ids = signal(Array.from({ length: 100 }, (_, i) => `${i}`));
  readonly idOf = (id: string): string => id;
  readonly stickyIds = signal(['22']);
  readonly recycleRows = signal(false);
  /** The list measures its rows, and counts those it has not rendered yet at this height */
  readonly estimate = signal<number | null>(null);
}

describe.each(LISTS)('sticky rows (%s)', (list) => {
  let fixture: ComponentFixture<StickyRowsHostComponent>;
  let scroller: HTMLElement;

  const row = (id: string): HTMLElement | null =>
    scroller.querySelector(`[data-draggable-id="${id}"]`);

  /** How far down in the list an element shows */
  const topOf = (element: Element): number =>
    element.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;

  /** Every rendered row, in DOM order: its ID, and how far down in the list it shows */
  const rows = (): [string | null, number][] =>
    Array.from(scroller.querySelectorAll('.row'), (element) => [
      element.getAttribute('data-draggable-id'),
      topOf(element),
    ]);

  /** What `rows` gives for these items, each in its own place */
  const inPlace = (...indices: number[]): [string, number][] =>
    indices.map((index) => [`${index}`, index * 50]);

  const range = (from: number, to: number): number[] =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i);

  /** Scroll as a user does: the rows in view, and 3 on each side, with the row kept outside them */
  const scrollTo = async (index: number, ...kept: number[]): Promise<void> => {
    scroller.scrollTop = index * 50;
    const rendered = new Set([...range(Math.max(0, index - 3), index + 9), ...kept]);
    await expect.poll(rows).toEqual(inPlace(...[...rendered].sort((a, b) => a - b)));
  };

  beforeEach(async () => {
    fixture = TestBed.createComponent(StickyRowsHostComponent);
    fixture.componentInstance.list.set(list);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    scroller = fixture.nativeElement.querySelector('.scroller');
  });

  afterEach(() => {
    TestBed.inject(DragStateService).endDrag();
    fixture.destroy();
  });

  // As when an app keeps an open editor rendered: moved in the DOM, it would lose the focus
  it.each([
    ['above', 2],
    ['below', -2],
  ])('keep the focus of a field while they scroll away %s the rows', async (_side, step) => {
    await scrollTo(20);
    const field = row('22')!.querySelector('input')!;
    field.focus({ preventScroll: true });
    const { scrollHeight } = scroller;

    for (let i = 1; i <= 9; i++) await scrollTo(20 + i * step, 22);
    expect(document.activeElement).toBe(field);
    expect(scroller.scrollHeight).toBe(scrollHeight);

    await scrollTo(20);
    expect(document.activeElement).toBe(field);
  });

  // Recycled, its element shows the row that a taller list has room for
  it.each([false, true])(
    'leave with the rows around them once they are sticky no more (recycled: %s)',
    async (recycle) => {
      fixture.componentInstance.recycleRows.set(recycle);
      await scrollTo(20);
      await scrollTo(40, 22);

      fixture.componentInstance.stickyIds.set([]);

      await expect.poll(rows).toEqual(inPlace(...range(37, 49)));
      scroller.style.height = '350px';
      await expect.poll(rows).toEqual(inPlace(...range(37, 50)));
    },
  );

  it('come in at their own places, clear of the rows in view', async () => {
    await scrollTo(40, 22);

    fixture.componentInstance.stickyIds.set(['70', '3', '22', 'none']);
    await fixture.whenStable();

    expect(rows()).toEqual(inPlace(3, 22, ...range(37, 49), 70));
  });

  it('move with the measured heights of the rows before them', async () => {
    fixture.componentInstance.estimate.set(52);

    // Rows 0-9 render, and 12 more are before it
    await expect.poll(() => topOf(row('22')!)).toBe(10 * 50 + 12 * 52);
  });

  // Here the rows are in the flow, so an app can have a use for its own
  if (list !== 'vdndScrollable') {
    it('keep a style the app sets on them while they are kept', async () => {
      await scrollTo(20);
      await scrollTo(40, 22);

      row('22')!.style.top = '7px';
      scroller.scrollTop = 60 * 50;
      await expect.poll(() => row('60')).not.toBeNull();
      expect(row('22')!.style.top).toBe('7px');

      scroller.scrollTop = 20 * 50;
      await expect.poll(() => row('20')).not.toBeNull();
      expect(row('22')!.getAttribute('style')).toBe('top: 7px;');
    });
  }

  if (list === 'vdndScrollable') {
    it('are `first` or `last` as the first or last item of the list, as other rows', async () => {
      fixture.componentInstance.stickyIds.set(['0', '20', '99']);
      await scrollTo(40, 0, 20, 99);

      const edges = Array.from(scroller.querySelectorAll<HTMLElement>('.edge'));
      expect(edges.map((edge) => edge.dataset['draggableId'])).toEqual(['0', '99']);
    });
  }

  it('go to the new places of their items', async () => {
    await scrollTo(40, 22);

    // As when row 0 is dropped at the end
    fixture.componentInstance.ids.update(([first, ...others]) => [...others, first]);
    await fixture.whenStable();

    expect(rows()[0]).toEqual(['22', 21 * 50]);
  });

  /** Drag an item over the list, with the placeholder before row 32 */
  const startDrag = async (
    draggableId: string,
    droppableId: string,
    { height = 50, before = 32 } = {},
  ): Promise<void> => {
    TestBed.inject(DragStateService).startDrag(
      { draggableId, droppableId, element: scroller, height, width: 100 },
      undefined,
      undefined,
      null,
      'list',
      before,
      droppableId === 'list' ? Number(draggableId) : null,
    );
    await fixture.whenStable();
  };

  it('render once while they are dragged', async () => {
    await scrollTo(20);
    await startDrag('22', 'list');
    scroller.scrollTop = 3000;
    await expect.poll(() => row('60')).not.toBeNull();

    expect(row('21')).toBeNull();
    expect(scroller.querySelectorAll('[data-draggable-id="22"]').length).toBe(1);
  });

  // Its gap pushes down the rows below it, those out of view too
  it.each([
    ['another list', 'x', 'other', 22 * 50 + 250],
    // It fills the slot the dragged row leaves
    ['this list', '2', 'list', 21 * 50 + 250],
  ])('are below the slot of a tall row dragged from %s', async (_from, id, droppableId, top) => {
    fixture.componentInstance.estimate.set(50);
    await scrollTo(0, 22);
    await startDrag(id, droppableId, { height: 250, before: 3 });

    await expect.poll(() => topOf(row('22')!)).toBe(top);
  });

  it('leave the placeholder in its slot among the rows in view', async () => {
    await scrollTo(20);
    await scrollTo(30, 22);
    await startDrag('x', 'other');

    const placeholder = scroller.querySelector('.vdnd-drag-placeholder')!;
    expect(placeholder.previousElementSibling).toBe(row('31'));
    expect(placeholder.nextElementSibling).toBe(row('32'));
    expect([row('22')!, row('31')!, placeholder, row('32')!].map(topOf)).toEqual([
      1100, 1550, 1600, 1650,
    ]);
  });
});

/** Rows that fade out once their item is deleted, not when they scroll away */
@Component({
  template: `
    <vdnd-virtual-viewport class="scroller" [itemHeight]="50">
      <div
        *vdndVirtualFor="let id of ids(); itemIdFn: idOf; stickyItemIds: stickyIds()"
        class="row"
        [attr.data-draggable-id]="id"
        [animate.leave]="deleted() === id ? 'fade' : ''"
      ></div>
    </vdnd-virtual-viewport>
  `,
  styles: `
    .scroller {
      height: 300px;
      overflow: auto;
    }
    .row {
      height: 50px;
    }
    .fade {
      animation: fade 10s;
    }
    @keyframes fade {
      to {
        opacity: 0;
      }
    }
  `,
  imports: [VdndVirtualFor, VdndVirtualViewport],
})
class FadingRowsHostComponent {
  readonly ids = signal(Array.from({ length: 100 }, (_, i) => `${i}`));
  readonly stickyIds = signal(['2']);
  readonly deleted = signal('');
  readonly idOf = (id: string): string => id;
}

it('a deleted sticky row fades out where it is, not among the rows in view', async () => {
  TestBed.configureTestingModule({ animationsEnabled: true });
  const fixture = TestBed.createComponent(FadingRowsHostComponent);
  const host = fixture.componentInstance;
  fixture.autoDetectChanges();
  await fixture.whenStable();
  const scroller: HTMLElement = fixture.nativeElement.querySelector('.scroller');
  const topOf = (id: string): number =>
    scroller.querySelector(`[data-draggable-id="${id}"]`)!.getBoundingClientRect().top -
    scroller.getBoundingClientRect().top;
  scroller.scrollTop = 2000;
  await expect.poll(() => scroller.querySelector('[data-draggable-id="49"]')).not.toBeNull();

  host.deleted.set('2');
  host.stickyIds.set([]);
  host.ids.update((ids) => ids.filter((id) => id !== '2'));
  await fixture.whenStable();

  expect(scroller.querySelector('.fade')).not.toBeNull();
  expect([topOf('2'), topOf('41')]).toEqual([2 * 50 - 2000, 0]);
  fixture.destroy();
});
