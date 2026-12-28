import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { VirtualContentComponent } from '../components/virtual-content.component';
import { VirtualScrollContainerComponent } from '../components/virtual-scroll-container.component';
import { VirtualViewportComponent } from '../components/virtual-viewport.component';
import { DraggableDirective } from '../directives/draggable.directive';
import { DroppableDirective } from '../directives/droppable.directive';
import { DroppableGroupDirective } from '../directives/droppable-group.directive';
import { ScrollableDirective } from '../directives/scrollable.directive';
import { VirtualForDirective } from '../directives/virtual-for.directive';
import { DragStateService } from '../services/drag-state.service';

const LISTS = [
  'vdnd-virtual-scroll',
  'vdndScrollable',
  'vdnd-virtual-viewport',
  'vdnd-virtual-content',
] as const;

/** One list of 100 rows, 40px each, in a scroll container of each kind */
@Component({
  template: `
    <div vdndGroup="group">
      <ng-template #row let-id>
        <div class="row" [vdndDraggable]="id">{{ id }}</div>
      </ng-template>
      @switch (list()) {
        @case ('vdnd-virtual-scroll') {
          <vdnd-virtual-scroll
            class="scroller"
            vdndDroppable="list"
            [items]="ids"
            [itemHeight]="40"
            [itemIdFn]="idOf"
            [itemTemplate]="row"
          />
        }
        @case ('vdndScrollable') {
          <div class="scroller" vdndScrollable vdndDroppable="list">
            <div
              *vdndVirtualFor="let id of ids; itemHeight: 40; trackBy: trackById"
              class="row"
              [vdndDraggable]="id"
            ></div>
          </div>
        }
        @case ('vdnd-virtual-viewport') {
          <vdnd-virtual-viewport class="scroller" vdndDroppable="list" [itemHeight]="40">
            <div
              *vdndVirtualFor="let id of ids; trackBy: trackById"
              class="row"
              [vdndDraggable]="id"
            ></div>
          </vdnd-virtual-viewport>
        }
        @case ('vdnd-virtual-content') {
          <div class="scroller" vdndScrollable>
            <vdnd-virtual-content vdndDroppable="list" [itemHeight]="40">
              <div
                *vdndVirtualFor="let id of ids; trackBy: trackById"
                class="row"
                [vdndDraggable]="id"
              ></div>
            </vdnd-virtual-content>
          </div>
        }
      }
    </div>
  `,
  styles: `
    .scroller {
      height: 300px;
      overflow: auto;
    }
    .row {
      height: 40px;
    }
  `,
  imports: [
    DraggableDirective,
    DroppableDirective,
    DroppableGroupDirective,
    ScrollableDirective,
    VirtualContentComponent,
    VirtualForDirective,
    VirtualScrollContainerComponent,
    VirtualViewportComponent,
  ],
})
class ListHostComponent {
  readonly list = signal<(typeof LISTS)[number]>('vdnd-virtual-scroll');
  readonly ids = Array.from({ length: 100 }, (_, i) => `${i}`);
  readonly idOf = (id: string): string => id;
  readonly trackById = (_index: number, id: string): string => id;
}

describe('a drag that scrolls its list', () => {
  // The scroll event has Angular come by after the hit test of that frame, and before its paint
  it.each(LISTS)('shows the placeholder in the frame of its hit test (%s)', async (list) => {
    const fixture = TestBed.createComponent(ListHostComponent);
    fixture.componentInstance.list.set(list);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    const scroller: HTMLElement = fixture.nativeElement.querySelector('.scroller');
    const { left, top, bottom } = scroller.getBoundingClientRect();
    const dragState = TestBed.inject(DragStateService);
    const mouse = (type: string, y: number): MouseEvent =>
      new MouseEvent(type, { bubbles: true, cancelable: true, clientX: left + 20, clientY: y });

    /** The row right after the placeholder: the item it goes before */
    const shownIndex = (): number => {
      let next = scroller.querySelector('.vdnd-drag-placeholder')?.nextElementSibling;
      while (next && !next.checkVisibility()) next = next.nextElementSibling;
      return Number(next?.getAttribute('data-draggable-id'));
    };
    const slots: { shown: number; index: number | null }[] = [];
    // Added after the list's own listener, so its frame callback comes after what that one queued
    scroller.addEventListener('scroll', () =>
      requestAnimationFrame(() => {
        slots.push({ shown: shownIndex(), index: dragState.placeholderIndex() });
      }),
    );

    const moves = (): number =>
      slots.filter(({ index }, i) => i > 0 && index !== slots[i - 1].index).length;

    // The first frames after a render can be slow
    for (let i = 0; i < 3; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
    scroller.querySelector('.row')!.dispatchEvent(mouse('mousedown', top + 20));
    document.dispatchEvent(mouse('mousemove', bottom - 5));
    await expect.poll(moves, { timeout: 5000 }).toBeGreaterThan(4);
    document.dispatchEvent(mouse('mouseup', bottom - 5));

    // Not none: a frame right after another one has Angular's callback of that one in front
    const late = slots.filter(({ shown, index }) => shown !== index).length;
    expect(late).toBeLessThan(moves() / 2);
    fixture.destroy();
  });
});
