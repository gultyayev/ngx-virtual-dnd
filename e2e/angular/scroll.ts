import {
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
  input,
  OnChanges,
  OnDestroy,
  OnInit,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { VdndVirtualContent } from '../../projects/ngx-virtual-dnd/src/lib/components/virtual-content.component';
import { VdndSortableList } from '../../projects/ngx-virtual-dnd/src/lib/components/virtual-sortable-list.component';
import { VdndVirtualViewport } from '../../projects/ngx-virtual-dnd/src/lib/components/virtual-viewport.component';
import { VdndContentHeader } from '../../projects/ngx-virtual-dnd/src/lib/directives/content-header.directive';
import { VdndDroppable } from '../../projects/ngx-virtual-dnd/src/lib/directives/droppable.directive';
import { VdndScrollable } from '../../projects/ngx-virtual-dnd/src/lib/directives/scrollable.directive';
import { VdndVirtualFor } from '../../projects/ngx-virtual-dnd/src/lib/directives/virtual-for.directive';

import {
  VDND_SCROLL_CONTAINER,
  type VdndScrollContainer,
} from '../../projects/ngx-virtual-dnd/src/lib/tokens/scroll-container.token';
import { VdndGroup } from '../../projects/ngx-virtual-dnd/src/lib/directives/droppable-group.directive';

// Each Playwright test starts in a fresh document. Hooks can run before a list is mounted.
const state = {
  onRow: (() => undefined) as (id: string) => void,
  onRowGone: (() => undefined) as (id: string) => void,
  rowHooks: null as Map<Element, { hook?: unknown; effect?: unknown }> | null,
  scrollsIn: '',
  scrollsTo: 30,
  thenDoes: (): void => undefined,
  fixture: undefined as ComponentFixture<Lists> | undefined,
};
@Directive({ selector: '[appRow]' })
class RowDirective implements OnChanges, OnDestroy {
  readonly appRow = input('');

  constructor() {
    if (!state.rowHooks) return;
    const handed: { hook?: unknown; effect?: unknown } = {};
    state.rowHooks.set(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement, handed);
    afterNextRender({ earlyRead: () => 'read', write: (value) => void (handed.hook = value) });
    afterRenderEffect({
      earlyRead: () => 'read',
      write: (value) => void (handed.effect = value()),
    });
  }

  ngOnChanges(): void {
    state.onRow(this.appRow());
  }

  ngOnDestroy(): void {
    state.onRowGone(this.appRow());
  }
}

/** What a row shows: an editor, while it is open */
@Component({
  selector: 'app-test-editor',
  template: `
    @if (isOpen()) {
      <input data-editor [appRow]="'editor of ' + row()" />
    }
  `,
  imports: [RowDirective],
})
class EditorComponent {
  readonly row = input.required<string>();
  readonly isOpen = input(false);
}

/** Scrolls the list on its element before that list has rendered (its new rows or height, too) */
@Directive({ selector: '[appEarly]' })
class EarlyDirective implements OnInit, AfterViewInit {
  /** The estimated height of the rows, and the rows */
  readonly appEarly = input.required<readonly unknown[]>();
  readonly #list = inject(VdndSortableList, { optional: true, self: true });
  protected readonly virtualFor = contentChild(VdndVirtualFor);

  constructor() {
    effect(() => {
      this.appEarly();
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
    if (state.scrollsIn !== when) return;
    (this.#list ?? this.virtualFor()!).scrollToIndex(state.scrollsTo);
    state.thenDoes();
  }
}

/** 60 rows, of which 200px show at once, in each virtual list */
@Component({
  template: `
    <ng-template #row let-id>
      <div class="row" [appRow]="id" [attr.data-row]="id" [style.height.px]="rowHeight()">
        <app-test-editor [row]="id" [isOpen]="editing() === id" />
      </div>
    </ng-template>
    <!-- A page around the list, with a header of its own -->
    <div data-scroll vdndScrollable style="height: 500px; overflow: auto" [scrollInsetTop]="30">
      @switch (kind()) {
        @case ('vdnd-sortable-list') {
          <vdnd-sortable-list
            [appEarly]="[estimate(), rows()]"
            droppableId="list"
            vdndGroup="g"
            [items]="rows()"
            [itemHeight]="estimate()"
            [dynamicItemHeight]="measured()"
            [style.height.px]="view()"
            [scrollInsetTop]="covered()"
            [itemIdFn]="idOf"
            [itemTemplate]="row"
          />
        }
        @case ('vdnd-virtual-viewport') {
          <vdnd-virtual-viewport
            [appEarly]="[estimate(), rows()]"
            [style.height.px]="view()"
            [itemHeight]="estimate()"
            [dynamicItemHeight]="measured()"
            [contentOffset]="offset()"
            [scrollInsetTop]="covered()"
          >
            <ng-container *vdndVirtualFor="let id of rows(); itemIdFn: idOf; droppableId: 'list'">
              <div class="row" [appRow]="id" [attr.data-row]="id" [style.height.px]="rowHeight()">
                <app-test-editor [row]="id" [isOpen]="editing() === id" />
              </div>
            </ng-container>
          </vdnd-virtual-viewport>
        }
        @case ('vdnd-virtual-content') {
          <div
            data-scroll
            vdndScrollable
            style="overflow: auto"
            [style.height.px]="fitsRows() ? null : view()"
            [style.max-height.px]="view()"
            [scrollInsetTop]="covered()"
          >
            <!-- Clipped, as a card with round corners -->
            <vdnd-virtual-content
              [appEarly]="[estimate(), rows()]"
              style="overflow: hidden"
              [itemHeight]="estimate()"
              [dynamicItemHeight]="measured()"
            >
              <div vdndContentHeader [style.height.px]="offset()"></div>
              <ng-container *vdndVirtualFor="let id of rows(); itemIdFn: idOf; droppableId: 'list'">
                <div class="row" [appRow]="id" [attr.data-row]="id" [style.height.px]="rowHeight()">
                  <app-test-editor [row]="id" [isOpen]="editing() === id" />
                </div>
              </ng-container>
            </vdnd-virtual-content>
          </div>
        }
        @case ('vdndScrollable') {
          <div
            data-scroll
            vdndScrollable
            vdndDroppable="list"
            vdndGroup="g"
            [appEarly]="[estimate(), rows()]"
            style="overflow: auto"
            [style.height.px]="view()"
            [scrollInsetTop]="covered()"
          >
            <ng-container
              *vdndVirtualFor="
                let id of rows();
                itemIdFn: idOf;
                itemHeight: estimate();
                dynamicItemHeight: measured()
              "
            >
              <div class="row" [appRow]="id" [attr.data-row]="id" [style.height.px]="rowHeight()">
                <app-test-editor [row]="id" [isOpen]="editing() === id" />
              </div>
            </ng-container>
          </div>
        }
      }
    </div>
    @if (kind()) {
      <p appRow="below the list"></p>
    }
  `,
  imports: [
    VdndContentHeader,
    VdndDroppable,
    EarlyDirective,
    EditorComponent,
    RowDirective,
    VdndScrollable,
    VdndVirtualContent,
    VdndVirtualFor,
    VdndSortableList,
    VdndVirtualViewport,
    VdndGroup,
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
  readonly changeDetector = inject(ChangeDetectorRef);

  private readonly sortable = viewChild(VdndSortableList);
  private readonly virtualFor = viewChild(VdndVirtualFor);
  private readonly viewport = viewChild(VdndVirtualViewport);
  private readonly content = viewChild(VdndVirtualContent);
  readonly containers = viewChildren(VdndScrollable);
  readonly droppable = viewChild(VdndDroppable);
  readonly list = computed(() => this.sortable() ?? this.virtualFor()!);

  /** Scroll with the method of what scrolls the list. */
  scrollTo(top: number): void {
    const container = this.sortable() ?? this.viewport() ?? this.content();
    (container ?? this.containers().at(-1)!).scrollTo({ top });
  }

  /** As scrollTo(), but by a distance. A vdnd-virtual-content leaves that to what scrolls it. */
  scrollBy(delta: number): void {
    (this.sortable() ?? this.viewport() ?? this.containers().at(-1)!).scrollBy(delta);
  }
}

/** A list in a page that scrolls, `offset` px down that page */
@Component({
  selector: 'app-test-section',
  template: `
    <vdnd-virtual-content [itemHeight]="50" [contentOffset]="offset()">
      <div
        *vdndVirtualFor="let id of rows(); itemIdFn: itemId"
        style="height: 50px"
        [attr.data-row]="id"
      ></div>
    </vdnd-virtual-content>
  `,
  styles: ':host { display: block }',
  imports: [VdndVirtualContent, VdndVirtualFor],
})
class SectionComponent {
  readonly rows = input.required<string[]>();
  readonly offset = input(0);
  readonly itemId = (id: string): string => id;
  readonly list = viewChild.required(VdndVirtualFor);
  readonly changeDetector = inject(ChangeDetectorRef);
}

/** Two lists of 60 rows, one below the other in the element that scrolls */
@Component({
  template: `
    <div data-scroll vdndScrollable style="height: 200px; overflow: auto">
      <app-test-section [rows]="first()" />
      <app-test-section [rows]="second()" [offset]="first().length * 50" />
    </div>
  `,
  imports: [VdndScrollable, SectionComponent],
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
  selector: 'app-test-own-scroll',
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
    <app-test-own-scroll>
      <ng-container *vdndVirtualFor="let id of rows(); itemIdFn: itemId; itemHeight: 50">
        <div class="row" style="height: 50px" [attr.data-row]="id"></div>
      </ng-container>
    </app-test-own-scroll>
  `,
  imports: [OwnScrollComponent, VdndVirtualFor],
})
class ListInOwnScroll {
  readonly rows = signal(Array.from({ length: 60 }, (_, i) => `row-${i}`));
  readonly itemId = (id: string): string => id;
  readonly list = viewChild.required(VdndVirtualFor);
  readonly scroll = viewChild.required(OwnScrollComponent);
  first: (() => void) | null = null;

  constructor() {
    // Before the list renders
    effect(() => this.first?.());
  }
}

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
  state.fixture = TestBed.createComponent(Lists);
  const lists = state.fixture!.componentInstance;
  lists.kind.set(kind);
  lists.view.set(options.view ?? 200);
  lists.fitsRows.set(options.fitsRows ?? false);
  lists.covered.set(options.covered ?? 0);
  lists.offset.set(options.offset ?? 0);
  lists.measured.set(options.rowHeight !== undefined);
  lists.rowHeight.set(options.rowHeight ?? 50);
  if (options.hidden) state.fixture!.nativeElement.style.display = 'none';
  state.fixture!.autoDetectChanges();
};

const render = async (...args: Parameters<typeof renderFirst>): Promise<void> => {
  renderFirst(...args);
  await settle();
};

const scrollToIndex = (index: number): void =>
  state.fixture!.componentInstance.list().scrollToIndex(index);

/** Scroll to a row, and render as Angular does right after. */
const show = (index: number): void => {
  scrollToIndex(index);
  TestBed.tick();
};

const viewOf = (row: Element): HTMLElement =>
  row.closest('[data-virtual-viewport], [data-scroll]')!;

const rowAt = (index: number): Element | null =>
  state.fixture!.nativeElement.querySelector(`[data-row="row-${index}"]`);

/** The rendered rows, in their order on the page. */
const rowIds = (): string[] =>
  Array.from(
    state.fixture!.nativeElement.querySelectorAll('[data-row]') as NodeListOf<HTMLElement>,
    (row) => row.dataset['row']!,
  );

/** Where a row is below the top edge of its list's view, or null while it isn't rendered. */
const topOf = (index: number): number | null => {
  const row = rowAt(index);
  return row && row.getBoundingClientRect().top - viewOf(row).getBoundingClientRect().top;
};

function twoLists() {
  const page = TestBed.createComponent(ListsOfOnePage);
  const shown = (): string[] => {
    const view = page.nativeElement.querySelector('[data-scroll]').getBoundingClientRect();
    const rows = page.nativeElement.querySelectorAll('[data-row]') as NodeListOf<HTMLElement>;
    return Array.from(rows)
      .filter((row) => {
        const { top, bottom } = row.getBoundingClientRect();
        return bottom > view.top && top < view.bottom;
      })
      .map((row) => row.dataset['row']!);
  };

  return { page, shown };
}
function ownScroll() {
  const page = TestBed.createComponent(ListInOwnScroll);
  const own = page.componentInstance.scroll();
  const isShown = (index: number): boolean => {
    const row = page.nativeElement.querySelector(`[data-row="row-${index}"]`);
    const top = row && row.getBoundingClientRect().top;
    return top === own.nativeElement.getBoundingClientRect().top;
  };

  return { page, own, isShown };
}
export const scroll = {
  state,
  renderFirst,
  render,
  scrollToIndex,
  show,
  viewOf,
  rowAt,
  rowIds,
  topOf,
  settle,
  Lists,
  twoLists,
  ownScroll,
};
