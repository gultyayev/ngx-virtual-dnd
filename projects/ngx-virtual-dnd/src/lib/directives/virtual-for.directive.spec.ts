import type { Mock } from 'vitest';
import {
  AnimationCallbackEvent,
  ApplicationRef,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Directive,
  effect,
  ElementRef,
  inject,
  input,
  OnDestroy,
  PLATFORM_ID,
  signal,
  viewChild,
  ViewEncapsulation,
  ɵɵreplaceMetadata,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { VdndDroppable } from './droppable.directive';
import { DragIndexCalculatorService } from '../services/drag-index-calculator.service';
import { VdndVirtualFor } from './virtual-for.directive';
import { VdndDraggable } from './draggable.directive';
import { VdndScrollable } from './scrollable.directive';
import { VdndVirtualViewport } from '../components/virtual-viewport.component';
import { VdndVirtualContent } from '../components/virtual-content.component';
import { VdndSortableList } from '../components/virtual-sortable-list.component';
import { DragStateService } from '../services/drag-state.service';
import { VDND_ANIMATION_CONFIG } from '../tokens/animation-config.token';
import { VDND_SCROLL_CONTAINER, VdndScrollContainer } from '../tokens/scroll-container.token';
import {
  VDND_VIRTUAL_VIEWPORT,
  VdndVirtualViewportContext,
} from '../tokens/virtual-viewport.token';
import { FixedHeightStrategy } from '../strategies/fixed-height.strategy';
import type { VirtualScrollStrategy } from '../models/virtual-scroll-strategy';
import { DropAnimator } from '../utils/drop-animator';
import { VdndGroup } from './droppable-group.directive';

const nextAnimationFrame = (): Promise<void> =>
  new Promise((resolve) => requestAnimationFrame(() => resolve()));

interface TestItem {
  id: string;
  key: string;
  label: string;
  parts: string[];
}

class MockResizeObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}

@Component({
  imports: [VdndVirtualViewport, VdndVirtualFor, VdndDroppable, VdndGroup],
  template: `
    <vdnd-virtual-viewport vdndDroppable vdndGroup="g" [itemHeight]="60">
      <div *vdndVirtualFor="let item of items; itemIdFn: itemId">{{ item }}</div>
    </vdnd-virtual-viewport>
  `,
})
class AnonymousViewport {
  readonly items = ['one', 'two'];
  readonly itemId = (item: string): string => item;
}

it('registers a virtual-for strategy under its viewport’s generated ID', () => {
  const fixture = TestBed.createComponent(AnonymousViewport);
  fixture.detectChanges();
  const root: HTMLElement = fixture.nativeElement;
  const id = root.querySelector('[data-droppable-id]')?.getAttribute('data-droppable-id');
  expect(id).toBeTruthy();
  const calculator = TestBed.inject(DragIndexCalculatorService);
  expect(calculator.getStrategyForDroppable(id!)?.getItemHeight(0)).toBe(60);
  fixture.destroy();
  expect(calculator.getStrategyForDroppable(id!)).toBeUndefined();
});

@Component({
  template: `
    <vdnd-virtual-viewport [itemHeight]="50" style="height: 200px;">
      <ng-container *vdndVirtualFor="let item of items(); let i = index; itemIdFn: itemId">
        <div class="item" [attr.data-id]="item.id" [attr.data-index]="i">
          <span class="label">{{ item.label }}</span>
          <div class="parts">
            @for (part of item.parts; track part) {
              <span class="part">{{ part }}</span>
            }
          </div>
        </div>
      </ng-container>
    </vdnd-virtual-viewport>
  `,
  imports: [VdndVirtualViewport, VdndVirtualFor],
})
class TestHostComponent {
  readonly items = signal<TestItem[]>([]);
  readonly itemId = (item: TestItem): string => item.key;
}

@Component({
  template: `
    <vdnd-virtual-viewport [itemHeight]="50" [dynamicItemHeight]="true" style="height: 200px;">
      <ng-container
        *vdndVirtualFor="let item of items(); itemIdFn: itemId; dynamicItemHeight: true"
      >
        <div class="item" [attr.data-id]="item.id" [style.height.px]="item.height">
          {{ item.label }}
        </div>
      </ng-container>
    </vdnd-virtual-viewport>
  `,
  imports: [VdndVirtualViewport, VdndVirtualFor],
})
class DynamicHeightTestHostComponent {
  readonly items = signal<{ id: string; key: string; label: string; height: number }[]>([]);
  readonly itemId = (item: { key: string }): string => item.key;
}

/** Counts the calls of its itemIdFn */
@Component({
  template: `
    <vdnd-virtual-viewport [itemHeight]="50" [dynamicItemHeight]="dynamic()" style="height: 200px;">
      <ng-container *vdndVirtualFor="let item of items(); itemIdFn: itemId; droppableId: 'list'">
        <div class="item" [attr.data-id]="item.id">{{ item.label }}</div>
      </ng-container>
    </vdnd-virtual-viewport>
  `,
  imports: [VdndVirtualViewport, VdndVirtualFor],
})
class IdCountingHostComponent {
  readonly items = signal<TestItem[]>([]);
  readonly dynamic = signal(false);
  idCalls = 0;
  readonly itemId = (item: TestItem): string => {
    this.idCalls++;
    return item.id;
  };
}

/** A FixedHeightStrategy subclass that uses the keys: it overrides setItemKeys */
class KeyRecordingFixedStrategy extends FixedHeightStrategy {
  keys: unknown[] | null = null;

  override setItemKeys(keys: unknown[]): void {
    this.keys = [...keys];
    super.setItemKeys(keys);
  }
}

/** A consumer's own strategy that reorders the keys array it is given */
class ReorderingStrategy implements VirtualScrollStrategy {
  readonly #fixed = new FixedHeightStrategy(50);
  readonly version = this.#fixed.version;
  excludedIndex: number | null = null;

  getTotalHeight(itemCount: number): number {
    return this.#fixed.getTotalHeight(itemCount);
  }
  getFirstVisibleIndex(scrollTop: number): number {
    return this.#fixed.getFirstVisibleIndex(scrollTop);
  }
  getVisibleCount(startIndex: number, containerHeight: number): number {
    return this.#fixed.getVisibleCount(startIndex, containerHeight);
  }
  getOffsetForIndex(index: number): number {
    return this.#fixed.getOffsetForIndex(index);
  }
  getItemHeight(index: number): number {
    return this.#fixed.getItemHeight(index);
  }
  setMeasuredHeight(key: unknown, height: number): void {
    this.#fixed.setMeasuredHeight(key, height);
  }
  setItemKeys(keys: unknown[]): void {
    keys.reverse();
    this.#fixed.setItemKeys(keys);
  }
  setExcludedIndex(index: number | null): void {
    this.excludedIndex = index;
    this.#fixed.setExcludedIndex(index);
  }
  findIndexAtOffset(offset: number): number {
    return this.#fixed.findIndexAtOffset(offset);
  }
  getItemCount(): number {
    return this.#fixed.getItemCount();
  }
}

/** A viewport of the consumer's own, which provides the strategy the directive uses */
@Component({
  template: `
    <ng-container
      *vdndVirtualFor="
        let item of items;
        itemIdFn: itemId;
        droppableId: 'list';
        dynamicItemHeight: dynamic()
      "
    >
      <div class="item" [attr.data-id]="item.id">{{ item.label }}</div>
    </ng-container>
  `,
  imports: [VdndVirtualFor],
  providers: [
    { provide: VDND_SCROLL_CONTAINER, useExisting: CustomViewportHostComponent },
    { provide: VDND_VIRTUAL_VIEWPORT, useExisting: CustomViewportHostComponent },
  ],
})
class CustomViewportHostComponent implements VdndScrollContainer, VdndVirtualViewportContext {
  readonly items: TestItem[] = Array.from({ length: 20 }, (_, i) => ({
    id: `item-${i}`,
    key: `key-${i}`,
    label: `Item ${i}`,
    parts: [],
  }));
  readonly itemId = (item: TestItem): string => item.id;

  readonly dynamic = signal(false);

  /** Set before the first change detection */
  strategy: VirtualScrollStrategy = new FixedHeightStrategy(50);

  readonly scrollTop = signal(0);
  readonly containerHeight = signal(200);
  readonly itemHeight = (): number => 50;
  readonly contentOffset = (): number => 0;
  readonly nativeElement = document.createElement('div');
  readonly scrollTo = vi.fn();
  readonly setRenderStartIndex = vi.fn();

  getOffsetForIndex(index: number): number {
    return this.strategy.getOffsetForIndex(index);
  }
}

/** Rows 0..29 of 50px, for lists whose rows start 400px down: deeper than the 3-row overscan */
const offsetListItems = (): TestItem[] =>
  Array.from({ length: 30 }, (_, i) => ({
    id: `item-${i}`,
    key: `key-${i}`,
    label: `Item ${i}`,
    parts: [],
  }));

@Component({
  template: `
    <vdnd-virtual-viewport
      [itemHeight]="50"
      [contentOffset]="400"
      [scrollInsetTop]="insetTop()"
      style="height: 300px;"
    >
      <ng-container *vdndVirtualFor="let item of items; itemIdFn: itemId">
        <div class="item" [attr.data-id]="item.id">{{ item.label }}</div>
      </ng-container>
    </vdnd-virtual-viewport>
  `,
  imports: [VdndVirtualViewport, VdndVirtualFor],
})
class ContentOffsetViewportHostComponent {
  readonly items = offsetListItems();
  readonly insetTop = signal(0);
  readonly itemId = (item: TestItem): string => item.key;
}

@Component({
  template: `
    <vdnd-virtual-content [itemHeight]="50" [contentOffset]="contentOffset()">
      <ng-container *vdndVirtualFor="let item of items; itemIdFn: itemId">
        <div class="item" [attr.data-id]="item.id">{{ item.label }}</div>
      </ng-container>
    </vdnd-virtual-content>
  `,
  imports: [VdndVirtualContent, VdndVirtualFor],
  providers: [{ provide: VDND_SCROLL_CONTAINER, useExisting: ContentOffsetPageHostComponent }],
})
class ContentOffsetPageHostComponent implements VdndScrollContainer {
  readonly items = offsetListItems();
  readonly contentOffset = signal(400);
  readonly itemId = (item: TestItem): string => item.key;

  // The page-level scroll container the content sits in
  scrollTop = signal(0);
  containerHeight = signal(300);
  nativeElement = document.createElement('div');
  scrollTo = vi.fn();
}

@Component({
  template: `
    <vdnd-virtual-content [itemHeight]="50">
      @if (showList()) {
        <ng-container *vdndVirtualFor="let item of items; itemIdFn: itemId; droppableId: 'list'">
          <div class="item" [attr.data-id]="item.key">{{ item.key }}</div>
        </ng-container>
      }
    </vdnd-virtual-content>
  `,
  imports: [VdndVirtualContent, VdndVirtualFor],
  providers: [{ provide: VDND_SCROLL_CONTAINER, useExisting: PageListHostComponent }],
})
class PageListHostComponent implements VdndScrollContainer {
  readonly items = Array.from({ length: 30 }, (_, i) => ({ key: `k${i}` }));
  readonly showList = signal(true);
  readonly itemId = (item: { key: string }): string => item.key;

  // The page-level scroll container the content sits in, scrolled to the top
  scrollTop = signal(0);
  containerHeight = signal(300);
  nativeElement = document.createElement('div');
  scrollTo = vi.fn();
}

describe('VdndVirtualFor', () => {
  let fixture: ComponentFixture<TestHostComponent>;
  let component: TestHostComponent;
  let originalResizeObserver: typeof ResizeObserver;

  const makeItems = (count: number): TestItem[] =>
    Array.from({ length: count }, (_, i) => ({
      id: `item-${i}`,
      key: `key-${i}`,
      label: `Item ${i}`,
      parts: [],
    }));

  const renderedIds = (): string[] =>
    fixture.debugElement
      .queryAll(By.css('.item'))
      .map((el) => (el.nativeElement as HTMLElement).getAttribute('data-id') ?? '');

  beforeAll(() => {
    originalResizeObserver = globalThis.ResizeObserver;
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
  });

  afterAll(() => {
    globalThis.ResizeObserver = originalResizeObserver;
  });

  beforeEach(() => {
    // Give the viewport its 200px height (4 rows of 50px)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200);

    TestBed.configureTestingModule({
      imports: [TestHostComponent],
    });

    fixture = TestBed.createComponent(TestHostComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => {
    fixture.destroy();
    vi.restoreAllMocks();
  });

  it('should render item views for unique IDs', () => {
    component.items.set([
      { id: 'item-1', key: 'a', label: 'A', parts: ['a1'] },
      { id: 'item-2', key: 'b', label: 'B', parts: ['b1', 'b2'] },
      { id: 'item-3', key: 'c', label: 'C', parts: ['c1'] },
    ]);

    fixture.detectChanges();

    const renderedItems = fixture.debugElement.queryAll(By.css('.item'));
    expect(renderedItems.length).toBe(3);
  });

  it('should skip and warn about items whose ID collides', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    component.items.set([
      { id: 'item-1', key: 'a', label: 'A1', parts: ['a'] },
      { id: 'item-2', key: 'b', label: 'B', parts: ['b'] },
      { id: 'item-3', key: 'c', label: 'C', parts: ['c'] },
      { id: 'item-4', key: 'a', label: 'A2', parts: ['a', 'a2'] },
    ]);

    expect(() => fixture.detectChanges()).not.toThrow();
    expect(renderedIds()).toHaveLength(3);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('two items with the ID a'));
  });

  it('should render the new items when replacing the full item list', () => {
    component.items.set([
      { id: 'item-1', key: '1', label: 'One', parts: ['1a'] },
      { id: 'item-2', key: '2', label: 'Two', parts: ['2a', '2b'] },
      { id: 'item-3', key: '3', label: 'Three', parts: ['3a'] },
      { id: 'item-4', key: '4', label: 'Four', parts: ['4a', '4b', '4c'] },
    ]);
    fixture.detectChanges();

    component.items.set([
      { id: 'item-10', key: '10', label: 'Ten', parts: ['10a', '10b'] },
      { id: 'item-11', key: '11', label: 'Eleven', parts: ['11a'] },
      { id: 'item-12', key: '12', label: 'Twelve', parts: ['12a', '12b', '12c'] },
      { id: 'item-13', key: '13', label: 'Thirteen', parts: ['13a'] },
      { id: 'item-14', key: '14', label: 'Fourteen', parts: ['14a', '14b'] },
    ]);
    fixture.detectChanges();

    expect(renderedIds()).toEqual(['item-10', 'item-11', 'item-12', 'item-13', 'item-14']);
  });

  it('should reconcile nested @for content when list shape changes', () => {
    component.items.set([
      { id: 'item-a', key: 'a', label: 'Alpha', parts: ['p1', 'p2', 'p3'] },
      { id: 'item-b', key: 'b', label: 'Beta', parts: ['q1'] },
      { id: 'item-c', key: 'c', label: 'Gamma', parts: ['r1', 'r2'] },
    ]);
    fixture.detectChanges();

    component.items.set([
      { id: 'item-x', key: 'x', label: 'Xray', parts: ['x1'] },
      { id: 'item-y', key: 'y', label: 'Yankee', parts: ['y1', 'y2', 'y3', 'y4'] },
      { id: 'item-z', key: 'z', label: 'Zulu', parts: [] },
      { id: 'item-w', key: 'w', label: 'Whiskey', parts: ['w1', 'w2'] },
    ]);

    fixture.detectChanges();

    expect(renderedIds()).toEqual(['item-x', 'item-y', 'item-z', 'item-w']);
    const parts = fixture.debugElement
      .queryAll(By.css('.part'))
      .map((el) => (el.nativeElement as HTMLElement).textContent);
    expect(parts).toEqual(['x1', 'y1', 'y2', 'y3', 'y4', 'w1', 'w2']);
  });

  describe('virtual rendering', () => {
    it('should only render visible items plus overscan', () => {
      // 200px viewport / 50px rows = 4 visible, + 3 overscan below (none above at the top)
      component.items.set(makeItems(20));
      fixture.detectChanges();

      expect(renderedIds()).toEqual(makeItems(8).map((item) => item.id));
    });

    it('should render all items when list fits entirely in viewport', () => {
      component.items.set(makeItems(3));
      fixture.detectChanges();

      expect(renderedIds()).toEqual(['item-0', 'item-1', 'item-2']);
    });

    it('should render zero items for an empty list', () => {
      component.items.set([]);
      fixture.detectChanges();

      expect(renderedIds()).toEqual([]);
    });
  });

  describe('item positioning via viewport wrapper', () => {
    it('should position the viewport wrapper instead of each item', () => {
      component.items.set(makeItems(5));
      fixture.detectChanges();

      const wrapper = fixture.debugElement.query(By.css('.vdnd-viewport-content'));
      expect((wrapper.nativeElement as HTMLElement).style.transform).toBe('translateY(0px)');
      // Items stay in normal flow inside the wrapper
      const items = fixture.debugElement.queryAll(By.css('.item'));
      expect(items.every((item) => (item.nativeElement as HTMLElement).style.position === '')).toBe(
        true,
      );
    });
  });

  describe('view recycling', () => {
    // As with @for: a moved row loses focus and replays its leave and enter animations
    it('should move only the rows out of order when an item moves', () => {
      const items = ['a', 'b', 'c', 'd'].map((key) => ({
        id: `item-${key}`,
        key,
        label: key,
        parts: [],
      }));
      component.items.set(items);
      fixture.detectChanges();
      const rows = (fixture.nativeElement as HTMLElement).querySelector('.item')!.parentElement!;
      const observer = new MutationObserver(() => undefined);
      observer.observe(rows, { childList: true });

      // The first item goes to the end: the rows after it stay where they are
      component.items.set([...items.slice(1), items[0]]);
      fixture.detectChanges();

      const moved = observer
        .takeRecords()
        .flatMap((record) => Array.from(record.addedNodes))
        .filter((node): node is HTMLElement => node instanceof HTMLElement)
        .map((row) => row.getAttribute('data-id'));
      observer.disconnect();
      expect(moved).toEqual(['item-a']);
      expect(
        Array.from(rows.querySelectorAll('.item'), (row) => row.getAttribute('data-id')),
      ).toEqual(['item-b', 'item-c', 'item-d', 'item-a']);
    });

    it('should reuse existing views when items are reordered', () => {
      component.items.set([
        { id: 'item-1', key: 'a', label: 'A', parts: [] },
        { id: 'item-2', key: 'b', label: 'B', parts: [] },
        { id: 'item-3', key: 'c', label: 'C', parts: [] },
      ]);
      fixture.detectChanges();

      const beforeElements = fixture.debugElement
        .queryAll(By.css('.item'))
        .map((el) => el.nativeElement as HTMLElement);

      // Reorder: swap first and last
      component.items.set([
        { id: 'item-3', key: 'c', label: 'C', parts: [] },
        { id: 'item-2', key: 'b', label: 'B', parts: [] },
        { id: 'item-1', key: 'a', label: 'A', parts: [] },
      ]);
      fixture.detectChanges();

      const afterElements = fixture.debugElement
        .queryAll(By.css('.item'))
        .map((el) => el.nativeElement as HTMLElement);

      // Same DOM nodes, moved — not destroyed and re-created
      expect(afterElements).toEqual([beforeElements[2], beforeElements[1], beforeElements[0]]);
      expect(afterElements.map((el) => el.getAttribute('data-id'))).toEqual([
        'item-3',
        'item-2',
        'item-1',
      ]);
      expect(afterElements.map((el) => el.getAttribute('data-index'))).toEqual(['0', '1', '2']);
    });

    it('should update context when item data changes but key remains the same', () => {
      component.items.set([{ id: 'item-1', key: 'a', label: 'Original', parts: [] }]);
      fixture.detectChanges();

      const label = fixture.debugElement.query(By.css('.label'));
      expect(label.nativeElement.textContent.trim()).toBe('Original');

      component.items.set([{ id: 'item-1', key: 'a', label: 'Updated', parts: [] }]);
      fixture.detectChanges();

      const updatedLabel = fixture.debugElement.query(By.css('.label'));
      expect(updatedLabel.nativeElement).toBe(label.nativeElement);
      expect(updatedLabel.nativeElement.textContent.trim()).toBe('Updated');
    });

    it('should remove views for items no longer in the list', () => {
      component.items.set([
        { id: 'item-1', key: 'a', label: 'A', parts: [] },
        { id: 'item-2', key: 'b', label: 'B', parts: [] },
        { id: 'item-3', key: 'c', label: 'C', parts: [] },
      ]);
      fixture.detectChanges();
      expect(fixture.debugElement.queryAll(By.css('.item')).length).toBe(3);

      component.items.set([{ id: 'item-1', key: 'a', label: 'A', parts: [] }]);
      fixture.detectChanges();
      expect(renderedIds()).toEqual(['item-1']);
    });
  });
});

describe('VdndVirtualFor (item IDs)', () => {
  let fixture: ComponentFixture<IdCountingHostComponent>;
  let host: IdCountingHostComponent;
  let dragState: DragStateService;
  const originalResizeObserver = globalThis.ResizeObserver;

  const makeItems = (count: number): TestItem[] =>
    Array.from({ length: count }, (_, i) => ({
      id: `item-${i}`,
      key: `key-${i}`,
      label: `Item ${i}`,
      parts: [],
    }));

  const renderedIds = (): string[] =>
    fixture.debugElement
      .queryAll(By.css('.item'))
      .map((el) => (el.nativeElement as HTMLElement).getAttribute('data-id') ?? '');

  /** The viewport's strategy, which the directive keeps in sync with its items */
  const strategy = () =>
    fixture.debugElement.query(By.directive(VdndVirtualViewport)).componentInstance
      .strategy as VdndVirtualViewport['strategy'];

  /** Drag an item of the list, which the drag found at `sourceIndex` */
  const startDragOf = (id: string, sourceIndex: number | null = null): void => {
    dragState.startDrag(
      {
        draggableId: id,
        droppableId: 'list',
        element: document.createElement('div'),
        height: 50,
        width: 100,
      },
      undefined,
      undefined,
      null,
      'list',
      null,
      sourceIndex,
    );
    fixture.detectChanges();
  };

  const moveFirstToEnd = (): void => {
    const [first, ...rest] = host.items();
    host.items.set([...rest, first]);
    fixture.detectChanges();
  };

  beforeEach(() => {
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
    // Give the viewport its 200px height (4 rows of 50px)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200);
    TestBed.configureTestingModule({ imports: [IdCountingHostComponent] });
    fixture = TestBed.createComponent(IdCountingHostComponent);
    host = fixture.componentInstance;
    dragState = TestBed.inject(DragStateService);
    host.items.set(makeItems(1000));
    fixture.detectChanges();
  });

  afterEach(() => {
    dragState.endDrag();
    fixture.destroy();
    vi.restoreAllMocks();
    globalThis.ResizeObserver = originalResizeObserver;
  });

  it('computes only the IDs of the rendered rows when fixed-height items change', () => {
    host.idCalls = 0;

    moveFirstToEnd();

    expect(renderedIds()).toEqual(Array.from({ length: 8 }, (_, i) => `item-${i + 1}`));
    // Not one per item: a fixed-height strategy needs only the count
    expect(host.idCalls).toBeLessThan(100);
    expect(strategy()?.getItemCount()).toBe(1000);
  });

  it('computes each item ID once when dynamic-height items change', () => {
    host.dynamic.set(true);
    fixture.detectChanges();
    host.idCalls = 0;

    moveFirstToEnd();

    // The height cache needs every ID, and gets them once
    expect(host.idCalls).toBeGreaterThanOrEqual(1000);
    expect(host.idCalls).toBeLessThan(1100);
  });

  it('gives a dynamic-height strategy the item IDs in their new order', () => {
    host.dynamic.set(true);
    fixture.detectChanges();

    moveFirstToEnd();
    strategy()?.setMeasuredHeight('item-0', 200);

    expect(strategy()?.getItemHeight(999)).toBe(200);
    expect(strategy()?.getItemHeight(0)).toBe(50);
  });

  it('finds the dragged item without computing the IDs again (dynamic heights)', () => {
    host.dynamic.set(true);
    fixture.detectChanges();
    host.idCalls = 0;

    startDragOf('item-5');

    // The keys computed for the height cache serve the drag's lookup too
    expect(host.idCalls).toBeLessThan(100);
    expect(strategy()?.getOffsetForIndex(6)).toBe(250);
  });

  it.each([
    ['fixed', false],
    ['dynamic', true],
  ])('collapses the slot of the item dragged in the list (%s heights)', (_heights, dynamic) => {
    host.dynamic.set(dynamic);
    fixture.detectChanges();

    startDragOf('item-5');

    expect(strategy()?.getOffsetForIndex(5)).toBe(250);
    expect(strategy()?.getOffsetForIndex(6)).toBe(250);
    expect(strategy()?.getItemCount()).toBe(1000);
  });

  it('finds the dragged item at the source index of the drag without computing every key', () => {
    host.idCalls = 0;

    startDragOf('item-5', 5);

    expect(host.idCalls).toBeLessThan(100);
    expect(strategy()?.getOffsetForIndex(6)).toBe(250);
  });

  it('finds the dragged item when the source index of the drag is not its index', () => {
    startDragOf('item-5', 7);

    expect(strategy()?.getOffsetForIndex(6)).toBe(250);
    expect(strategy()?.getOffsetForIndex(8)).toBe(350);
  });

  it('does not look for the item of a drag from another list', () => {
    host.idCalls = 0;

    dragState.startDrag({
      draggableId: 'elsewhere-5',
      droppableId: 'other-list',
      element: document.createElement('div'),
      height: 50,
      width: 100,
    });
    fixture.detectChanges();

    // A fixed-height list computes no ID for it
    expect(host.idCalls).toBeLessThan(100);
    expect(strategy()?.getOffsetForIndex(6)).toBe(300);
  });

  it('finds the dragged item by its data when no item has its ID', () => {
    const items = makeItems(20);
    host.items.set(items);
    fixture.detectChanges();

    dragState.startDrag({
      draggableId: 'not-a-track-key',
      droppableId: 'list',
      element: document.createElement('div'),
      height: 50,
      width: 100,
      data: items[5],
    });
    fixture.detectChanges();

    expect(strategy()?.getOffsetForIndex(6)).toBe(250);
  });
});

describe('VdndVirtualFor (strategy of a custom viewport)', () => {
  let fixture: ComponentFixture<CustomViewportHostComponent>;
  let host: CustomViewportHostComponent;
  let dragState: DragStateService;
  const originalResizeObserver = globalThis.ResizeObserver;

  beforeEach(() => {
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
    TestBed.configureTestingModule({ imports: [CustomViewportHostComponent] });
    fixture = TestBed.createComponent(CustomViewportHostComponent);
    host = fixture.componentInstance;
    dragState = TestBed.inject(DragStateService);
  });

  afterEach(() => {
    dragState.endDrag();
    fixture.destroy();
    globalThis.ResizeObserver = originalResizeObserver;
  });

  it('gives the keys to a FixedHeightStrategy subclass that overrides setItemKeys', () => {
    const strategy = new KeyRecordingFixedStrategy(50);
    host.strategy = strategy;

    fixture.detectChanges();

    expect(strategy.keys).toEqual(host.items.map((item) => item.id));
    expect(strategy.getItemCount()).toBe(20);
  });

  it('keeps finding the dragged item when the strategy reorders the keys it is given', () => {
    const strategy = new ReorderingStrategy();
    host.strategy = strategy;
    fixture.detectChanges();

    dragState.startDrag({
      draggableId: 'item-5',
      droppableId: 'list',
      element: document.createElement('div'),
      height: 50,
      width: 100,
    });
    fixture.detectChanges();

    expect(strategy.excludedIndex).toBe(5);
  });

  it('gives the strategy the heights of the rows when dynamicItemHeight is on', async () => {
    globalThis.ResizeObserver = originalResizeObserver;
    const strategy = new ReorderingStrategy();
    const setMeasuredHeight = vi.spyOn(strategy, 'setMeasuredHeight');
    host.strategy = strategy;
    host.dynamic.set(true);

    fixture.detectChanges();

    const rows: HTMLElement[] = Array.from(fixture.nativeElement.querySelectorAll('.item'));
    expect(rows.length).toBeGreaterThan(3);
    await expect
      .poll(() => setMeasuredHeight.mock.calls)
      .toEqual(rows.map((row) => [row.dataset['id'], row.offsetHeight]));
  });
});

describe('VdndVirtualFor (dynamic height)', () => {
  let fixture: ComponentFixture<DynamicHeightTestHostComponent>;
  let component: DynamicHeightTestHostComponent;
  let originalResizeObserver: typeof ResizeObserver;

  beforeAll(() => {
    originalResizeObserver = globalThis.ResizeObserver;
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
  });

  afterAll(() => {
    globalThis.ResizeObserver = originalResizeObserver;
  });

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [DynamicHeightTestHostComponent],
    });

    fixture = TestBed.createComponent(DynamicHeightTestHostComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => {
    fixture.destroy();
  });

  it('should render items in dynamic height mode', () => {
    component.items.set([
      { id: 'item-1', key: 'a', label: 'Short', height: 30 },
      { id: 'item-2', key: 'b', label: 'Tall', height: 100 },
      { id: 'item-3', key: 'c', label: 'Medium', height: 60 },
    ]);
    fixture.detectChanges();

    const rendered = fixture.debugElement.queryAll(By.css('.item'));
    expect(rendered.map((el) => (el.nativeElement as HTMLElement).getAttribute('data-id'))).toEqual(
      ['item-1', 'item-2', 'item-3'],
    );
  });

  it('should handle list replacement in dynamic height mode', () => {
    component.items.set([
      { id: 'item-1', key: 'a', label: 'A', height: 40 },
      { id: 'item-2', key: 'b', label: 'B', height: 80 },
    ]);
    fixture.detectChanges();

    component.items.set([
      { id: 'item-3', key: 'c', label: 'C', height: 60 },
      { id: 'item-4', key: 'd', label: 'D', height: 100 },
      { id: 'item-5', key: 'e', label: 'E', height: 30 },
    ]);

    fixture.detectChanges();
    const rendered = fixture.debugElement.queryAll(By.css('.item'));
    expect(rendered.map((el) => (el.nativeElement as HTMLElement).getAttribute('data-id'))).toEqual(
      ['item-3', 'item-4', 'item-5'],
    );
  });
});

/** ResizeObserver stand-in that records what each instance observes and can report sizes. */
class RecordingResizeObserver {
  static instances: RecordingResizeObserver[] = [];
  readonly observed = new Set<Element>();
  /** The box each element was last observed with (undefined: the default, content box) */
  readonly boxes = new Map<Element, ResizeObserverBoxOptions | undefined>();
  disconnected = false;

  readonly #callback: ResizeObserverCallback;

  constructor(callback: ResizeObserverCallback) {
    this.#callback = callback;
    RecordingResizeObserver.instances.push(this);
  }

  /** Live observers watching list rows (the viewport observes its own size too). */
  static measuringRows(): RecordingResizeObserver[] {
    return RecordingResizeObserver.instances.filter(
      (observer) =>
        !observer.disconnected &&
        [...observer.observed].some((element) => element.hasAttribute('data-id')),
    );
  }

  observe(element: Element, options?: ResizeObserverOptions): void {
    this.observed.add(element);
    this.boxes.set(element, options?.box);
  }

  unobserve(element: Element): void {
    this.observed.delete(element);
  }

  disconnect(): void {
    this.observed.clear();
    this.disconnected = true;
  }

  /** Report `element` at `height` px, as the browser does after a layout change. */
  report(element: Element, height: number): void {
    const entry = { target: element, borderBoxSize: [{ blockSize: height, inlineSize: 100 }] };
    this.#callback([entry as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
  }
}

@Component({
  template: `
    <vdnd-virtual-viewport [itemHeight]="50" [dynamicItemHeight]="dynamic()" style="height: 200px;">
      <ng-container *vdndVirtualFor="let item of items(); itemIdFn: itemId">
        <div class="item" [attr.data-id]="item.key">{{ item.key }}</div>
      </ng-container>
    </vdnd-virtual-viewport>
  `,
  imports: [VdndVirtualViewport, VdndVirtualFor],
})
class ToggleDynamicHeightHostComponent {
  readonly dynamic = signal(false);
  readonly items = signal(Array.from({ length: 3 }, (_, i) => ({ key: `key-${i}` })));
  readonly itemId = (item: { key: string }): string => item.key;
}

@Component({
  template: `
    <vdnd-virtual-viewport
      [itemHeight]="itemHeight()"
      [dynamicItemHeight]="true"
      style="height: 200px;"
    >
      <ng-container *vdndVirtualFor="let item of items; itemIdFn: itemId; dynamicItemHeight: true">
        <div class="item" [attr.data-id]="item.key">{{ item.key }}</div>
      </ng-container>
    </vdnd-virtual-viewport>
  `,
  imports: [VdndVirtualViewport, VdndVirtualFor],
})
class ChangingEstimateHostComponent {
  readonly itemHeight = signal(50);
  readonly items = Array.from({ length: 3 }, (_, i) => ({ key: `key-${i}` }));
  readonly itemId = (item: { key: string }): string => item.key;
}

describe('VdndVirtualFor (dynamicItemHeight toggled at runtime)', () => {
  let fixture: ComponentFixture<ToggleDynamicHeightHostComponent>;
  let originalResizeObserver: typeof ResizeObserver;

  const renderedItems = (): HTMLElement[] =>
    fixture.debugElement.queryAll(By.css('.item')).map((el) => el.nativeElement as HTMLElement);

  const setDynamic = (dynamic: boolean): void => {
    fixture.componentInstance.dynamic.set(dynamic);
    fixture.detectChanges();
  };

  beforeAll(() => {
    originalResizeObserver = globalThis.ResizeObserver;
    globalThis.ResizeObserver = RecordingResizeObserver as unknown as typeof ResizeObserver;
  });

  afterAll(() => {
    globalThis.ResizeObserver = originalResizeObserver;
  });

  beforeEach(() => {
    RecordingResizeObserver.instances = [];
    TestBed.configureTestingModule({ imports: [ToggleDynamicHeightHostComponent] });
    fixture = TestBed.createComponent(ToggleDynamicHeightHostComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
  });

  it('should not measure items while heights are fixed', () => {
    expect(renderedItems().length).toBe(3);
    expect(RecordingResizeObserver.measuringRows()).toEqual([]);
  });

  it('should start measuring the rendered items when dynamic heights are turned on', () => {
    setDynamic(true);

    const [observer] = RecordingResizeObserver.measuringRows();
    expect(RecordingResizeObserver.measuringRows().length).toBe(1);
    expect([...observer.observed]).toEqual(renderedItems());

    // Measurements reach the new dynamic strategy
    observer.report(renderedItems()[1], 120);
    const viewport = fixture.debugElement.query(By.directive(VdndVirtualViewport))
      .componentInstance as VdndVirtualViewport;
    expect(viewport.strategy.getItemHeight(1)).toBe(120);
  });

  it("should observe each item's border box, which its measured height is", () => {
    setDynamic(true);

    const [observer] = RecordingResizeObserver.measuringRows();
    expect(renderedItems().map((item) => observer.boxes.get(item))).toEqual([
      'border-box',
      'border-box',
      'border-box',
    ]);
  });

  it('should stop measuring when dynamic heights are turned off', () => {
    setDynamic(true);
    const [observer] = RecordingResizeObserver.measuringRows();

    setDynamic(false);

    expect(observer.disconnected).toBe(true);
    expect(RecordingResizeObserver.measuringRows()).toEqual([]);
  });

  it('should stop measuring an item that leaves the list', () => {
    setDynamic(true);
    const [observer] = RecordingResizeObserver.measuringRows();

    fixture.componentInstance.items.update((items) => items.slice(1));
    fixture.detectChanges();

    expect(renderedItems().length).toBe(2);
    expect([...observer.observed]).toEqual(renderedItems());
  });

  // The browser can report sizes before the next change detection
  it('should measure the items of a scroll, and no others, from its scroll event on', () => {
    const items = Array.from({ length: 100 }, (_, i) => ({ key: `key-${i}` }));
    fixture.componentInstance.items.set(items);
    setDynamic(true);
    const [observer] = RecordingResizeObserver.measuringRows();
    const before = renderedItems();

    const viewport = fixture.debugElement.query(By.directive(VdndVirtualViewport))
      .nativeElement as HTMLElement;
    viewport.scrollTop = 2000;
    viewport.dispatchEvent(new Event('scroll'));

    expect(renderedItems().filter((item) => before.includes(item))).toEqual([]);
    expect([...observer.observed]).toEqual(renderedItems());
  });

  it('should measure every rendered item again when dynamic heights are turned back on', () => {
    setDynamic(true);
    setDynamic(false);

    setDynamic(true);

    const active = RecordingResizeObserver.measuringRows();
    expect(active.length).toBe(1);
    expect([...active[0].observed]).toEqual(renderedItems());
  });

  it('should measure every rendered item into the new strategy when itemHeight changes', () => {
    // The directive's own dynamicItemHeight input is on, as well as the viewport's
    const estimateFixture = TestBed.createComponent(ChangingEstimateHostComponent);
    estimateFixture.detectChanges();
    const [first] = RecordingResizeObserver.measuringRows();

    estimateFixture.componentInstance.itemHeight.set(80);
    estimateFixture.detectChanges();

    const rows = estimateFixture.debugElement
      .queryAll(By.css('[data-id]'))
      .map((el) => el.nativeElement as HTMLElement);
    const active = RecordingResizeObserver.measuringRows();
    expect(first.disconnected).toBe(true);
    expect(active.length).toBe(1);
    expect([...active[0].observed]).toEqual(rows);

    active[0].report(rows[0], 120);
    const viewport = estimateFixture.debugElement.query(By.directive(VdndVirtualViewport))
      .componentInstance as VdndVirtualViewport;
    expect(viewport.strategy.getItemHeight(0)).toBe(120);
    estimateFixture.destroy();
  });

  it('should not measure during server rendering', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [ToggleDynamicHeightHostComponent],
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });
    RecordingResizeObserver.instances = [];
    const serverFixture = TestBed.createComponent(ToggleDynamicHeightHostComponent);
    serverFixture.componentInstance.dynamic.set(true);
    serverFixture.detectChanges();

    expect(RecordingResizeObserver.measuringRows()).toEqual([]);
    serverFixture.destroy();
  });

  it('should disconnect the observer when destroyed', () => {
    setDynamic(true);
    const [observer] = RecordingResizeObserver.measuringRows();

    fixture.destroy();

    expect(observer.disconnected).toBe(true);
  });
});

@Component({
  template: `
    <vdnd-virtual-viewport [itemHeight]="50" style="height: 200px;">
      <ng-container
        *vdndVirtualFor="
          let item of items();
          itemIdFn: itemId;
          droppableId: 'list';
          recycleRows: true
        "
      >
        <div class="item" [attr.data-id]="item.key">{{ item.key }}</div>
      </ng-container>
    </vdnd-virtual-viewport>
  `,
  imports: [VdndVirtualViewport, VdndVirtualFor],
  providers: [{ provide: VDND_ANIMATION_CONFIG, useValue: { shiftDuration: 200 } }],
})
class AnimatedTestHostComponent {
  readonly items = signal<{ key: string }[]>([]);
  readonly itemId = (item: { key: string }): string => item.key;
}

describe('VdndVirtualFor (shift animation)', () => {
  let fixture: ComponentFixture<AnimatedTestHostComponent>;
  let component: AnimatedTestHostComponent;
  let dragState: DragStateService;
  let appRef: ApplicationRef;
  let animationsByKey: Map<string, { cancel: Mock }[]>;
  const originalResizeObserver = globalThis.ResizeObserver;
  const originalAnimate = Element.prototype.animate;
  const originalGetBoundingClientRect = Element.prototype.getBoundingClientRect;

  const render = (): void => {
    fixture.detectChanges();
    appRef.tick();
  };

  beforeEach(() => {
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
    animationsByKey = new Map();
    // Place each element by its position among its siblings
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const index = this.parentElement ? Array.from(this.parentElement.children).indexOf(this) : 0;
      return { top: index * 50, left: 0, width: 100, height: 50 } as DOMRect;
    };
    Element.prototype.animate = function (this: Element) {
      const animation = {
        cancel: vi.fn(),
        effect: { getComputedTiming: () => ({ progress: 0 }) },
        onfinish: null,
      };
      const key = this.getAttribute('data-id') ?? 'placeholder';
      animationsByKey.set(key, [...(animationsByKey.get(key) ?? []), animation]);
      return animation as unknown as Animation;
    } as typeof Element.prototype.animate;

    TestBed.configureTestingModule({ imports: [AnimatedTestHostComponent] });
    fixture = TestBed.createComponent(AnimatedTestHostComponent);
    component = fixture.componentInstance;
    dragState = TestBed.inject(DragStateService);
    appRef = TestBed.inject(ApplicationRef);

    component.items.set(Array.from({ length: 6 }, (_, i) => ({ key: `k${i}` })));
    render();
    // Drag k0 within 'list'; the placeholder starts in its own slot
    dragState.startDrag(
      {
        draggableId: 'k0',
        droppableId: 'list',
        element: document.createElement('div'),
        height: 50,
        width: 100,
      },
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      null,
      'list',
      1,
      0,
    );
    render();
  });

  afterEach(() => {
    dragState.endDrag();
    fixture.destroy();
    globalThis.ResizeObserver = originalResizeObserver;
    Element.prototype.animate = originalAnimate;
    Element.prototype.getBoundingClientRect = originalGetBoundingClientRect;
  });

  const movePlaceholder = (placeholderIndex: number): void => {
    dragState.updateDragPosition({
      cursorPosition: { x: 0, y: 0 },
      activeDroppableId: 'list',
      placeholderIndex,
    });
    render();
  };

  it('does not animate the drag start render', () => {
    expect(animationsByKey.size).toBe(0);
  });

  it('animates only the items displaced by a placeholder move', () => {
    // Placeholder moves from before k1 to before k3: k1 and k2 move up past it
    movePlaceholder(3);

    expect([...animationsByKey.keys()].sort()).toEqual(['k1', 'k2', 'placeholder']);
  });

  it('cancels the animation of a view recycled for another item', () => {
    movePlaceholder(3);
    const k1Animation = animationsByKey.get('k1')![0];
    expect(k1Animation.cancel).not.toHaveBeenCalled();

    // k1 leaves the list: its view is pooled and may be reused for another item
    component.items.set(component.items().filter((item) => item.key !== 'k1'));
    render();

    expect(k1Animation.cancel).toHaveBeenCalled();
  });

  it('stops the slides with the list, whose rows a leave animation may still show', () => {
    movePlaceholder(3);
    const k1Animation = animationsByKey.get('k1')![0];

    fixture.destroy();

    expect(k1Animation.cancel).toHaveBeenCalled();
  });

  it('shows again a row the drop animation hides when its view is pooled', () => {
    const row = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      '[data-id="k1"]',
    )!;
    new DropAnimator({ dropDuration: 200 }).play(
      document.createElement('div'),
      { element: row, rect: row.getBoundingClientRect() },
      () => undefined,
    );
    const hide = animationsByKey.get('k1')!.at(-1)!;
    expect(hide.cancel).not.toHaveBeenCalled();

    // k1 leaves the list: its view is pooled, to render another item that must not stay hidden
    component.items.set(component.items().filter((item) => item.key !== 'k1'));
    render();

    expect(hide.cancel).toHaveBeenCalled();
  });

  it('animates the drag end render instead of snapping rows into place', () => {
    movePlaceholder(3);
    const displaced = ['k1', 'k2'].map((key) => animationsByKey.get(key)![0]);
    expect(animationsByKey.has('k3')).toBe(false);

    // The placeholder (before k3) leaves: k3 moves up into its slot, k1/k2 stay put
    dragState.cancelDrag();
    render();

    expect(animationsByKey.get('k3')?.length).toBe(1);
    // In-flight slides whose target did not change keep running
    expect(displaced.every((animation) => animation.cancel.mock.calls.length === 0)).toBe(true);
  });
});

describe('VdndVirtualFor (content offset)', () => {
  let originalResizeObserver: typeof ResizeObserver;

  const renderedIds = (fixture: ComponentFixture<unknown>): string[] =>
    fixture.debugElement
      .queryAll(By.css('.item'))
      .map((el) => (el.nativeElement as HTMLElement).getAttribute('data-id') ?? '');

  /** item IDs from..to inclusive */
  const itemIds = (from: number, to: number): string[] =>
    Array.from({ length: to - from + 1 }, (_, i) => `item-${from + i}`);

  beforeAll(() => {
    originalResizeObserver = globalThis.ResizeObserver;
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
  });

  afterAll(() => {
    globalThis.ResizeObserver = originalResizeObserver;
  });

  beforeEach(() => {
    // Give the viewport its 300px height (6 rows of 50px)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('in vdnd-virtual-viewport', () => {
    let fixture: ComponentFixture<ContentOffsetViewportHostComponent>;
    let viewportEl: HTMLElement;

    /** Scroll the viewport and let the RAF-throttled scroll binding commit. */
    const scrollViewportTo = async (scrollTop: number): Promise<void> => {
      viewportEl.scrollTop = scrollTop;
      viewportEl.dispatchEvent(new Event('scroll'));
      await nextAnimationFrame();
      fixture.detectChanges();
      fixture.detectChanges();
    };

    beforeEach(() => {
      TestBed.configureTestingModule({
        imports: [ContentOffsetViewportHostComponent],
      });

      fixture = TestBed.createComponent(ContentOffsetViewportHostComponent);
      fixture.detectChanges();
      viewportEl = fixture.debugElement.query(By.directive(VdndVirtualViewport))
        .nativeElement as HTMLElement;
    });

    afterEach(() => {
      fixture.destroy();
    });

    it('should render the rows in view once scrolled past the offset', async () => {
      // 600 - 400 = 200px into the rows: rows 4-9 are in view, plus 3 overscan on each side
      await scrollViewportTo(600);

      expect(renderedIds(fixture)).toEqual(itemIds(1, 13));
    });

    it('should render from the first row while the offset is still in view', async () => {
      // The rows start 100px below the viewport's top edge: rows 0-3 are in view
      await scrollViewportTo(300);

      expect(renderedIds(fixture)).toEqual(itemIds(0, 9));
    });

    it('should start the rows below a top inset that covers more than the offset', async () => {
      fixture.componentInstance.insetTop.set(500);
      fixture.detectChanges();

      // 700 - 500 = 200px into the rows: rows 4-9 are in view, plus 3 overscan on each side
      await scrollViewportTo(700);

      expect(renderedIds(fixture)).toEqual(itemIds(1, 13));
    });
  });

  describe('in vdnd-virtual-content', () => {
    it('should subtract the offset once (its scrollTop is already relative to the rows)', () => {
      TestBed.configureTestingModule({
        imports: [ContentOffsetPageHostComponent],
      });
      const fixture = TestBed.createComponent(ContentOffsetPageHostComponent);
      fixture.componentInstance.scrollTop.set(600);
      fixture.detectChanges();
      fixture.detectChanges();

      expect(renderedIds(fixture)).toEqual(itemIds(1, 13));
      fixture.destroy();
    });

    // One of the app's own has only its scrollTop() to tell a scroll by
    it('should render the rows a custom scroll container scrolls to', () => {
      const fixture = TestBed.createComponent(ContentOffsetPageHostComponent);
      fixture.componentInstance.scrollTop.set(600);
      fixture.detectChanges();

      fixture.componentInstance.scrollTop.set(900);
      fixture.detectChanges();

      expect(renderedIds(fixture)).toEqual(itemIds(7, 19));
      fixture.destroy();
    });

    it('should render the rows that a new offset moves into view', () => {
      const fixture = TestBed.createComponent(ContentOffsetPageHostComponent);
      fixture.componentInstance.scrollTop.set(900);
      fixture.detectChanges();

      fixture.componentInstance.contentOffset.set(700);
      fixture.detectChanges();

      expect(renderedIds(fixture)).toEqual(itemIds(1, 13));
      fixture.destroy();
    });
  });
});

@Component({
  template: `
    <div class="host-render" [attr.data-count]="countHostRender()"></div>
    <div class="scroller">
      <ng-container
        *vdndVirtualFor="
          let item of items;
          let i = index;
          itemHeight: 50;
          itemIdFn: itemId;
          droppableId: 'list';
          recycleRows: recycleRows()
        "
      >
        <div
          class="item"
          [attr.data-id]="item.key"
          [attr.data-index]="i"
          [attr.data-selected]="selected() === item.key"
        >
          {{ countRowRender(item.key) }}
        </div>
      </ng-container>
    </div>
  `,
  imports: [VdndVirtualFor],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: VDND_SCROLL_CONTAINER, useExisting: RenderCountingHostComponent }],
})
class RenderCountingHostComponent implements VdndScrollContainer {
  readonly items = Array.from({ length: 30 }, (_, i) => ({ key: `k${i}` }));
  readonly itemId = (item: { key: string }): string => item.key;

  readonly selected = signal<string | null>(null);
  readonly recycleRows = signal(false);

  hostRenders = 0;
  readonly rowRenders: string[] = [];

  // 200px of 50px rows: 4 in view, plus 3 overscan on each side
  scrollTop = signal(0);
  containerHeight = signal(200);
  nativeElement = document.createElement('div');
  scrollTo = vi.fn();

  countHostRender(): number {
    return ++this.hostRenders;
  }

  countRowRender(key: string): string {
    this.rowRenders.push(key);
    return key;
  }
}

describe('VdndVirtualFor (change detection scope)', () => {
  let fixture: ComponentFixture<RenderCountingHostComponent>;
  let host: RenderCountingHostComponent;
  let dragState: DragStateService;
  let appRef: ApplicationRef;
  const originalResizeObserver = globalThis.ResizeObserver;

  const renderedIds = (): string[] =>
    fixture.debugElement
      .queryAll(By.css('.item'))
      .map((el) => (el.nativeElement as HTMLElement).getAttribute('data-id') ?? '');

  const rows = (): HTMLElement[] =>
    fixture.debugElement.queryAll(By.css('.item')).map((el) => el.nativeElement as HTMLElement);

  const resetCounts = (): void => {
    host.hostRenders = 0;
    host.rowRenders.length = 0;
  };

  const recycleRows = (): void => {
    host.recycleRows.set(true);
    appRef.tick();
    resetCounts();
  };

  /** Drag the first item, with the placeholder after it */
  const startDrag = (draggableId: string, element: HTMLElement): void => {
    dragState.startDrag(
      { draggableId, droppableId: 'list', element, height: 50, width: 100 },
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      null,
      'list',
      1,
      0,
    );
    appRef.tick();
  };

  beforeEach(() => {
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
    TestBed.configureTestingModule({ imports: [RenderCountingHostComponent] });
    fixture = TestBed.createComponent(RenderCountingHostComponent);
    host = fixture.componentInstance;
    dragState = TestBed.inject(DragStateService);
    appRef = TestBed.inject(ApplicationRef);
    fixture.detectChanges();
    appRef.tick();
    resetCounts();
  });

  afterEach(() => {
    dragState.endDrag();
    fixture.destroy();
    globalThis.ResizeObserver = originalResizeObserver;
  });

  const movePlaceholder = (placeholderIndex: number): void => {
    dragState.updateDragPosition({
      cursorPosition: { x: 0, y: 0 },
      activeDroppableId: 'list',
      placeholderIndex,
    });
    appRef.tick();
  };

  it('renders the rows in range', () => {
    expect(renderedIds()).toEqual(Array.from({ length: 8 }, (_, i) => `k${i}`));
  });

  it('re-renders neither the host nor any row when only the placeholder moves', () => {
    startDrag('k0', document.createElement('div'));
    resetCounts();

    movePlaceholder(3);
    movePlaceholder(5);

    expect(fixture.nativeElement.querySelector('.vdnd-drag-placeholder')).not.toBeNull();
    expect(host.hostRenders).toBe(0);
    expect(host.rowRenders).toEqual([]);
  });

  it.each(['new', 'recycled'])('renders only the rows that come in with %s rows', (kind) => {
    if (kind === 'recycled') recycleRows();

    // First row in view goes from 0 to 4: the range goes from 0-7 to 1-11
    host.scrollTop.set(200);
    appRef.tick();

    expect(renderedIds()).toEqual(Array.from({ length: 11 }, (_, i) => `k${i + 1}`));
    expect(host.hostRenders).toBe(0);
    expect([...host.rowRenders].sort()).toEqual(['k8', 'k9', 'k10', 'k11'].sort());
  });

  it('shows the new item and index in a recycled row', () => {
    recycleRows();
    const [row] = rows();
    host.scrollTop.set(200);
    appRef.tick();

    // The row of k0, which left the range
    expect(rows()).toContain(row);
    expect(rows().map((row) => row.getAttribute('data-index'))).toEqual(
      Array.from({ length: 11 }, (_, i) => `${i + 1}`),
    );
    expect(rows().map((row) => row.textContent?.trim())).toEqual(renderedIds());
  });

  it('keeps the row of the dragged item when it scrolls out of range', () => {
    const dragged = rows()[0];
    startDrag('k0', dragged);

    // First row in view 25: rows 22-29
    host.scrollTop.set(1250);
    appRef.tick();

    expect(renderedIds()).toContain('k22');
    expect(renderedIds()).not.toContain('k1');
    expect(rows()).toContain(dragged);
    expect(dragged.getAttribute('data-id')).toBe('k0');
  });

  it('does not recycle the row that holds the dragged element', () => {
    recycleRows();
    const [dragged, other] = rows();
    // The drag's ID is not the row's, so the list does not keep the row rendered
    startDrag('row-of-k0', dragged);

    // First row in view 25: rows 22-29. k0 leaves the range, with the others
    host.scrollTop.set(1250);
    appRef.tick();

    expect(renderedIds()).toContain('k22');
    expect(rows()).toContain(other);
    expect(rows()).not.toContain(dragged);
  });

  it('renders a pooled row again when it comes back for the same item', () => {
    recycleRows();
    const rowOf = (key: string): Element | null =>
      (fixture.nativeElement as HTMLElement).querySelector(`[data-id="${key}"]`);

    // First row in view 25: rows 22-29. Then 26: k22 leaves the range and its view is pooled
    host.scrollTop.set(1250);
    appRef.tick();
    // A host re-render renders the rows too (their signal reads now count as the host's)
    host.selected.set('k29');
    appRef.tick();
    const row = rowOf('k22');
    host.scrollTop.set(1300);
    appRef.tick();
    expect(rowOf('k22')).toBeNull();

    // State the row shows changes while its view is detached in the pool
    host.selected.set('k22');
    appRef.tick();

    // Back to 25: the pool hands the same view to k22, with the same context as before
    host.scrollTop.set(1250);
    appRef.tick();

    expect(rowOf('k22')).toBe(row);
    expect(row?.getAttribute('data-selected')).toBe('true');
  });
});

/** Counts the rows that exist, pooled ones included */
@Directive({ selector: '[vdndTestLiveRow]' })
class LiveRowDirective {
  static count = 0;

  constructor() {
    LiveRowDirective.count++;
    inject(DestroyRef).onDestroy(() => LiveRowDirective.count--);
  }
}

/** Draggable rows, counting each check of a row and of this host's template */
@Component({
  template: `
    <div class="host-render" [attr.data-count]="countHostRender()"></div>
    <div class="scroller">
      <ng-container
        *vdndVirtualFor="
          let item of items;
          itemHeight: 50;
          itemIdFn: itemId;
          droppableId: 'list';
          recycleRows: recycleRows()
        "
      >
        <div
          class="item"
          vdndTestLiveRow
          [vdndDraggable]="item.key"
          vdndGroup="g"
          [vdndDraggableData]="item"
        >
          {{ countRowRender(item.key) }}
        </div>
      </ng-container>
    </div>
  `,
  imports: [VdndVirtualFor, VdndDraggable, LiveRowDirective, VdndGroup],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: VDND_SCROLL_CONTAINER, useExisting: DraggableRowsHostComponent }],
})
class DraggableRowsHostComponent implements VdndScrollContainer {
  readonly items = Array.from({ length: 1000 }, (_, i) => ({ key: `k${i}` }));
  readonly recycleRows = signal(true);
  readonly itemId = (item: { key: string }): string => item.key;

  hostRenders = 0;
  readonly rowRenders: string[] = [];

  // 200px of 50px rows: 4 in view, plus 3 overscan on each side
  scrollTop = signal(0);
  containerHeight = signal(200);
  nativeElement = document.createElement('div');
  scrollTo = vi.fn();

  countHostRender(): number {
    return ++this.hostRenders;
  }

  countRowRender(key: string): string {
    this.rowRenders.push(key);
    return key;
  }
}

describe('VdndVirtualFor (recycled draggable rows)', () => {
  let fixture: ComponentFixture<DraggableRowsHostComponent>;
  let host: DraggableRowsHostComponent;
  let appRef: ApplicationRef;
  const originalResizeObserver = globalThis.ResizeObserver;

  const keys = (from: number, to: number): string[] =>
    Array.from({ length: to - from + 1 }, (_, i) => `k${from + i}`);

  beforeEach(() => {
    LiveRowDirective.count = 0;
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
    TestBed.configureTestingModule({ imports: [DraggableRowsHostComponent] });
    fixture = TestBed.createComponent(DraggableRowsHostComponent);
    host = fixture.componentInstance;
    appRef = TestBed.inject(ApplicationRef);
    fixture.detectChanges();
    appRef.tick();
  });

  afterEach(() => {
    fixture.destroy();
    globalThis.ResizeObserver = originalResizeObserver;
  });

  it('renders only the rows that come in, step after step', () => {
    // First row in view 10: rows 7-17
    host.scrollTop.set(500);
    appRef.tick();

    // Three rows a step: three rows leave, and their views render the three that come in
    for (let first = 13; first <= 22; first += 3) {
      host.hostRenders = 0;
      host.rowRenders.length = 0;

      host.scrollTop.set(first * 50);
      appRef.tick();

      const rows = fixture.debugElement
        .queryAll(By.css('.item'))
        .map((el) => (el.nativeElement as HTMLElement).getAttribute('data-draggable-id'));
      expect(rows).toEqual(keys(first - 3, first + 7));
      expect([...host.rowRenders].sort()).toEqual(keys(first + 5, first + 7).sort());
      expect(host.hostRenders).toBe(0);
    }
  });

  it('destroys its rows with the list, pooled ones included', () => {
    // First row in view 10: rows 7-17. Then the end of the list: rows 993-999, four views pooled
    host.scrollTop.set(500);
    appRef.tick();
    host.scrollTop.set(49_800);
    appRef.tick();
    expect(fixture.debugElement.queryAll(By.css('.item')).length).toBe(7);
    expect(LiveRowDirective.count).toBe(11);

    fixture.destroy();

    expect(LiveRowDirective.count).toBe(0);
  });

  it('destroys the pooled rows when recycling is turned off', () => {
    host.scrollTop.set(500);
    appRef.tick();
    host.scrollTop.set(49_800);
    appRef.tick();
    expect(LiveRowDirective.count).toBe(11);

    host.recycleRows.set(false);
    appRef.tick();

    expect(LiveRowDirective.count).toBe(7);
  });
});

/** `*vdndVirtualFor` directly in a `vdndScrollable` element, with no viewport component */
@Component({
  template: `
    <div class="scroller" vdndScrollable [style.position]="scrollerPosition()">
      @if (showList()) {
        <ng-container
          *vdndVirtualFor="
            let item of items();
            itemHeight: 50;
            dynamicItemHeight: measured();
            itemIdFn: itemId;
            droppableId: 'list';
            overscan: overscan()
          "
        >
          <div class="item" style="height: 50px" [attr.data-id]="item.key">{{ item.key }}</div>
        </ng-container>
      }
    </div>
  `,
  imports: [VdndScrollable, VdndVirtualFor],
})
class StandaloneScrollableHostComponent {
  readonly items = signal(Array.from({ length: 30 }, (_, i) => ({ key: `k${i}` })));
  readonly itemId = (item: { key: string }): string => item.key;
  readonly scrollerPosition = signal<string | null>(null);
  readonly measured = signal(false);
  readonly overscan = signal(3);
  readonly showList = signal(true);
}

describe('VdndVirtualFor (in vdnd-virtual-content during a drag)', () => {
  let fixture: ComponentFixture<PageListHostComponent>;
  let dragState: DragStateService;
  let appRef: ApplicationRef;
  const originalResizeObserver = globalThis.ResizeObserver;

  const render = (): void => {
    fixture.detectChanges();
    appRef.tick();
  };

  const heightOf = (selector: string): string =>
    (fixture.nativeElement.querySelector(selector) as HTMLElement).style.height;

  const startDrag = (sourceDroppableId: string, placeholderIndex: number, height: number): void => {
    dragState.startDrag(
      {
        draggableId: sourceDroppableId === 'list' ? 'k0' : 'other-item',
        droppableId: sourceDroppableId,
        element: document.createElement('div'),
        height,
        width: 100,
      },
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      null,
      'list',
      placeholderIndex,
      sourceDroppableId === 'list' ? 0 : null,
    );
    render();
  };

  beforeEach(() => {
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
    TestBed.configureTestingModule({ imports: [PageListHostComponent] });
    dragState = TestBed.inject(DragStateService);
    appRef = TestBed.inject(ApplicationRef);
    fixture = TestBed.createComponent(PageListHostComponent);
    render();
  });

  afterEach(() => {
    dragState.endDrag();
    fixture.destroy();
    globalThis.ResizeObserver = originalResizeObserver;
  });

  // The placeholder moves the rows after it down past the rows' box, which is in the page's flow:
  // the box grows with them, so the content below the list moves down instead of being covered
  it("grows the rows' box by the placeholder of an item dragged in from another list", () => {
    expect(heightOf('.vdnd-virtual-area')).toBe('1500px');

    startDrag('other', 2, 200);

    // By one row: with fixed heights the item takes 50px there too
    expect(heightOf('.vdnd-virtual-area')).toBe('1550px');
    // The spacer stays as tall as the rows: their number is read from it
    expect(heightOf('.vdnd-content-spacer')).toBe('1500px');
  });

  it("keeps the rows' box during a drag within the list", () => {
    // The placeholder fills the dragged item's slot
    startDrag('list', 3, 50);

    expect(heightOf('.vdnd-virtual-area')).toBe('1500px');
  });

  it("shrinks the rows' box back when the drag ends", () => {
    startDrag('other', 2, 200);
    dragState.endDrag();
    render();

    expect(heightOf('.vdnd-virtual-area')).toBe('1500px');
  });

  it("shrinks the rows' box back when the list goes mid-drag", () => {
    startDrag('other', 2, 200);
    fixture.componentInstance.showList.set(false);
    render();

    expect(heightOf('.vdnd-virtual-area')).toBe(heightOf('.vdnd-content-spacer'));
  });
});

describe('VdndVirtualFor (standalone in vdndScrollable)', () => {
  let fixture: ComponentFixture<StandaloneScrollableHostComponent>;
  let host: StandaloneScrollableHostComponent;
  let dragState: DragStateService;
  let appRef: ApplicationRef;
  const originalResizeObserver = globalThis.ResizeObserver;

  const render = (): void => {
    fixture.detectChanges();
    appRef.tick();
  };

  const scroller = (): HTMLElement => fixture.nativeElement.querySelector('.scroller');
  const placeholder = (): HTMLElement | null =>
    fixture.nativeElement.querySelector('.vdnd-drag-placeholder');
  const spacer = (): HTMLElement => fixture.nativeElement.querySelector('.vdnd-virtual-for-spacer');
  const rowTop = (key: string): string =>
    (fixture.nativeElement.querySelector(`[data-id="${key}"]`) as HTMLElement).style.top;

  const startDrag = (sourceDroppableId: string, placeholderIndex: number, height = 50): void => {
    dragState.startDrag(
      {
        draggableId: sourceDroppableId === 'list' ? 'k0' : 'other-item',
        droppableId: sourceDroppableId,
        element: document.createElement('div'),
        height,
        width: 100,
      },
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      null,
      'list',
      placeholderIndex,
      sourceDroppableId === 'list' ? 0 : null,
    );
    render();
  };

  const movePlaceholder = (placeholderIndex: number): void => {
    dragState.updateDragPosition({
      cursorPosition: { x: 0, y: 0 },
      activeDroppableId: 'list',
      placeholderIndex,
    });
    render();
  };

  beforeEach(() => {
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
    // Give the scroller its 200px height (4 rows of 50px)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200);
    TestBed.configureTestingModule({ imports: [StandaloneScrollableHostComponent] });
    dragState = TestBed.inject(DragStateService);
    appRef = TestBed.inject(ApplicationRef);
    fixture = TestBed.createComponent(StandaloneScrollableHostComponent);
    host = fixture.componentInstance;
  });

  afterEach(() => {
    dragState.endDrag();
    fixture.destroy();
    vi.restoreAllMocks();
    globalThis.ResizeObserver = originalResizeObserver;
  });

  describe('placeholder', () => {
    beforeEach(() => render());

    it('opens a gap at the placeholder index during a same-list drag', () => {
      // k0 is dragged (hidden, its slot closed up); the placeholder goes before k3
      startDrag('list', 3);

      const el = placeholder();
      expect(el).not.toBeNull();
      expect(el!.style.position).toBe('absolute');
      expect(el!.style.top).toBe('100px');
      expect(el!.style.height).toBe('50px');
      expect(['k1', 'k2', 'k3', 'k4'].map(rowTop)).toEqual(['0px', '50px', '150px', '200px']);
      // The gap fills the dragged item's closed-up slot: the scroll height stays the same
      expect(spacer().style.height).toBe('1500px');
    });

    it('moves the gap with the placeholder', () => {
      startDrag('list', 3);
      movePlaceholder(2);

      expect(placeholder()!.style.top).toBe('50px');
      expect(['k1', 'k2', 'k3'].map(rowTop)).toEqual(['0px', '100px', '150px']);
    });

    it('opens a gap and grows the scroll height for an item dragged in from another list', () => {
      startDrag('other', 2);

      expect(placeholder()!.style.top).toBe('100px');
      expect(['k0', 'k1', 'k2', 'k3'].map(rowTop)).toEqual(['0px', '50px', '150px', '200px']);
      expect(spacer().style.height).toBe('1550px');
    });

    it('closes the gap when the drag ends', () => {
      startDrag('other', 2);
      dragState.endDrag();
      render();

      expect(placeholder()).toBeNull();
      expect(['k1', 'k2', 'k3'].map(rowTop)).toEqual(['50px', '100px', '150px']);
      expect(spacer().style.height).toBe('1500px');
    });
  });

  describe('items changed during a drag', () => {
    beforeEach(() => render());

    // The drop reports the source index, and moveItem removes the item there
    it('moves the source index of the drag with its item when an item is added above it', () => {
      startDrag('list', 0);

      host.items.update((items) => [{ key: 'added' }, ...items]);
      render();

      expect(dragState.sourceIndex()).toBe(1);
    });

    it('leaves the source index of a drag from another list', () => {
      startDrag('other', 2);

      host.items.update((items) => [{ key: 'added' }, ...items]);
      render();

      expect(dragState.sourceIndex()).toBeNull();
    });
  });

  describe('rendered range', () => {
    const renderedKeys = (): string[] =>
      Array.from(fixture.nativeElement.querySelectorAll('.item') as NodeListOf<HTMLElement>).map(
        (el) => el.getAttribute('data-id') ?? '',
      );

    /** The scroller reports a 500px offset */
    const renderScrolledTo500 = (): void => {
      vi.spyOn(HTMLElement.prototype, 'scrollTop', 'get').mockReturnValue(500);
      render();
    };

    it('goes over no row when a scroll stays within the rendered rows', () => {
      const scrollTop = vi.spyOn(HTMLElement.prototype, 'scrollTop', 'get').mockReturnValue(0);
      render();
      const strategy = TestBed.inject(DragIndexCalculatorService).getStrategyForDroppable('list')!;
      const getOffsetForIndex = vi.spyOn(strategy, 'getOffsetForIndex');
      const offsetsReadTo = (position: number): number => {
        getOffsetForIndex.mockClear();
        scrollTop.mockReturnValue(position);
        scroller().dispatchEvent(new Event('scroll'));
        return getOffsetForIndex.mock.calls.length;
      };

      // First row in view 10: rows 7-17, each put at its offset
      expect(offsetsReadTo(500)).toBeGreaterThanOrEqual(11);
      expect(offsetsReadTo(520)).toBeLessThan(5);
    });

    it('renders the row the gap of an incoming placeholder above pushes into view', () => {
      host.overscan.set(0);
      renderScrolledTo500();

      // A 50px gap at index 0 puts k9 at 500-550px, at the top edge
      startDrag('other', 0);

      expect(renderedKeys()).toEqual(['k9', 'k10', 'k11', 'k12', 'k13']);
      expect(rowTop('k9')).toBe('500px');
    });

    it('renders the rows a gap taller than the overscan pushes into view', () => {
      host.measured.set(true);
      renderScrolledTo500();

      // A 250px gap at index 0 puts k5 at 500-550px and k6 below it
      startDrag('other', 0, 250);

      expect(renderedKeys()).toEqual(expect.arrayContaining(['k5', 'k6', 'k7', 'k8']));
      expect(rowTop('k5')).toBe('500px');
    });

    /** Drag a row of this list while the pointer is over another list: no placeholder here */
    const startDragToOtherList = (index: number): void => {
      dragState.startDrag(
        {
          draggableId: `k${index}`,
          droppableId: 'list',
          element: document.createElement('div'),
          height: 50,
          width: 100,
        },
        { x: 0, y: 0 },
        { x: 0, y: 0 },
        null,
        'other',
        0,
        index,
      );
      render();
    };

    const renderedExcept = (dragged: string): string[] =>
      renderedKeys().filter((key) => key !== dragged);

    it('renders the rows in view when scrolled past the dragged item and its placeholder', () => {
      host.overscan.set(0);
      vi.spyOn(HTMLElement.prototype, 'scrollTop', 'get').mockReturnValue(525);
      render();

      // k0 is dragged, its placeholder fills its slot: k10 to k14 cover 500-750px
      startDrag('list', 1);

      expect(renderedExcept('k0')).toEqual(['k10', 'k11', 'k12', 'k13', 'k14']);
      expect(rowTop('k14')).toBe('700px');
    });

    it('renders the rows in view when scrolled past a dragged item with no placeholder', () => {
      host.overscan.set(0);
      vi.spyOn(HTMLElement.prototype, 'scrollTop', 'get').mockReturnValue(525);
      render();

      // k0's slot closes up: k11 to k15 cover 500-750px
      startDragToOtherList(0);

      expect(renderedExcept('k0')).toEqual(['k11', 'k12', 'k13', 'k14', 'k15']);
      expect(rowTop('k15')).toBe('700px');
    });

    it('renders the row the slot of a dragged item in view pulls up into view', () => {
      host.overscan.set(0);
      vi.spyOn(HTMLElement.prototype, 'scrollTop', 'get').mockReturnValue(25);
      render();

      // k2's slot closes up: k0, k1, k3, k4 and k5 cover 0-250px, in view from 25 to 225px
      startDragToOtherList(2);

      expect(renderedExcept('k2')).toEqual(['k0', 'k1', 'k3', 'k4', 'k5']);
      expect(rowTop('k5')).toBe('200px');
    });

    it('renders the rows a tall gap in view pushes out of view, as before it opened', () => {
      host.overscan.set(0);
      render();
      const before = renderedKeys();

      // A 250px gap at index 2 spans 100-350px: k2 and k3 move out of view, and stay rendered
      // so that a placeholder move within view leaves every row as it is
      startDrag('other', 2, 250);

      expect(before).toEqual(['k0', 'k1', 'k2', 'k3', 'k4']);
      expect(renderedKeys()).toEqual(before);
    });

    it('renders from the gap when the scroll position is inside it', () => {
      host.measured.set(true);
      host.overscan.set(0);
      renderScrolledTo500();

      // A 250px gap at index 8 spans 400-650px: k8 comes next, at 650px
      startDrag('other', 8, 250);

      expect(renderedKeys()).toEqual(['k8', 'k9', 'k10', 'k11', 'k12']);
      expect(rowTop('k8')).toBe('650px');
    });
  });

  describe('scroll container position', () => {
    it('positions a static scroll container so the rows scroll with it', () => {
      render();

      expect(scroller().style.position).toBe('relative');
    });

    it('leaves a positioned scroll container as it is', () => {
      host.scrollerPosition.set('absolute');
      render();

      expect(scroller().style.position).toBe('absolute');
    });

    it('restores the scroll container position when destroyed', () => {
      render();
      host.showList.set(false);
      render();

      expect(scroller().style.position).toBe('');
    });

    it('positions a scroll container that joins the page after the first render', () => {
      const root = fixture.nativeElement as HTMLElement;
      const parent = root.parentNode!;
      root.remove();
      render();
      expect(scroller().style.position).toBe('');

      // The next render after it is in the page (here, for an items change) positions it
      parent.appendChild(root);
      host.items.update((items) => [...items]);
      render();

      expect(scroller().style.position).toBe('relative');
    });
  });
});

/** Two `*vdndVirtualFor` lists sharing one `vdndScrollable`, each one removable */
@Component({
  template: `
    <div class="scroller" vdndScrollable>
      @if (showA()) {
        <ng-container
          *vdndVirtualFor="let item of items; itemHeight: 50; itemIdFn: itemId; droppableId: 'a'"
        >
          <div class="item">{{ item.key }}</div>
        </ng-container>
      }
      @if (showB()) {
        <ng-container
          *vdndVirtualFor="let item of items; itemHeight: 50; itemIdFn: itemId; droppableId: 'b'"
        >
          <div class="item">{{ item.key }}</div>
        </ng-container>
      }
    </div>
  `,
  imports: [VdndScrollable, VdndVirtualFor],
})
class SharedScrollableHostComponent {
  readonly items = Array.from({ length: 5 }, (_, i) => ({ key: `k${i}` }));
  readonly itemId = (item: { key: string }): string => item.key;
  readonly showA = signal(true);
  readonly showB = signal(true);
}

describe('VdndVirtualFor (lists sharing a vdndScrollable)', () => {
  let fixture: ComponentFixture<SharedScrollableHostComponent>;
  let appRef: ApplicationRef;
  const originalResizeObserver = globalThis.ResizeObserver;

  const render = (): void => {
    fixture.detectChanges();
    appRef.tick();
  };
  const scroller = (): HTMLElement => fixture.nativeElement.querySelector('.scroller');

  beforeEach(() => {
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
    TestBed.configureTestingModule({ imports: [SharedScrollableHostComponent] });
    appRef = TestBed.inject(ApplicationRef);
    fixture = TestBed.createComponent(SharedScrollableHostComponent);
    render();
  });

  afterEach(() => {
    fixture.destroy();
    globalThis.ResizeObserver = originalResizeObserver;
  });

  it('keeps the scroll container positioned until the last list is destroyed', () => {
    expect(scroller().style.position).toBe('relative');

    fixture.componentInstance.showA.set(false);
    render();
    expect(scroller().style.position).toBe('relative');

    fixture.componentInstance.showB.set(false);
    render();
    expect(scroller().style.position).toBe('');
  });

  it('keeps the scroll container positioned for a list added while another one uses it', () => {
    fixture.componentInstance.showB.set(false);
    render();
    fixture.componentInstance.showB.set(true);
    render();
    fixture.componentInstance.showA.set(false);
    render();

    expect(scroller().style.position).toBe('relative');
  });
});

/** Rows whose root element is in a control flow block: the row's check creates it */
@Component({
  template: `
    <div class="scroller" vdndScrollable>
      <ng-container
        *vdndVirtualFor="
          let item of items();
          itemHeight: 50;
          dynamicItemHeight: true;
          itemIdFn: itemId
        "
      >
        @if (item.wide) {
          <div class="item wide" [attr.data-id]="item.key">{{ item.key }}</div>
        } @else {
          <div class="item" [attr.data-id]="item.key">{{ item.key }}</div>
        }
      </ng-container>
    </div>
  `,
  imports: [VdndScrollable, VdndVirtualFor],
})
class ConditionalRootHostComponent {
  readonly items = signal(Array.from({ length: 10 }, (_, i) => ({ key: `k${i}`, wide: false })));
  readonly itemId = (item: { key: string }): string => item.key;
}

describe('VdndVirtualFor (row root in a control flow block)', () => {
  let fixture: ComponentFixture<ConditionalRootHostComponent>;
  let appRef: ApplicationRef;
  const originalResizeObserver = globalThis.ResizeObserver;

  const render = (): void => {
    fixture.detectChanges();
    appRef.tick();
  };
  const rows = (): HTMLElement[] =>
    Array.from(fixture.nativeElement.querySelectorAll('[data-id]') as NodeListOf<HTMLElement>);
  const observed = (): Set<Element> =>
    new Set(
      RecordingResizeObserver.instances
        .filter((observer) => !observer.disconnected)
        .flatMap((observer) => [...observer.observed]),
    );

  beforeEach(() => {
    RecordingResizeObserver.instances = [];
    globalThis.ResizeObserver = RecordingResizeObserver as unknown as typeof ResizeObserver;
    // Give the scroller its 200px height (4 rows of 50px)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200);
    TestBed.configureTestingModule({ imports: [ConditionalRootHostComponent] });
    appRef = TestBed.inject(ApplicationRef);
    fixture = TestBed.createComponent(ConditionalRootHostComponent);
    render();
  });

  afterEach(() => {
    fixture.destroy();
    vi.restoreAllMocks();
    globalThis.ResizeObserver = originalResizeObserver;
  });

  it('positions and measures the rows it renders first', () => {
    const rendered = rows();
    expect(rendered.length).toBeGreaterThan(1);
    expect(rendered.map((row) => row.style.position)).toEqual(rendered.map(() => 'absolute'));
    expect(rendered.map((row) => row.style.top)).toEqual(rendered.map((_, i) => `${i * 50}px`));
    expect(rendered.filter((row) => !observed().has(row))).toEqual([]);
  });

  it('positions and measures the root a row renders instead of its old one', () => {
    const before = rows();

    fixture.componentInstance.items.update((items) =>
      items.map((item) => ({ ...item, wide: true })),
    );
    render();

    const rendered = rows();
    expect(rendered.length).toBe(before.length);
    expect(rendered.every((row) => row.classList.contains('wide'))).toBe(true);
    expect(rendered.map((row) => row.style.position)).toEqual(rendered.map(() => 'absolute'));
    expect(rendered.map((row) => row.style.top)).toEqual(rendered.map((_, i) => `${i * 50}px`));
    expect(rendered.filter((row) => !observed().has(row))).toEqual([]);
  });
});

@Component({
  template: `
    <vdnd-virtual-viewport [itemHeight]="50" [dynamicItemHeight]="measured()">
      <ng-container
        *vdndVirtualFor="
          let item of items;
          itemIdFn: itemId;
          droppableId: 'list';
          overscan: overscan()
        "
      >
        <div class="item" style="height: 50px" [attr.data-id]="item">{{ item }}</div>
      </ng-container>
    </vdnd-virtual-viewport>
  `,
  imports: [VdndVirtualViewport, VdndVirtualFor],
})
class SlotOutsideRowsHostComponent {
  readonly measured = signal(false);
  readonly items = Array.from({ length: 60 }, (_, i) => `k${i}`);
  readonly overscan = signal(3);
  readonly itemId = (item: string): string => item;
}

/** Tasks that show their log, a virtual list that takes no drops */
@Component({
  template: `
    @if (kind() === 'vdnd-sortable-list') {
      <vdnd-sortable-list
        droppableId="tasks"
        style="height: 400px"
        [items]="tasks"
        [itemHeight]="100"
        [itemIdFn]="idOf"
        [itemTemplate]="task"
      >
        <ng-template #task let-id>
          <div [vdndDraggable]="id">
            <div class="log" vdndScrollable>
              <p *vdndVirtualFor="let line of log; itemHeight: 20; itemIdFn: idOf">{{ line }}</p>
            </div>
          </div>
        </ng-template>
      </vdnd-sortable-list>
    } @else {
      <vdnd-virtual-viewport vdndDroppable="tasks" style="height: 400px" [itemHeight]="100">
        <div *vdndVirtualFor="let id of tasks; itemIdFn: idOf" [vdndDraggable]="id">
          <div class="log" vdndScrollable>
            <p *vdndVirtualFor="let line of log; itemHeight: 20; itemIdFn: idOf">{{ line }}</p>
          </div>
        </div>
      </vdnd-virtual-viewport>
    }
  `,
  styles: `
    .log {
      height: 100px;
      overflow: auto;
    }
    p {
      height: 20px;
      margin: 0;
    }
  `,
  imports: [
    VdndDraggable,
    VdndDroppable,
    VdndScrollable,
    VdndSortableList,
    VdndVirtualFor,
    VdndVirtualViewport,
  ],
})
class TaskLogsHostComponent {
  readonly kind = signal('');
  readonly tasks = Array.from({ length: 30 }, (_, i) => `task-${i}`);
  readonly log = Array.from({ length: 40 }, (_, i) => `line-${i}`);
  readonly idOf = (id: string): string => id;
}

/** A group of tasks that can be moved as a whole */
@Component({
  template: `
    <vdnd-virtual-viewport
      vdndDraggable="group"
      vdndDroppable="tasks"
      style="height: 400px"
      [itemHeight]="100"
    >
      <p *vdndVirtualFor="let id of tasks; itemIdFn: idOf" [vdndDraggable]="id">{{ id }}</p>
    </vdnd-virtual-viewport>
  `,
  imports: [VdndDraggable, VdndDroppable, VdndVirtualFor, VdndVirtualViewport],
})
class MovableListHostComponent {
  readonly tasks = Array.from({ length: 30 }, (_, i) => `task-${i}`);
  readonly idOf = (id: string): string => id;
}

describe('VdndVirtualFor (in an item of another list)', () => {
  it.each(['vdnd-sortable-list', 'vdnd-virtual-viewport'])(
    'leaves a drag over the %s that item is in to it',
    async (kind) => {
      const fixture = TestBed.createComponent(TaskLogsHostComponent);
      fixture.componentInstance.kind.set(kind);
      fixture.autoDetectChanges();
      await fixture.whenStable();
      const list = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(kind)!;
      expect(list.querySelectorAll('.log p').length).toBeGreaterThan(0);

      const slot = TestBed.inject(DragIndexCalculatorService).calculatePlaceholderIndex({
        droppableElement: list,
        position: { x: 10, y: list.getBoundingClientRect().top + 210 },
        grabOffset: { x: 0, y: 0 },
        draggedItemHeight: 100,
        sourceDroppableId: 'other',
        sourceIndex: 0,
      });
      expect(slot).toBe(2);

      const element = document.createElement('div');
      const dragState = TestBed.inject(DragStateService);
      dragState.startDrag(
        { draggableId: 'other', droppableId: 'other', element, height: 100, width: 100 },
        { x: 0, y: 0 },
        { x: 0, y: 0 },
        null,
        'tasks',
        slot,
        null,
      );
      await fixture.whenStable();
      const placeholders = list.querySelectorAll<HTMLElement>('.vdnd-drag-placeholder');
      expect(Array.from(placeholders, ({ offsetHeight }) => offsetHeight)).toEqual([100]);
      dragState.endDrag();
      fixture.destroy();
    },
  );

  it('renders the rows of an item that is a list too', () => {
    const fixture = TestBed.createComponent(MovableListHostComponent);
    fixture.detectChanges();

    const strategy = TestBed.inject(DragIndexCalculatorService).getStrategyForDroppable('tasks');
    expect(strategy?.getItemCount()).toBe(30);
    fixture.destroy();
  });
});

// In a vdnd-virtual-viewport the placeholder is laid out in flow among the rows: with its slot
// above them, it pushes every rendered row down by its height, and with its slot below them, none
describe('VdndVirtualFor (placeholder slot outside the rows of a vdnd-virtual-viewport)', () => {
  let fixture: ComponentFixture<SlotOutsideRowsHostComponent>;
  let dragState: DragStateService;
  let viewport: HTMLElement;
  const originalResizeObserver = globalThis.ResizeObserver;

  const render = (): void => {
    fixture.detectChanges();
    TestBed.inject(ApplicationRef).tick();
  };

  /** What covers `y` in the viewport's content */
  const whatCovers = (y: number): string => {
    const wrapper = viewport.querySelector('.vdnd-viewport-content') as HTMLElement;
    let top = parseFloat(/translateY\((-?[\d.]+)px\)/.exec(wrapper.style.transform)?.[1] ?? '0');
    for (const child of Array.from(wrapper.children) as HTMLElement[]) {
      const isPlaceholder = child.classList.contains('vdnd-drag-placeholder');
      const height = isPlaceholder ? parseFloat(child.style.height) : 50;
      if (y >= top && y < top + height) {
        return isPlaceholder ? 'placeholder' : (child.dataset['id'] ?? '');
      }
      top += height;
    }
    return 'nothing';
  };

  /** Hold an item of another list, `height` px tall, over this one at `index` */
  const holdItemFromAnotherList = (height: number, index = 2): void => {
    const element = document.createElement('div');
    dragState.startDrag(
      { draggableId: 'other', droppableId: 'other', element, height, width: 100 },
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      null,
      'list',
      index,
      null,
    );
    render();
  };

  const scrollTo = (scrollTop: number): void => {
    viewport.scrollTop = scrollTop;
    viewport.dispatchEvent(new Event('scroll'));
    render();
  };

  beforeEach(() => {
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
    // A 300px viewport: 6 rows of 50px
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    TestBed.configureTestingModule({ imports: [SlotOutsideRowsHostComponent] });
    dragState = TestBed.inject(DragStateService);
    fixture = TestBed.createComponent(SlotOutsideRowsHostComponent);
    render();
    viewport = fixture.debugElement.query(By.directive(VdndVirtualViewport)).nativeElement;
  });

  afterEach(() => {
    dragState.endDrag();
    fixture.destroy();
    vi.restoreAllMocks();
    globalThis.ResizeObserver = originalResizeObserver;
  });

  // The whole list has k(i) at i * 50 + 50 for i >= 2: k29 covers 1500-1550px, the top edge
  it('renders the row at the top edge, not the placeholder, without overscan', () => {
    fixture.componentInstance.overscan.set(0);
    render();
    holdItemFromAnotherList(50);

    scrollTo(1500);

    expect(whatCovers(1500)).toBe('k29');
  });

  // A 250px placeholder: the whole list has k(i) at i * 50 + 250 for i >= 2, k25 at the top edge
  it('renders the rows at the top edge with a placeholder taller than the overscan', () => {
    fixture.componentInstance.measured.set(true);
    render();
    holdItemFromAnotherList(250);

    scrollTo(1500);

    expect([whatCovers(1500), whatCovers(1550)]).toEqual(['k25', 'k26']);
  });

  // The placeholder pushes the last row, k59, to 3200-3250px
  it('renders the last row at the end of the scroll range', () => {
    fixture.componentInstance.measured.set(true);
    render();
    holdItemFromAnotherList(250);

    scrollTo(2950);

    expect([whatCovers(2950), whatCovers(3249)]).toEqual(['k54', 'k59']);
  });

  it('renders the rows at the top edge when a jump up leaves the slot below them', () => {
    scrollTo(1500);
    holdItemFromAnotherList(50, 32);

    scrollTo(0);

    expect([whatCovers(0), whatCovers(50)]).toEqual(['k0', 'k1']);
  });

  it('leaves the placeholder out of the page while its slot is below the rows', () => {
    holdItemFromAnotherList(50, 32);
    expect(viewport.querySelector('.vdnd-drag-placeholder')).toBeNull();

    scrollTo(1500);

    expect([whatCovers(1550), whatCovers(1600)]).toEqual(['k31', 'placeholder']);
  });

  it('renders the placeholder after the last row when its index is past it', () => {
    scrollTo(2700);
    holdItemFromAnotherList(50, 60);

    expect([whatCovers(2950), whatCovers(3000)]).toEqual(['k59', 'placeholder']);
  });

  it('renders the row at the top edge when the slot moves from below the rows to above them', () => {
    scrollTo(1500);
    holdItemFromAnotherList(50, 50);
    expect(whatCovers(1500)).toBe('k30');

    dragState.updateDragPosition({
      cursorPosition: { x: 0, y: 0 },
      activeDroppableId: 'list',
      placeholderIndex: 2,
    });
    render();

    expect(whatCovers(1500)).toBe('k29');
  });
});

/** A list whose rows render in a shadow root, in a scroll container outside it */
@Component({
  selector: 'vdnd-test-shadow-list',
  encapsulation: ViewEncapsulation.ShadowDom,
  template: `
    <section>
      @if (open()) {
        <ng-container *vdndVirtualFor="let item of items; itemIdFn: itemId; itemHeight: 50">
          <div (animate.leave)="leaving().push($event)">{{ item }}</div>
        </ng-container>
      }
    </section>
  `,
  imports: [VdndVirtualFor],
})
class ShadowListComponent {
  readonly items = Array.from({ length: 40 }, (_, i) => `item ${i}`);
  readonly itemId = (item: string): string => item;
  readonly open = input.required<boolean>();
  readonly leaving = input.required<AnimationCallbackEvent[]>();
}

/** Lists removed with an element around them that plays a leave animation, which the test ends */
@Component({
  template: `
    @if (open()) {
      <section (animate.leave)="leaving.push($event)">
        <vdnd-virtual-viewport class="viewport" [itemHeight]="50">
          <div class="item" *vdndVirtualFor="let item of items; itemIdFn: itemId">{{ item }}</div>
        </vdnd-virtual-viewport>
        <div class="scrollable" vdndScrollable>
          <div class="item" *vdndVirtualFor="let item of items; itemIdFn: itemId; itemHeight: 50">
            {{ item }}
          </div>
        </div>
      </section>
    }
    <div class="staying" vdndScrollable>
      <div>
        @if (open()) {
          <section (animate.leave)="leaving.push($event)">
            <ng-container *vdndVirtualFor="let item of items; itemIdFn: itemId; itemHeight: 50">
              <div class="item">{{ item }}</div>
            </ng-container>
          </section>
        }
      </div>
      @if (showNext()) {
        <ng-container *vdndVirtualFor="let item of items; itemIdFn: itemId; itemHeight: 50">
          <div>{{ item }}</div>
        </ng-container>
      }
    </div>
    <div class="animated-rows" vdndScrollable>
      @if (open()) {
        <ng-container *vdndVirtualFor="let item of items; itemIdFn: itemId; itemHeight: 50">
          <div class="item" (animate.leave)="leaving.push($event)">{{ item }}</div>
        </ng-container>
      }
    </div>
    <div class="shadow-rows" vdndScrollable>
      <vdnd-test-shadow-list [open]="open()" [leaving]="leaving" />
    </div>
  `,
  styles: `
    .viewport,
    .shadow-rows,
    .scrollable,
    .staying,
    .animated-rows {
      height: 200px;
      overflow: auto;
    }
    .item {
      height: 40px;
      margin-bottom: 10px;
    }
  `,
  imports: [VdndScrollable, ShadowListComponent, VdndVirtualFor, VdndVirtualViewport],
})
class LeavingListsHostComponent {
  readonly items = Array.from({ length: 40 }, (_, i) => `item ${i}`);
  readonly itemId = (item: string): string => item;
  readonly open = signal(true);
  readonly showNext = signal(false);
  readonly leaving: AnimationCallbackEvent[] = [];
}

describe('VdndVirtualFor (removed with a leave animation)', () => {
  let fixture: ComponentFixture<LeavingListsHostComponent>;
  let host: LeavingListsHostComponent;

  const list = (selector: string): HTMLElement => fixture.nativeElement.querySelector(selector);
  const rowsIn = (selector: string): { text: string; top: number }[] =>
    Array.from(list(selector).querySelectorAll('.item'), (row) => ({
      text: (row.textContent ?? '').trim(),
      top: row.getBoundingClientRect().top - list(selector).getBoundingClientRect().top,
    }));
  const endLeaveAnimations = async (): Promise<void> => {
    host.leaving.forEach((event) => event.animationComplete());
    await nextAnimationFrame();
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [LeavingListsHostComponent],
      animationsEnabled: true,
    });
    fixture = TestBed.createComponent(LeavingListsHostComponent);
    host = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    for (const selector of ['.viewport', '.scrollable', '.staying']) {
      list(selector).scrollTop = 520;
    }
    // Until the scroll events have rendered their rows
    await nextAnimationFrame();
    await fixture.whenStable();
  });

  afterEach(() => fixture.destroy());

  it.each([
    ['in a vdnd-virtual-viewport', '.viewport'],
    ['directly in a vdndScrollable', '.scrollable'],
    ['in a vdndScrollable that stays', '.staying'],
  ])('keeps the rows in place until the leave animation ends (%s)', async (_where, selector) => {
    const rows = rowsIn(selector);
    expect(rows).toContainEqual({ text: 'item 11', top: 30 });

    host.open.set(false);
    fixture.detectChanges();

    expect(rowsIn(selector)).toEqual(rows);

    await endLeaveAnimations();

    expect(fixture.nativeElement.querySelectorAll('.item').length).toBe(0);
  });

  it('keeps rows with a leave animation of their own in place until it ends', async () => {
    const rows = rowsIn('.animated-rows');
    expect(rows).toContainEqual({ text: 'item 1', top: 50 });
    const firstRow = list('.animated-rows .item');

    host.open.set(false);
    fixture.detectChanges();

    expect(rowsIn('.animated-rows')).toEqual(rows);

    host.leaving.find(({ target }) => target === firstRow)!.animationComplete();
    await nextAnimationFrame();

    expect(rowsIn('.animated-rows')).toEqual(rows.slice(1));

    await endLeaveAnimations();

    expect(rowsIn('.animated-rows')).toEqual([]);
    expect(list('.animated-rows').style.position).toBe('');
  });

  it('scrolls rows in a shadow root with the scroll container around it', () => {
    const scroller = list('.shadow-rows');
    const rows = scroller.querySelector('vdnd-test-shadow-list')!.shadowRoot!;
    const row = rows.querySelector('div:not(.vdnd-virtual-for-spacer)')!;
    const { top } = row.getBoundingClientRect();

    scroller.scrollTop = 30;

    expect(row.getBoundingClientRect().top).toBe(top - 30);
  });

  it('gives up the scroll range of rows in a shadow root when their leave animations end', async () => {
    const scroller = list('.shadow-rows');
    expect(scroller.scrollHeight).toBe(40 * 50);

    host.open.set(false);
    fixture.detectChanges();
    expect(scroller.style.position).toBe('relative');
    // Only theirs, so that nothing leaves the page outside the shadow root
    for (const event of host.leaving) {
      if (event.target.getRootNode() instanceof ShadowRoot) event.animationComplete();
    }
    await nextAnimationFrame();

    expect(scroller.scrollHeight).toBe(200);
    expect(scroller.style.position).toBe('');
  });

  // The scroll range ends below the last row's margin, which only the spacer reaches
  it('keeps the rows in place at the end of the list', async () => {
    const scroller = list('.staying');
    scroller.scrollTop = scroller.scrollHeight;
    await nextAnimationFrame();
    await fixture.whenStable();
    const rows = rowsIn('.staying');
    expect(rows).toContainEqual({ text: 'item 39', top: 150 });

    host.open.set(false);
    fixture.detectChanges();

    expect(rowsIn('.staying')).toEqual(rows);
  });

  it('keeps the rows in place when another list in the scroll container goes at once', () => {
    host.showNext.set(true);
    fixture.detectChanges();
    const rows = rowsIn('.staying');

    host.open.set(false);
    host.showNext.set(false);
    fixture.detectChanges();

    expect(rowsIn('.staying')).toEqual(rows);
  });

  it('restores the scroll container position when the leave animation ends', async () => {
    host.open.set(false);
    fixture.detectChanges();
    expect(list('.staying').style.position).toBe('relative');

    await endLeaveAnimations();

    expect(list('.staying').style.position).toBe('');
  });

  it('stops watching the page when the leave animations end', async () => {
    const observe = vi.spyOn(MutationObserver.prototype, 'observe');
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');

    host.open.set(false);
    fixture.detectChanges();
    await endLeaveAnimations();

    const observers = new Set(observe.mock.contexts);
    expect(observers.size).toBeGreaterThan(0);
    expect([...observers].filter((it) => !disconnect.mock.contexts.includes(it))).toEqual([]);
  });

  it('keeps the scroll container position for another list in it', async () => {
    host.showNext.set(true);
    fixture.detectChanges();
    host.open.set(false);
    fixture.detectChanges();

    await endLeaveAnimations();
    expect(list('.staying').style.position).toBe('relative');

    host.showNext.set(false);
    fixture.detectChanges();
    expect(list('.staying').style.position).toBe('');
  });
});

/** Reads its size when the height of the rows changes, before the list has rendered them */
@Directive({ selector: '[vdndTestHeading]' })
class HeadingDirective {
  readonly vdndTestHeading = input.required<number>();

  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    effect(() => {
      this.vdndTestHeading();
      element.getBoundingClientRect();
    });
  }
}

/** Calls a function when Angular destroys the view it is in */
@Directive({ selector: '[vdndTestLeaving]' })
class LeavingDirective implements OnDestroy {
  readonly vdndTestLeaving = input.required<() => void>();

  ngOnDestroy(): void {
    this.vdndTestLeaving()();
  }
}

@Component({
  template: `
    @if (kind() === 'vdnd-virtual-viewport') {
      <vdnd-virtual-viewport class="view" [itemHeight]="rowHeight()">
        <div [vdndTestHeading]="rowHeight()"></div>
        @if (!isLoading()) {
          <i [vdndTestLeaving]="onLeave()"></i>
          <div
            *vdndVirtualFor="let row of rows; itemIdFn: rowId"
            [style.height.px]="rowHeight()"
          ></div>
        }
      </vdnd-virtual-viewport>
    } @else {
      <div class="view" vdndScrollable>
        <!-- Clipped, as a card with round corners -->
        <vdnd-virtual-content style="overflow: hidden" [itemHeight]="rowHeight()">
          <div [vdndTestHeading]="rowHeight()"></div>
          @if (!isLoading()) {
            <i [vdndTestLeaving]="onLeave()"></i>
            <div
              *vdndVirtualFor="let row of rows; itemIdFn: rowId"
              [style.height.px]="rowHeight()"
            ></div>
          }
        </vdnd-virtual-content>
      </div>
    }
  `,
  styles: '.view { height: 400px; overflow: auto }',
  imports: [
    HeadingDirective,
    LeavingDirective,
    VdndScrollable,
    VdndVirtualContent,
    VdndVirtualFor,
    VdndVirtualViewport,
  ],
})
class RowHeightHostComponent {
  readonly kind = signal('');
  readonly rowHeight = signal(50);
  readonly isLoading = signal(false);
  readonly onLeave = signal<() => void>(() => undefined);
  readonly list = viewChild(VdndVirtualFor);
  readonly rows = Array.from({ length: 200 }, (_, i) => i);
  readonly rowId = (row: number): string => String(row);
}

describe('VdndVirtualFor (row height changed at runtime)', () => {
  // A shorter scroll range in between, and the browser moves the view for good
  it.each(['vdnd-virtual-viewport', 'vdnd-virtual-content'])(
    'keeps the scroll position of %s when something reads the layout meanwhile',
    async (kind) => {
      const fixture = TestBed.createComponent(RowHeightHostComponent);
      fixture.componentInstance.kind.set(kind);
      fixture.autoDetectChanges();
      const view: HTMLElement = fixture.nativeElement.querySelector('.view');
      view.scrollTop = 4000;
      await nextAnimationFrame();
      await fixture.whenStable();

      fixture.componentInstance.rowHeight.set(30);
      await fixture.whenStable();

      expect(view.scrollTop).toBe(4000);
      expect(view.scrollHeight).toBe(6000);
    },
  );

  // An app that shows the row it changed once the server has answered
  it.each(['vdnd-virtual-viewport', 'vdnd-virtual-content'])(
    'scrolls nothing for a list that has left %s meanwhile',
    async (kind) => {
      const fixture = TestBed.createComponent(RowHeightHostComponent);
      fixture.componentInstance.kind.set(kind);
      fixture.autoDetectChanges();
      await fixture.whenStable();
      const list = fixture.componentInstance.list()!;
      fixture.componentInstance.isLoading.set(true);
      fixture.componentInstance.rowHeight.set(30);
      await fixture.whenStable();

      expect(() => list.scrollToIndex(100)).not.toThrow();

      await fixture.whenStable();
      expect(fixture.nativeElement.querySelector('.view').scrollTop).toBe(0);
    },
  );

  // Such as a search bar that shows the list from its top when it closes, here with the list
  it.each(['vdnd-virtual-viewport', 'vdnd-virtual-content'])(
    'scrolls nothing for a list that is just leaving %s',
    async (kind) => {
      const fixture = TestBed.createComponent(RowHeightHostComponent);
      fixture.componentInstance.kind.set(kind);
      fixture.autoDetectChanges();
      await fixture.whenStable();
      const list = fixture.componentInstance.list()!;
      const leave = vi.fn(() => list.scrollToIndex(100));
      fixture.componentInstance.onLeave.set(leave);
      await fixture.whenStable();

      fixture.componentInstance.isLoading.set(true);
      fixture.componentInstance.rowHeight.set(30);
      await fixture.whenStable();

      expect(leave).toHaveBeenCalledOnce();
      expect(fixture.nativeElement.querySelector('.view').scrollTop).toBe(0);
    },
  );
});

@Component({
  selector: 'vdnd-test-reloaded-rows',
  template: `
    <div *vdndVirtualFor="let item of items; itemIdFn: itemId; itemHeight: 50">{{ item }}</div>
  `,
  imports: [VdndVirtualFor],
})
class ReloadedRowsComponent {
  readonly items = Array.from({ length: 40 }, (_, i) => `item ${i}`);
  readonly itemId = (item: string): string => item;
}

@Component({
  template: `<div class="scroller" vdndScrollable><vdnd-test-reloaded-rows /></div>`,
  imports: [ReloadedRowsComponent, VdndScrollable],
})
class ReloadedRowsHostComponent {}

describe('VdndVirtualFor (hot reload)', () => {
  // Angular destroys the old view with its nodes still in the page, then takes out those it made
  it("removes the old view's spacer", async () => {
    const fixture = TestBed.createComponent(ReloadedRowsHostComponent);
    await fixture.whenStable();
    const spacers = (): HTMLElement[] => [
      ...fixture.nativeElement.querySelectorAll('.vdnd-virtual-for-spacer'),
    ];
    const [old] = spacers();

    ɵɵreplaceMetadata(ReloadedRowsComponent, () => undefined, [], []);
    await fixture.whenStable();

    expect(old.isConnected).toBe(false);
    expect(spacers().length).toBe(1);
  });
});
