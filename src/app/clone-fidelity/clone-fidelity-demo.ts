import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  viewChild,
} from '@angular/core';
import {
  DraggableDirective,
  DragPreviewComponent,
  DroppableDirective,
  DroppableGroupDirective,
} from 'ngx-virtual-dnd';

/**
 * E2E fixture: rows the drag preview must show as they are, each sized by the page's styles. Each
 * part a test compares is marked with `data-part`: a row with a canvas and a row
 * with a select.
 */
@Component({
  selector: 'app-clone-fidelity-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DraggableDirective, DroppableDirective, DroppableGroupDirective, DragPreviewComponent],
  template: `
    <main class="cf" vdndGroup="fidelity">
      <div vdndDroppable="rows">
        <div class="cf-row" vdndDraggable="canvas">
          <canvas #canvas class="cf-media" width="96" height="54" data-part="canvas"></canvas>
          <span data-part="canvas-label">Canvas</span>
        </div>
        <div class="cf-row" vdndDraggable="select">
          <span data-part="select-label">Status</span>
          <select data-part="select" aria-label="Status">
            <option>Open</option>
            <option>Doing</option>
            <option>Done</option>
          </select>
        </div>
      </div>
    </main>

    <vdnd-drag-preview />
  `,
  styles: `
    .cf {
      max-width: 520px;
      padding: 24px 16px;
    }

    .cf-row {
      display: flex;
      align-items: center;
      gap: 12px;
      box-sizing: border-box;
      height: 72px;
      margin-bottom: 12px;
      padding: 0 12px;
      border: 1px solid var(--line);
      border-radius: var(--radius-lg);
      background: var(--surface);
      color: var(--ink);
    }

    .cf-media {
      width: 96px;
      height: 54px;
      border: 0;
    }
  `,
})
export class CloneFidelityDemoComponent {
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

  constructor() {
    afterNextRender(() => {
      const context = this.canvas().nativeElement.getContext('2d');
      if (context) {
        context.fillStyle = 'rgb(255, 160, 0)';
        context.fillRect(0, 0, 96, 54);
      }
    });
  }
}
