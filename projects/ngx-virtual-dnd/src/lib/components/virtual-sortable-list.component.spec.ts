import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  computed,
  Directive,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  type TemplateRef,
  viewChild,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { VdndSortableList } from './virtual-sortable-list.component';
import { VdndDroppable } from '../directives/droppable.directive';
import { DragIndexCalculatorService } from '../services/drag-index-calculator.service';
import { VdndDraggable } from '../directives/draggable.directive';
import { DragStateService } from '../services/drag-state.service';
import { DraggedItem, DropEvent, PlaceholderMoveEvent } from '../models/drag-drop.models';
import { VdndGroup } from '../directives/droppable-group.directive';
import { VdndScrollable } from '../directives/scrollable.directive';
import { AutoScrollService } from '../services/auto-scroll.service';
import { VdndVirtualFor, type VirtualForContext } from '../directives/virtual-for.directive';

interface Item {
  id: string;
}

const ITEMS: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];

@Component({
  imports: [VdndSortableList, VdndDraggable, VdndDroppable, VdndGroup],
  template: `
    <vdnd-sortable-list
      vdndGroup="g"
      [items]="items"
      [itemHeight]="50"
      style="height: 200px"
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
      style="height: 200px"
      [itemIdFn]="getId"
      [itemTemplate]="tpl"
    />
    <ng-template #tpl let-item>
      <div [attr.data-draggable-id]="item.id">{{ item.id }}</div>
    </ng-template>
  `,
  imports: [VdndSortableList, VdndGroup],
})
class SilentHostComponent {
  readonly list = viewChild.required(VdndSortableList);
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
      style="height: 200px"
      [itemIdFn]="getId"
      [itemTemplate]="tpl"
      (itemDrop)="drops.push($event)"
      (placeholderMove)="moves.push($event)"
    />
    <ng-template #tpl let-item>
      <div [attr.data-draggable-id]="item.id">{{ item.id }}</div>
    </ng-template>
  `,
  imports: [VdndSortableList, VdndGroup],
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
      style="height: 200px"
      [itemIdFn]="getId"
      [itemTemplate]="tpl"
      [recycleRows]="true"
    />
    <ng-template #tpl let-item>
      <div [attr.data-draggable-id]="item.id">{{ item.id }}</div>
    </ng-template>
  `,
  imports: [VdndSortableList, VdndGroup],
})
class RecyclingHostComponent {
  items: Item[] = Array.from({ length: 30 }, (_, i) => ({ id: `item-${i}` }));
  getId = (item: Item): string => item.id;
}

// Rows of draggable items, counting each check of a row and of this host's template
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span>{{ countRender() }}</span>
    <vdnd-sortable-list
      droppableId="list"
      vdndGroup="g"
      [items]="items()"
      [itemHeight]="50"
      [dynamicItemHeight]="measured()"
      style="height: 200px"
      [itemIdFn]="getId"
      [itemTemplate]="tpl"
      [recycleRows]="recycled()"
    />
    <ng-template #tpl let-item>
      <div [vdndDraggable]="item.id" [vdndDraggableData]="item">
        {{ countRowRender(item.id) }}
      </div>
    </ng-template>
  `,
  imports: [VdndSortableList, VdndDraggable, VdndGroup],
})
class DraggableRowsHostComponent {
  readonly items = signal<Item[]>(Array.from({ length: 1000 }, (_, i) => ({ id: `item-${i}` })));
  readonly measured = signal(false);
  readonly recycled = signal(false);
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
      style="height: 200px"
      [itemIdFn]="getId"
      [itemTemplate]="tpl"
      [scrollInsetTop]="40"
      [scrollInsetBottom]="30"
    />
    <ng-template #tpl let-item>
      <div [attr.data-draggable-id]="item.id">{{ item.id }}</div>
    </ng-template>
  `,
  imports: [VdndSortableList, VdndGroup],
})
class InsetHostComponent {
  items = ITEMS;
  getId = (item: Item): string => item.id;
}

/** Rows with a virtual list of their own in them, in a template written inside the outer list */
@Component({
  imports: [VdndSortableList, VdndScrollable, VdndVirtualFor],
  template: `
    <vdnd-sortable-list
      style="height: 300px"
      [items]="items"
      [itemHeight]="100"
      [itemIdFn]="getId"
      [itemTemplate]="tpl"
    >
      <ng-template #tpl let-item>
        <div class="outer" vdndScrollable style="height: 100px; overflow: auto">
          <div
            *vdndVirtualFor="let inner of items; itemIdFn: getId; itemHeight: 40; overscan: 0"
            class="inner"
            style="height: 40px"
          >
            {{ item.id }}{{ inner.id }}
          </div>
        </div>
      </ng-template>
    </vdnd-sortable-list>
  `,
})
class NestedListsHostComponent {
  items = ITEMS;
  getId = (item: Item): string => item.id;
}

@Component({
  imports: [VdndSortableList],
  template: `
    <vdnd-sortable-list
      style="height: 200px"
      [items]="items"
      [itemHeight]="50"
      [itemIdFn]="getId"
      [itemTemplate]="template()!"
    />
    <ng-template
      #places
      let-item
      let-index="index"
      let-first="first"
      let-last="last"
      let-count="count"
    >
      <p>
        {{ item.id }} {{ index }}/{{ count }} {{ first ? 'first' : '' }}{{ last ? 'last' : '' }}
      </p>
    </ng-template>
    <ng-template #names let-item
      ><p>{{ item.id }}</p></ng-template
    >
  `,
})
class TemplatesHostComponent {
  readonly places = viewChild.required<TemplateRef<VirtualForContext<Item>>>('places');
  readonly names = viewChild.required<TemplateRef<VirtualForContext<Item>>>('names');
  readonly template = signal<TemplateRef<VirtualForContext<Item>> | undefined>(undefined);
  items = ITEMS;
  getId = (item: Item): string => item.id;
}

/** Scrolls the list it is on before the app starts, as a user can one a server has rendered */
@Directive({ selector: '[vdndTestScrolledBefore]' })
class ScrolledBeforeDirective {
  constructor() {
    const list = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const serverRows = document.createElement('div');
    serverRows.style.height = '5000px';
    list.append(serverRows);
    list.scrollTop = 2000;
  }
}

/** A list of 100 rows, which the user has scrolled before the app started */
@Component({
  template: `
    <ng-template #row let-id>
      <div class="row" style="height: 50px">{{ id }}</div>
    </ng-template>
    <vdnd-sortable-list
      vdndTestScrolledBefore
      style="height: 300px"
      [items]="rows"
      [itemHeight]="50"
      [itemIdFn]="idOf"
      [itemTemplate]="row"
    />
  `,
  imports: [ScrolledBeforeDirective, VdndSortableList],
})
class ScrolledBeforeHostComponent {
  readonly rows = Array.from({ length: 100 }, (_, i) => `row-${i}`);
  readonly idOf = (id: string): string => id;
}

/** A page that shows its list from the top whenever its filter changes */
@Component({
  template: `
    <ng-template #row let-id>
      <div class="row" style="height: 50px">{{ id }}</div>
    </ng-template>
    <vdnd-sortable-list
      style="height: 300px"
      [items]="rows()"
      [itemHeight]="50"
      [itemIdFn]="idOf"
      [itemTemplate]="row"
    />
  `,
  imports: [VdndSortableList],
})
class FilteredHostComponent {
  readonly filter = signal('');
  readonly rows = computed(() =>
    Array.from({ length: 100 }, (_, i) => `row-${i}`).filter((id) => id.includes(this.filter())),
  );
  readonly idOf = (id: string): string => id;
  readonly list = viewChild.required(VdndSortableList);

  constructor() {
    // Runs for the first time before the template has set the inputs of the list
    effect(() => {
      this.filter();
      this.list().scrollTo({ top: 0 });
    });
  }
}

/** A list with the inputs that its droppable, its viewport or its rows take */
@Component({
  template: `
    <ng-template #row let-id>
      <div class="row" style="height: 50px">{{ id }}</div>
    </ng-template>
    <vdnd-sortable-list
      style="height: 200px"
      [items]="rows"
      [itemHeight]="50"
      [itemIdFn]="idOf"
      [itemTemplate]="row"
      [overscan]="1"
      [autoScrollEnabled]="autoScrollEnabled()"
      [autoScrollConfig]="autoScrollConfig"
    />
  `,
  imports: [VdndSortableList],
})
class ConfiguredHostComponent {
  readonly rows = Array.from({ length: 30 }, (_, i) => `row-${i}`);
  readonly idOf = (id: string): string => id;
  readonly autoScrollEnabled = signal(true);
  readonly autoScrollConfig = { threshold: 80 };
}

/** Has the browser lay out the page when it is in it, as a textarea that fits its text does */
@Directive({ selector: '[vdndTestReadsLayout]' })
class ReadsLayoutDirective implements AfterViewInit {
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  height = 0;

  ngAfterViewInit(): void {
    this.height = this.#element.offsetHeight;
  }
}

/** Shows its list where the user left it: row 100 on top */
@Component({
  template: `
    <ng-template #row let-id>
      <div vdndTestReadsLayout class="row" [style.height.px]="heightOf(id)">{{ id }}</div>
    </ng-template>
    <vdnd-sortable-list
      style="height: 400px"
      [items]="rows()"
      [itemHeight]="rowHeight()"
      [dynamicItemHeight]="measured()"
      [itemIdFn]="idOf"
      [itemTemplate]="row"
    />
  `,
  imports: [ReadsLayoutDirective, VdndSortableList],
})
class RestoredHostComponent implements AfterViewInit {
  readonly rows = signal(Array.from({ length: 200 }, (_, i) => `row-${i}`));
  readonly rowHeight = signal(50);
  readonly measured = signal(false);
  readonly idOf = (id: string): string => id;
  readonly list = viewChild.required(VdndSortableList);

  /** The last row is as tall as the list */
  heightOf(id: string): number {
    return this.measured() && id === 'row-199' ? 400 : this.rowHeight();
  }

  ngAfterViewInit(): void {
    this.list().scrollTo({ top: 5000 });
  }
}

/** A row component that has the draggable on an element inside it */
@Component({
  selector: 'vdnd-test-row',
  template: ` <div [style.height.px]="height()" [vdndDraggable]="item().id">{{ item().id }}</div> `,
  imports: [VdndDraggable],
})
class RowComponent {
  readonly item = input.required<Item>();
  readonly height = input.required<number>();
}

/** Rows with their draggable inside a component, or with none, which the list measures */
@Component({
  template: `
    <ng-template #plainRow>
      <div [style.height.px]="height()"></div>
    </ng-template>
    <ng-template #componentRow let-item>
      <vdnd-test-row
        style="padding: 5px 0"
        [style.display]="display()"
        [item]="item"
        [height]="height()"
      />
    </ng-template>
    <vdnd-sortable-list
      droppableId="list"
      style="height: 300px"
      [items]="items"
      [itemHeight]="estimate()"
      [dynamicItemHeight]="measured()"
      [itemIdFn]="getId"
      [itemTemplate]="display() === null ? plainRow : componentRow"
    />
  `,
  imports: [RowComponent, VdndSortableList],
})
class MeasuredHostComponent {
  readonly items = ITEMS;
  readonly getId = (item: Item): string => item.id;
  readonly display = signal<string | null>(null);
  readonly height = signal(30);
  readonly estimate = signal(50);
  readonly measured = signal(true);
}

describe('VdndSortableList', () => {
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

  it('has a stable generated list ID and routes drops to another unnamed list', () => {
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

  // As code does that must not have Angular check its component on every move of the placeholder
  it('tells code that subscribes to its outputs, too', () => {
    const fixture = TestBed.createComponent(SilentHostComponent);
    fixture.detectChanges();
    const list = fixture.componentInstance.list();
    const told: string[] = [];
    list.placeholderMove.subscribe(({ currentIndex }) => told.push(`moved to ${currentIndex}`));
    list.itemDrop.subscribe(({ destination }) => told.push(`dropped at ${destination.index}`));

    startDrag(fixture);
    movePlaceholder(fixture, 3);
    dragState.endDrag();

    expect(told).toEqual(['moved to 2', 'dropped at 2']);
    fixture.destroy();
  });

  it('recycles the rows of its list with recycleRows', async () => {
    const fixture = TestBed.createComponent(RecyclingHostComponent);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const scroller = element.querySelector('vdnd-sortable-list') as HTMLElement;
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

  it.each([false, true])(
    'checks each row once when it first renders and when its items change (measured: %s)',
    (measured) => {
      const fixture = TestBed.createComponent(DraggableRowsHostComponent);
      const { items, rowRenders } = fixture.componentInstance;
      fixture.componentInstance.measured.set(measured);

      fixture.detectChanges();

      const shown = Array.from({ length: 8 }, (_, i) => `item-${i}`);
      expect([...rowRenders].sort()).toEqual(shown);

      rowRenders.length = 0;
      items.update(([first, second, ...others]) => [second, { id: 'new' }, first, ...others]);
      fixture.detectChanges();

      expect([...rowRenders].sort()).toEqual([...shown.slice(0, 7), 'new']);
      fixture.destroy();
    },
  );

  it('checks only the rows that scroll in when it recycles draggable rows', async () => {
    const fixture = TestBed.createComponent(DraggableRowsHostComponent);
    fixture.componentInstance.recycled.set(true);
    fixture.detectChanges();
    const host = fixture.componentInstance;
    const element = fixture.nativeElement as HTMLElement;
    const scroller = element.querySelector('vdnd-sortable-list') as HTMLElement;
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

  // The scroll range of the list grows by the room the placeholder takes
  it('checks no row when an item of another list comes over it or leaves', () => {
    const fixture = TestBed.createComponent(DraggableRowsHostComponent);
    fixture.detectChanges();
    const host = fixture.componentInstance;
    const scrollRange = (): number =>
      fixture.nativeElement.querySelector('vdnd-sortable-list').scrollHeight;
    dragState.startDrag(
      { ...draggedItem(), draggableId: 'other-1', droppableId: 'other', data: undefined },
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      null,
      'other',
      0,
      0,
    );
    fixture.detectChanges();
    const range = scrollRange();
    host.renders = 0;
    host.rowRenders.length = 0;

    movePlaceholder(fixture, 2);
    expect(scrollRange()).toBe(range + 50);
    dragState.updateDragPosition({
      cursorPosition: { x: 0, y: 0 },
      activeDroppableId: 'other',
      placeholderIndex: 0,
    });
    fixture.detectChanges();

    expect(scrollRange()).toBe(range);
    expect(host.renders).toBe(0);
    expect(host.rowRenders).toEqual([]);
    fixture.destroy();
  });

  it('checks no row when a height it measures changes its scroll range', async () => {
    const fixture = TestBed.createComponent(DraggableRowsHostComponent);
    fixture.componentInstance.measured.set(true);
    fixture.autoDetectChanges();
    const list: HTMLElement = fixture.nativeElement.querySelector('vdnd-sortable-list');
    // The rows are as high as their text at first
    await expect.poll(() => list.scrollHeight).toBeLessThan(1000 * 50);
    await fixture.whenStable();
    const range = list.scrollHeight;
    const { rowRenders } = fixture.componentInstance;
    rowRenders.length = 0;

    const row = list.querySelector<HTMLElement>('[data-draggable-id="item-1"]')!;
    row.style.height = `${row.offsetHeight + 30}px`;

    await expect.poll(() => list.scrollHeight).toBe(range + 30);
    expect(rowRenders).toEqual([]);
    fixture.destroy();
  });

  it('is the element that scrolls its rows, with the height its CSS gives it', () => {
    const fixture = TestBed.createComponent(RecyclingHostComponent);
    fixture.detectChanges();
    const list = (fixture.nativeElement as HTMLElement).querySelector('vdnd-sortable-list')!;

    expect(list.clientHeight).toBe(200);
    expect(list.scrollHeight).toBe(30 * 50);
    expect(list.hasAttribute('data-droppable-id')).toBe(true);
    list.scrollTop = 1000;
    expect(list.scrollTop).toBe(1000);
  });

  it('renders the rows where it is scrolled before the app starts', async () => {
    const fixture = TestBed.createComponent(ScrolledBeforeHostComponent);
    await fixture.whenStable();
    const list: HTMLElement = fixture.nativeElement.querySelector('vdnd-sortable-list');

    expect(list.scrollTop).toBe(2000);
    const rows = Array.from(list.querySelectorAll('.row'), ({ textContent }) => textContent);
    expect(rows).toEqual(Array.from({ length: 13 }, (_, i) => `row-${37 + i}`));
    fixture.destroy();
  });

  it('can be scrolled before its first render', async () => {
    const fixture = TestBed.createComponent(FilteredHostComponent);
    await fixture.whenStable();
    const list: HTMLElement = fixture.nativeElement.querySelector('vdnd-sortable-list');
    const firstRow = (): string | null | undefined => list.querySelector('.row')?.textContent;
    expect(firstRow()).toBe('row-0');

    list.scrollTop = 2000;
    await expect.poll(firstRow).toBe('row-37');
    fixture.componentInstance.filter.set('7');
    await fixture.whenStable();

    expect(list.scrollTop).toBe(0);
    await expect.poll(firstRow).toBe('row-7');
    fixture.destroy();
  });

  it('keeps a scroll position the app restores in ngAfterViewInit', async () => {
    const fixture = TestBed.createComponent(RestoredHostComponent);
    await fixture.whenStable();
    const list: HTMLElement = fixture.nativeElement.querySelector('vdnd-sortable-list');

    expect(list.scrollTop).toBe(5000);
    await expect.poll(() => list.querySelector('.row')?.textContent).toBe('row-97');
    fixture.destroy();
  });

  // Rows come in with both changes, and have the browser lay out the page meanwhile
  it('keeps its scroll position when the height of its items changes', async () => {
    const fixture = TestBed.createComponent(RestoredHostComponent);
    await fixture.whenStable();
    const list: HTMLElement = fixture.nativeElement.querySelector('vdnd-sortable-list');
    list.scrollTop = 7000;
    await expect.poll(() => list.querySelector('.row')?.textContent).toBe('row-137');

    fixture.componentInstance.rowHeight.set(40);
    await fixture.whenStable();

    expect(list.scrollTop).toBe(7000);
    fixture.destroy();
  });

  it('stays at its end when more rows leave at its start than come in there', async () => {
    const fixture = TestBed.createComponent(RestoredHostComponent);
    fixture.componentInstance.measured.set(true);
    fixture.autoDetectChanges();
    const list: HTMLElement = fixture.nativeElement.querySelector('vdnd-sortable-list');
    // Below 199 rows of 50px, the last one shows alone
    await expect
      .poll(() => {
        list.scrollTop = list.scrollHeight;
        return list.scrollTop;
      })
      .toBe(199 * 50);

    fixture.componentInstance.rows.update((rows) => [...rows.slice(3), 'new-0', 'new-1']);
    await fixture.whenStable();

    expect(list.scrollTop).toBe(198 * 50);
    fixture.destroy();
  });

  // The browser reports no height of an inline element, nor of one without a box
  it.each([
    ['rows without a draggable', null, 30],
    ['row components (inline)', 'inline', 30],
    ['row components (contents)', 'contents', 30],
    ['row components (block)', 'block', 20], // and 10px of padding
  ])('measures %s', async (_name, display, height) => {
    const fixture = TestBed.createComponent(MeasuredHostComponent);
    fixture.componentInstance.display.set(display);
    fixture.componentInstance.height.set(height);
    fixture.autoDetectChanges();
    const list: HTMLElement = fixture.nativeElement.querySelector('vdnd-sortable-list');
    const spacer = list.querySelector<HTMLElement>('.vdnd-viewport-spacer')!;

    await expect.poll(() => spacer.offsetHeight).toBe(4 * 30);
    fixture.destroy();
  });

  it('places the placeholder by row heights that change during a drag', async () => {
    const fixture = TestBed.createComponent(MeasuredHostComponent);
    const { estimate, height, measured } = fixture.componentInstance;
    measured.set(false);
    height.set(50);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    const list: HTMLElement = fixture.nativeElement.querySelector('vdnd-sortable-list');
    dragState.startDrag({ ...draggedItem(), droppableId: 'other' });
    /** Where an item from another list goes that is 160px down in the list */
    const slot = (): number =>
      TestBed.inject(DragIndexCalculatorService).calculatePlaceholderIndex({
        droppableElement: list,
        position: { x: 10, y: list.getBoundingClientRect().top + 160 },
        grabOffset: { x: 0, y: 0 },
        draggedItemHeight: 50,
        sourceDroppableId: 'other',
        sourceIndex: 0,
      });
    expect(slot()).toBe(3);

    estimate.set(100);
    await fixture.whenStable();
    expect(slot()).toBe(2);

    measured.set(true);
    await expect.poll(slot).toBe(3);
    fixture.destroy();
  });

  it('renders each row with the template it has, and none without one', () => {
    const fixture = TestBed.createComponent(TemplatesHostComponent);
    fixture.detectChanges();
    const host = fixture.componentInstance;
    const texts = (): (string | undefined)[] =>
      Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('p'), (row) =>
        row.textContent?.trim(),
      );
    expect(texts()).toEqual([]);

    host.template.set(host.places());
    fixture.detectChanges();
    expect(texts()).toEqual(['a 0/4 first', 'b 1/4', 'c 2/4', 'd 3/4 last']);

    host.template.set(host.names());
    fixture.detectChanges();
    expect(texts()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('leaves a virtual list inside a row to its own scroll container', () => {
    const fixture = TestBed.createComponent(NestedListsHostComponent);
    fixture.detectChanges();
    const outer = (fixture.nativeElement as HTMLElement).querySelectorAll('.outer');
    const inner = (row: Element): number[] =>
      Array.from(
        row.querySelectorAll('.inner'),
        (item) => item.getBoundingClientRect().top - row.getBoundingClientRect().top,
      );

    expect(outer.length).toBe(4);
    expect(Array.from(outer, inner)).toEqual(Array(4).fill([0, 40, 80, 120]));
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

  it('autoscrolls by its inputs, as the droppable and the viewport it is', () => {
    const autoScroll = TestBed.inject(AutoScrollService);
    const register = vi.spyOn(autoScroll, 'registerContainer');
    const unregister = vi.spyOn(autoScroll, 'unregisterContainer');
    const fixture = TestBed.createComponent(ConfiguredHostComponent);
    fixture.detectChanges();
    const list: HTMLElement = fixture.nativeElement.querySelector('vdnd-sortable-list');
    const { autoScrollConfig, autoScrollEnabled } = fixture.componentInstance;

    expect(register.mock.calls).toEqual([
      [expect.any(String), list, autoScrollConfig],
      [expect.any(String), list, autoScrollConfig],
    ]);
    register.mockClear();
    autoScrollEnabled.set(false);
    fixture.detectChanges();
    expect(register).not.toHaveBeenCalled();
    expect(unregister).toHaveBeenCalledTimes(2);
  });

  it('renders overscan rows past those in view', () => {
    const fixture = TestBed.createComponent(ConfiguredHostComponent);
    fixture.detectChanges();

    // 4 in view, a spare one for the part of the first that is scrolled away, and 1
    expect(fixture.nativeElement.querySelectorAll('.row').length).toBe(6);
  });

  it('should pass the space covered over its rows to the scroll element', () => {
    const fixture = TestBed.createComponent(InsetHostComponent);
    fixture.detectChanges();
    const scroller = (fixture.nativeElement as HTMLElement).querySelector('vdnd-sortable-list')!;

    expect(scroller.getAttribute('data-scroll-inset-top')).toBe('40');
    expect(scroller.getAttribute('data-scroll-inset-bottom')).toBe('30');
    fixture.destroy();
  });
});
