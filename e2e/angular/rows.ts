import { listPlaceholder } from '../../projects/ngx-virtual-dnd/src/lib/utils/list-draggables';
import { DragIndexCalculatorService } from '../../projects/ngx-virtual-dnd/src/lib/services/drag-index-calculator.service';
import {
  afterNextRender,
  Component,
  computed,
  Directive,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { expect } from 'chai';
import { VdndDragPreview } from '../../projects/ngx-virtual-dnd/src/lib/components/drag-preview.component';
import { VdndPlaceholder } from '../../projects/ngx-virtual-dnd/src/lib/components/placeholder.component';
import { VdndVirtualContent } from '../../projects/ngx-virtual-dnd/src/lib/components/virtual-content.component';
import { VdndSortableList } from '../../projects/ngx-virtual-dnd/src/lib/components/virtual-sortable-list.component';
import { VdndVirtualViewport } from '../../projects/ngx-virtual-dnd/src/lib/components/virtual-viewport.component';
import { VdndDraggable } from '../../projects/ngx-virtual-dnd/src/lib/directives/draggable.directive';
import { VdndDroppable } from '../../projects/ngx-virtual-dnd/src/lib/directives/droppable.directive';
import { VdndGroup } from '../../projects/ngx-virtual-dnd/src/lib/directives/droppable-group.directive';
import { VdndScrollable } from '../../projects/ngx-virtual-dnd/src/lib/directives/scrollable.directive';
import { VdndVirtualFor } from '../../projects/ngx-virtual-dnd/src/lib/directives/virtual-for.directive';
import type { DropEvent } from '../../projects/ngx-virtual-dnd/src/lib/models/drag-drop.models';
import {
  VDND_SCROLL_CONTAINER,
  type VdndScrollContainer,
} from '../../projects/ngx-virtual-dnd/src/lib/tokens/scroll-container.token';
import { reorderItems } from '../../projects/ngx-virtual-dnd/src/lib/utils/drop-helpers';
import { DragStateService } from '../../projects/ngx-virtual-dnd/src/lib/services/drag-state.service';
import { KeyboardDragService } from '../../projects/ngx-virtual-dnd/src/lib/services/keyboard-drag.service';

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

interface Row {
  id: string;
  height: number;
}

/** What the render hook of each row hands to its next phase, or undefined while it hasn't run */
export const rowHooks = new Map<Element, unknown>();

@Directive({ selector: '[appRowHook]' })
class RowHookDirective {
  constructor() {
    const row = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    rowHooks.set(row, undefined);
    afterNextRender({ earlyRead: () => 'read', write: (value) => void rowHooks.set(row, value) });
  }
}

@Directive({
  selector: '[appOwnScroll]',
  host: { '(scroll)': 'scrollTop.set(nativeElement.scrollTop)' },
  providers: [{ provide: VDND_SCROLL_CONTAINER, useExisting: OwnScrollDirective }],
})
class OwnScrollDirective implements VdndScrollContainer {
  readonly nativeElement = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly scrollTop = signal(0);
  readonly containerHeight = signal(200).asReadonly();

  scrollTo(options: ScrollToOptions): void {
    this.nativeElement.scrollTo(options);
  }
}

/** A list of rows that shows 200px at once, in each way to build one, after a list of one item */
@Component({
  template: `
    <div vdndGroup="g">
      <ng-template #row let-row>
        <div appRowHook [vdndDraggable]="row.id" [style.height.px]="row.height"></div>
      </ng-template>
      <div vdndDroppable="other"><div vdndDraggable="guest" style="height: 50px"></div></div>
      @switch (kind()) {
        @case ('vdnd-sortable-list') {
          <vdnd-sortable-list
            droppableId="list"
            vdndGroup="g"
            [items]="rows()"
            [itemHeight]="estimate()"
            [dynamicItemHeight]="measured()"
            [style.height.px]="height()"
            [scrollInsetTop]="covered()"
            [itemIdFn]="idOf"
            [itemTemplate]="row"
            (itemDrop)="onDrop($event)"
          />
        }
        @case ('vdnd-virtual-viewport') {
          <vdnd-virtual-viewport
            vdndDroppable="list"
            (itemDrop)="onDrop($event)"
            [style.height.px]="height()"
            [itemHeight]="estimate()"
            [dynamicItemHeight]="measured()"
            [scrollInsetTop]="covered()"
          >
            <ng-container *vdndVirtualFor="let row of rows(); itemIdFn: idOf">
              <div appRowHook [vdndDraggable]="row.id" [style.height.px]="row.height"></div>
            </ng-container>
          </vdnd-virtual-viewport>
        }
        @case ('vdnd-virtual-viewport in a panel') {
          <!-- The whole panel takes the drops, as the column of a board -->
          <div vdndDroppable="list" (itemDrop)="onDrop($event)">
            <div style="height: 30px"></div>
            <vdnd-virtual-viewport
              [style.height.px]="height()"
              [itemHeight]="estimate()"
              [dynamicItemHeight]="measured()"
              [scrollInsetTop]="covered()"
            >
              <ng-container *vdndVirtualFor="let row of rows(); itemIdFn: idOf">
                <div appRowHook [vdndDraggable]="row.id" [style.height.px]="row.height"></div>
              </ng-container>
            </vdnd-virtual-viewport>
            <div style="height: 30px"></div>
          </div>
        }
        @case ('vdnd-virtual-content') {
          <div
            data-scroll
            vdndScrollable
            style="overflow: auto"
            [style.height.px]="height()"
            [scrollInsetTop]="covered()"
          >
            <!-- Clipped, as a card with round corners -->
            <vdnd-virtual-content
              vdndDroppable="list"
              style="overflow: hidden"
              (itemDrop)="onDrop($event)"
              [itemHeight]="estimate()"
              [dynamicItemHeight]="measured()"
            >
              <ng-container *vdndVirtualFor="let row of rows(); itemIdFn: idOf">
                <div appRowHook [vdndDraggable]="row.id" [style.height.px]="row.height"></div>
              </ng-container>
            </vdnd-virtual-content>
          </div>
        }
        @case ('vdndScrollable') {
          <div
            data-scroll
            vdndScrollable
            vdndDroppable="list"
            (itemDrop)="onDrop($event)"
            style="overflow: auto"
            [style.height.px]="height()"
            [scrollInsetTop]="covered()"
          >
            <ng-container
              *vdndVirtualFor="
                let row of rows();
                itemIdFn: idOf;
                itemHeight: estimate();
                dynamicItemHeight: measured()
              "
            >
              <div appRowHook [vdndDraggable]="row.id" [style.height.px]="row.height"></div>
            </ng-container>
          </div>
        }
        @case ('a scroll container of the app') {
          <div
            appOwnScroll
            vdndDroppable="list"
            (itemDrop)="onDrop($event)"
            style="height: 200px; overflow: auto"
          >
            <ng-container
              *vdndVirtualFor="
                let row of rows();
                itemIdFn: idOf;
                itemHeight: estimate();
                dynamicItemHeight: measured()
              "
            >
              <div appRowHook [vdndDraggable]="row.id" [style.height.px]="row.height"></div>
            </ng-container>
          </div>
        }
        @case ('rows that scroll themselves') {
          <div
            vdndDroppable="list"
            (itemDrop)="onDrop($event)"
            style="overflow: auto"
            [style.height.px]="height()"
          >
            @for (row of rows(); track row.id) {
              <div
                appRowHook
                [vdndDraggable]="row.id"
                [style.height.px]="row.height"
                [style.margin-bottom.px]="gap()"
              ></div>
            }
          </div>
        }
        @case ('rows in a page that scrolls') {
          <div data-scroll vdndScrollable style="overflow: auto" [style.height.px]="height()">
            <div vdndDroppable="list" (itemDrop)="onDrop($event)">
              @for (row of rows(); track row.id) {
                @if (placeholderIndex() === $index) {
                  <vdnd-placeholder [height]="slotHeight()" [style.margin-bottom.px]="gap()" />
                }
                <div
                  appRowHook
                  [vdndDraggable]="row.id"
                  [style.height.px]="row.height"
                  [style.margin-bottom.px]="gap()"
                ></div>
              }
              @if (placeholderIndex() === rows().length) {
                <vdnd-placeholder [height]="slotHeight()" [style.margin-bottom.px]="gap()" />
              }
            </div>
          </div>
        }
      }
    </div>
    <vdnd-drag-preview />
  `,
  imports: [
    VdndDragPreview,
    VdndDraggable,
    VdndDroppable,
    VdndGroup,
    OwnScrollDirective,
    VdndPlaceholder,
    RowHookDirective,
    VdndScrollable,
    VdndVirtualContent,
    VdndVirtualFor,
    VdndSortableList,
    VdndVirtualViewport,
  ],
})
class ListOfRows {
  private readonly sortableList = viewChild<VdndSortableList<Row>>(VdndSortableList);
  private readonly virtualFor = viewChild<VdndVirtualFor<Row>>(VdndVirtualFor);
  readonly #dragState = inject(DragStateService);
  readonly placeholderIndex = computed(() =>
    this.#dragState.activeDroppableId() === 'list' ? this.#dragState.placeholderIndex() : null,
  );
  readonly slotHeight = computed(() => this.#dragState.draggedItem()?.height ?? 0);
  readonly kind = signal('');
  readonly rows = signal<Row[]>([]);
  readonly height = signal(200);
  readonly estimate = signal(50);
  readonly measured = signal(false);
  readonly covered = signal(0);
  readonly gap = signal(0);
  readonly idOf = (row: Row): string => row.id;
  onDrop = (event: DropEvent): void => reorderItems(event, this.rows);

  scrollToIndex(index: number): void {
    (this.sortableList() ?? this.virtualFor())!.scrollToIndex(index);
  }
}

export function createRows() {
  let fixture: ComponentFixture<ListOfRows>;
  const service = TestBed.inject(KeyboardDragService);
  const press = (key: string, target: EventTarget = document): number | null => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    return service.targetIndex();
  };

  const list = (): HTMLElement => fixture.nativeElement.querySelector('[data-droppable-id="list"]');

  /** The element its rows scroll in. */
  const scroller = (): HTMLElement =>
    list().querySelector<HTMLElement>('[data-virtual-viewport]') ??
    list().closest<HTMLElement>('[data-scroll]') ??
    list();

  /** Where an element starts and ends below the top edge of the view, rounded. */
  const placeOf = (element: Element | null): { top: number; bottom: number } | null => {
    if (!element) return null;
    const { top, bottom } = element.getBoundingClientRect();
    const viewTop = scroller().getBoundingClientRect().top;
    return { top: Math.round(top - viewTop), bottom: Math.round(bottom - viewTop) };
  };

  /** Where the preview shows: over the slot, and not at all while that is out of view. */
  const preview = () => placeOf(document.querySelector('[data-testid="vdnd-drag-preview"]'));

  /** Where the placeholder is, or the preview in rows that scroll themselves, which have none. */
  const slot = () => placeOf(listPlaceholder(list())) ?? preview();

  /** The item that has the focus, and where it is. */
  const focused = () => {
    const { activeElement } = document;
    return { id: activeElement?.getAttribute('data-draggable-id'), ...placeOf(activeElement) };
  };

  /** Expect all of the slot in view, and the preview on it. */
  const expectSlotInView = (when = ''): void => {
    const shown = slot();
    expect(shown, when).not.to.equal(null);
    expect(shown!.top, when).to.be.at.least(0);
    expect(shown!.bottom, when).to.be.at.most(scroller().clientHeight);
    expect(preview(), when).to.deep.equal(shown);
  };

  const nextFrame = async (): Promise<void> => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    TestBed.tick();
  };

  /** Lets the browser scroll, render and report sizes, until two more frames change nothing. */
  const settle = async (): Promise<void> => {
    let shown = '';
    for (let frame = 0, same = 0; same < 2 && frame < 20; frame++) {
      await nextFrame();
      const before = shown;
      const { scrollTop, scrollHeight } = scroller();
      shown = JSON.stringify([scrollTop, scrollHeight, slot(), preview()]);
      same = shown === before ? same + 1 : 0;
    }
  };

  /** Render a list with rows of these heights, or 20 rows of 50px. */
  const render = async (kind: string, heights?: number[]): Promise<ListOfRows> => {
    fixture?.destroy();
    fixture = TestBed.createComponent(ListOfRows);
    const host = fixture.componentInstance;
    host.kind.set(kind);
    host.rows.set((heights ?? Array(20).fill(50)).map((height, i) => ({ id: `row-${i}`, height })));
    host.measured.set(heights !== undefined);
    fixture.autoDetectChanges();
    await settle();
    return host;
  };

  const pickUpItem = async (id: string): Promise<void> => {
    press(' ', fixture.nativeElement.querySelector(`[data-draggable-id="${id}"]`));
    await settle();
  };

  /** Render the list and pick up its first row. */
  const pickUp = async (kind: string, heights?: number[]): Promise<ListOfRows> => {
    const host = await render(kind, heights);
    await pickUpItem('row-0');
    return host;
  };

  const moveToIndex = (index: number) => service.moveToIndex(index);
  const targetIndex = () => service.targetIndex();

  // Rows of 80, 20 and 110px, estimated at 50px until they render
  const uneven = Array.from({ length: 60 }, (_, i) => [80, 20, 110][i % 3]);

  /** Expect the focus on the item, and all of it in view. */
  const expectFocusInView = (id: string): void => {
    const { top, bottom, ...item } = focused();
    expect(item.id).to.equal(id);
    expect(top).to.be.at.least(0);
    expect(bottom).to.be.at.most(200);
  };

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
    // A test can drop several external rows into the same list.
    const id = from === null ? `guest-${list.rows().length}` : `row-${from}`;
    dragState.startDrag(
      {
        draggableId: id,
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
    if (meanwhile) {
      meanwhile();
      await settle();
    }
    expect(scroller().scrollTop).to.equal(scrollTop);

    if (cancel) {
      dragState.cancelDrag();
    } else {
      // The list's own handler moves a row within it
      dragState.endDrag();
      if (from === null && !refused) {
        const guest = { id, height };
        list.rows.update((rows) => [...rows.slice(0, to), guest, ...rows.slice(to)]);
      }
    }
    thenDo?.();
    TestBed.tick();
    const scrolledTo = scroller().scrollTop;
    await settle();
    expect(scroller().scrollTop).to.equal(scrolledTo);
    return scrolledTo;
  };

  /** Hold an item from another list over the list, scrolled to its end: 200px of it show */
  const holdOverEnd = async (height: number): Promise<void> => {
    TestBed.inject(DragStateService).startDrag(
      {
        draggableId: 'guest',
        droppableId: 'other',
        element: document.createElement('div'),
        height,
        width: 100,
      },
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      null,
      'list',
      19,
      null,
    );
    // Directly in vdndScrollable the room for the slot only shows with the last rows
    for (let times = 0; times < 2; times++) {
      TestBed.tick();
      scroller().scrollTop = scroller().scrollHeight;
      await settle();
    }
  };

  /**
   * The slots of that item as the pointer moves down the list, held `grabY` px below its top: also
   * where `constrainToContainer` of its own list keeps it inside the scroll container
   */
  const slotsOnTheWayDown = (height: number, grabY: number, keptInside = false): number[] => {
    const { top, bottom } = scroller().getBoundingClientRect();
    const slots = new Set<number>();
    for (let y = top; y < bottom; y++) {
      slots.add(
        TestBed.inject(DragIndexCalculatorService).calculatePlaceholderIndex({
          droppableElement: document.querySelector<HTMLElement>('[data-droppable-id="list"]')!,
          position: { x: 10, y: keptInside ? Math.min(y, bottom - height + grabY) : y },
          pointerY: y,
          grabOffset: { x: 10, y: grabY },
          draggedItemHeight: height,
          sourceDroppableId: 'other',
          sourceIndex: 0,
        }),
      );
    }
    return [...slots];
  };

  return {
    press,
    scroller,
    slot,
    focused,
    expectSlotInView,
    expectFocusInView,
    nextFrame,
    settle,
    render,
    pickUpItem,
    pickUp,
    moveToIndex,
    targetIndex,
    uneven,
    drag,
    holdOverEnd,
    slotsOnTheWayDown,
    rowHooks,
  };
}
