import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { VirtualScrollContainerComponent } from '../components/virtual-scroll-container.component';
import { VirtualSortableListComponent } from '../components/virtual-sortable-list.component';
import { VirtualViewportComponent } from '../components/virtual-viewport.component';
import { VirtualForDirective } from '../directives/virtual-for.directive';
import { provideVdndRecycleRows } from './recycle-rows.token';

/** Lists of 100 rows of 50px, 200px high. Without `own()`, they don't bind `recycleRows` at all. */
abstract class Rows {
  readonly rows = Array.from({ length: 100 }, (_, i) => `row-${i}`);
  readonly rowId = (row: string): string => row;
  readonly own = signal<boolean | undefined>(undefined);
}

@Component({
  template: `
    <vdnd-virtual-viewport class="scroller" [itemHeight]="50" style="height: 200px">
      @if (own() === undefined) {
        <div *vdndVirtualFor="let row of rows; itemIdFn: rowId" class="row" style="height: 50px">
          {{ row }}
        </div>
      } @else {
        <div
          *vdndVirtualFor="let row of rows; itemIdFn: rowId; recycleRows: own()!"
          class="row"
          style="height: 50px"
        >
          {{ row }}
        </div>
      }
    </vdnd-virtual-viewport>
  `,
  imports: [VirtualViewportComponent, VirtualForDirective],
})
class VirtualForRows extends Rows {}

@Component({
  template: `
    <ng-template #tpl let-row>
      <div class="row" style="height: 50px">{{ row }}</div>
    </ng-template>
    @if (own() === undefined) {
      <vdnd-sortable-list
        [items]="rows"
        [itemHeight]="50"
        [containerHeight]="200"
        [itemIdFn]="rowId"
        [itemTemplate]="tpl"
      />
    } @else {
      <vdnd-sortable-list
        [items]="rows"
        [itemHeight]="50"
        [containerHeight]="200"
        [itemIdFn]="rowId"
        [itemTemplate]="tpl"
        [recycleRows]="own()!"
      />
    }
  `,
  imports: [VirtualSortableListComponent],
})
class SortableListRows extends Rows {}

@Component({
  template: `
    <ng-template #tpl let-row>
      <div class="row" style="height: 50px">{{ row }}</div>
    </ng-template>
    @if (own() === undefined) {
      <vdnd-virtual-scroll
        [items]="rows"
        [itemHeight]="50"
        [containerHeight]="200"
        [itemIdFn]="rowId"
        [itemTemplate]="tpl"
      />
    } @else {
      <vdnd-virtual-scroll
        [items]="rows"
        [itemHeight]="50"
        [containerHeight]="200"
        [itemIdFn]="rowId"
        [itemTemplate]="tpl"
        [recycleRows]="own()!"
      />
    }
  `,
  imports: [VirtualScrollContainerComponent],
})
class VirtualScrollRows extends Rows {}

describe('recycleRows', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  });

  for (const [name, host, scrollerSelector] of [
    ['*vdndVirtualFor', VirtualForRows, '.scroller'],
    ['vdnd-sortable-list', SortableListRows, 'vdnd-virtual-scroll'],
    ['vdnd-virtual-scroll', VirtualScrollRows, 'vdnd-virtual-scroll'],
  ] as const) {
    describe(name, () => {
      /** Whether a scroll past every rendered row shows the new ones in elements of the old ones */
      const recycles = async (own?: boolean): Promise<boolean> => {
        const fixture = TestBed.createComponent<Rows>(host);
        fixture.componentInstance.own.set(own);
        await fixture.whenStable();
        const element: HTMLElement = fixture.nativeElement;
        const rows = (): Element[] => Array.from(element.querySelectorAll('.row'));
        const before = rows();
        const scroller = element.querySelector(scrollerSelector)!;

        scroller.scrollTop = 2500;
        scroller.dispatchEvent(new Event('scroll'));
        await fixture.whenStable();

        const after = rows();
        expect(after.map((row) => row.textContent?.trim())).toContain('row-50');
        fixture.destroy();
        return after.some((row) => before.includes(row));
      };

      it('creates new rows by default', async () => {
        expect(await recycles()).toBe(false);
      });

      it('recycles them with recycleRows', async () => {
        expect(await recycles(true)).toBe(true);
      });

      it('recycles them with provideVdndRecycleRows(true), unless recycleRows is off', async () => {
        TestBed.configureTestingModule({ providers: [provideVdndRecycleRows(true)] });

        expect(await recycles()).toBe(true);
        expect(await recycles(false)).toBe(false);
      });
    });
  }
});
