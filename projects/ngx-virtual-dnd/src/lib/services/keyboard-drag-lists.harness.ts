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
import { afterEach, beforeEach, expect } from 'vitest';
import { VdndDragPreview } from '../components/drag-preview.component';
import { VdndPlaceholder } from '../components/placeholder.component';
import { VdndVirtualContent } from '../components/virtual-content.component';
import { VdndSortableList } from '../components/virtual-sortable-list.component';
import { VdndVirtualViewport } from '../components/virtual-viewport.component';
import { VdndDraggable } from '../directives/draggable.directive';
import { VdndDroppable } from '../directives/droppable.directive';
import { VdndGroup } from '../directives/droppable-group.directive';
import { VdndScrollable } from '../directives/scrollable.directive';
import { VdndVirtualFor } from '../directives/virtual-for.directive';
import type { DropEvent } from '../models/drag-drop.models';
import { VDND_SCROLL_CONTAINER, type VdndScrollContainer } from '../tokens/scroll-container.token';
import { reorderItems } from '../utils/drop-helpers';
import { DragStateService } from './drag-state.service';
import { KeyboardDragService } from './keyboard-drag.service';

interface Row {
  id: string;
  height: number;
}

export const VIRTUAL_LISTS = [
  'vdnd-sortable-list',
  'vdnd-virtual-viewport',
  'vdnd-virtual-viewport in a panel',
  'vdnd-virtual-content',
  'vdndScrollable',
];
export const PLAIN_LISTS = ['rows that scroll themselves', 'rows in a page that scrolls'];
/** A virtual list whose scroll container is the app's own, which only hears of scrolls by event */
export const OWN_SCROLL_LIST = 'a scroll container of the app';

/** What the render hook of each row hands to its next phase, or undefined while it hasn't run */
export const rowHooks = new Map<Element, unknown>();

@Directive({ selector: '[vdndDraggable]' })
class RowHookDirective {
  constructor() {
    const row = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    rowHooks.set(row, undefined);
    afterNextRender({ earlyRead: () => 'read', write: (value) => void rowHooks.set(row, value) });
  }
}

@Directive({
  selector: '[vdndOwnScroll]',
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
        <div [vdndDraggable]="row.id" [style.height.px]="row.height"></div>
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
              <div [vdndDraggable]="row.id" [style.height.px]="row.height"></div>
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
                <div [vdndDraggable]="row.id" [style.height.px]="row.height"></div>
              </ng-container>
            </vdnd-virtual-viewport>
            <div style="height: 30px"></div>
          </div>
        }
        @case ('vdnd-virtual-content') {
          <div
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
                <div [vdndDraggable]="row.id" [style.height.px]="row.height"></div>
              </ng-container>
            </vdnd-virtual-content>
          </div>
        }
        @case ('vdndScrollable') {
          <div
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
              <div [vdndDraggable]="row.id" [style.height.px]="row.height"></div>
            </ng-container>
          </div>
        }
        @case ('a scroll container of the app') {
          <div
            vdndOwnScroll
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
              <div [vdndDraggable]="row.id" [style.height.px]="row.height"></div>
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
                [vdndDraggable]="row.id"
                [style.height.px]="row.height"
                [style.margin-bottom.px]="gap()"
              ></div>
            }
          </div>
        }
        @case ('rows in a page that scrolls') {
          <div vdndScrollable style="overflow: auto" [style.height.px]="height()">
            <div vdndDroppable="list" (itemDrop)="onDrop($event)">
              @for (row of rows(); track row.id) {
                @if (placeholderIndex() === $index) {
                  <vdnd-placeholder [height]="slotHeight()" [style.margin-bottom.px]="gap()" />
                }
                <div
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

/**
 * What the specs of a keyboard drag in each kind of list share: call it in a `describe` to render
 * a list of rows for each test, press keys and look at where its slot shows.
 */
export function useListOfRows() {
  let fixture: ComponentFixture<ListOfRows>;
  let service: KeyboardDragService;

  beforeEach(() => {
    service = TestBed.inject(KeyboardDragService);
  });

  afterEach(() => {
    TestBed.inject(DragStateService).cancelDrag();
    fixture.destroy();
  });

  const press = (key: string, target: EventTarget = document): number | null => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    return service.targetIndex();
  };

  const list = (): HTMLElement => fixture.nativeElement.querySelector('[data-droppable-id="list"]');

  /** The element its rows scroll in. */
  const scroller = (): HTMLElement =>
    list().querySelector<HTMLElement>('.vdnd-virtual-viewport') ??
    list().closest<HTMLElement>('.vdnd-scrollable') ??
    list();

  /** Where an element starts and ends below the top edge of the view, rounded. */
  const placeOf = (element: Element | null): { top: number; bottom: number } | null => {
    if (!element) return null;
    const { top, bottom } = element.getBoundingClientRect();
    const viewTop = scroller().getBoundingClientRect().top;
    return { top: Math.round(top - viewTop), bottom: Math.round(bottom - viewTop) };
  };

  /** Where the preview shows: over the slot, and not at all while that is out of view. */
  const preview = () => placeOf(document.querySelector('.vdnd-drag-preview'));

  /** Where the placeholder is, or the preview in rows that scroll themselves, which have none. */
  const slot = () =>
    placeOf(list().querySelector('.vdnd-drag-placeholder, .vdnd-placeholder')) ?? preview();

  /** The item that has the focus, and where it is. */
  const focused = () => {
    const { activeElement } = document;
    return { id: activeElement?.getAttribute('data-draggable-id'), ...placeOf(activeElement) };
  };

  /** Expect all of the slot in view, and the preview on it. */
  const expectSlotInView = (when = ''): void => {
    const shown = slot();
    expect(shown, when).not.toBeNull();
    expect(shown!.top, when).toBeGreaterThanOrEqual(0);
    expect(shown!.bottom, when).toBeLessThanOrEqual(scroller().clientHeight);
    expect(preview(), when).toEqual(shown);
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

  return {
    expectSlotInView,
    focused,
    moveToIndex: (index: number) => service.moveToIndex(index),
    nextFrame,
    pickUp,
    pickUpItem,
    press,
    render,
    scroller,
    settle,
    slot,
    targetIndex: (): number | null => service.targetIndex(),
  };
}
