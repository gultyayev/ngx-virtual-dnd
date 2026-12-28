import { ChangeDetectionStrategy, Component, input, linkedSignal } from '@angular/core';
import {
  DraggableDirective,
  DragPreviewComponent,
  DropEvent,
  DroppableDirective,
  DroppableGroupDirective,
  reorderItems,
  provideVdndPreviewTopLayer,
} from 'ngx-virtual-dnd';
import { DragStateDebugComponent } from '../drag-state-debug/drag-state-debug';

/** The colors of the rows' swatches: one each, so a test can tell which row is painted somewhere */
const COLORS = ['rgb(255, 0, 0)', 'rgb(0, 160, 0)', 'rgb(0, 0, 255)', 'rgb(255, 160, 0)'];

/** Four tasks to reorder, with IDs that start with the list's name */
@Component({
  selector: 'app-top-layer-list',
  providers: [provideVdndPreviewTopLayer(true)],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DraggableDirective, DroppableDirective, DroppableGroupDirective],
  template: `
    <div class="listcard" [vdndGroup]="name()">
      <div class="list" [vdndDroppable]="name()" (itemDrop)="onDrop($event)">
        @for (task of tasks(); track task.id) {
          <div class="item" [vdndDraggable]="task.id">
            <div class="item-inner">
              <span class="swatch" data-swatch [style.background-color]="task.color"></span>
              <span class="item-text">{{ task.label }}</span>
            </div>
          </div>
        }
      </div>
    </div>
  `,
  styles: `
    .swatch {
      flex: none;
      width: 24px;
      height: 24px;
    }
  `,
})
export class TopLayerListComponent {
  readonly name = input.required<string>();

  protected readonly tasks = linkedSignal(() =>
    COLORS.map((color, i) => ({ id: `${this.name()}-${i + 1}`, label: `Task ${i + 1}`, color })),
  );

  protected onDrop(event: DropEvent): void {
    reorderItems(event, this.tasks);
  }
}

/**
 * E2E fixture: lists in a modal dialog and in popovers. The browser shows them in its top layer,
 * above every `z-index` of the page, and the drag preview must show above them. One popover is
 * positioned `absolute` (as a positioning library may do) inside a box that clips its overflow,
 * which shows none of it in the top layer.
 */
@Component({
  selector: 'app-top-layer-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DragPreviewComponent, DragStateDebugComponent, TopLayerListComponent],
  template: `
    <main class="tld">
      <h1 class="tld-title">Lists in the top layer</h1>
      <p class="tld-hint">
        The browser shows a modal dialog and a popover above everything else on the page. The
        preview of a row dragged in one of them shows above it.
      </p>
      <button class="btn" type="button" data-testid="open-dialog" (click)="dialog.showModal()">
        Open dialog
      </button>
      <button class="btn" type="button" data-testid="open-popover" popovertarget="tld-popover">
        Open popover
      </button>
      <div class="tld-toolbar">
        <button
          class="btn"
          type="button"
          data-testid="open-positioned-popover"
          popovertarget="tld-positioned-popover"
        >
          Open positioned popover
        </button>
        <div
          popover
          class="tld-panel tld-positioned"
          id="tld-positioned-popover"
          role="dialog"
          aria-label="Tasks in a positioned popover"
          data-testid="positioned-popover"
        >
          <app-top-layer-list name="positioned" />
        </div>
      </div>
    </main>

    <dialog #dialog class="tld-panel" aria-label="Tasks in a dialog" data-testid="dialog">
      <app-top-layer-list name="dialog" />
      <button class="btn" type="button" data-testid="close-dialog" (click)="dialog.close()">
        Close
      </button>
    </dialog>

    <div
      popover
      class="tld-panel"
      id="tld-popover"
      role="dialog"
      aria-label="Tasks in a popover"
      data-testid="popover"
    >
      <app-top-layer-list name="popover" />
    </div>

    <vdnd-drag-preview />
    <app-drag-state-debug />
  `,
  styles: `
    .tld {
      max-width: 760px;
      margin: 0 auto;
      padding: 32px 16px;
    }

    .tld-title {
      margin: 0 0 8px;
      font-size: 30px;
      font-weight: 700;
      letter-spacing: -0.025em;
      color: var(--ink);
    }

    .tld-hint {
      margin: 0 0 24px;
      font-size: 13.5px;
      color: var(--ink-muted);
    }

    .tld-panel {
      width: 360px;
      margin: auto;
      padding: 16px;
      border: 1px solid var(--line);
      border-radius: var(--radius-lg);
      background: var(--surface);
      color: var(--ink);
    }

    .tld-toolbar {
      position: relative;
      overflow: hidden;
      margin-top: 16px;
      padding: 8px;
      border-radius: var(--radius-lg);
      background: var(--surface-raised);
    }

    .tld-positioned {
      position: absolute;
      inset: auto;
      top: 300px;
      left: 16px;
      margin: 0;
    }
  `,
})
export class TopLayerDemoComponent {}
