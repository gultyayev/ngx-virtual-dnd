import {
  afterNextRender,
  AfterViewInit,
  Component,
  computed,
  contentChild,
  Directive,
  effect,
  inject,
  Injector,
  input,
  OnChanges,
  OnInit,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { VirtualContentComponent } from '../components/virtual-content.component';
import { VirtualScrollContainerComponent } from '../components/virtual-scroll-container.component';
import { VirtualSortableListComponent } from '../components/virtual-sortable-list.component';
import { VirtualViewportComponent } from '../components/virtual-viewport.component';
import { ContentHeaderDirective } from '../directives/content-header.directive';
import { ScrollableDirective } from '../directives/scrollable.directive';
import { VirtualForDirective } from '../directives/virtual-for.directive';

const LISTS = [
  'vdnd-sortable-list',
  'vdnd-virtual-scroll',
  'vdnd-virtual-viewport',
  'vdnd-virtual-content',
  'vdndScrollable',
];

/** Called with each row a list comes to show, while it renders it */
let onRow: (id: string) => void = () => undefined;

@Directive({ selector: '[vdndRow]' })
class RowDirective implements OnChanges {
  readonly vdndRow = input.required<string>();

  ngOnChanges(): void {
    onRow(this.vdndRow());
  }
}

/** When EarlyDirective scrolls, if it does, and to which row */
let scrollsIn = '';
let scrollsTo = 30;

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
    if (scrollsIn === when) (this.#list ?? this.virtualFor()!).scrollToIndex(scrollsTo);
  }
}

/** 60 rows, of which 200px show at once, in each virtual list */
@Component({
  template: `
    <ng-template #row let-id>
      <div class="row" [vdndRow]="id" [attr.data-row]="id" [style.height.px]="rowHeight()"></div>
    </ng-template>
    <!-- A page around the list, with a header of its own -->
    <div vdndScrollable style="height: 500px; overflow: auto" [scrollInsetTop]="30">
      @switch (kind()) {
        @case ('vdnd-sortable-list') {
          <vdnd-sortable-list
            [vdndEarly]="[estimate(), rows()]"
            droppableId="list"
            group="g"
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
            [items]="rows()"
            [itemHeight]="estimate()"
            [dynamicItemHeight]="measured()"
            [containerHeight]="view()"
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
            <ng-container *vdndVirtualFor="let id of rows(); trackBy: trackBy">
              <div
                class="row"
                [vdndRow]="id"
                [attr.data-row]="id"
                [style.height.px]="rowHeight()"
              ></div>
            </ng-container>
          </vdnd-virtual-viewport>
        }
        @case ('vdnd-virtual-content') {
          <div
            vdndScrollable
            style="overflow: auto"
            [style.height.px]="view()"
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
              <ng-container *vdndVirtualFor="let id of rows(); trackBy: trackBy">
                <div
                  class="row"
                  [vdndRow]="id"
                  [attr.data-row]="id"
                  [style.height.px]="rowHeight()"
                ></div>
              </ng-container>
            </vdnd-virtual-content>
          </div>
        }
        @case ('vdndScrollable') {
          <div
            vdndScrollable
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
              <div
                class="row"
                [vdndRow]="id"
                [attr.data-row]="id"
                [style.height.px]="rowHeight()"
              ></div>
            </ng-container>
          </div>
        }
      }
    </div>
  `,
  imports: [
    ContentHeaderDirective,
    EarlyDirective,
    RowDirective,
    ScrollableDirective,
    VirtualContentComponent,
    VirtualForDirective,
    VirtualScrollContainerComponent,
    VirtualSortableListComponent,
    VirtualViewportComponent,
  ],
})
class Lists {
  readonly kind = signal('');
  readonly rows = signal(Array.from({ length: 60 }, (_, i) => `row-${i}`));
  readonly view = signal(200);
  readonly covered = signal(0);
  readonly offset = signal(0);
  readonly measured = signal(false);
  readonly estimate = signal(50);
  readonly rowHeight = signal(50);
  readonly idOf = (id: string): string => id;
  readonly trackBy = (_index: number, id: string): string => id;

  private readonly sortable = viewChild(VirtualSortableListComponent);
  private readonly scroll = viewChild(VirtualScrollContainerComponent);
  private readonly virtualFor = viewChild(VirtualForDirective);
  readonly containers = viewChildren(ScrollableDirective);
  readonly list = computed(() => this.sortable() ?? this.scroll() ?? this.virtualFor()!);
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
    options: { view?: number; covered?: number; offset?: number; rowHeight?: number } = {},
  ): void => {
    fixture = TestBed.createComponent(Lists);
    const lists = fixture.componentInstance;
    lists.kind.set(kind);
    lists.view.set(options.view ?? 200);
    lists.covered.set(options.covered ?? 0);
    lists.offset.set(options.offset ?? 0);
    lists.measured.set(options.rowHeight !== undefined);
    lists.rowHeight.set(options.rowHeight ?? 50);
    fixture.autoDetectChanges();
  };

  const render = async (...args: Parameters<typeof renderFirst>): Promise<void> => {
    renderFirst(...args);
    await settle();
  };

  const scrollToIndex = (index: number): void =>
    fixture.componentInstance.list().scrollToIndex(index);

  const viewOf = (row: Element): HTMLElement =>
    row.closest('.vdnd-virtual-scroll, .vdnd-virtual-viewport, .vdnd-scrollable')!;

  const rowAt = (index: number): Element | null =>
    fixture.nativeElement.querySelector(`[data-row="row-${index}"]`);

  /** Where a row is below the top edge of its list's view, or null while it isn't rendered. */
  const topOf = (index: number): number | null => {
    const row = rowAt(index);
    return row && row.getBoundingClientRect().top - viewOf(row).getBoundingClientRect().top;
  };

  afterEach(() => {
    onRow = () => undefined;
    scrollsIn = '';
    scrollsTo = 30;
    fixture.destroy();
  });

  it.each(LISTS)('brings a row %s did not render to its top, rendered', async (kind) => {
    await render(kind);
    expect(topOf(30)).toBeNull();

    scrollToIndex(30);

    expect(topOf(30)).toBe(0);
    expect(topOf(33)).toBe(150);
  });

  it.each(LISTS)('brings a row of %s below what covers its top', async (kind) => {
    await render(kind, { covered: 40 });

    scrollToIndex(30);

    expect(topOf(30)).toBe(40);
  });

  it.each(['vdnd-virtual-viewport', 'vdnd-virtual-content'])(
    'counts what is above the rows of %s',
    async (kind) => {
      await render(kind, { covered: 40, offset: 120 });

      scrollToIndex(30);

      expect(topOf(30)).toBe(40);
    },
  );

  it.each(LISTS)('goes no further than the ends of %s', async (kind) => {
    await render(kind);

    scrollToIndex(59);
    expect(topOf(59)).toBe(150);

    scrollToIndex(0);
    expect(topOf(0)).toBe(0);
  });

  // The rows rendered above the target turn out taller or shorter than estimated
  it.each(LISTS.flatMap((kind) => [130, 30].map((rowHeight) => [kind, rowHeight] as const)))(
    'goes by the heights the rows of %s have (%ipx, not 50)',
    async (kind, rowHeight) => {
      await render(kind, { rowHeight });

      scrollToIndex(30);
      expect(topOf(30)).toBe(0);
      await settle();
      expect(topOf(30)).toBe(0);

      scrollToIndex(59);
      await settle();
      expect(topOf(59)).toBe(200 - rowHeight);
    },
  );

  // Measured, the rows make the list longer: it scrolls on to where it ended before
  it.each(LISTS)('brings a row near the end of %s to its top', async (kind) => {
    await render(kind, { view: 600, rowHeight: 200 });

    scrollToIndex(55);
    expect(topOf(55)).toBe(0);
    await settle();

    expect(topOf(55)).toBe(0);
  });

  // The first call measures rows, which make the list longer
  it.each(LISTS)('reaches the last row of %s right after going to another', async (kind) => {
    await render(kind, { view: 300, rowHeight: 200 });

    scrollToIndex(30);
    scrollToIndex(59);

    expect(topOf(59)).toBe(100);
    await settle();
    expect(topOf(59)).toBe(100);
  });

  // The rows it rendered first are still to be measured, as those of new items are
  it.each(LISTS)('reaches the last row of %s right after the first render', async (kind) => {
    renderFirst(kind, { view: 300, rowHeight: 200 });

    scrollToIndex(59);
    await settle();

    expect(topOf(59)).toBe(100);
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

    scrollToIndex(30);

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
    await settle();

    expect(topOf(12)).toBe(0);
  });

  it.each(LISTS)('can be called by a row while %s renders it', async (kind) => {
    await render(kind);
    onRow = (id) => {
      if (id === 'row-40') scrollToIndex(10);
    };

    scrollToIndex(38);
    await settle();

    expect(topOf(10)).toBe(0);
    const ids = Array.from(
      fixture.nativeElement.querySelectorAll('[data-row]') as NodeListOf<HTMLElement>,
      (row) => row.dataset['row'],
    );
    expect(ids).toEqual(Array.from({ length: ids.length }, (_, i) => `row-${7 + i}`));
  });
});
