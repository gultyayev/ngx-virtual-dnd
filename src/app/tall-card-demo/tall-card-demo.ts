import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import {
  DraggableDirective,
  DragPreviewComponent,
  DropEvent,
  DroppableDirective,
  DroppableGroupDirective,
  moveItem,
  ScrollableDirective,
  VirtualContentComponent,
  VirtualForDirective,
  VirtualScrollContainerComponent,
  VirtualViewportComponent,
} from 'ngx-virtual-dnd';
import { DragStateDebugComponent } from '../drag-state-debug/drag-state-debug';

interface Row {
  id: string;
  height: number;
}

const createRows = (list: string, count: number, height: (index: number) => number): Row[] =>
  Array.from({ length: count }, (_, i) => ({ id: `${list}-${i}`, height: height(i) }));

/**
 * E2E fixture for a card several rows tall dragged into lists of short rows, one of each kind:
 * `fixed`, `dynamic` and `footer` (a `vdnd-virtual-scroll`, the last with a footer below it inside
 * the droppable), `viewport`, and `page` (page scroll, with content below the list). `?rows=3`
 * makes them short enough not to scroll. In a fixed-height list, a card becomes a row like the
 * others.
 */
@Component({
  selector: 'app-tall-card-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DraggableDirective,
    DroppableDirective,
    DroppableGroupDirective,
    DragPreviewComponent,
    DragStateDebugComponent,
    ScrollableDirective,
    VirtualContentComponent,
    VirtualForDirective,
    VirtualScrollContainerComponent,
    VirtualViewportComponent,
  ],
  template: `
    <main class="tc" vdndGroup="tall-card">
      <div class="tc-list" vdndDroppable="cards" (drop)="onDrop($event)">
        @for (card of cards(); track card.id) {
          <div class="tc-row" [style.height.px]="card.height" [vdndDraggable]="card.id">
            {{ card.id }}
          </div>
        }
      </div>

      <div class="tc-list" vdndDroppable="fixed" (drop)="onDrop($event)">
        <vdnd-virtual-scroll
          data-scroller="fixed"
          droppableId="fixed"
          [items]="fixed()"
          [itemHeight]="50"
          [containerHeight]="300"
          [itemIdFn]="idOf"
          [itemTemplate]="fixedRow"
        />
      </div>

      <div class="tc-list" vdndDroppable="footer" (drop)="onDrop($event)">
        <vdnd-virtual-scroll
          data-scroller="footer"
          droppableId="footer"
          [items]="footer()"
          [itemHeight]="50"
          [containerHeight]="300"
          [itemIdFn]="idOf"
          [itemTemplate]="fixedRow"
        />
        <div class="tc-footer">Add a row</div>
      </div>

      <div class="tc-list" vdndDroppable="dynamic" (drop)="onDrop($event)">
        <vdnd-virtual-scroll
          data-scroller="dynamic"
          droppableId="dynamic"
          [items]="dynamic()"
          [itemHeight]="50"
          [dynamicItemHeight]="true"
          [containerHeight]="300"
          [itemIdFn]="idOf"
          [itemTemplate]="dynamicRow"
        />
      </div>

      <vdnd-virtual-viewport
        class="tc-list tc-viewport"
        data-scroller="viewport"
        vdndDroppable="viewport"
        [itemHeight]="50"
        [dynamicItemHeight]="true"
        (drop)="onDrop($event)"
      >
        <ng-container *vdndVirtualFor="let row of viewport(); trackBy: trackById">
          <div class="tc-row" [style.height.px]="row.height" [vdndDraggable]="row.id">
            {{ row.id }}
          </div>
        </ng-container>
      </vdnd-virtual-viewport>

      <div class="tc-list tc-page" data-scroller="page" vdndScrollable>
        <vdnd-virtual-content
          vdndDroppable="page"
          [itemHeight]="50"
          [dynamicItemHeight]="true"
          (drop)="onDrop($event)"
        >
          <ng-container *vdndVirtualFor="let row of page(); trackBy: trackById">
            <div class="tc-row" [style.height.px]="row.height" [vdndDraggable]="row.id">
              {{ row.id }}
            </div>
          </ng-container>
        </vdnd-virtual-content>
        <div class="tc-below" data-testid="below-page">Below the list</div>
      </div>
    </main>

    <ng-template #fixedRow let-row>
      <div class="tc-row tc-row-fixed" [vdndDraggable]="row.id">{{ row.id }}</div>
    </ng-template>
    <ng-template #dynamicRow let-row>
      <div class="tc-row" [style.height.px]="row.height" [vdndDraggable]="row.id">
        {{ row.id }}
      </div>
    </ng-template>

    <output hidden data-testid="last-drop">{{ lastDrop() }}</output>
    <vdnd-drag-preview />
    <app-drag-state-debug />
  `,
  styles: `
    .tc {
      display: flex;
      align-items: flex-start;
      gap: 16px;
      padding: 24px 16px;
    }

    .tc-list {
      width: 180px;
      border-radius: 8px;
      background: var(--surface-raised);
    }

    .tc-viewport {
      height: 300px;
    }

    .tc-page {
      height: 450px;
      overflow: auto;
    }

    .tc-row {
      box-sizing: border-box;
      padding: 8px 12px;
      border: 1px solid var(--line);
      background: var(--surface);
      color: var(--ink);
    }

    .tc-row-fixed {
      height: 50px;
    }

    .tc-footer {
      height: 60px;
      color: var(--ink);
    }

    .tc-below {
      height: 200px;
      color: var(--ink);
    }
  `,
})
export class TallCardDemoComponent {
  readonly #rows = Number(inject(ActivatedRoute).snapshot.queryParamMap.get('rows') ?? 30);

  protected readonly cards = signal(createRows('card', 3, () => 200));
  protected readonly fixed = signal(createRows('fixed', this.#rows, () => 50));
  protected readonly footer = signal(createRows('footer', this.#rows, () => 50));
  protected readonly dynamic = signal(createRows('dynamic', this.#rows, (i) => 50 + (i % 3) * 20));
  protected readonly viewport = signal(createRows('viewport', this.#rows, () => 50));
  protected readonly page = signal(createRows('page', this.#rows, () => 50));
  /** The droppable ID and index of the last drop, as `list:index` */
  protected readonly lastDrop = signal('');

  protected readonly idOf = (row: Row): string => row.id;
  protected readonly trackById = (_index: number, row: Row): string => row.id;

  protected onDrop(event: DropEvent): void {
    this.lastDrop.set(`${event.destination.droppableId}:${event.destination.index}`);
    moveItem(event, {
      cards: this.cards,
      fixed: this.fixed,
      footer: this.footer,
      dynamic: this.dynamic,
      viewport: this.viewport,
      page: this.page,
    });
  }
}
