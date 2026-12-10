import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import {
  DraggableDirective,
  DragPreviewComponent,
  DropEvent,
  DroppableDirective,
  DroppableGroupDirective,
  reorderItems,
  VirtualForDirective,
  VirtualSortableListComponent,
  VirtualViewportComponent,
} from 'ngx-virtual-dnd';

interface Row {
  id: string;
  name: string;
  /** Whether the row fades out when it leaves (`animate.leave`) */
  fades: boolean;
}

function createRows(prefix: string, label: string, count: number): Row[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `${prefix}-${i}`,
    name: `${label} ${i}`,
    fades: i % 2 === 0,
  }));
}

/**
 * E2E fixture: even rows play a leave animation (`animate.leave`), odd rows don't. Angular removes
 * a leaving row's element only when that animation ends, so the view of a row that fades out
 * must not render a row that scrolls in; the views of the other rows are recycled. "Rows" is a
 * `vdnd-sortable-list` with `recycleRows`; "Viewport rows" renders its rows with
 * `*vdndVirtualFor`, which always recycles. "Plain rows" is an `@for` of rows that all fade out:
 * a drag from it replaces its first row, as a live update would.
 */
@Component({
  selector: 'app-row-leave-animation-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    VirtualSortableListComponent,
    VirtualViewportComponent,
    VirtualForDirective,
    DroppableDirective,
    DroppableGroupDirective,
    DraggableDirective,
    DragPreviewComponent,
  ],
  template: `
    <main class="rla">
      <h1 class="rla-title">Row leave animation</h1>
      <p class="rla-hint">
        Even rows fade out when they leave the list, including when they scroll out of range. Both
        lists recycle the rows that don't fade out.
      </p>
      <div class="lists">
        <div class="listcard" vdndGroup="leave-animation">
          <div class="list-hd">
            <span class="list-title">Rows</span>
          </div>
          <vdnd-sortable-list
            droppableId="rows"
            [items]="rows()"
            [itemHeight]="50"
            [containerHeight]="400"
            [itemIdFn]="rowId"
            [itemTemplate]="rowTpl"
            [recycleRows]="true"
          />
          <!-- Declared inside vdndGroup so the rendered draggables inherit the group. -->
          <ng-template #rowTpl let-row>
            @if (row.fades) {
              <div class="item" animate.leave="rla-leave" [vdndDraggable]="row.id">
                <div class="item-inner">
                  <span class="item-text">{{ row.name }}</span>
                </div>
              </div>
            } @else {
              <div class="item" [vdndDraggable]="row.id">
                <div class="item-inner">
                  <span class="item-text">{{ row.name }}</span>
                </div>
              </div>
            }
          </ng-template>
        </div>

        <div class="listcard" vdndGroup="leave-animation-viewport">
          <div class="list-hd">
            <span class="list-title">Viewport rows</span>
          </div>
          <vdnd-virtual-viewport
            class="rla-viewport"
            vdndDroppable="viewport-rows"
            [itemHeight]="50"
          >
            <ng-container *vdndVirtualFor="let row of viewportRows(); trackBy: trackById">
              @if (row.fades) {
                <div class="item" animate.leave="rla-leave" [vdndDraggable]="row.id">
                  <div class="item-inner">
                    <span class="item-text">{{ row.name }}</span>
                  </div>
                </div>
              } @else {
                <div class="item" [vdndDraggable]="row.id">
                  <div class="item-inner">
                    <span class="item-text">{{ row.name }}</span>
                  </div>
                </div>
              }
            </ng-container>
          </vdnd-virtual-viewport>
        </div>

        <div
          class="listcard"
          vdndGroup="leave-animation-plain"
          data-testid="plain-rows"
          [attr.data-order]="plainOrder()"
        >
          <div class="list-hd">
            <span class="list-title">Plain rows</span>
          </div>
          <div vdndDroppable="plain-rows" (drop)="onPlainDrop($event)">
            @for (row of plainRows(); track row.id) {
              <div
                class="item"
                animate.leave="rla-leave"
                [vdndDraggable]="row.id"
                (dragStart)="replaceFirstPlainRow()"
              >
                <div class="item-inner">
                  <span class="item-text">{{ row.name }}</span>
                </div>
              </div>
            }
          </div>
        </div>
      </div>
    </main>

    <vdnd-drag-preview />
  `,
  styles: `
    .rla {
      max-width: 760px;
      margin: 0 auto;
      padding: 32px 16px;
    }
    .rla-title {
      margin: 0 0 8px;
      font-size: 30px;
      font-weight: 700;
      letter-spacing: -0.025em;
      color: var(--ink);
    }
    .rla-hint {
      margin: 0 0 24px;
      font-size: 13.5px;
      color: var(--ink-2);
    }
    .rla-viewport {
      height: 400px;
      background: var(--bg-sunk);
    }
    .rla-leave {
      animation: rla-fade-out 300ms linear;
    }
    @keyframes rla-fade-out {
      to {
        opacity: 0;
      }
    }
  `,
})
export class RowLeaveAnimationDemoComponent {
  readonly rows = signal<Row[]>(createRows('row', 'Row', 100));
  readonly viewportRows = signal<Row[]>(createRows('vrow', 'Viewport row', 100));
  readonly plainRows = signal<Row[]>(createRows('plain', 'Plain row', 3));
  /** The IDs of the plain rows: the list itself also shows a row that is fading out */
  readonly plainOrder = computed(() =>
    this.plainRows()
      .map((row) => row.id)
      .join(' '),
  );

  readonly rowId = (row: Row): string => row.id;
  readonly trackById = (_index: number, row: Row): string => row.id;

  replaceFirstPlainRow(): void {
    const replacement: Row = { id: 'plain-new', name: 'New plain row', fades: true };
    this.plainRows.update((rows) => [replacement, ...rows.slice(1)]);
  }

  onPlainDrop(event: DropEvent): void {
    reorderItems(event, this.plainRows);
  }
}
