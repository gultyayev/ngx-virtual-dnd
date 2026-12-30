import { Component, signal } from '@angular/core';

import { VdndVirtualContent } from '../../projects/ngx-virtual-dnd/src/lib/components/virtual-content.component';
import { VdndSortableList } from '../../projects/ngx-virtual-dnd/src/lib/components/virtual-sortable-list.component';
import { VdndVirtualViewport } from '../../projects/ngx-virtual-dnd/src/lib/components/virtual-viewport.component';
import { VdndDraggable } from '../../projects/ngx-virtual-dnd/src/lib/directives/draggable.directive';
import { VdndDroppable } from '../../projects/ngx-virtual-dnd/src/lib/directives/droppable.directive';
import { VdndGroup } from '../../projects/ngx-virtual-dnd/src/lib/directives/droppable-group.directive';
import { VdndScrollable } from '../../projects/ngx-virtual-dnd/src/lib/directives/scrollable.directive';
import { VdndVirtualFor } from '../../projects/ngx-virtual-dnd/src/lib/directives/virtual-for.directive';

/** One list of 100 rows, 40px each, in a scroll container of each kind */
@Component({
  template: `
    <div vdndGroup="group">
      <ng-template #row let-id>
        <div class="row" [vdndDraggable]="id">{{ id }}</div>
      </ng-template>
      @switch (list()) {
        @case ('vdnd-sortable-list') {
          <vdnd-sortable-list
            data-scroller
            class="scroller"
            droppableId="list"
            [items]="ids"
            [itemHeight]="40"
            [itemIdFn]="idOf"
            [itemTemplate]="row"
          />
        }
        @case ('vdndScrollable') {
          <div data-scroller class="scroller" vdndScrollable vdndDroppable="list">
            <div
              *vdndVirtualFor="let id of ids; itemHeight: 40; itemIdFn: idOf"
              class="row"
              [vdndDraggable]="id"
            ></div>
          </div>
        }
        @case ('vdnd-virtual-viewport') {
          <vdnd-virtual-viewport
            data-scroller
            class="scroller"
            vdndDroppable="list"
            [itemHeight]="40"
          >
            <div
              *vdndVirtualFor="let id of ids; itemIdFn: idOf"
              class="row"
              [vdndDraggable]="id"
            ></div>
          </vdnd-virtual-viewport>
        }
        @case ('vdnd-virtual-content') {
          <div data-scroller class="scroller" vdndScrollable>
            <vdnd-virtual-content vdndDroppable="list" [itemHeight]="40">
              <div
                *vdndVirtualFor="let id of ids; itemIdFn: idOf"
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
    VdndDraggable,
    VdndDroppable,
    VdndGroup,
    VdndScrollable,
    VdndVirtualContent,
    VdndVirtualFor,
    VdndSortableList,
    VdndVirtualViewport,
  ],
})
export class ListHostComponent {
  readonly list = signal<string>('vdnd-sortable-list');
  readonly ids = Array.from({ length: 100 }, (_, i) => `${i}`);
  readonly idOf = (id: string): string => id;
}
