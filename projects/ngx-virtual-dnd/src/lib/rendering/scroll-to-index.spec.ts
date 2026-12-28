import {
  afterEveryRender,
  afterNextRender,
  afterRenderEffect,
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  computed,
  contentChild,
  Directive,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  OnChanges,
  OnDestroy,
  OnInit,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { bootstrapApplication } from '@angular/platform-browser';
import { VirtualContentComponent } from '../components/virtual-content.component';
import { VirtualScrollContainerComponent } from '../components/virtual-scroll-container.component';
import { VirtualSortableListComponent } from '../components/virtual-sortable-list.component';
import { VirtualViewportComponent } from '../components/virtual-viewport.component';
import { ContentHeaderDirective } from '../directives/content-header.directive';
import { DroppableDirective } from '../directives/droppable.directive';
import { ScrollableDirective } from '../directives/scrollable.directive';
import { VirtualForDirective } from '../directives/virtual-for.directive';
import { DragStateService } from '../services/drag-state.service';
import { VDND_SCROLL_CONTAINER, type VdndScrollContainer } from '../tokens/scroll-container.token';
import { DroppableGroupDirective } from '../directives/droppable-group.directive';

const LISTS = [
  'vdnd-sortable-list',
  'vdnd-virtual-scroll',
  'vdnd-virtual-viewport',
  'vdnd-virtual-content',
  'vdndScrollable',
];

/** Those that can have something above their rows, in what scrolls */
const OFFSET_LISTS = ['vdnd-virtual-viewport', 'vdnd-virtual-content'];

/** Called with each row a list comes to show, while it renders it */
let onRow: (id: string) => void = () => undefined;

/** Called with each row, when Angular destroys it */
let onRowGone: (id: string) => void = () => undefined;

/** What a render hook and a render effect of each row hand to their next phase, for a test */
let rowHooks: Map<Element, { hook?: unknown; effect?: unknown }> | null = null;

@Directive({ selector: '[vdndRow]' })
class RowDirective implements OnChanges, OnDestroy {
  readonly vdndRow = input('');

  constructor() {
    if (!rowHooks) return;
    const handed: { hook?: unknown; effect?: unknown } = {};
    rowHooks.set(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement, handed);
    afterNextRender({ earlyRead: () => 'read', write: (value) => void (handed.hook = value) });
    afterRenderEffect({
      earlyRead: () => 'read',
      write: (value) => void (handed.effect = value()),
    });
  }

  ngOnChanges(): void {
    onRow(this.vdndRow());
  }

  ngOnDestroy(): void {
    onRowGone(this.vdndRow());
  }
}

/** What a row shows: an editor, while it is open */
@Component({
  selector: 'vdnd-test-editor',
  template: `
    @if (isOpen()) {
      <input [vdndRow]="'editor of ' + row()" />
    }
  `,
  imports: [RowDirective],
})
class EditorComponent {
  readonly row = input.required<string>();
  readonly isOpen = input(false);
}

/** When EarlyDirective scrolls, if it does, and to which row. What it does right after that */
let scrollsIn = '';
let scrollsTo = 30;
let thenDoes: () => void = () => undefined;

/** Scrolls the list on its element before that list has rendered (its new rows or height, too) */
@Directive({ selector: '[vdndEarly]' })
class EarlyDirective implements OnInit, AfterViewInit {
  /** The estimated height of the rows, and the rows */
  readonly vdndEarly = input.required<readonly unknown[]>();
  readonly #list =
    inject(VirtualSortableListComponent, { optional: true, self: true }) ??
    inject(VirtualScrollContainerComponent, { optional: true, self: true });
  protected readonly virtualFor = contentChild(VirtualForDirective);

  constructor() {
    effect(() => {
      this.vdndEarly();
      this.#scrollIn('an effect');
    });
  }

  ngOnInit(): void {
    this.#scrollIn('ngOnInit');
  }

  ngAfterViewInit(): void {
    this.#scrollIn('ngAfterViewInit');
  }

  #scrollIn(when: string): void {
    if (scrollsIn !== when) return;
    (this.#list ?? this.virtualFor()!).scrollToIndex(scrollsTo);
    thenDoes();
  }
}

/** 60 rows, of which 200px show at once, in each virtual list */
@Component({
  template: `
    <ng-template #row let-id>
      <div class="row" [vdndRow]="id" [attr.data-row]="id" [style.height.px]="rowHeight()">
        <vdnd-test-editor [row]="id" [isOpen]="editing() === id" />
      </div>
    </ng-template>
    <!-- A page around the list, with a header of its own -->
    <div vdndScrollable style="height: 500px; overflow: auto" [scrollInsetTop]="30">
      @switch (kind()) {
        @case ('vdnd-sortable-list') {
          <vdnd-sortable-list
            [vdndEarly]="[estimate(), rows()]"
            droppableId="list"
            vdndGroup="g"
            [items]="rows()"
            [itemHeight]="estimate()"
            [dynamicItemHeight]="measured()"
            [containerHeight]="view()"
            [scrollInsetTop]="covered()"
            [itemIdFn]="idOf"
            [itemTemplate]="row"
          />
        }
        @case ('vdnd-virtual-scroll') {
          <vdnd-virtual-scroll
            [vdndEarly]="[estimate(), rows()]"
            droppableId="list"
            [style.height.px]="view()"
            [items]="rows()"
            [itemHeight]="estimate()"
            [dynamicItemHeight]="measured()"
            [scrollInsetTop]="covered()"
            [itemIdFn]="idOf"
            [trackByFn]="trackBy"
            [itemTemplate]="row"
          />
        }
        @case ('vdnd-virtual-viewport') {
          <vdnd-virtual-viewport
            [vdndEarly]="[estimate(), rows()]"
            [style.height.px]="view()"
            [itemHeight]="estimate()"
            [dynamicItemHeight]="measured()"
            [contentOffset]="offset()"
            [scrollInsetTop]="covered()"
          >
            <ng-container *vdndVirtualFor="let id of rows(); trackBy: trackBy; droppableId: 'list'">
              <div class="row" [vdndRow]="id" [attr.data-row]="id" [style.height.px]="rowHeight()">
                <vdnd-test-editor [row]="id" [isOpen]="editing() === id" />
              </div>
            </ng-container>
          </vdnd-virtual-viewport>
        }
        @case ('vdnd-virtual-content') {
          <div
            vdndScrollable
            style="overflow: auto"
            [style.height.px]="fitsRows() ? null : view()"
            [style.max-height.px]="view()"
            [scrollInsetTop]="covered()"
          >
            <!-- Clipped, as a card with round corners -->
            <vdnd-virtual-content
              [vdndEarly]="[estimate(), rows()]"
              style="overflow: hidden"
              [itemHeight]="estimate()"
              [dynamicItemHeight]="measured()"
            >
              <div vdndContentHeader [style.height.px]="offset()"></div>
              <ng-container
                *vdndVirtualFor="let id of rows(); trackBy: trackBy; droppableId: 'list'"
              >
                <div
                  class="row"
                  [vdndRow]="id"
                  [attr.data-row]="id"
                  [style.height.px]="rowHeight()"
                >
                  <vdnd-test-editor [row]="id" [isOpen]="editing() === id" />
                </div>
              </ng-container>
            </vdnd-virtual-content>
          </div>
        }
        @case ('vdndScrollable') {
          <div
            vdndScrollable
            vdndDroppable="list"
            vdndGroup="g"
            [vdndEarly]="[estimate(), rows()]"
            style="overflow: auto"
            [style.height.px]="view()"
            [scrollInsetTop]="covered()"
          >
            <ng-container
              *vdndVirtualFor="
                let id of rows();
                trackBy: trackBy;
                itemHeight: estimate();
                dynamicItemHeight: measured()
              "
            >
              <div class="row" [vdndRow]="id" [attr.data-row]="id" [style.height.px]="rowHeight()">
                <vdnd-test-editor [row]="id" [isOpen]="editing() === id" />
              </div>
            </ng-container>
          </div>
        }
      }
    </div>
    @if (kind()) {
      <p vdndRow="below the list"></p>
    }
  `,
  imports: [
    ContentHeaderDirective,
    DroppableDirective,
    EarlyDirective,
    EditorComponent,
    RowDirective,
    ScrollableDirective,
    VirtualContentComponent,
    VirtualForDirective,
    VirtualScrollContainerComponent,
    VirtualSortableListComponent,
    VirtualViewportComponent,
    DroppableGroupDirective,
  ],
})
class Lists {
  readonly kind = signal('');
  readonly rows = signal(Array.from({ length: 60 }, (_, i) => `row-${i}`));
  readonly view = signal(200);
  /** As tall as its rows, up to view() */
  readonly fitsRows = signal(false);
  readonly covered = signal(0);
  readonly offset = signal(0);
  readonly measured = signal(false);
  readonly estimate = signal(50);
  readonly rowHeight = signal(50);
  /** The row whose editor is open */
  readonly editing = signal('');
  readonly idOf = (id: string): string => id;
  readonly trackBy = (_index: number, id: string): string => id;
  readonly changeDetector = inject(ChangeDetectorRef);

  private readonly sortable = viewChild(VirtualSortableListComponent);
  readonly scroll = viewChild(VirtualScrollContainerComponent);
  private readonly virtualFor = viewChild(VirtualForDirective);
  private readonly viewport = viewChild(VirtualViewportComponent);
  private readonly content = viewChild(VirtualContentComponent);
  readonly containers = viewChildren(ScrollableDirective);
  readonly droppable = viewChild(DroppableDirective);
  readonly list = computed(() => this.sortable() ?? this.scroll() ?? this.virtualFor()!);

  /** Scroll with the method of the list's own, which vdnd-sortable-list doesn't have. */
  scrollTo(top: number): void {
    const container = this.viewport() ?? this.content() ?? this.containers().at(-1)!;
    if (this.scroll()) this.scroll()!.scrollTo(top);
    else container.scrollTo({ top });
  }

  /** As scrollTo(), but by a distance. A vdnd-virtual-content leaves that to what scrolls it. */
  scrollBy(delta: number): void {
    (this.scroll() ?? this.viewport() ?? this.containers().at(-1)!).scrollBy(delta);
  }
}

/** A list in a page that scrolls, `offset` px down that page */
@Component({
  selector: 'vdnd-test-section',
  template: `
    <vdnd-virtual-content [itemHeight]="50" [contentOffset]="offset()">
      <div
        *vdndVirtualFor="let id of rows(); trackBy: trackBy"
        style="height: 50px"
        [attr.data-row]="id"
      ></div>
    </vdnd-virtual-content>
  `,
  styles: ':host { display: block }',
  imports: [VirtualContentComponent, VirtualForDirective],
})
class SectionComponent {
  readonly rows = input.required<string[]>();
  readonly offset = input(0);
  readonly trackBy = (_index: number, id: string): string => id;
  readonly list = viewChild.required(VirtualForDirective);
  readonly changeDetector = inject(ChangeDetectorRef);
}

/** Two lists of 60 rows, one below the other in the element that scrolls */
@Component({
  template: `
    <div vdndScrollable style="height: 200px; overflow: auto">
      <vdnd-test-section [rows]="first()" />
      <vdnd-test-section [rows]="second()" [offset]="first().length * 50" />
    </div>
  `,
  imports: [ScrollableDirective, SectionComponent],
})
class ListsOfOnePage {
  readonly first = signal(Array.from({ length: 60 }, (_, i) => `first-${i}`));
  readonly second = signal(Array.from({ length: 60 }, (_, i) => `second-${i}`));
  readonly sections = viewChildren(SectionComponent);
  readonly lists = computed(() => this.sections().map((section) => section.list()));
  readonly changeDetector = inject(ChangeDetectorRef);
}

/** A scroll container of the app's own, which has its element once Angular has checked it */
@Component({
  selector: 'vdnd-test-own-scroll',
  template: `
    <div #view style="height: 200px; overflow: auto" (scroll)="scrollTop.set(view.scrollTop)">
      <ng-content />
    </div>
  `,
  providers: [{ provide: VDND_SCROLL_CONTAINER, useExisting: OwnScrollComponent }],
})
class OwnScrollComponent implements VdndScrollContainer, AfterViewInit {
  private readonly view = viewChild.required<ElementRef<HTMLElement>>('view');
  nativeElement!: HTMLElement;
  readonly scrollTop = signal(0);
  readonly containerHeight = signal(200).asReadonly();
  /** How scrollTo() scrolls: 'later', or 'at once', and then with scrollTop() 'told' it, too */
  way = 'at once';

  ngAfterViewInit(): void {
    this.nativeElement = this.view().nativeElement;
  }

  scrollTo(options: ScrollToOptions): void {
    if (this.way === 'later') {
      queueMicrotask(() => this.nativeElement.scrollTo(options));
      return;
    }
    this.nativeElement.scrollTo(options);
    if (this.way === 'told') this.scrollTop.set(this.nativeElement.scrollTop);
  }
}

@Component({
  template: `
    <vdnd-test-own-scroll>
      <ng-container *vdndVirtualFor="let id of rows(); trackBy: trackBy; itemHeight: 50">
        <div class="row" style="height: 50px" [attr.data-row]="id"></div>
      </ng-container>
    </vdnd-test-own-scroll>
  `,
  imports: [OwnScrollComponent, VirtualForDirective],
})
class ListInOwnScroll {
  readonly rows = signal(Array.from({ length: 60 }, (_, i) => `row-${i}`));
  readonly trackBy = (_index: number, id: string): string => id;
  readonly list = viewChild.required(VirtualForDirective);
  readonly scroll = viewChild.required(OwnScrollComponent);
  first: (() => void) | null = null;

  constructor() {
    // Before the list renders
    effect(() => this.first?.());
  }
}

/** A subclass of the list that renders its rows in a template of its own */
@Component({
  selector: 'vdnd-test-own-template',
  template: `
    <div [style.height.px]="totalHeight()">
      <div [style.transform]="contentTransform()">
        @for (entry of renderedItems(); track trackEntry($index, entry)) {
          <ng-container
            *ngTemplateOutlet="
              itemTemplate();
              context: { $implicit: entry.data, index: entry.index, isSticky: entry.isSticky }
            "
          />
        }
      </div>
    </div>
  `,
  styles: ':host { display: block; height: 200px; overflow: auto }',
  imports: [NgTemplateOutlet],
})
class OwnTemplateListComponent<T> extends VirtualScrollContainerComponent<T> {}

@Component({
  template: `
    <ng-template #row let-id><div style="height: 50px" [attr.data-row]="id"></div></ng-template>
    <vdnd-test-own-template
      class="vdnd-virtual-scroll"
      [items]="rows"
      [itemHeight]="50"
      [itemIdFn]="idOf"
      [itemTemplate]="row"
    />
  `,
  imports: [OwnTemplateListComponent],
})
class ListWithOwnTemplate {
  readonly rows = Array.from({ length: 60 }, (_, i) => `row-${i}`);
  readonly idOf = (id: string): string => id;
  readonly list = viewChild.required(OwnTemplateListComponent);
}

describe('scrollToIndex', () => {
  let fixture: ComponentFixture<Lists>;

  /** Let the browser report scrolls and sizes, and Angular render them. */
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      TestBed.tick();
    }
  };

  /** Render a list, as far as the browser hasn't reported any size yet. */
  const renderFirst = (
    kind: string,
    options: {
      view?: number;
      fitsRows?: boolean;
      hidden?: boolean;
      covered?: number;
      offset?: number;
      rowHeight?: number;
    } = {},
  ): void => {
    fixture = TestBed.createComponent(Lists);
    const lists = fixture.componentInstance;
    lists.kind.set(kind);
    lists.view.set(options.view ?? 200);
    lists.fitsRows.set(options.fitsRows ?? false);
    lists.covered.set(options.covered ?? 0);
    lists.offset.set(options.offset ?? 0);
    lists.measured.set(options.rowHeight !== undefined);
    lists.rowHeight.set(options.rowHeight ?? 50);
    if (options.hidden) fixture.nativeElement.style.display = 'none';
    fixture.autoDetectChanges();
  };

  const render = async (...args: Parameters<typeof renderFirst>): Promise<void> => {
    renderFirst(...args);
    await settle();
  };

  const scrollToIndex = (index: number): void =>
    fixture.componentInstance.list().scrollToIndex(index);

  /** Scroll to a row, and render as Angular does right after. */
  const show = (index: number): void => {
    scrollToIndex(index);
    TestBed.tick();
  };

  const viewOf = (row: Element): HTMLElement =>
    row.closest('.vdnd-virtual-scroll, .vdnd-virtual-viewport, .vdnd-scrollable')!;

  const rowAt = (index: number): Element | null =>
    fixture.nativeElement.querySelector(`[data-row="row-${index}"]`);

  /** The rendered rows, in their order on the page. */
  const rowIds = (): string[] =>
    Array.from(
      fixture.nativeElement.querySelectorAll('[data-row]') as NodeListOf<HTMLElement>,
      (row) => row.dataset['row']!,
    );

  /** Where a row is below the top edge of its list's view, or null while it isn't rendered. */
  const topOf = (index: number): number | null => {
    const row = rowAt(index);
    return row && row.getBoundingClientRect().top - viewOf(row).getBoundingClientRect().top;
  };

  afterEach(() => {
    TestBed.inject(DragStateService).cancelDrag();
    onRow = () => undefined;
    onRowGone = () => undefined;
    rowHooks = null;
    scrollsIn = '';
    scrollsTo = 30;
    thenDoes = () => undefined;
    fixture?.destroy();
  });

  it.each(LISTS)('brings a row %s did not render to its top, rendered', async (kind) => {
    await render(kind);
    expect(topOf(30)).toBeNull();

    show(30);

    expect(topOf(30)).toBe(0);
    expect(topOf(33)).toBe(150);
  });

  // To focus it, say. The hooks of a service run before those of components
  it.each(LISTS)("has the row of %s in its place for the app's next render hooks", async (kind) => {
    await render(kind, { rowHeight: 70 });
    const tops: (number | null)[] = [];
    const look = (): unknown => tops.push(topOf(30));
    const lookInEachPhase = (injector: Injector): void => {
      const phases = { earlyRead: look, write: look, mixedReadWrite: look, read: look };
      afterNextRender(phases, { injector });
    };

    lookInEachPhase(TestBed.inject(Injector));
    scrollToIndex(30);
    lookInEachPhase(fixture.debugElement.injector);
    TestBed.tick();

    expect(tops).toEqual(Array(8).fill(0));
  });

  it.each(['a listener', 'a render hook'])(
    'has the row there for them in a list with a template of its own, called in %s',
    async (caller) => {
      const page = TestBed.createComponent(ListWithOwnTemplate);
      page.autoDetectChanges();
      await settle();
      const { list } = page.componentInstance;
      const { nativeElement, injector } = page.debugElement;
      const looked = vi.fn(() => nativeElement.querySelector('[data-row="row-30"]') !== null);
      const show30 = (): void => {
        list().scrollToIndex(30);
        afterNextRender(looked, { injector });
      };
      // The list knows that hooks can call it from its first call on
      list().scrollToIndex(0);
      TestBed.tick();

      if (caller === 'a listener') show30();
      else afterNextRender(show30, { injector });
      TestBed.tick();

      expect(looked).toHaveReturnedWith(true);
    },
  );

  // Rows that measure their text and then write its width. More of them fit in than estimated
  it.each(LISTS)(
    'runs each phase of the render hooks of the rows it renders in %s',
    async (kind) => {
      await render(kind, { rowHeight: 30 });
      rowHooks = new Map();

      show(30);
      await settle();

      const shown = [...rowHooks].filter(([row]) => row.isConnected).map(([, handed]) => handed);
      expect(topOf(30)).toBe(0);
      expect(shown.length).toBeGreaterThan(0);
      expect(shown).toEqual(shown.map(() => ({ hook: 'read', effect: 'read' })));
      // Without errors when those rows leave again
      viewOf(rowAt(30)!).scrollTop = 0;
      await settle();
      expect(topOf(0)).toBe(0);
    },
  );

  // Other search results, shown from the top
  it.each(LISTS)('renders the new rows of %s only where it goes', async (kind) => {
    await render(kind);
    show(30);
    await settle();
    const rendered = new Set<string>();
    onRow = (id) => rendered.add(id);

    fixture.componentInstance.rows.set(Array.from({ length: 60 }, (_, i) => `row-${100 + i}`));
    show(0);

    expect([...rendered]).toEqual(rowIds());
    expect(topOf(100)).toBe(0);
  });

  // The app has put the list elsewhere since, and brings it back when it renders
  it.each(LISTS)('has the row of %s in its place when a render hook goes back', async (kind) => {
    await render(kind, { rowHeight: 70 });
    const view = viewOf(rowAt(0)!);

    scrollToIndex(30);
    view.scrollTop = 0;
    afterNextRender(() => scrollToIndex(30), { injector: fixture.debugElement.injector });
    TestBed.tick();

    expect(topOf(30)).toBe(0);
  });

  // Below a header the app lays over the list, say
  it.each(LISTS)('leaves %s where the app scrolls it on to from there', async (kind) => {
    await render(kind, { rowHeight: 50 });
    const view = viewOf(rowAt(0)!);

    scrollToIndex(30);
    view.scrollTop -= 20;
    await settle();

    expect(topOf(30)).toBe(20);
  });

  // Rows it measures there move the one it was called for
  it.each(LISTS)('leaves %s where the app scrolls it instead', async (kind) => {
    await render(kind, { rowHeight: 70 });
    const view = viewOf(rowAt(0)!);

    scrollToIndex(30);
    view.scrollTop = 700;
    TestBed.tick();

    expect(view.scrollTop).toBe(700);
    expect(topOf(12)).not.toBeNull();
    await settle();
    expect(view.scrollTop).toBe(700);
  });

  // A chat that goes to its newest message, and then back to where the user left it
  it.each(
    LISTS.flatMap((kind) =>
      ['scrollTo()', 'scrollBy()', 'scrollTop'].flatMap((way) =>
        [
          [500, undefined],
          [2800, 70],
        ].map(([from, rowHeight]) => [kind, way, from as number, rowHeight] as const),
      ),
    ).filter(([kind, way]) => way === 'scrollTop' || kind !== 'vdnd-sortable-list'),
  )(
    'leaves %s where a later %s takes it, with new rows (from %i, rows of %s)',
    async (kind, way, from, rowHeight) => {
      await render(kind, { rowHeight });
      const lists = fixture.componentInstance;
      const view = viewOf(rowAt(0)!);
      view.scrollTop = from;
      await settle();

      lists.rows.update((ids) => [...ids, 'row-60', 'row-61', 'row-62', 'row-63']);
      scrollToIndex(63);
      if (way === 'scrollTo()') lists.scrollTo(500);
      else if (way === 'scrollBy()') lists.scrollBy(-30);
      else view.scrollTop = 500;
      const { scrollTop } = view;
      TestBed.tick();

      expect(view.scrollTop).toBe(scrollTop);
      await settle();
      expect(view.scrollTop).toBe(scrollTop);
    },
  );

  // As above, back to where it is, in an effect that runs before the list renders the new rows
  it.each([
    ...LISTS.slice(1).map((kind) => [kind, 'scrollTo()'] as const),
    ['vdndScrollable', 'scrollBy() of its droppable'] as const,
  ])('leaves %s where %s takes it before it renders', async (kind, way) => {
    await render(kind);
    const lists = fixture.componentInstance;
    const view = viewOf(rowAt(0)!);
    lists.scrollTo(500);
    await settle();
    scrollsIn = 'an effect';
    thenDoes = () => (way === 'scrollTo()' ? lists.scrollTo(500) : lists.droppable()!.scrollBy(0));

    lists.rows.update((ids) => ['row-60', ...ids]);
    TestBed.tick();

    expect(view.scrollTop).toBe(500);
    await settle();
    expect(view.scrollTop).toBe(500);
  });

  // A tab that goes to its newest message, and shows right after: where the user had left it
  it.each(LISTS)('goes to a row of %s that shows right after', async (kind) => {
    await render(kind);
    viewOf(rowAt(0)!).scrollTop = 700;
    await settle();
    fixture.nativeElement.style.display = 'none';
    await settle();

    scrollToIndex(59);
    fixture.nativeElement.style.display = '';
    TestBed.tick();

    expect(topOf(59)).toBe(150);
    await settle();
    expect(topOf(59)).toBe(150);
  });

  // What is above the rows gets taller or shorter along with new ones
  it.each(
    OFFSET_LISTS.flatMap((kind) =>
      [
        [300, 100],
        [100, 300],
      ].map(([from, to]) => [kind, from, to] as const),
    ),
  )(
    'goes to a new row of %s as what is above its rows changes (%i to %i)',
    async (kind, from, to) => {
      await render(kind, { offset: from });
      const { rows, offset } = fixture.componentInstance;

      rows.update((ids) => [...ids, 'row-60', 'row-61', 'row-62', 'row-63']);
      offset.set(to);
      show(63);

      expect(topOf(63)).toBe(150);
      await settle();
      expect(topOf(63)).toBe(150);
    },
  );

  // An app that checks the page by hand when its data changes. The list renders as it scrolls
  it.each(LISTS)('leaves %s to the user once it went to a row (checked by hand)', async (kind) => {
    await render(kind, { rowHeight: 70 });
    const view = viewOf(rowAt(0)!);
    const page = fixture.componentInstance;
    page.changeDetector.detach();

    scrollToIndex(30);
    await settle();
    expect(topOf(30)).toBe(0);

    view.scrollTop = 500;
    await settle();
    page.changeDetector.detectChanges();
    await settle();
    expect(view.scrollTop).toBe(500);
  });

  it.each(LISTS.slice(1))('renders where scrollTo() of %s goes, checked by hand', async (kind) => {
    await render(kind);
    fixture.componentInstance.changeDetector.detach();

    fixture.componentInstance.scrollTo(1500);
    await settle();
    expect(topOf(30)).toBe(0);

    fixture.componentInstance.scrollTo(0);
    await settle();
    expect(topOf(0)).toBe(0);
  });

  it.each(LISTS)('brings a row of %s below what covers its top', async (kind) => {
    await render(kind, { covered: 40 });

    show(30);

    expect(topOf(30)).toBe(40);
  });

  it.each(OFFSET_LISTS)('counts what is above the rows of %s', async (kind) => {
    await render(kind, { covered: 40, offset: 120 });

    show(30);

    expect(topOf(30)).toBe(40);
  });

  // "Load more" below the title of a page, and the first of the new rows
  it.each(OFFSET_LISTS)('goes to a new row of %s below what is above its rows', async (kind) => {
    await render(kind, { offset: 300 });

    fixture.componentInstance.rows.update((rows) => [
      ...rows,
      ...Array.from({ length: 20 }, (_, i) => `row-${60 + i}`),
    ]);
    show(60);

    expect(topOf(60)).toBe(0);
  });

  // A banner in that title opens or closes. The browser reports its size later
  it.each(
    OFFSET_LISTS.flatMap((kind) =>
      [
        [300, 100, 70],
        [100, 300, 70],
        [100, 300, undefined],
      ].map(([from, to, rowHeight]) => [kind, from as number, to as number, rowHeight] as const),
    ),
  )(
    'goes to a row of %s as what is above its rows changes (%i to %i, rows of %s)',
    async (kind, from, to, rowHeight) => {
      await render(kind, { offset: from, rowHeight });

      fixture.componentInstance.offset.set(to);
      show(30);

      expect(topOf(30)).toBe(0);
      await settle();
      expect(topOf(30)).toBe(0);
    },
  );

  // Taller than the list shows, and it pushes the rows after it down
  it.each(LISTS)("goes to a row of %s below a dragged item's slot", async (kind) => {
    await render(kind);
    const element = document.createElement('div');
    const item = { draggableId: 'x', droppableId: 'other', element, height: 700, width: 100 };
    const drag = TestBed.inject(DragStateService);
    drag.startDrag(item, undefined, undefined, null, 'list', 5, 0);
    await settle();

    show(20);

    expect(topOf(20)).toBe(0);
    await settle();
    expect(topOf(20)).toBe(0);
  });

  it.each(LISTS)('goes no further than the ends of %s', async (kind) => {
    await render(kind);

    show(59);
    expect(topOf(59)).toBe(150);

    show(0);
    expect(topOf(0)).toBe(0);
  });

  // The rows rendered above the target turn out taller or shorter than estimated
  it.each(LISTS.flatMap((kind) => [130, 30].map((rowHeight) => [kind, rowHeight] as const)))(
    'goes by the heights the rows of %s have (%ipx, not 50)',
    async (kind, rowHeight) => {
      await render(kind, { rowHeight });

      show(30);
      expect(topOf(30)).toBe(0);
      await settle();
      expect(topOf(30)).toBe(0);

      show(59);
      await settle();
      expect(topOf(59)).toBe(200 - rowHeight);
    },
  );

  // Measured, the rows make the list longer: it scrolls on to where it ended before
  it.each(LISTS)('brings a row near the end of %s to its top', async (kind) => {
    await render(kind, { view: 600, rowHeight: 200 });

    show(55);
    expect(topOf(55)).toBe(0);
    await settle();

    expect(topOf(55)).toBe(0);
  });

  // The first call measures rows, which make the list longer
  it.each([
    ...LISTS.map((kind) => [kind, 0] as const),
    ...OFFSET_LISTS.map((k) => [k, 700] as const),
  ])(
    'reaches the last row of %s right after going to another (%ipx above its rows)',
    async (kind, offset) => {
      await render(kind, { view: 300, rowHeight: 200, offset });

      show(30);
      show(59);

      expect(topOf(59)).toBe(100);
      await settle();
      expect(topOf(59)).toBe(100);
    },
  );

  // The rows it rendered first are still to be measured, as those of new items are
  it.each(LISTS)('reaches the last row of %s right after the first render', async (kind) => {
    renderFirst(kind, { view: 300, rowHeight: 200 });

    scrollToIndex(59);
    await settle();

    expect(topOf(59)).toBe(100);
  });

  // A panel with a max-height, opened at its last row: before its rows rendered it had no height
  it.each([50, 70])(
    'reaches the last row of a list as tall as its rows right after the first render (%ipx)',
    async (rowHeight) => {
      renderFirst('vdnd-virtual-content', { view: 400, fitsRows: true, rowHeight });

      show(59);

      expect(topOf(59)).toBe(400 - rowHeight);
      await settle();
      expect(topOf(59)).toBe(400 - rowHeight);
    },
  );

  // A tab opened at its last row: it was created hidden, without a height
  it.each(LISTS)('reaches the last row of %s right after it is first shown', async (kind) => {
    renderFirst(kind, { view: 400, hidden: true, rowHeight: 70 });
    await settle();

    fixture.nativeElement.style.display = '';
    show(59);

    expect(topOf(59)).toBe(330);
    await settle();
    expect(topOf(59)).toBe(330);
  });

  // "Loading" above the list while it scrolls to its top, and the answer in the same frame: the
  // browser reports no other size
  it.each(LISTS)('fills %s when it is as tall as before again right after', async (kind) => {
    await render(kind, { view: 600 });
    const { view } = fixture.componentInstance;

    view.set(200);
    TestBed.tick();
    show(0);
    view.set(600);
    TestBed.tick();
    await settle();

    expect(topOf(11)).toBe(550);
  });

  // An app that keeps a row in place when the list gets another size. Its observer is older than
  // the list's, so the browser calls it first
  it.each(LISTS)('raises no error in a ResizeObserver callback (%s)', async (kind) => {
    const errors: string[] = [];
    const onError = (event: ErrorEvent): void => {
      errors.push(event.message);
      event.preventDefault();
    };
    window.addEventListener('error', onError);
    const observer = new ResizeObserver(() => scrollToIndex(30));
    await render(kind);
    observer.observe(viewOf(rowAt(0)!));

    fixture.componentInstance.view.set(400);
    await settle();
    observer.disconnect();
    window.removeEventListener('error', onError);

    expect(errors).toEqual([]);
    expect(topOf(30)).toBe(0);
    expect(topOf(37)).toBe(350);
  });

  // In a tab the user has left: it can't scroll, and its rows may hold an editor
  it.each(LISTS)('keeps the rows of %s while it is hidden', async (kind) => {
    await render(kind);
    show(30);
    await settle();
    const row = rowAt(30);
    fixture.nativeElement.style.display = 'none';
    await settle();

    show(0);
    await settle();

    expect(row).not.toBeNull();
    expect(rowAt(30)).toBe(row);
  });

  // The browser reports the size of the list after the app's animation frame, and then paints
  it('shows the rows scrollTo() goes to in the frame that first shows the list', async () => {
    renderFirst('vdnd-virtual-scroll', { hidden: true });
    await settle();

    const painted = await new Promise<number | null>((resolve) =>
      requestAnimationFrame(() => {
        fixture.nativeElement.style.display = '';
        fixture.componentInstance.scroll()!.scrollTo(1500);
        // Told after the list's own observer
        new ResizeObserver((_entries, observer) => {
          observer.disconnect();
          resolve(topOf(30));
        }).observe(fixture.nativeElement);
      }),
    );

    expect(painted).toBe(0);
  });

  it.each(LISTS)('goes by fractional heights in %s', async (kind) => {
    await render(kind, { rowHeight: 60.5 });

    scrollToIndex(30);
    await settle();

    // Browsers scroll by whole pixels
    expect(Math.abs(topOf(30)!)).toBeLessThan(1);
  });

  // As Bootstrap sets it on the page, and some apps on everything
  it.each(LISTS)('does not wait for %s to scroll smoothly', async (kind) => {
    await render(kind);
    viewOf(rowAt(0)!).style.scrollBehavior = 'smooth';

    show(30);

    expect(topOf(30)).toBe(0);
  });

  it.each(
    LISTS.flatMap((kind) =>
      ['an effect', 'ngOnInit', 'ngAfterViewInit'].map((when) => [when, kind] as const),
    ),
  )('called in %s before %s has rendered, scrolls after that', async (when, kind) => {
    scrollsIn = when;

    await render(kind, { rowHeight: 60 });

    expect(topOf(30)).toBe(0);
  });

  // A render hook of a service or of a component next to the list runs before the list's own
  it.each(
    LISTS.flatMap((kind) =>
      ['its first rows', 'other rows', 'another height'].map((change) => [kind, change] as const),
    ),
  )('goes where the last call says (%s with %s)', async (kind, change) => {
    if (change !== 'its first rows') await render(kind);
    scrollsIn = 'an effect';

    afterNextRender(() => scrollToIndex(50), { injector: TestBed.inject(Injector) });
    if (change === 'its first rows') renderFirst(kind);
    const lists = fixture.componentInstance;
    if (change === 'other rows') lists.rows.update((rows) => ['new', ...rows]);
    if (change === 'another height') {
      lists.estimate.set(40);
      lists.rowHeight.set(40);
    }
    await settle();

    expect(topOf(change === 'other rows' ? 49 : 50)).toBe(0);
  });

  // A chat that goes to its newest message. vdnd-sortable-list only hands the rows on later
  it.each(
    LISTS.slice(1).flatMap((kind) => [false, true].map((measured) => [kind, measured] as const)),
  )('goes to a row that has just come in in %s (measured: %s)', async (kind, measured) => {
    await render(kind, measured ? { rowHeight: 70 } : {});
    scrollsIn = 'an effect';
    scrollsTo = 63;

    fixture.componentInstance.rows.update((rows) => [
      ...rows,
      ...['row-60', 'row-61', 'row-62', 'row-63'],
    ]);
    TestBed.tick();

    const top = measured ? 130 : 150;
    expect(topOf(63)).toBe(top);
    await settle();
    expect(topOf(63)).toBe(top);
  });

  // The user has scrolled on in between. vdnd-sortable-list only hands the rows on later
  it.each(LISTS.slice(1))('goes back to the row %s was at, with new rows', async (kind) => {
    await render(kind);
    show(30);
    await settle();
    viewOf(rowAt(30)!).scrollTop = 0;
    await settle();
    scrollsIn = 'an effect';

    fixture.componentInstance.rows.update((rows) => [...rows, 'row-60']);
    TestBed.tick();

    expect(topOf(30)).toBe(0);
  });

  // Right after the app has changed its items: the list still renders the old ones
  it.each(LISTS.flatMap((kind) => [false, true].map((measured) => [kind, measured] as const)))(
    'goes by the items %s renders next (measured: %s)',
    async (kind, measured) => {
      await render(kind, measured ? { rowHeight: 70 } : {});
      const { rows } = fixture.componentInstance;
      const rowHeight = measured ? 70 : 50;

      rows.update((ids) => [...ids, 'row-60', 'row-61', 'row-62', 'row-63']);
      show(63);
      expect(topOf(63)).toBe(200 - rowHeight);

      // Too few to stay there: the browser moves the list to its end
      rows.update((ids) => ids.slice(0, 10));
      show(8);
      expect(topOf(8)).toBe(200 - 2 * rowHeight);
      await settle();
      expect(topOf(8)).toBe(200 - 2 * rowHeight);
    },
  );

  // As a test of an app does, with fixture.detectChanges()
  it.each(LISTS)('goes to and fro between rows of %s, with a render after each', async (kind) => {
    await render(kind, { rowHeight: 70 });

    for (const index of [0, 30, 0, 30, 0, 30]) {
      show(index);

      expect(topOf(index)).toBe(0);
    }
  });

  // A chat at its newest message, which gets the next one in code that also has Angular render
  it.each(LISTS)('goes by the items %s renders later, right after a render', async (kind) => {
    await render(kind);
    show(59);

    fixture.componentInstance.rows.update((ids) => [...ids, 'row-60']);
    scrollToIndex(60);
    await settle();

    expect(topOf(60)).toBe(150);
  });

  // A chat that shows its newest message, and gets the next one as it renders
  it.each(LISTS)('goes by the items a render hook hands %s, too', async (kind) => {
    await render(kind);
    const { rows } = fixture.componentInstance;

    for (const time of ['first', 'second']) {
      rows.update((ids) => ids.slice(0, 60));
      scrollToIndex(59);
      afterNextRender(
        () => {
          rows.update((ids) => [...ids, 'row-60', 'row-61']);
          scrollToIndex(61);
        },
        { injector: fixture.debugElement.injector },
      );
      TestBed.tick();

      expect(topOf(61), time).toBe(150);
    }
  });

  it('goes by the heights of rows in a dialog that is zooming in', async () => {
    await render('vdnd-sortable-list', { rowHeight: 130 });
    fixture.nativeElement.style.transform = 'scale(0.5)';

    scrollToIndex(30);
    await settle();

    expect(topOf(30)).toBe(0);
  });

  // An app that keeps its place in the list while it makes the rows higher or lower.
  // vdnd-sortable-list only hands the height on later
  it.each(
    LISTS.slice(1).flatMap((kind) => [false, true].map((measured) => [kind, measured] as const)),
  )(
    'goes by the new height of the rows before %s renders them (measured: %s)',
    async (kind, measured) => {
      await render(kind, measured ? { rowHeight: 50 } : {});
      const lists = fixture.componentInstance;

      for (const height of [20, 90]) {
        scrollsIn = 'an effect';
        lists.estimate.set(height);
        lists.rowHeight.set(height);
        TestBed.tick();
        scrollsIn = '';

        expect(topOf(30)).toBe(0);
        await settle();
        expect(topOf(30)).toBe(0);
      }
    },
  );

  // The rows it did not measure yet have the estimated height, where the list is already
  it.each(LISTS)('shows the row of %s again when a hook asks for it in new items', async (kind) => {
    await render(kind, { rowHeight: 50 });
    show(30);
    const { rows, rowHeight } = fixture.componentInstance;
    afterRenderEffect(
      () => {
        rows();
        scrollToIndex(30);
      },
      { injector: fixture.debugElement.injector },
    );
    await settle();

    rowHeight.set(70);
    rows.set(Array.from({ length: 60 }, (_, i) => `row-${100 + i}`));
    TestBed.tick();

    expect(topOf(130)).toBe(0);
  });

  // The user switches to compact rows, or back, and the app stays at the match it found: by the
  // heights it knows, the list is there already
  it.each(
    LISTS.flatMap((kind) =>
      [
        [30, 70, 40],
        [30, 40, 70],
        [59, 40, 70],
      ].map(([index, from, to]) => [index, kind, from, to] as const),
    ),
  )(
    'shows row %i of %s again when a hook asks for it as the rows change (%i to %i)',
    async (index, kind, from, to) => {
      await render(kind, { rowHeight: from });
      show(index);
      await settle();
      const top = index === 59 ? 200 - to : 0;

      fixture.componentInstance.rowHeight.set(to);
      afterNextRender(() => scrollToIndex(index), { injector: fixture.debugElement.injector });
      TestBed.tick();

      expect(topOf(index)).toBe(top);
      await settle();
      expect(topOf(index)).toBe(top);
    },
  );

  it.each(
    OFFSET_LISTS.flatMap((kind) =>
      [
        [0, 120],
        [120, 0],
      ].map(([from, to]) => [kind, from, to] as const),
    ),
  )(
    'shows the row of %s again when a hook asks for it as what is above changes (%i to %i)',
    async (kind, from, to) => {
      await render(kind, { offset: from });
      show(30);
      await settle();

      fixture.componentInstance.offset.set(to);
      afterNextRender(() => scrollToIndex(30), { injector: fixture.debugElement.injector });
      TestBed.tick();

      expect(topOf(30)).toBe(0);
      await settle();
      expect(topOf(30)).toBe(0);
    },
  );

  // Nothing else has Angular render the list again there
  it.each(['rowHeight', 'offset'] as const)(
    'shows the row again when a hook asks for it as the %s changes, checked by hand',
    async (what) => {
      await render('vdnd-virtual-content', { rowHeight: 70 });
      show(30);
      await settle();
      const page = fixture.componentInstance;
      page.changeDetector.detach();

      page[what].set(100);
      page.changeDetector.detectChanges();
      afterNextRender(() => scrollToIndex(30), { injector: fixture.debugElement.injector });
      TestBed.tick();

      expect(topOf(30)).toBe(0);
      await settle();
      expect(topOf(30)).toBe(0);
    },
  );

  // The app goes to the chosen row whenever the rows change, and to the top for a new filter. The
  // rows it shows, measured then, move the chosen one below them
  it.each(
    LISTS.flatMap((kind) =>
      (['rows', 'row heights'] as const).map((what) => [kind, what] as const),
    ),
  )('leaves %s where a later hook scrolls it as the %s change', async (kind, what) => {
    await render(kind, { rowHeight: 70 });
    show(20);
    await settle();
    const view = viewOf(rowAt(20)!);
    const { injector } = fixture.debugElement;
    const { rows, rowHeight } = fixture.componentInstance;

    if (what === 'rows') rows.set(Array.from({ length: 60 }, (_, i) => `row-${100 + i}`));
    else rowHeight.set(40);
    afterNextRender(() => scrollToIndex(30), { injector });
    afterNextRender(() => (view.scrollTop = 0), { injector });
    TestBed.tick();
    await settle();

    expect(view.scrollTop).toBe(0);
    expect(topOf(what === 'rows' ? 100 : 0)).toBe(0);
  });

  // The app asked for the row in one render, not for whatever is there in the next
  it.each(LISTS)('leaves %s in place as its items change after a hook asked', async (kind) => {
    await render(kind, { rowHeight: 70 });
    show(30);
    await settle();
    const view = viewOf(rowAt(30)!);
    const { scrollTop } = view;
    afterNextRender(() => scrollToIndex(30), { injector: fixture.debugElement.injector });
    TestBed.tick();
    await Promise.resolve();

    // Row 15 was never in view: the list has only an estimate of its height
    fixture.componentInstance.rows.update((rows) => rows.filter((id) => id !== 'row-15'));
    await settle();

    expect(view.scrollTop).toBe(scrollTop);
  });

  // "Always show the newest message": each render asks for the same again
  it.each(
    LISTS.flatMap((kind) =>
      ['in view', 'after another row', 'scrolled on from there', 'hidden'].map(
        (state) => [kind, state] as const,
      ),
    ),
  )('called after every render, lets the page come to rest (%s, %s)', async (kind, state) => {
    await render(kind, { rowHeight: 70 });
    const view = viewOf(rowAt(0)!);
    if (state === 'hidden') fixture.nativeElement.style.display = 'none';
    afterEveryRender(
      () => {
        if (state === 'after another row') scrollToIndex(5);
        scrollToIndex(30);
        if (state === 'scrolled on from there') view.scrollTop -= 10;
      },
      { injector: fixture.debugElement.injector },
    );

    // Angular gives up with an error on a page that asks for one render after the other
    await settle();

    if (state === 'hidden') expect(view.scrollTop).toBe(0);
    else expect(topOf(30)).toBe(state === 'scrolled on from there' ? 10 : 0);
  });

  it.each(['earlyRead', 'write', 'mixedReadWrite', 'read'])(
    'lets the page come to rest when it is called in %s after every render',
    async (phase) => {
      await render('vdnd-virtual-scroll', { rowHeight: 70 });
      const view = viewOf(rowAt(0)!);
      show(10);
      const show30 = (): void => {
        scrollToIndex(5);
        scrollToIndex(30);
        view.scrollTop -= 10;
      };
      afterEveryRender({ [phase]: show30 }, { injector: TestBed.inject(Injector) });

      await settle();

      expect(topOf(30)).toBe(10);
    },
  );

  it.each(LISTS)('has a page that asks for the row %s shows rendered once', async (kind) => {
    await render(kind, { rowHeight: 70 });
    const askAgain = vi.fn(() => scrollToIndex(59));
    afterEveryRender(askAgain, { injector: fixture.debugElement.injector });
    await settle();
    askAgain.mockClear();

    // Something else on the page
    afterNextRender(() => undefined, { injector: TestBed.inject(Injector) });
    TestBed.tick();

    expect(askAgain).toHaveBeenCalledOnce();
  });

  // The hook of a service, or of a component that shows the list later
  it.each(['earlyRead', 'write', 'mixedReadWrite', 'read'])(
    'lets the page come to rest when a hook from before the list asks for a row in %s',
    async (phase) => {
      const showLast = vi.fn(() => {
        if (fixture?.componentInstance.scroll()) scrollToIndex(59);
      });
      afterEveryRender({ [phase]: showLast }, { injector: TestBed.inject(Injector) });
      await render('vdnd-virtual-scroll', { rowHeight: 70 });
      expect(topOf(59)).toBe(130);
      showLast.mockClear();

      afterNextRender(() => undefined, { injector: TestBed.inject(Injector) });
      TestBed.tick();

      expect(showLast).toHaveBeenCalledOnce();
      expect(topOf(59)).toBe(130);
    },
  );

  // Two logs that show their newest line, and a click in one of them
  it.each(LISTS)('lets a page with two of %s come to rest, too', async (kind) => {
    await render(kind);
    const other = fixture.componentInstance;
    await render(kind);
    const showLast = (): void => {
      other.list().scrollToIndex(59);
      scrollToIndex(59);
    };
    afterEveryRender(showLast, { injector: TestBed.inject(Injector) });
    await settle();

    other.list().scrollToIndex(5);
    await settle();

    expect(topOf(59)).toBe(150);
  });

  // An app that shows a list only in the browser, or gets its rows there, and checks itself by hand
  it.each(LISTS)('goes to a row of %s as a render hook shows the list', async (kind) => {
    scrollsIn = 'an effect';
    fixture = TestBed.createComponent(Lists);
    const { componentInstance: lists, debugElement } = fixture;
    fixture.autoDetectChanges();
    const showInHook = (change: () => void): void => {
      afterNextRender(
        () => {
          change();
          lists.changeDetector.detectChanges();
        },
        { injector: debugElement.injector },
      );
      TestBed.tick();
    };

    showInHook(() => lists.kind.set(kind));
    await settle();
    expect(topOf(30)).toBe(0);

    scrollsTo = 40;
    showInHook(() => lists.rows.update((rows) => [...rows, 'row-60']));
    await settle();
    expect(topOf(40)).toBe(0);

    show(20);
    expect(topOf(20)).toBe(0);
  });

  // Such as a ticker
  it.each(LISTS)('lets the page come to rest when each render scrolls %s on', async (kind) => {
    await render(kind);
    const view = viewOf(rowAt(0)!);
    afterEveryRender(() => (view.scrollTop += 1), { injector: fixture.debugElement.injector });

    show(30);

    expect(view.scrollTop).toBeGreaterThan(1500);
    expect(topOf(31)).not.toBeNull();
  });

  it.each(LISTS)('called in an effect, runs again only for what it reads (%s)', async (kind) => {
    await render(kind, { rowHeight: 60 });
    const target = signal(30);
    effect(() => scrollToIndex(target()), { injector: fixture.debugElement.injector });
    await settle();
    expect(topOf(30)).toBe(0);

    // The user scrolls away, and rows with other heights come in
    const view = viewOf(rowAt(30)!);
    view.scrollTop = 600;
    await settle();

    expect(view.scrollTop).toBe(600);
  });

  it('leaves scrollTo() of the container out of what an effect reads, too', async () => {
    await render('vdndScrollable');
    const target = signal(1500);
    const container = fixture.componentInstance.containers().at(-1)!;
    effect(() => container.scrollTo({ top: target() }), {
      injector: fixture.debugElement.injector,
    });
    await settle();
    expect(topOf(30)).toBe(0);

    container.nativeElement.scrollTop = 600;
    fixture.componentInstance.view.set(300);
    await settle();

    expect(topOf(12)).toBe(0);
  });

  // More of the lower rows fit in than estimated: row-47 comes in once the others are measured
  it.each(
    LISTS.flatMap((kind) =>
      [
        [50, 'row-40'],
        [70, 'row-40'],
        [30, 'row-47'],
      ].map(([rowHeight, row]) => [kind, rowHeight as number, row] as const),
    ),
  )(
    'can be called by a row while %s renders it (rows of %ipx, not 50, by %s)',
    async (kind, rowHeight, row) => {
      await render(kind, { rowHeight });
      onRow = (id) => {
        if (id !== row) return;
        onRow = () => undefined;
        scrollToIndex(10);
      };

      scrollToIndex(38);
      await settle();

      expect(topOf(10)).toBe(0);
      expect(rowIds()).toEqual(rowIds().map((_, i) => `row-${7 + i}`));
    },
  );

  describe('in a page of two lists', () => {
    let page: ComponentFixture<ListsOfOnePage>;

    beforeEach(() => {
      page = TestBed.createComponent(ListsOfOnePage);
    });

    afterEach(() => page.destroy());

    const shown = (): string[] => {
      const view = page.nativeElement.querySelector('.vdnd-scrollable').getBoundingClientRect();
      const rows = page.nativeElement.querySelectorAll('[data-row]') as NodeListOf<HTMLElement>;
      return Array.from(rows)
        .filter((row) => {
          const { top, bottom } = row.getBoundingClientRect();
          return bottom > view.top && top < view.bottom;
        })
        .map((row) => row.dataset['row']!);
    };

    it('has the rows of both there after the next render', async () => {
      page.autoDetectChanges();
      await settle();
      const [first, second] = page.componentInstance.lists();

      second.scrollToIndex(30);
      TestBed.tick();
      expect(shown()).toEqual(['second-30', 'second-31', 'second-32', 'second-33']);

      first.scrollToIndex(58);
      TestBed.tick();
      expect(shown()).toEqual(['first-58', 'first-59', 'second-0', 'second-1']);
    });

    // "Move to Done": what is above that list gets shorter
    it('goes to a row moved in from the list above', async () => {
      page.autoDetectChanges();
      await settle();
      const { first, second, lists } = page.componentInstance;

      first.update((ids) => ids.filter((id) => id !== 'first-1'));
      second.update((ids) => [...ids.slice(0, 10), 'first-1', ...ids.slice(10)]);
      lists()[1].scrollToIndex(10);
      TestBed.tick();

      expect(shown()).toEqual(['first-1', 'second-10', 'second-11', 'second-12']);
    });

    it('goes where the last call says, in whichever list', async () => {
      page.autoDetectChanges();
      await settle();
      const { first, second, lists } = page.componentInstance;

      first.update((ids) => [...ids, 'first-60']);
      second.update((ids) => [...ids, 'second-60']);
      lists()[1].scrollToIndex(60);
      lists()[0].scrollToIndex(30);
      TestBed.tick();
      expect(shown()).toEqual(['first-30', 'first-31', 'first-32', 'first-33']);

      first.update((ids) => ids.slice(1));
      lists()[0].scrollToIndex(40);
      lists()[1].scrollToIndex(20);
      TestBed.tick();
      expect(shown()).toEqual(['second-20', 'second-21', 'second-22', 'second-23']);
    });

    it('has the rows of the other one there when the app checks that by hand', async () => {
      page.componentInstance.second.set(['second-0', 'second-1']);
      page.autoDetectChanges();
      await settle();
      const [first, second] = page.componentInstance.sections();
      first.changeDetector.detach();

      second.list().scrollToIndex(0);
      await settle();

      expect(shown()).toEqual(['first-58', 'first-59', 'second-0', 'second-1']);
    });

    // Such as one that the app checks by hand, or adds to its views later
    it.each(['once', 'after every render'])(
      'waits for a page that has yet to render (called %s)',
      (when) => {
        const { changeDetector, lists } = page.componentInstance;
        const show30 = (): void => lists()[1].scrollToIndex(30);
        changeDetector.detach();
        if (when === 'once') show30();
        else afterEveryRender(show30, { injector: TestBed.inject(Injector) });
        TestBed.tick();
        expect(shown()).toEqual([]);

        changeDetector.detectChanges();
        TestBed.tick();

        expect(shown()).toEqual(['second-30', 'second-31', 'second-32', 'second-33']);
      },
    );

    it('does nothing for a page that is gone before it rendered', () => {
      const [first] = page.componentInstance.lists();
      page.destroy();

      expect(() => first.scrollToIndex(30)).not.toThrow();
    });
  });

  // An editor that shows the list from its top when it closes, as the user scrolls its row out
  describe("in a scroll container of the app's own", () => {
    let page: ComponentFixture<ListInOwnScroll>;
    let own: OwnScrollComponent;

    beforeEach(() => {
      page = TestBed.createComponent(ListInOwnScroll);
      own = page.componentInstance.scroll();
    });

    afterEach(() => page.destroy());

    const isShown = (index: number): boolean => {
      const row = page.nativeElement.querySelector(`[data-row="row-${index}"]`);
      const top = row && row.getBoundingClientRect().top;
      return top === own.nativeElement.getBoundingClientRect().top;
    };

    it('goes to a row before it has its element', async () => {
      page.componentInstance.first = () => page.componentInstance.list().scrollToIndex(30);
      page.autoDetectChanges();
      await settle();

      expect(isShown(30)).toBe(true);
    });

    it.each(['told', 'at once', 'later'])('goes to a new row (scrolls: %s)', async (way) => {
      page.autoDetectChanges();
      await settle();
      own.way = way;
      const { rows, list } = page.componentInstance;

      rows.update((ids) => [...ids, 'row-60', 'row-61', 'row-62', 'row-63']);
      list().scrollToIndex(60);
      await settle();

      expect(isShown(60)).toBe(true);
    });

    it('has the row there after the next render once scrollTo() has told its position', async () => {
      page.autoDetectChanges();
      await settle();
      own.way = 'told';

      page.componentInstance.list().scrollToIndex(30);
      TestBed.tick();

      expect(isShown(30)).toBe(true);
    });

    it('stays where a later scroll takes it', async () => {
      page.autoDetectChanges();
      await settle();
      const { rows, list } = page.componentInstance;

      rows.update((ids) => [...ids, 'row-60', 'row-61', 'row-62', 'row-63']);
      list().scrollToIndex(60);
      own.scrollTo({ top: 500 });
      await settle();

      expect(isShown(10)).toBe(true);
    });
  });

  it.each(
    LISTS.flatMap((kind) =>
      ['up', 'down'].flatMap((direction) =>
        ['scrollToIndex()', 'scrollTo()'].map((call) => [kind, direction, call] as const),
      ),
    ).filter(([kind, , call]) => call === 'scrollToIndex()' || kind !== 'vdnd-sortable-list'),
  )('goes where a row that leaves %s sends it (scrolled %s, by %s)', async (kind, way, call) => {
    await render(kind);
    show(30);
    const view = viewOf(rowAt(30)!);
    const leaving = way === 'up' ? rowIds().at(-1)! : rowIds()[0];
    const lists = fixture.componentInstance;
    lists.editing.set(leaving);
    TestBed.tick();
    const close = vi.fn(() => {
      if (call === 'scrollToIndex()') scrollToIndex(0);
      else lists.scrollTo(0);
    });
    onRowGone = (id) => {
      if (id === `editor of ${leaving}`) close();
    };

    view.scrollTop += way === 'up' ? -100 : 100;
    await settle();

    expect(close).toHaveBeenCalledOnce();
    expect(topOf(0)).toBe(0);
    expect(rowIds()).toEqual(rowIds().map((_, i) => `row-${i}`));
    // And the list lives on
    view.scrollTop = 1500;
    await settle();
    expect(topOf(30)).toBe(0);
    expect(rowIds()).toEqual(rowIds().map((_, i) => `row-${27 + i}`));
  });

  // "Save and edit the next one": the editor that closes scrolls the list while Angular checks
  // the rows, and those after it are still to come
  it.each(LISTS)('leaves no row of %s out when one scrolls it as it changes', async (kind) => {
    await render(kind);
    show(30);
    const { editing } = fixture.componentInstance;
    editing.set('row-31');
    TestBed.tick();
    onRowGone = (id) => {
      if (id === 'editor of row-31') scrollToIndex(32);
    };

    editing.set('row-32');
    await settle();

    expect(topOf(32)).toBe(0);
    expect(rowAt(32)!.querySelector('input')).not.toBeNull();
  });

  // The user leaves the page with an editor open. Angular is destroying the rows when it closes:
  // it would never destroy those that render then, or what is below the list
  it.each(
    LISTS.flatMap((kind) =>
      ['the first row', 'an editor in the first row', 'an editor in the last row'].map(
        (caller) => [caller, kind] as const,
      ),
    ),
  )('can be called by %s of %s while its page is destroyed', async (caller, kind) => {
    await render(kind);
    show(30);
    const rows = rowIds();
    const row = caller.includes('last') ? rows.at(-1)! : rows[0];
    fixture.componentInstance.editing.set(row);
    TestBed.tick();
    const rendered: string[] = [];
    onRow = (id) => rendered.push(id);
    const destroyed: string[] = [];
    onRowGone = (id) => {
      destroyed.push(id);
      if (id === (caller.includes('editor') ? `editor of ${row}` : row)) scrollToIndex(0);
    };

    fixture.destroy();

    expect(rendered).toEqual([]);
    expect(destroyed.sort()).toEqual([...rows, `editor of ${row}`, 'below the list'].sort());
  });

  it.each(LISTS)('renders nothing in %s once its page is gone', async (kind) => {
    await render(kind);
    const list = fixture.componentInstance.list();
    const rendered: string[] = [];
    onRow = (id) => rendered.push(id);

    list.scrollToIndex(20);
    list.scrollToIndex(30);
    fixture.destroy();
    TestBed.tick();
    list.scrollToIndex(40);
    TestBed.tick();

    expect(rendered).toEqual([]);
  });

  it.each(LISTS)('has Angular render nothing for %s once its page is gone', async (kind) => {
    await render(kind);
    const list = fixture.componentInstance.list();
    show(10);
    fixture.destroy();
    const onRender = vi.fn();
    afterEveryRender(onRender, { injector: TestBed.inject(Injector) });
    TestBed.tick();
    onRender.mockClear();

    list.scrollToIndex(40);
    TestBed.tick();

    expect(onRender).not.toHaveBeenCalled();
  });

  // Such as a micro frontend that leaves with an editor open
  it.each(LISTS)('can be called by a row of %s while its app is destroyed', async (kind) => {
    const element = document.body.appendChild(document.createElement('ng-component'));
    const app = await bootstrapApplication(Lists);
    const lists: Lists = app.components[0].instance;
    lists.kind.set(kind);
    lists.editing.set('row-0');
    app.tick();
    const destroyed: string[] = [];
    onRowGone = (id) => {
      destroyed.push(id);
      if (id === 'editor of row-0') lists.list().scrollToIndex(30);
    };

    app.destroy();
    element.remove();

    expect(destroyed).toContain('editor of row-0');
    expect(destroyed).toContain('below the list');
  });
});
