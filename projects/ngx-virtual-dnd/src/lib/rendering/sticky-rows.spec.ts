import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { VirtualScrollContainerComponent } from '../components/virtual-scroll-container.component';
import { DragStateService } from '../services/drag-state.service';

const LISTS = ['vdnd-virtual-scroll'] as const;

/** 100 rows of 50px, 6 in view, each with a field */
@Component({
  template: `
    <ng-template #row let-id>
      <div class="row" [attr.data-draggable-id]="id"><input /></div>
    </ng-template>
    <!-- Its root is there once the row is checked -->
    <ng-template #controlFlowRow let-id>
      @if (id) {
        <div class="row" [attr.data-draggable-id]="id"></div>
      }
    </ng-template>
    <vdnd-virtual-scroll
      class="scroller"
      droppableId="list"
      [items]="ids"
      [itemHeight]="50"
      [itemIdFn]="idOf"
      [itemTemplate]="controlFlow() ? controlFlowRow : row"
      [stickyItemIds]="stickyIds()"
    />
  `,
  styles: `
    .scroller {
      height: 300px;
    }
    .row {
      height: 50px;
    }
  `,
  imports: [VirtualScrollContainerComponent],
})
class StickyRowsHostComponent {
  readonly list = signal<(typeof LISTS)[number]>('vdnd-virtual-scroll');
  readonly ids = Array.from({ length: 100 }, (_, i) => `${i}`);
  readonly idOf = (id: string): string => id;
  readonly stickyIds = signal(['22']);
  readonly controlFlow = signal(false);
}

describe.each(LISTS)('sticky rows (%s)', (list) => {
  let fixture: ComponentFixture<StickyRowsHostComponent>;
  let scroller: HTMLElement;

  const row = (id: string): HTMLElement | null =>
    scroller.querySelector(`[data-draggable-id="${id}"]`);

  /** How far down in the list a row shows, or null when it is not rendered */
  const topOf = (id: string): number | null => {
    const rect = row(id)?.getBoundingClientRect();
    return rect ? rect.top - scroller.getBoundingClientRect().top + scroller.scrollTop : null;
  };

  /** Scroll as a user does, until the row there renders at the top of the list */
  const scrollTo = async (top: number): Promise<void> => {
    scroller.scrollTop = top;
    await expect.poll(() => topOf(`${Math.floor(top / 50)}`)).toBe(Math.floor(top / 50) * 50);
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
    ['above', 100],
    ['below', -100],
  ])('keep the focus of a field while they scroll away %s the rows', async (_side, step) => {
    await scrollTo(1000);
    const field = row('22')!.querySelector('input')!;
    field.focus({ preventScroll: true });

    for (let i = 1; i <= 9; i++) await scrollTo(1000 + i * step);
    expect(row('21')).toBeNull();
    expect(row('23')).toBeNull();
    expect(document.activeElement).toBe(field);
    expect(topOf('22')).toBe(1100);

    await scrollTo(1000);
    expect(document.activeElement).toBe(field);
    expect(topOf('22')).toBe(1100);
  });

  it('come in at their own places, clear of the rows in view', async () => {
    fixture.componentInstance.controlFlow.set(true);
    await scrollTo(1500);

    fixture.componentInstance.stickyIds.set(['22', '3', '70']);
    await fixture.whenStable();

    expect(['3', '22', '30', '70'].map(topOf)).toEqual([150, 1100, 1500, 3500]);
  });

  it('leave the placeholder in its slot among the rows in view', async () => {
    await scrollTo(1500);
    const item = { draggableId: 'x', droppableId: 'other', element: scroller };
    TestBed.inject(DragStateService).startDrag(
      { ...item, height: 50, width: 100 },
      undefined,
      undefined,
      null,
      'list',
      null,
      32,
    );
    await fixture.whenStable();

    const placeholder = scroller.querySelector('.vdnd-drag-placeholder');
    expect(placeholder?.previousElementSibling).toBe(row('31'));
    expect(placeholder?.nextElementSibling).toBe(row('32'));
    expect(topOf('31')).toBe(1550);
    expect(topOf('32')).toBe(1650);
  });
});
