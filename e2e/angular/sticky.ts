import { expect } from 'chai';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { VdndVirtualContent } from '../../projects/ngx-virtual-dnd/src/lib/components/virtual-content.component';
import { VdndVirtualViewport } from '../../projects/ngx-virtual-dnd/src/lib/components/virtual-viewport.component';
import { VdndScrollable } from '../../projects/ngx-virtual-dnd/src/lib/directives/scrollable.directive';
import { VdndVirtualFor } from '../../projects/ngx-virtual-dnd/src/lib/directives/virtual-for.directive';
import { DragStateService } from '../../projects/ngx-virtual-dnd/src/lib/services/drag-state.service';

type List = 'vdndScrollable' | 'vdnd-virtual-viewport' | 'vdnd-virtual-content';

/** 100 rows of 50px, 6 in view, each with a field */
@Component({
  template: `
    @switch (list()) {
      @case ('vdndScrollable') {
        <div data-scroller class="scroller" vdndScrollable>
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
            [attr.data-edge]="first || last"
            [attr.data-draggable-id]="id"
          >
            <input data-field />
          </div>
        </div>
      }
      @case ('vdnd-virtual-viewport') {
        <vdnd-virtual-viewport
          data-scroller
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
                <input data-field />
              </div>
            }
          </ng-container>
        </vdnd-virtual-viewport>
      }
      @case ('vdnd-virtual-content') {
        <div data-scroller class="scroller" vdndScrollable>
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
              <input data-field />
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
  readonly list = signal<List>('vdnd-virtual-viewport');
  readonly ids = signal(Array.from({ length: 100 }, (_, i) => `${i}`));
  readonly idOf = (id: string): string => id;
  readonly stickyIds = signal(['22']);
  readonly recycleRows = signal(false);
  /** The list measures its rows, and counts those it has not rendered yet at this height */
  readonly estimate = signal<number | null>(null);
}

/** Rows that fade out once their item is deleted, not when they scroll away */
@Component({
  template: `
    <vdnd-virtual-viewport data-scroller class="scroller" [itemHeight]="50">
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
export class FadingRowsHostComponent {
  readonly ids = signal(Array.from({ length: 100 }, (_, i) => `${i}`));
  readonly stickyIds = signal(['2']);
  readonly deleted = signal('');
  readonly idOf = (id: string): string => id;
}

export async function sticky(list: List) {
  const fixture = TestBed.createComponent(StickyRowsHostComponent);
  fixture.componentInstance.list.set(list);
  fixture.autoDetectChanges();
  await fixture.whenStable();
  const scroller: HTMLElement = fixture.nativeElement.querySelector('[data-scroller]');
  const row = (id: string): HTMLElement | null =>
    scroller.querySelector(`[data-draggable-id="${id}"]`);

  /** How far down in the list an element shows */
  const topOf = (element: Element): number =>
    element.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;

  /** Every rendered row, in DOM order: its ID, and how far down in the list it shows */
  const rows = (): [string | null, number][] =>
    Array.from(scroller.querySelectorAll('[data-draggable-id]'), (element) => [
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
    await nextLayout();
    expect(rows()).to.deep.equal(inPlace(...[...rendered].sort((a, b) => a - b)));
  };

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

  return { fixture, scroller, row, topOf, rows, inPlace, range, scrollTo, startDrag };
}
// The browser delivers scroll events before animation frames and size changes
// after them. Read the resulting layout in the following frame.
export async function nextLayout() {
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
}
