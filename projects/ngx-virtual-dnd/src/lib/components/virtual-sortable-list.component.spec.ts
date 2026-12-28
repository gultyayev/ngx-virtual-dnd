import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { VirtualSortableListComponent } from './virtual-sortable-list.component';
import { DroppableDirective } from '../directives/droppable.directive';
import { DragIndexCalculatorService } from '../services/drag-index-calculator.service';
import { DraggableDirective } from '../directives/draggable.directive';
import { DragStateService } from '../services/drag-state.service';
import { DraggedItem, DropEvent, PlaceholderMoveEvent } from '../models/drag-drop.models';
import { DroppableGroupDirective } from '../directives/droppable-group.directive';

interface Item {
  id: string;
}

const ITEMS: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];

@Component({
  imports: [
    VirtualSortableListComponent,
    DraggableDirective,
    DroppableDirective,
    DroppableGroupDirective,
  ],
  template: `
    <vdnd-sortable-list
      vdndGroup="g"
      [items]="items"
      [itemHeight]="50"
      [containerHeight]="200"
      [itemIdFn]="getId"
      [itemTemplate]="tpl"
      (itemDrop)="drops.push($event)"
    />
    <ng-template #tpl let-item>
      <div [vdndDraggable]="item.id">{{ item.id }}</div>
    </ng-template>
    <div vdndDroppable vdndGroup="g" (itemDrop)="drops.push($event)"></div>
  `,
})
class AnonymousLists {
  items = ITEMS;
  drops: DropEvent[] = [];
  getId = (item: Item): string => item.id;
}

// Does not listen to placeholderMove: a placeholder move must not re-render it
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span data-testid="renders">{{ countRender() }}</span>
    <vdnd-sortable-list
      droppableId="list"
      vdndGroup="g"
      [items]="items"
      [itemHeight]="50"
      [containerHeight]="200"
      [itemIdFn]="getId"
      [itemTemplate]="tpl"
    />
    <ng-template #tpl let-item>
      <div [attr.data-draggable-id]="item.id">{{ item.id }}</div>
    </ng-template>
  `,
  imports: [VirtualSortableListComponent, DroppableGroupDirective],
})
class SilentHostComponent {
  items = ITEMS;
  renders = 0;
  getId = (item: Item): string => item.id;

  countRender(): number {
    return ++this.renders;
  }
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <vdnd-sortable-list
      droppableId="list"
      vdndGroup="g"
      [items]="items"
      [itemHeight]="50"
      [containerHeight]="200"
      [itemIdFn]="getId"
      [itemTemplate]="tpl"
      (itemDrop)="drops.push($event)"
      (placeholderMove)="moves.push($event)"
    />
    <ng-template #tpl let-item>
      <div [attr.data-draggable-id]="item.id">{{ item.id }}</div>
    </ng-template>
  `,
  imports: [VirtualSortableListComponent, DroppableGroupDirective],
})
class ListeningHostComponent {
  items = ITEMS;
  drops: DropEvent[] = [];
  moves: PlaceholderMoveEvent[] = [];
  getId = (item: Item): string => item.id;
}

@Component({
  template: `
    <vdnd-sortable-list
      droppableId="list"
      vdndGroup="g"
      [items]="items"
      [itemHeight]="50"
      [containerHeight]="200"
      [itemIdFn]="getId"
      [itemTemplate]="tpl"
      [recycleRows]="true"
    />
    <ng-template #tpl let-item>
      <div [attr.data-draggable-id]="item.id">{{ item.id }}</div>
    </ng-template>
  `,
  imports: [VirtualSortableListComponent, DroppableGroupDirective],
})
class RecyclingHostComponent {
  items: Item[] = Array.from({ length: 30 }, (_, i) => ({ id: `item-${i}` }));
  getId = (item: Item): string => item.id;
}

// Recycled rows of draggable items, counting each check of a row and of this host's template
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span>{{ countRender() }}</span>
    <vdnd-sortable-list
      droppableId="list"
      vdndGroup="g"
      [items]="items"
      [itemHeight]="50"
      [containerHeight]="200"
      [itemIdFn]="getId"
      [itemTemplate]="tpl"
      [recycleRows]="true"
    />
    <ng-template #tpl let-item>
      <div [vdndDraggable]="item.id" [vdndDraggableData]="item">
        {{ countRowRender(item.id) }}
      </div>
    </ng-template>
  `,
  imports: [VirtualSortableListComponent, DraggableDirective, DroppableGroupDirective],
})
class DraggableRowsHostComponent {
  items: Item[] = Array.from({ length: 1000 }, (_, i) => ({ id: `item-${i}` }));
  getId = (item: Item): string => item.id;
  renders = 0;
  readonly rowRenders: string[] = [];

  countRender(): number {
    return ++this.renders;
  }

  countRowRender(id: string): string {
    this.rowRenders.push(id);
    return id;
  }
}

// A list with content pinned over the top and bottom of its rows
@Component({
  template: `
    <vdnd-sortable-list
      droppableId="list"
      vdndGroup="g"
      [items]="items"
      [itemHeight]="50"
      [containerHeight]="200"
      [itemIdFn]="getId"
      [itemTemplate]="tpl"
      [scrollInsetTop]="40"
      [scrollInsetBottom]="30"
    />
    <ng-template #tpl let-item>
      <div [attr.data-draggable-id]="item.id">{{ item.id }}</div>
    </ng-template>
  `,
  imports: [VirtualSortableListComponent, DroppableGroupDirective],
})
class InsetHostComponent {
  items = ITEMS;
  getId = (item: Item): string => item.id;
}

describe('VirtualSortableListComponent', () => {
  let dragState: DragStateService;

  const draggedItem = (): DraggedItem => ({
    draggableId: 'a',
    droppableId: 'list',
    element: document.createElement('div'),
    height: 50,
    width: 200,
    data: ITEMS[0],
  });

  /** Same-list drag of item `a` (index 0), placeholder in its own slot. */
  const startDrag = (fixture: ComponentFixture<unknown>): void => {
    dragState.startDrag(draggedItem(), { x: 0, y: 0 }, { x: 0, y: 0 }, null, 'list', 1, 0);
    fixture.detectChanges();
  };

  const movePlaceholder = (fixture: ComponentFixture<unknown>, placeholderIndex: number): void => {
    dragState.updateDragPosition({
      cursorPosition: { x: 0, y: 0 },
      activeDroppableId: 'list',
      placeholderIndex,
    });
    fixture.detectChanges();
  };

  beforeEach(() => {
    dragState = TestBed.inject(DragStateService);
  });

  afterEach(() => dragState.endDrag());

  it('shares a stable generated list ID with its scroller and routes drops to another unnamed list', () => {
    const fixture = TestBed.createComponent(AnonymousLists);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const ids = () =>
      Array.from(root.querySelectorAll('[data-droppable-id]'), (el) =>
        el.getAttribute('data-droppable-id'),
      );
    const [source, target] = ids();
    expect(source).toBeTruthy();
    expect(target).toBeTruthy();
    expect(source).not.toBe(target);
    if (!source || !target) return;
    const calculator = TestBed.inject(DragIndexCalculatorService);
    expect(calculator.getStrategyForDroppable(source)?.getItemHeight(0)).toBe(50);
    root
      .querySelector('[data-draggable-id="a"]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    fixture.detectChanges();
    expect(dragState.sourceDroppableId()).toBe(source);
    dragState.updateDragPosition({
      cursorPosition: { x: 0, y: 0 },
      activeDroppableId: target,
      placeholderIndex: 0,
    });
    dragState.endDrag();
    fixture.detectChanges();
    expect(ids()).toEqual([source, target]);
    expect(fixture.componentInstance.drops).toMatchObject([
      {
        source: { droppableId: source, draggableId: 'a' },
        destination: { droppableId: target, index: 0 },
      },
    ]);
  });

  it('does not re-render a host that does not listen to placeholderMove', () => {
    const fixture = TestBed.createComponent(SilentHostComponent);
    fixture.detectChanges();
    startDrag(fixture);
    const rendersBefore = fixture.componentInstance.renders;

    movePlaceholder(fixture, 3);
    movePlaceholder(fixture, 4);

    expect(fixture.componentInstance.renders).toBe(rendersBefore);
    fixture.destroy();
  });

  it('forwards placeholderMove and drop to a listening host', () => {
    const fixture = TestBed.createComponent(ListeningHostComponent);
    fixture.detectChanges();
    startDrag(fixture);

    movePlaceholder(fixture, 3);
    dragState.endDrag();

    const host = fixture.componentInstance;
    expect(host.moves.map((e) => [e.previousIndex, e.currentIndex])).toEqual([[0, 2]]);
    expect(host.drops.length).toBe(1);
    expect(host.drops[0].source).toEqual(
      expect.objectContaining({ draggableId: 'a', droppableId: 'list', index: 0 }),
    );
    expect(host.drops[0].destination).toEqual(
      expect.objectContaining({ droppableId: 'list', index: 2 }),
    );
    fixture.destroy();
  });

  it('recycles the rows of its list with recycleRows', async () => {
    const fixture = TestBed.createComponent(RecyclingHostComponent);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const scroller = element.querySelector('vdnd-virtual-scroll') as HTMLElement;
    const first = element.querySelector('[data-draggable-id="item-0"]');

    // First row in view 20: rows 17-27, and the views of rows 0-7 render some of them
    scroller.scrollTop = 1000;
    scroller.dispatchEvent(new Event('scroll'));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    fixture.detectChanges();

    expect(element.querySelector('[data-draggable-id="item-0"]')).toBeNull();
    expect(first?.isConnected).toBe(true);
    expect(first?.textContent?.trim()).toBe(first?.getAttribute('data-draggable-id'));
    fixture.destroy();
  });

  it('checks only the rows that scroll in when it recycles draggable rows', async () => {
    const fixture = TestBed.createComponent(DraggableRowsHostComponent);
    fixture.detectChanges();
    const host = fixture.componentInstance;
    const element = fixture.nativeElement as HTMLElement;
    const scroller = element.querySelector('vdnd-virtual-scroll') as HTMLElement;
    const scrollTo = async (scrollTop: number): Promise<void> => {
      scroller.scrollTop = scrollTop;
      scroller.dispatchEvent(new Event('scroll'));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      fixture.detectChanges();
    };
    const ids = (from: number, to: number): string[] =>
      Array.from({ length: to - from + 1 }, (_, i) => `item-${from + i}`);

    // First row in view 10: rows 7-17
    await scrollTo(500);

    // Three rows a step: three rows leave, and their views render the three that come in
    for (let first = 13; first <= 22; first += 3) {
      host.renders = 0;
      host.rowRenders.length = 0;

      await scrollTo(first * 50);

      const rows = Array.from(element.querySelectorAll('[data-draggable-id]'));
      expect(rows.map((row) => row.getAttribute('data-draggable-id'))).toEqual(
        ids(first - 3, first + 7),
      );
      expect([...host.rowRenders].sort()).toEqual(ids(first + 5, first + 7).sort());
      expect(host.renders).toBe(0);
    }
    fixture.destroy();
  });

  it('stops forwarding once destroyed', () => {
    const fixture = TestBed.createComponent(ListeningHostComponent);
    fixture.detectChanges();
    startDrag(fixture);
    movePlaceholder(fixture, 3);
    const host = fixture.componentInstance;

    fixture.destroy();
    dragState.endDrag();

    expect(host.moves.length).toBe(1);
    expect(host.drops).toEqual([]);
  });

  it('should pass the space covered over its rows to the scroll element', () => {
    const fixture = TestBed.createComponent(InsetHostComponent);
    fixture.detectChanges();
    const scroller = (fixture.nativeElement as HTMLElement).querySelector('vdnd-virtual-scroll')!;

    expect(scroller.getAttribute('data-scroll-inset-top')).toBe('40');
    expect(scroller.getAttribute('data-scroll-inset-bottom')).toBe('30');
    fixture.destroy();
  });
});
