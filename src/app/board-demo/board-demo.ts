import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import {
  applyMove,
  DraggableDirective,
  DragPreviewComponent,
  DropEvent,
  DroppableDirective,
  DroppableGroupDirective,
} from 'ngx-virtual-dnd';
import { DragStateDebugComponent } from '../drag-state-debug/drag-state-debug';

interface Card {
  id: string;
  name: string;
}

interface Column {
  id: string;
  name: string;
  cards: Card[];
}

const createColumn = (number: number): Column => ({
  id: `column-${number}`,
  name: `Column ${number}`,
  cards: Array.from({ length: 4 }, (_, i) => ({
    id: `card-${number}-${i + 1}`,
    name: `Card ${number}.${i + 1}`,
  })),
});

/**
 * E2E fixture for keyboard drags between the columns of a board: five columns in a board that
 * scrolls sideways, or with `?wrap=true` wraps them into rows. `?rtl=true` lays the board out from
 * right to left.
 */
@Component({
  selector: 'app-board-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DraggableDirective,
    DroppableDirective,
    DroppableGroupDirective,
    DragPreviewComponent,
    DragStateDebugComponent,
  ],
  template: `
    <main class="bd">
      <h1 class="bd-title">Board</h1>
      <div
        class="bd-board"
        data-testid="board"
        vdndGroup="board"
        [class.bd-board-wrapped]="wraps"
        [dir]="direction"
      >
        @for (column of columns(); track column.id) {
          <section class="bd-column">
            <h2 class="bd-name">{{ column.name }}</h2>
            <div class="bd-cards" [vdndDroppable]="column.id" (itemDrop)="onDrop($event)">
              @for (card of column.cards; track card.id) {
                <div class="item" [vdndDraggable]="card.id">
                  <div class="item-inner">
                    <span class="item-text">{{ card.name }}</span>
                  </div>
                </div>
              }
            </div>
          </section>
        }
      </div>
    </main>

    <vdnd-drag-preview />
    <app-drag-state-debug />
  `,
  styles: `
    .bd {
      max-width: 900px;
      margin: 0 auto;
      padding: 24px 16px;
    }

    .bd-title {
      margin: 0 0 16px;
      font-size: 30px;
      font-weight: 700;
      letter-spacing: -0.025em;
      color: var(--ink);
    }

    .bd-board {
      display: flex;
      gap: 16px;
      overflow-x: auto;
    }

    .bd-board-wrapped {
      flex-wrap: wrap;
    }

    .bd-column {
      flex: none;
      box-sizing: border-box;
      width: 270px;
      padding: 12px;
      border-radius: 12px;
      background: var(--surface-raised);
    }

    .bd-name {
      margin: 0 0 8px;
      font-size: 15px;
      font-weight: 600;
      color: var(--ink);
    }

    .bd-cards {
      min-height: 100px;
    }
  `,
})
export class BoardDemoComponent {
  readonly #params = inject(ActivatedRoute).snapshot.queryParamMap;

  protected readonly wraps = this.#params.get('wrap') === 'true';
  protected readonly direction = this.#params.get('rtl') === 'true' ? 'rtl' : 'ltr';

  protected readonly columns = signal<Column[]>([1, 2, 3, 4, 5].map(createColumn));

  protected onDrop(event: DropEvent): void {
    this.columns.update((columns) => {
      const moved = applyMove(
        event,
        Object.fromEntries(columns.map(({ id, cards }) => [id, cards])),
      );
      return columns.map((column) => ({ ...column, cards: moved[column.id] }));
    });
  }
}
