import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import {
  DragPreviewComponent,
  DraggableDirective,
  DropEvent,
  DroppableGroupDirective,
  insertAt,
  removeAt,
  reorderItems,
  VirtualSortableListComponent,
} from 'ngx-virtual-dnd';

interface Task {
  id: string;
  title: string;
}

@Component({
  selector: 'app-move-buttons-example',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    VirtualSortableListComponent,
    DroppableGroupDirective,
    DraggableDirective,
    DragPreviewComponent,
  ],
  template: `
    <!-- Outside the list, so the buttons stay in place and can be pressed again -->
    @if (selected(); as task) {
      <div class="toolbar" role="group" [attr.aria-label]="'Move ' + task.title">
        <button type="button" [attr.aria-disabled]="isFirst()" (click)="moveTo(0)">To top</button>
        <button type="button" [attr.aria-disabled]="isFirst()" (click)="moveTo(index() - 1)">
          Up
        </button>
        <button type="button" [attr.aria-disabled]="isLast()" (click)="moveTo(index() + 1)">
          Down
        </button>
        <button type="button" [attr.aria-disabled]="isLast()" (click)="moveTo(tasks().length - 1)">
          To end
        </button>
      </div>
    }
    <p class="status" role="status">
      @if (selected(); as task) {
        {{ task.title }} is number <strong>{{ index() + 1 }}</strong> of {{ tasks().length }}
      }
    </p>

    <div vdndGroup="tasks">
      <ng-template #taskTpl let-task>
        <div
          class="row with-handle"
          dragHandle="[data-drag-handle]"
          [vdndDraggable]="task.id"
          [class.selected]="task.id === selectedId()"
        >
          <span class="handle" data-drag-handle aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <circle cx="9" cy="6" r="1.6" />
              <circle cx="15" cy="6" r="1.6" />
              <circle cx="9" cy="12" r="1.6" />
              <circle cx="15" cy="12" r="1.6" />
              <circle cx="9" cy="18" r="1.6" />
              <circle cx="15" cy="18" r="1.6" />
            </svg>
          </span>
          <!-- A press on a button never starts a drag, so a tap selects the task -->
          <button
            type="button"
            [attr.aria-current]="task.id === selectedId()"
            (click)="selectedId.set(task.id)"
          >
            {{ task.title }}
          </button>
        </div>
      </ng-template>

      <vdnd-sortable-list
        class="list"
        droppableId="tasks"
        [items]="tasks()"
        [itemHeight]="48"
        [containerHeight]="336"
        [itemIdFn]="taskId"
        [itemTemplate]="taskTpl"
        (drop)="onDrop($event)"
      />
    </div>

    <vdnd-drag-preview />
  `,
})
export class MoveButtonsExampleComponent {
  readonly #injector = inject(Injector);
  readonly list = viewChild.required<VirtualSortableListComponent<Task>>(
    VirtualSortableListComponent,
  );

  readonly tasks = signal<Task[]>(
    Array.from({ length: 300 }, (_, i) => ({ id: `task-${i + 1}`, title: `Task ${i + 1}` })),
  );
  readonly selectedId = signal('task-1');
  readonly index = computed(() => this.tasks().findIndex(({ id }) => id === this.selectedId()));
  readonly selected = computed(() => this.tasks().find(({ id }) => id === this.selectedId()));
  readonly isFirst = computed(() => this.index() === 0);
  readonly isLast = computed(() => this.index() === this.tasks().length - 1);

  readonly taskId = (task: Task): string => task.id;

  onDrop(event: DropEvent): void {
    reorderItems(event, this.tasks);
  }

  moveTo(to: number): void {
    if (to < 0 || to >= this.tasks().length) return;
    const from = this.index();
    // The change a drop makes: take the task out, then put it back in at its new index
    this.tasks.update((tasks) => insertAt(removeAt(tasks, from), tasks[from], to));

    // Once the list has rendered the new order, show where the task went, with three rows above it
    afterNextRender(() => this.list().scrollToIndex(Math.max(to - 3, 0)), {
      injector: this.#injector,
    });
  }
}
