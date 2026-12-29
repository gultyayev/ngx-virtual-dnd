import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import {
  DragEndEvent,
  DragStartEvent,
  DragStateService,
  DropEvent,
  PlaceholderMoveEvent,
  reorderItems,
  VdndDraggable,
  VdndDragPreview,
  VdndSortableList,
} from 'ngx-virtual-dnd';

interface Task {
  id: string;
  title: string;
}

@Component({
  selector: 'app-announcements-example',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [VdndSortableList, VdndDraggable, VdndDragPreview],
  template: `
    <p id="drag-instructions" hidden>
      Press Space to pick up. Use the arrow keys to move, Space to drop and Escape to cancel.
    </p>
    <p class="status" aria-live="assertive">{{ announcement() }}</p>

    <ng-template #taskTpl let-task>
      <div
        class="row"
        role="button"
        aria-describedby="drag-instructions"
        [vdndDraggable]="task.id"
        [vdndDraggableData]="task"
        (dragStart)="onDragStart($event)"
        (dragEnd)="onDragEnd($event)"
      >
        {{ task.title }}
      </div>
    </ng-template>

    <div class="list-panel">
      <vdnd-sortable-list
        style="height: 336px"
        [items]="tasks()"
        [itemHeight]="48"
        [itemIdFn]="taskId"
        [itemTemplate]="taskTpl"
        (itemDrop)="onDrop($event)"
        (placeholderMove)="onPlaceholderMove($event)"
      />
    </div>

    <vdnd-drag-preview />
  `,
})
export class AnnouncementsExampleComponent {
  readonly #dragState = inject(DragStateService);

  readonly tasks = signal<Task[]>(
    Array.from({ length: 300 }, (_, i) => ({ id: `task-${i + 1}`, title: `Task ${i + 1}` })),
  );
  readonly announcement = signal('');

  readonly taskId = (task: Task): string => task.id;

  onDragStart(event: DragStartEvent<Task>): void {
    this.announcement.set(
      `Picked up ${event.data.title}, position ${event.sourceIndex + 1} of ${this.tasks().length}`,
    );
  }

  onPlaceholderMove(event: PlaceholderMoveEvent): void {
    // Who drags with a pointer sees the placeholder move
    if (!this.#dragState.isKeyboardDrag()) return;
    this.announcement.set(`Position ${event.currentIndex + 1} of ${this.tasks().length}`);
  }

  onDragEnd(event: DragEndEvent<Task>): void {
    this.announcement.set(
      event.destinationIndex === null
        ? `Cancelled. Back at position ${event.sourceIndex + 1}`
        : `Dropped at position ${event.destinationIndex + 1}`,
    );
  }

  onDrop(event: DropEvent): void {
    reorderItems(event, this.tasks);
  }
}
