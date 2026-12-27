// Loads zone.js for this file only (each spec file has its own environment): the library runs
// its drag listeners outside Angular's zone, which only matters in an app that uses zone.js.
import 'zone.js';
import {
  afterEveryRender,
  Component,
  Directive,
  DoCheck,
  EnvironmentInjector,
  NgZone,
  provideZoneChangeDetection,
  viewChild,
} from '@angular/core';
import { ComponentFixtureAutoDetect, TestBed } from '@angular/core/testing';
import { DraggableDirective } from './draggable.directive';
import { DroppableDirective } from './droppable.directive';
import { ScrollableDirective } from './scrollable.directive';
import { VirtualForDirective } from './virtual-for.directive';
import { DragSchedulerService } from '../services/drag-scheduler.service';
import { DragStateService } from '../services/drag-state.service';
import { END_OF_LIST } from '../models/drag-drop.models';
import { VirtualScrollContainerComponent } from '../components/virtual-scroll-container.component';

declare const Zone: { root: { run<T>(fn: () => T): T } };

@Component({
  template: `
    <div vdndDroppable="list" vdndDroppableGroup="g" (drop)="drops = drops + 1; record('drop')">
      <div
        vdndDraggable="item-a"
        vdndDraggableGroup="g"
        (dragStart)="record('dragStart')"
        (dragEnd)="dragEnds = dragEnds + 1; record('dragEnd')"
      >
        A
      </div>
      <div vdndDraggable="item-b" vdndDraggableGroup="g">B</div>
    </div>
    <p data-testid="counts">{{ dragEnds }}/{{ drops }}</p>
  `,
  imports: [DraggableDirective, DroppableDirective],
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
  template: `<div vdndDraggable="item-a" vdndDraggableGroup="g" [dragDelay]="50">A</div>`,
  imports: [DraggableDirective],
})
class DelayedZoneHostComponent {}

// A consumer directive that overrides the pointer press handler and records where it ran
@Directive({ selector: '[vdndTestPressRecordingDraggable]' })
class PressRecordingDraggableDirective extends DraggableDirective {
  pressesInZone: boolean[] = [];

  protected override onPointerDown(event: MouseEvent | TouchEvent, isTouch: boolean): void {
    this.pressesInZone.push(NgZone.isInAngularZone());
    super.onPointerDown(event, isTouch);
  }
}

@Component({
  template: `<div
    vdndTestPressRecordingDraggable
    vdndDraggable="item-a"
    vdndDraggableGroup="g"
  ></div>`,
  imports: [PressRecordingDraggableDirective],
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
      <ng-container *vdndVirtualFor="let row of rows; itemHeight: 50; trackBy: trackById">
        <button type="button" [attr.data-id]="row.id" (click)="clicks = clicks + 1">
          {{ row.id }}
        </button>
      </ng-container>
    </div>
    <p data-testid="clicks">{{ clicks }}</p>
  `,
  imports: [ScrollableDirective, VirtualForDirective],
})
class ScrolledVirtualForHostComponent implements DoCheck {
  readonly rows = CLICK_ROWS;
  readonly trackById = (_index: number, row: ClickRow): string => row.id;
  readonly list = viewChild.required(VirtualForDirective);
  clicks = 0;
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
      // The last row in range: *vdndVirtualFor reuses the views of the rows that left (created in
      // the zone) for the first rows that come in, and creates this one in the scroll event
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
      if (gesture === 'Enter') expected.push({ name: 'drop', inZone: true });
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
      null,
      0,
    );
    fixture.detectChanges();
    drag.updateDragPosition({
      cursorPosition: { x: 100, y: 100 },
      activeDroppableId: 'list',
      placeholderId: END_OF_LIST,
      placeholderIndex: 1,
    });

    Zone.root.run(() => drag.endDrag());

    expect(fixture.componentInstance.outputs).toEqual([{ name: 'drop', inZone: true }]);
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
