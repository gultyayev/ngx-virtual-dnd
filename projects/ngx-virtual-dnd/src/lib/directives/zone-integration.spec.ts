// Loads zone.js for this file only (each spec file has its own environment): the library runs
// its drag listeners outside Angular's zone, which only matters in an app that uses zone.js.
import 'zone.js';
import {
  afterEveryRender,
  Component,
  computed,
  Directive,
  DoCheck,
  EnvironmentInjector,
  input,
  NgZone,
  provideZoneChangeDetection,
  signal,
  viewChild,
} from '@angular/core';
import { ComponentFixtureAutoDetect, TestBed } from '@angular/core/testing';
import { VdndDraggable } from './draggable.directive';
import { VdndDroppable } from './droppable.directive';
import { VdndContentHeader } from './content-header.directive';
import { VdndScrollable } from './scrollable.directive';
import { VdndVirtualFor } from './virtual-for.directive';
import { VdndVirtualContent } from '../components/virtual-content.component';
import { DragSchedulerService } from '../services/drag-scheduler.service';
import { DragStateService } from '../services/drag-state.service';
import { VDND_SCROLL_CONTAINER } from '../tokens/scroll-container.token';
import { VDND_VIRTUAL_VIEWPORT } from '../tokens/virtual-viewport.token';
import { VirtualScrollContainerComponent } from '../components/virtual-scroll-container.component';
import { VdndVirtualViewport } from '../components/virtual-viewport.component';
import { VdndGroup } from './droppable-group.directive';

declare const Zone: { root: { run<T>(fn: () => T): T } };

@Component({
  template: `
    <div vdndDroppable="list" vdndGroup="g" (itemDrop)="drops = drops + 1; record('itemDrop')">
      <div
        vdndDraggable="item-a"
        (dragStart)="record('dragStart')"
        (dragEnd)="dragEnds = dragEnds + 1; record('dragEnd')"
      >
        A
      </div>
      <div vdndDraggable="item-b">B</div>
    </div>
    <p data-testid="counts">{{ dragEnds }}/{{ drops }}</p>
  `,
  imports: [VdndDraggable, VdndDroppable, VdndGroup],
})
class ZoneHostComponent {
  // Plain fields, not signals: with zone.js only a render triggered by the zone shows them
  dragEnds = 0;
  drops = 0;
  readonly outputs: { name: string; inZone: boolean }[] = [];

  record(name: string): void {
    this.outputs.push({ name, inZone: NgZone.isInAngularZone() });
  }
}

@Component({
  template: `<div vdndDraggable="item-a" vdndGroup="g" [dragDelay]="50">A</div>`,
  imports: [VdndDraggable, VdndGroup],
})
class DelayedZoneHostComponent {}

// A consumer directive that overrides the pointer press handler and records where it ran
@Directive({ selector: '[vdndTestPressRecordingDraggable]' })
class PressRecordingDraggableDirective extends VdndDraggable {
  pressesInZone: boolean[] = [];

  protected override onPointerDown(event: MouseEvent | TouchEvent, isTouch: boolean): void {
    this.pressesInZone.push(NgZone.isInAngularZone());
    super.onPointerDown(event, isTouch);
  }
}

@Component({
  template: `<div vdndTestPressRecordingDraggable vdndDraggable="item-a" vdndGroup="g"></div>`,
  imports: [PressRecordingDraggableDirective, VdndGroup],
})
class PressRecordingHostComponent {}

interface ClickRow {
  id: string;
}

const CLICK_ROWS: ClickRow[] = Array.from({ length: 1000 }, (_, i) => ({ id: `row-${i}` }));

@Component({
  template: `
    <ng-template #row let-row>
      <button type="button" [attr.data-id]="row.id" (click)="clicks = clicks + 1">
        {{ row.id }}
      </button>
    </ng-template>
    <vdnd-virtual-scroll
      [items]="rows"
      [itemHeight]="50"
      [containerHeight]="300"
      [itemIdFn]="rowId"
      [itemTemplate]="row"
    />
    <p data-testid="clicks">{{ clicks }}</p>
  `,
  imports: [VirtualScrollContainerComponent],
})
class ScrolledRowsHostComponent implements DoCheck {
  readonly rows = CLICK_ROWS;
  readonly rowId = (row: ClickRow): string => row.id;
  readonly list = viewChild.required(VirtualScrollContainerComponent);
  // A plain field, not a signal: with zone.js only a render triggered by the zone shows it
  clicks = 0;
  checks = 0;

  ngDoCheck(): void {
    this.checks++;
  }
}

@Component({
  template: `
    <div class="scroller" vdndScrollable style="height:300px; overflow:auto">
      <ng-container *vdndVirtualFor="let row of rows; itemHeight: 50; itemIdFn: rowId">
        <button type="button" [attr.data-id]="row.id" (click)="clicks = clicks + 1">
          {{ row.id }}
        </button>
      </ng-container>
    </div>
    <p data-testid="clicks">{{ clicks }}</p>
  `,
  imports: [VdndScrollable, VdndVirtualFor],
})
class ScrolledVirtualForHostComponent implements DoCheck {
  readonly rows = CLICK_ROWS;
  readonly rowId = (row: ClickRow): string => row.id;
  readonly list = viewChild.required(VdndVirtualFor);
  clicks = 0;
  checks = 0;

  ngDoCheck(): void {
    this.checks++;
  }
}

@Component({
  template: `
    <vdnd-virtual-viewport class="scroller" [itemHeight]="50" style="height:300px">
      <ng-container *vdndVirtualFor="let row of rows; itemIdFn: rowId">
        <div style="height:50px" [attr.data-id]="row.id">{{ row.id }}</div>
      </ng-container>
    </vdnd-virtual-viewport>
  `,
  imports: [VdndVirtualFor, VdndVirtualViewport],
})
class ScrolledViewportHostComponent implements DoCheck {
  readonly rows = CLICK_ROWS;
  readonly rowId = (row: ClickRow): string => row.id;
  checks = 0;

  ngDoCheck(): void {
    this.checks++;
  }
}

/** A board whose columns scroll with the page */
@Component({
  template: `
    <div class="scroller" vdndScrollable style="display:flex; height:300px; overflow:auto">
      @for (column of ['a', 'b']; track column) {
        <vdnd-virtual-content [itemHeight]="50" style="flex:1">
          <ng-container *vdndVirtualFor="let row of rows; itemIdFn: rowId">
            <div style="height:50px" [attr.data-id]="column + '-' + row.id">{{ row.id }}</div>
          </ng-container>
        </vdnd-virtual-content>
      }
    </div>
  `,
  imports: [VdndScrollable, VdndVirtualContent, VdndVirtualFor],
})
class ScrolledBoardHostComponent implements DoCheck {
  readonly rows = CLICK_ROWS;
  readonly rowId = (row: ClickRow): string => row.id;
  checks = 0;

  ngDoCheck(): void {
    this.checks++;
  }
}

/** Shows how far its lists are scrolled */
@Component({
  template: `
    <p>{{ positions() }}</p>
    <div class="scroller" vdndScrollable style="height:300px; overflow:auto">
      <vdnd-virtual-content [itemHeight]="50">
        <div *vdndVirtualFor="let row of rows; itemIdFn: rowId" style="height:50px"></div>
      </vdnd-virtual-content>
    </div>
    <vdnd-virtual-viewport class="scroller" [itemHeight]="50" style="height:300px">
      <div *vdndVirtualFor="let row of rows; itemIdFn: rowId" style="height:50px"></div>
    </vdnd-virtual-viewport>
  `,
  imports: [VdndScrollable, VdndVirtualContent, VdndVirtualFor, VdndVirtualViewport],
})
class ShownPositionHostComponent {
  readonly rows = CLICK_ROWS;
  readonly rowId = (row: ClickRow): string => row.id;
  readonly scrollable = viewChild.required(VdndScrollable);
  readonly content = viewChild.required(VdndVirtualContent);
  readonly viewport = viewChild.required(VdndVirtualViewport);
  readonly positions = computed(() =>
    [this.scrollable(), this.content(), this.viewport()].map((list) => list.scrollTop()).join(),
  );
}

/** A scroll container that counts from below its header */
@Directive({
  selector: '[vdndTestBelowHeader]',
  providers: [{ provide: VDND_SCROLL_CONTAINER, useExisting: BelowHeaderDirective }],
})
class BelowHeaderDirective extends VdndScrollable {
  readonly headerHeight = input.required<number>({ alias: 'vdndTestBelowHeader' });

  override scrollTop(): number {
    return Math.max(0, super.scrollTop() - this.headerHeight());
  }
}

@Component({
  template: `
    <div
      class="scroller"
      [vdndTestBelowHeader]="headerHeight()"
      style="height:300px; overflow:auto; overflow-anchor:none"
    >
      <div [style.height.px]="headerHeight()"></div>
      <div style="position:relative">
        <ng-container *vdndVirtualFor="let row of rows; itemHeight: 50; itemIdFn: rowId">
          <div style="height:50px" [attr.data-id]="row.id"></div>
        </ng-container>
      </div>
    </div>
  `,
  imports: [BelowHeaderDirective, VdndVirtualFor],
})
class BelowHeaderHostComponent {
  readonly rows = CLICK_ROWS;
  readonly rowId = (row: ClickRow): string => row.id;
  readonly headerHeight = signal(400);
}

/** A list that counts from below a header of its own */
@Component({
  selector: 'vdnd-test-below-header',
  providers: [
    { provide: VDND_VIRTUAL_VIEWPORT, useExisting: BelowHeaderContentComponent },
    { provide: VDND_SCROLL_CONTAINER, useExisting: BelowHeaderContentComponent },
  ],
  template: `
    <div [style.height.px]="headerHeight()"></div>
    <div #virtualArea style="position:relative" [style.height.px]="rowsHeight()">
      <div #contentWrapper style="position:absolute; top:0; left:0; right:0"><ng-content /></div>
    </div>
  `,
})
class BelowHeaderContentComponent extends VdndVirtualContent {
  readonly headerHeight = input.required<number>();

  override scrollTop(): number {
    return Math.max(0, super.scrollTop() - this.headerHeight());
  }
}

@Component({
  template: `
    <div class="scroller" vdndScrollable style="height:300px; overflow:auto; overflow-anchor:none">
      <vdnd-test-below-header [itemHeight]="50" [headerHeight]="headerHeight()">
        <ng-container *vdndVirtualFor="let row of rows; itemIdFn: rowId">
          <div style="height:50px" [attr.data-id]="row.id"></div>
        </ng-container>
      </vdnd-test-below-header>
    </div>
  `,
  imports: [BelowHeaderContentComponent, VdndScrollable, VdndVirtualFor],
})
class BelowHeaderContentHostComponent {
  readonly rows = CLICK_ROWS;
  readonly rowId = (row: ClickRow): string => row.id;
  readonly headerHeight = signal(400);
}

/** A list in a window made larger both ways: the text of its rows wraps less often */
@Component({
  template: `
    <ng-template #row><div class="row" [style.height.px]="rowHeight()"></div></ng-template>
    @if (kind() === 'vdnd-virtual-scroll') {
      <vdnd-virtual-scroll
        class="scroller"
        [items]="rows"
        [itemHeight]="50"
        [dynamicItemHeight]="true"
        [containerHeight]="height()"
        [itemIdFn]="idOf"
        [itemTemplate]="row"
      />
    } @else {
      <vdnd-virtual-viewport
        class="scroller"
        [itemHeight]="50"
        [dynamicItemHeight]="true"
        [style.height.px]="height()"
      >
        <div
          *vdndVirtualFor="let row of rows; itemIdFn: idOf"
          class="row"
          [style.height.px]="rowHeight()"
        ></div>
      </vdnd-virtual-viewport>
    }
  `,
  imports: [VdndVirtualFor, VirtualScrollContainerComponent, VdndVirtualViewport],
})
class GrowingListHostComponent {
  readonly kind = signal('');
  readonly rows = CLICK_ROWS;
  readonly idOf = (row: ClickRow): string => row.id;
  readonly height = signal(300);
  readonly rowHeight = signal(52);
}

/**
 * A page that is made larger both ways: the text of its rows wraps less often, and that of the
 * header above them. Its styles alone change, so nothing tells Angular but the lists.
 */
@Component({
  template: `
    <div class="page scroller" vdndScrollable>
      @for (column of columns(); track column) {
        <vdnd-virtual-content [itemHeight]="50" [dynamicItemHeight]="true">
          <div vdndContentHeader class="header"></div>
          <div *vdndVirtualFor="let row of rows; itemIdFn: idOf" class="row"></div>
        </vdnd-virtual-content>
      }
    </div>
  `,
  styles: `
    .page {
      display: flex;
      height: 300px;
      overflow: auto;
      overflow-anchor: none;
      --header: 200px;
      --row: 52px;
    }
    vdnd-virtual-content {
      flex: 1;
    }
    .header {
      height: var(--header);
    }
    .row {
      height: var(--row);
    }
  `,
  imports: [VdndContentHeader, VdndScrollable, VdndVirtualContent, VdndVirtualFor],
})
class GrowingPageHostComponent implements DoCheck {
  readonly columns = signal(['a']);
  readonly rows = CLICK_ROWS;
  readonly idOf = (row: ClickRow): string => row.id;
  checks = 0;

  ngDoCheck(): void {
    this.checks++;
  }
}

interface ScrollHost {
  readonly list: () => { scrollToIndex(index: number): void };
  readonly clicks: number;
  /** How often Angular checked the app */
  checks: number;
}

describe('rows rendered by a scroll in a zone.js app', () => {
  const originalResizeObserver = globalThis.ResizeObserver;

  beforeEach(() => {
    globalThis.ResizeObserver = class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    } as unknown as typeof ResizeObserver;
    TestBed.configureTestingModule({
      providers: [
        provideZoneChangeDetection(),
        { provide: ComponentFixtureAutoDetect, useValue: true },
      ],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    globalThis.ResizeObserver = originalResizeObserver;
  });

  // The rows render in the scroll event, which reaches the library outside Angular's zone. A row
  // created there would run its listeners outside the zone, and nothing would render what they do.
  for (const [name, host, scrollerSelector] of [
    ['vdnd-virtual-scroll', ScrolledRowsHostComponent, 'vdnd-virtual-scroll'],
    ['*vdndVirtualFor', ScrolledVirtualForHostComponent, '.scroller'],
  ] as const) {
    it(`runs the listeners of the rows a scroll renders in the zone (${name})`, async () => {
      const fixture = TestBed.createComponent<ScrollHost>(host);
      await fixture.whenStable();
      const element: HTMLElement = fixture.nativeElement;
      const scroller = element.querySelector<HTMLElement>(scrollerSelector);
      if (!scroller) {
        throw new Error(`${scrollerSelector} not rendered`);
      }

      Zone.root.run(() => {
        scroller.scrollTop = 5000;
        scroller.dispatchEvent(new Event('scroll'));
      });
      await fixture.whenStable();
      // A row created in the scroll event
      const row = element.querySelector<HTMLElement>('[data-id="row-109"]');
      if (!row) {
        throw new Error('row-109 not rendered by the scroll');
      }
      Zone.root.run(() => row.click());

      expect(element.querySelector('[data-testid="clicks"]')?.textContent).toBe('1');
      fixture.destroy();
    });

    // It renders them in a render hook, which Angular runs outside the zone
    it(`runs the listeners of the rows scrollToIndex() renders in the zone (${name})`, async () => {
      const fixture = TestBed.createComponent<ScrollHost>(host);
      await fixture.whenStable();
      const element: HTMLElement = fixture.nativeElement;

      // Angular renders on the way out of the zone, before the scroll event
      TestBed.inject(NgZone).run(() => fixture.componentInstance.list().scrollToIndex(100));
      const row = element.querySelector<HTMLElement>('[data-id="row-109"]');
      Zone.root.run(() => row?.click());

      expect(element.querySelector('[data-testid="clicks"]')?.textContent).toBe('1');
      fixture.destroy();
    });

    // Angular has rendered the rows there by the time the browser tells of the scroll
    it(`checks the app once for each scroll of the library's own (${name})`, async () => {
      const fixture = TestBed.createComponent<ScrollHost>(host);
      await fixture.whenStable();
      const scroller = (fixture.nativeElement as HTMLElement).querySelector(scrollerSelector)!;
      fixture.componentInstance.checks = 0;

      for (const index of [100, 101, 500]) {
        TestBed.inject(NgZone).run(() => fixture.componentInstance.list().scrollToIndex(index));
        Zone.root.run(() => scroller.dispatchEvent(new Event('scroll')));
        await fixture.whenStable();
      }

      expect(fixture.componentInstance.checks).toBe(3);
      fixture.destroy();
    });
  }

  // Each check goes through every component of the app that isn't OnPush
  it.each([
    ['vdnd-virtual-scroll', ScrolledRowsHostComponent, 'vdnd-virtual-scroll', ''],
    ['*vdndVirtualFor', ScrolledVirtualForHostComponent, '.scroller', ''],
    ['vdnd-virtual-viewport', ScrolledViewportHostComponent, '.scroller', ''],
    ['vdnd-virtual-content', ScrolledBoardHostComponent, '.scroller', 'b-'],
  ] as const)(
    'checks the app only for a scroll that changes the rendered rows (%s)',
    async (_, host, scrollerSelector, prefix) => {
      const fixture = TestBed.createComponent<{ checks: number }>(host);
      await fixture.whenStable();
      const element: HTMLElement = fixture.nativeElement;
      const scroller = element.querySelector<HTMLElement>(scrollerSelector)!;
      const scrollTo = async (top: number): Promise<number> => {
        fixture.componentInstance.checks = 0;
        // The browser's own scroll event comes in the next frame, and finds nothing new
        await Zone.root.run(
          () =>
            new Promise((resolve) => {
              scroller.scrollTop = top;
              scroller.dispatchEvent(new Event('scroll'));
              requestAnimationFrame(() => setTimeout(resolve));
            }),
        );
        return fixture.componentInstance.checks;
      };

      // Row 0 is the first in view all the way, and 3 rows past the last one render
      expect([await scrollTo(15), await scrollTo(30), await scrollTo(45)]).toEqual([0, 0, 0]);
      expect(element.querySelector(`[data-id="${prefix}row-10"]`)).toBeNull();
      // Row 1 is. The columns of the board change their rows with one check
      expect(await scrollTo(60)).toBe(1);
      expect(element.querySelector(`[data-id="${prefix}row-10"]`)).not.toBeNull();
      fixture.destroy();
    },
  );

  it.each([
    ['vdndScrollable', BelowHeaderHostComponent],
    ['vdnd-virtual-content', BelowHeaderContentHostComponent],
  ])('renders the rows for the scroll position a subclass of %s gives', async (_, host) => {
    const fixture = TestBed.createComponent<BelowHeaderHostComponent>(host);
    await fixture.whenStable();
    const scroller: HTMLElement = fixture.nativeElement.querySelector('.scroller');
    const firstRow = () => scroller.querySelector('[data-id]')?.getAttribute('data-id');

    scroller.scrollTop = 1400;
    // 20 rows above the view, less the overscan of 3
    await expect.poll(firstRow).toBe('row-17');

    fixture.componentInstance.headerHeight.set(900);
    await fixture.whenStable();
    expect(firstRow()).toBe('row-7');
    fixture.destroy();
  });

  it('tells the app a scroll position that leaves the rendered rows as they are', async () => {
    const fixture = TestBed.createComponent(ShownPositionHostComponent);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    const element: HTMLElement = fixture.nativeElement;
    const [page, viewport] = element.querySelectorAll('.scroller');
    const positionsAfter = async (scroller: Element, top: number): Promise<string | null> => {
      await Zone.root.run(
        () =>
          new Promise((resolve) => {
            scroller.scrollTop = top;
            scroller.dispatchEvent(new Event('scroll'));
            requestAnimationFrame(() => setTimeout(resolve));
          }),
      );
      return element.querySelector('p')!.textContent;
    };

    expect(await positionsAfter(page, 15)).toBe('15,15,0');
    expect(await positionsAfter(page, 30)).toBe('30,30,0');
    expect(await positionsAfter(viewport, 15)).toBe('30,30,15');
    expect(await positionsAfter(viewport, 30)).toBe('30,30,30');
    fixture.destroy();
  });
});

// Scrolled to its end, a list has no other rows to bring in, only its scroll range to shorten
it.each(
  ['vdnd-virtual-scroll', 'vdnd-virtual-viewport'].flatMap((kind) =>
    [true, false].map((hasZone) => [kind, hasZone] as const),
  ),
)(
  'ends a taller %s where its last row does once the rows are lower, in the same frame (zone.js: %s)',
  async (kind, hasZone) => {
    TestBed.configureTestingModule({ providers: hasZone ? [provideZoneChangeDetection()] : [] });
    const fixture = TestBed.createComponent(GrowingListHostComponent);
    fixture.componentInstance.kind.set(kind);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const scroller = element.querySelector('.scroller')!;
    /** How far above the bottom of the list the last row ends */
    const blank = (): number => {
      const row = Array.from(scroller.querySelectorAll('.row')).at(-1)!;
      return scroller.getBoundingClientRect().bottom - row.getBoundingClientRect().bottom;
    };
    const blankInNextFrame = (): Promise<number> =>
      new Promise((resolve) => {
        // Created last, it reports after the observers of the list, and before the paint
        const observer = new ResizeObserver(() => {
          observer.disconnect();
          const painted = blank();
          // Go on after the frame
          setTimeout(() => resolve(painted));
        });
        observer.observe(element);
      });
    for (let i = 0; i < 5; i++) {
      scroller.scrollTop = scroller.scrollHeight;
      await blankInNextFrame();
    }
    expect(await blankInNextFrame()).toBe(0);

    fixture.ngZone!.run(() => {
      fixture.componentInstance.height.set(400);
      fixture.componentInstance.rowHeight.set(50);
    });
    TestBed.tick();

    expect(await blankInNextFrame()).toBe(0);
    fixture.destroy();
  },
);

describe('a page of lists made larger both ways', () => {
  const frames = async (count: number): Promise<void> => {
    for (let i = 0; i < count; i++) {
      await Zone.root.run(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    }
  };

  /** The page with `columns`, scrolled to the end of its lists, and the rows there measured */
  const createPage = async (columns: string[]) => {
    const fixture = TestBed.createComponent(GrowingPageHostComponent);
    fixture.componentInstance.columns.set(columns);
    fixture.autoDetectChanges();
    const page = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.page')!;
    for (let i = 0; i < 5; i++) {
      page.scrollTop = page.scrollHeight;
      await frames(2);
    }
    return { fixture, page };
  };

  // Each check goes through every component of the app that isn't OnPush
  it('checks a zone.js app as often for many lists as for one', async () => {
    TestBed.configureTestingModule({ providers: [provideZoneChangeDetection()] });
    const checks = async (columns: string[]): Promise<number> => {
      const { fixture, page } = await createPage(columns);
      fixture.componentInstance.checks = 0;
      Zone.root.run(() => {
        page.style.height = '500px';
        page.style.setProperty('--row', '50px');
      });
      await frames(5);
      fixture.destroy();
      return fixture.componentInstance.checks;
    };

    expect(await checks(['a', 'b', 'c', 'd', 'e', 'f'])).toBe(await checks(['a']));
  });

  it('ends where the last row does once the rows are lower with the header, in the same frame', async () => {
    const { fixture, page } = await createPage(['a']);
    /** How far above the bottom of the page the last row ends */
    const blank = (): number => {
      const row = Array.from(page.querySelectorAll('.row')).at(-1)!;
      return page.getBoundingClientRect().bottom - row.getBoundingClientRect().bottom;
    };
    expect(blank()).toBe(0);
    const painted = new Promise<number>((resolve) => {
      // Created last, it reports after the observers of the list, and before the paint
      const observer = new ResizeObserver(() => {
        observer.disconnect();
        resolve(blank());
      });
      page.style.setProperty('--row', '50px');
      page.style.setProperty('--header', '190px');
      observer.observe(page.querySelector('.header')!);
    });

    expect(await painted).toBe(0);
    fixture.destroy();
  });
});

it('runs the drag frame loop outside Angular even when started inside the zone', async () => {
  TestBed.configureTestingModule({ providers: [provideZoneChangeDetection()] });
  const zone = TestBed.inject(NgZone);
  const scheduler = TestBed.inject(DragSchedulerService);
  const frames: boolean[] = [];

  await new Promise<void>((resolve) => {
    zone.run(() => {
      expect(NgZone.isInAngularZone()).toBe(true);
      scheduler.start(() => {
        frames.push(NgZone.isInAngularZone());
        if (frames.length === 2) {
          scheduler.stop();
          resolve();
        }
      });
    });
  });

  expect(frames).toEqual([false, false]);
});

describe('drag outputs in a zone.js app', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZoneChangeDetection(),
        { provide: ComponentFixtureAutoDetect, useValue: true },
      ],
    });
  });

  it.each(['pointer', 'Enter', 'Escape'] as const)(
    'emits dragStart and dragEnd inside Angular for %s',
    async (gesture) => {
      const fixture = TestBed.createComponent(ZoneHostComponent);
      await fixture.whenStable();
      const host: HTMLElement = fixture.nativeElement;
      const item = host.querySelector<HTMLElement>('[data-draggable-id="item-a"]')!;

      Zone.root.run(() => {
        if (gesture === 'pointer') {
          item.dispatchEvent(
            new MouseEvent('mousedown', { clientX: 10, clientY: 10, bubbles: true }),
          );
          document.dispatchEvent(new MouseEvent('mousemove', { clientX: 10, clientY: 40 }));
          document.dispatchEvent(new MouseEvent('mouseup', { clientX: 10, clientY: 40 }));
        } else {
          item.dispatchEvent(
            new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }),
          );
          document.dispatchEvent(new KeyboardEvent('keydown', { key: gesture, bubbles: true }));
        }
      });

      const expected = [
        { name: 'dragStart', inZone: true },
        { name: 'dragEnd', inZone: true },
      ];
      if (gesture === 'Enter') expected.push({ name: 'itemDrop', inZone: true });
      expect(fixture.componentInstance.outputs).toEqual(expected);
    },
  );

  it('emits drop inside Angular even when the drag ends outside it', async () => {
    const fixture = TestBed.createComponent(ZoneHostComponent);
    await fixture.whenStable();
    const drag = TestBed.inject(DragStateService);
    drag.startDrag(
      {
        draggableId: 'external',
        droppableId: 'other',
        element: document.createElement('div'),
        height: 50,
        width: 200,
      },
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      null,
      'other',
      null,
      0,
    );
    fixture.detectChanges();
    drag.updateDragPosition({
      cursorPosition: { x: 100, y: 100 },
      activeDroppableId: 'list',
      placeholderIndex: 1,
    });

    Zone.root.run(() => drag.endDrag());

    expect(fixture.componentInstance.outputs).toEqual([{ name: 'itemDrop', inZone: true }]);
  });

  it('renders a keyboard drop in one change detection, with focus back on the item', async () => {
    const fixture = TestBed.createComponent(ZoneHostComponent);
    await fixture.whenStable();
    const host: HTMLElement = fixture.nativeElement;
    const item = host.querySelector<HTMLElement>('[data-draggable-id="item-a"]');
    if (!item) {
      throw new Error('item-a not rendered');
    }

    item.focus();
    item.dispatchEvent(
      new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }),
    );
    await fixture.whenStable();

    let renders = 0;
    afterEveryRender(() => renders++, { injector: TestBed.inject(EnvironmentInjector) });
    // The drop key reaches the library's document listener, outside Angular's zone
    Zone.root.run(() =>
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      ),
    );

    expect(host.querySelector('[data-testid="counts"]')?.textContent).toBe('1/1');
    expect(renders).toBe(1);
    expect(document.activeElement).toBe(host.querySelector('[data-draggable-id="item-a"]'));
    fixture.destroy();
  });

  it('renders the dragStart and dragEnd of a pointer drag, each in one change detection', async () => {
    const fixture = TestBed.createComponent(ZoneHostComponent);
    await fixture.whenStable();
    const host: HTMLElement = fixture.nativeElement;
    const item = host.querySelector<HTMLElement>('[data-draggable-id="item-a"]');
    if (!item) {
      throw new Error('item-a not rendered');
    }
    let renders = 0;
    afterEveryRender(() => renders++, { injector: TestBed.inject(EnvironmentInjector) });

    item.dispatchEvent(
      new MouseEvent('mousedown', { clientX: 10, clientY: 10, button: 0, bubbles: true }),
    );
    await fixture.whenStable();
    renders = 0;
    // Pointer moves and the release reach the library's listeners outside Angular's zone
    Zone.root.run(() =>
      document.dispatchEvent(new MouseEvent('mousemove', { clientX: 10, clientY: 40 })),
    );
    expect(renders).toBe(1);
    expect(item.style.display).toBe('none');

    renders = 0;
    Zone.root.run(() =>
      document.dispatchEvent(new MouseEvent('mouseup', { clientX: 10, clientY: 40 })),
    );

    // The release misses every droppable, so dragEnd fires without a drop
    expect(host.querySelector('[data-testid="counts"]')?.textContent).toBe('1/0');
    expect(renders).toBe(1);
    fixture.destroy();
  });

  it('shows a touch press as ready to drag once its delay has passed', async () => {
    const fixture = TestBed.createComponent(DelayedZoneHostComponent);
    await fixture.whenStable();
    const host: HTMLElement = fixture.nativeElement;
    const item = host.querySelector<HTMLElement>('[data-draggable-id="item-a"]');
    if (!item) {
      throw new Error('item-a not rendered');
    }

    const touch = new Touch({ identifier: 0, target: item, clientX: 10, clientY: 10 });
    // The touch listener runs outside Angular's zone, and so does the delay it starts
    Zone.root.run(() =>
      item.dispatchEvent(
        new TouchEvent('touchstart', { touches: [touch], changedTouches: [touch], bubbles: true }),
      ),
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    await fixture.whenStable();

    expect(item.classList.contains('vdnd-drag-pending')).toBe(true);
    Zone.root.run(() =>
      document.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [touch] })),
    );
    fixture.destroy();
  });

  it('runs the press handler of a touch in the zone, as it does for a mouse press', async () => {
    const fixture = TestBed.createComponent(PressRecordingHostComponent);
    await fixture.whenStable();
    const item = fixture.nativeElement.querySelector('[data-draggable-id="item-a"]') as HTMLElement;
    const touch = new Touch({ identifier: 0, target: item, clientX: 10, clientY: 10 });

    Zone.root.run(() => {
      item.dispatchEvent(
        new MouseEvent('mousedown', { clientX: 10, clientY: 10, button: 0, bubbles: true }),
      );
      document.dispatchEvent(new MouseEvent('mouseup', { clientX: 10, clientY: 10 }));
      item.dispatchEvent(
        new TouchEvent('touchstart', { touches: [touch], changedTouches: [touch], bubbles: true }),
      );
      document.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [touch] }));
    });

    const directive = fixture.debugElement.children[0].injector.get(
      PressRecordingDraggableDirective,
    );
    expect(directive.pressesInZone).toEqual([true, true]);
    fixture.destroy();
  });
});
