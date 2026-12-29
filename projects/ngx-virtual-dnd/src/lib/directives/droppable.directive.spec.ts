import {
  afterNextRender,
  ApplicationRef,
  ChangeDetectionStrategy,
  Component,
  createComponent,
  DebugElement,
  Directive,
  EnvironmentInjector,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { VdndDroppable } from './droppable.directive';
import { VdndGroup } from './droppable-group.directive';
import { DragStateService } from '../services/drag-state.service';
import { AutoScrollConfig, AutoScrollService } from '../services/auto-scroll.service';
import { PositionCalculatorService } from '../services/position-calculator.service';
import { DroppableRegistryService } from '../services/droppable-registry.service';
import { DraggedItem, DropEvent, PlaceholderMoveEvent } from '../models/drag-drop.models';

// Test host component
@Component({
  template: `
    <div
      [vdndDroppable]="droppableId()"
      vdndGroup="test-group"
      [vdndDroppableData]="listData"
      [disabled]="disabled()"
      [autoScrollEnabled]="autoScrollEnabled()"
      [autoScrollConfig]="autoScrollConfig()"
      style="height: 300px; overflow: auto;"
      (itemDrop)="onDrop($event)"
      (placeholderMove)="onPlaceholderMove($event)"
    >
      @for (item of items; track item.id) {
        <div [attr.data-draggable-id]="item.id" style="height: 50px;">
          {{ item.name }}
        </div>
      }
    </div>
  `,
  imports: [VdndDroppable, VdndGroup],
})
class TestHostComponent {
  listData = { listId: 'list-1' };
  droppableId = signal('test-list');
  items = [
    { id: 'item-1', name: 'Item 1' },
    { id: 'item-2', name: 'Item 2' },
    { id: 'item-3', name: 'Item 3' },
  ];
  disabled = signal(false);
  autoScrollEnabled = signal(true);
  autoScrollConfig = signal<Partial<AutoScrollConfig>>({});

  dropEvents: DropEvent[] = [];

  onDrop(event: DropEvent): void {
    this.dropEvents.push(event);
  }

  placeholderMoveEvents: PlaceholderMoveEvent[] = [];

  onPlaceholderMove(event: PlaceholderMoveEvent): void {
    this.placeholderMoveEvents.push(event);
  }
}

// Droppable that inherits a bound group, which has no value before the first render
@Component({
  template: `<div [vdndGroup]="group"><div vdndDroppable="grouped-list"></div></div>`,
  imports: [VdndDroppable, VdndGroup],
})
class BoundGroupHostComponent {
  group = 'test-group';
}

// Lists recreated on every update (tracked by object identity), like an immutable drop handler
@Component({
  template: `
    @for (list of lists(); track list) {
      <div [vdndDroppable]="list.id" vdndGroup="test-group"></div>
    }
  `,
  imports: [VdndDroppable, VdndGroup],
})
class RecreatedListsHostComponent {
  lists = signal([{ id: 'list-a' }, { id: 'list-b' }]);
}

// A droppable whose view is refreshed only by its own detectChanges(), not by the app
@Component({
  template: `<div vdndDroppable="standalone-list" vdndGroup="test-group"></div>`,
  imports: [VdndDroppable, VdndGroup],
})
class StandaloneDroppableComponent {}

// A consumer directive that extends the droppable with an ngOnInit of its own
@Directive({ selector: '[vdndTestExtendedDroppable]' })
class ExtendedDroppableDirective extends VdndDroppable implements OnInit {
  initCalls = 0;

  ngOnInit(): void {
    this.initCalls++;
  }
}

@Component({
  template: `<div
    vdndTestExtendedDroppable
    vdndDroppable="extended-list"
    vdndGroup="test-group"
  ></div>`,
  imports: [ExtendedDroppableDirective, VdndGroup],
})
class ExtendedDroppableHostComponent {}

// Immutable-state consumer: every drop replaces the list objects with a new revision, so the
// `@for` destroys the target droppable and creates a new instance with the same ID.
// (Tracked by `rev` rather than identity only to avoid Angular's NG0956 dev warning.)
@Component({
  template: `
    @for (list of lists(); track list.rev) {
      <div [vdndDroppable]="list.id" vdndGroup="test-group" (itemDrop)="onDrop($event)"></div>
    }
    @if (showLate()) {
      <div vdndDroppable="late-list" vdndGroup="test-group" (itemDrop)="onDrop($event)"></div>
    }
  `,
  imports: [VdndDroppable, VdndGroup],
})
class RecreatingDroppableHostComponent {
  lists = signal([{ id: 'recreated-list', rev: 0 }]);
  showLate = signal(false);
  dropEvents: DropEvent[] = [];

  onDrop(event: DropEvent): void {
    this.dropEvents.push(event);
    this.recreate();
  }

  recreate(): void {
    this.lists.update((lists) => lists.map((list) => ({ ...list, rev: list.rev + 1 })));
  }
}

// A drop zone rendered only while an item is dragged (e.g. a trash can)
@Component({
  template: `
    @if (dragState.isDragging()) {
      <div vdndDroppable="trash" vdndGroup="test-group" (itemDrop)="onDrop($event)"></div>
    }
  `,
  imports: [VdndDroppable, VdndGroup],
})
class DragOnlyDropZoneHostComponent {
  readonly dragState = inject(DragStateService);
  dropEvents: DropEvent[] = [];

  onDrop(event: DropEvent): void {
    this.dropEvents.push(event);
  }
}

// Two droppables that briefly share an ID (e.g. mid re-render)
@Component({
  template: `
    <div
      vdndDroppable="dup-list"
      vdndGroup="test-group"
      [vdndDroppableData]="'first'"
      (itemDrop)="onDrop($event)"
    ></div>
    <div
      vdndDroppable="dup-list"
      vdndGroup="test-group"
      [vdndDroppableData]="'second'"
      (itemDrop)="onDrop($event)"
    ></div>
  `,
  imports: [VdndDroppable, VdndGroup],
})
class DuplicateIdDroppablesHostComponent {
  dropEvents: DropEvent[] = [];

  onDrop(event: DropEvent): void {
    this.dropEvents.push(event);
  }
}

// Counts how often Angular checks its template, and with it every row in there
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div vdndDroppable="counted-list">{{ countRender() }}</div>`,
  imports: [VdndDroppable],
})
class CountedHostComponent {
  renders = 0;

  countRender(): string {
    this.renders++;
    return '';
  }
}

describe('VdndDroppable', () => {
  let fixture: ComponentFixture<TestHostComponent>;
  let component: TestHostComponent;
  let droppableEl: DebugElement;
  let droppableNative: HTMLElement;
  let directive: VdndDroppable;
  let dragStateService: DragStateService;
  let autoScrollService: AutoScrollService;

  const createMockDraggedItem = (overrides?: Partial<DraggedItem>): DraggedItem => ({
    draggableId: 'item-1',
    droppableId: 'test-list',
    element: document.createElement('div'),
    height: 50,
    width: 200,
    data: { id: 'item-1', name: 'Item 1' },
    ...overrides,
  });

  const makeScrollable = (element: HTMLElement): void => {
    element.style.cssText = 'height:300px; overflow:auto';
    const content = document.createElement('div');
    element.replaceChildren(content);
    content.style.height = '600px';
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [TestHostComponent],
      providers: [DragStateService, AutoScrollService, PositionCalculatorService],
    });

    fixture = TestBed.createComponent(TestHostComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    droppableEl = fixture.debugElement.query(By.directive(VdndDroppable));
    droppableNative = droppableEl.nativeElement;
    directive = droppableEl.injector.get(VdndDroppable);
    dragStateService = TestBed.inject(DragStateService);
    autoScrollService = TestBed.inject(AutoScrollService);
  });

  afterEach(() => {
    dragStateService.endDrag();
    fixture.destroy();
  });

  describe('initialization', () => {
    it('should have data-droppable-id attribute', () => {
      expect(droppableNative.getAttribute('data-droppable-id')).toBe('test-list');
    });

    it('should have data-droppable-group attribute', () => {
      expect(droppableNative.getAttribute('data-droppable-group')).toBe('test-group');
    });

    it('should have vdnd-droppable class', () => {
      expect(droppableNative.classList.contains('vdnd-droppable')).toBe(true);
    });

    it('should not have vdnd-droppable-active class initially', () => {
      expect(droppableNative.classList.contains('vdnd-droppable-active')).toBe(false);
    });
  });

  describe('disabled state', () => {
    it('should have vdnd-droppable-disabled class when disabled', () => {
      component.disabled.set(true);
      fixture.detectChanges();

      expect(droppableNative.classList.contains('vdnd-droppable-disabled')).toBe(true);
    });

    it('should not reflect data-droppable-disabled attribute when enabled', () => {
      expect(droppableNative.hasAttribute('data-droppable-disabled')).toBe(false);
    });

    it('should reflect data-droppable-disabled attribute when disabled', () => {
      component.disabled.set(true);
      fixture.detectChanges();

      expect(droppableNative.hasAttribute('data-droppable-disabled')).toBe(true);
    });

    it('should not be active when disabled', () => {
      component.disabled.set(true);
      fixture.detectChanges();

      const item = createMockDraggedItem();
      dragStateService.startDrag(item);
      dragStateService.updateDragPosition({
        cursorPosition: { x: 100, y: 100 },
        activeDroppableId: 'test-list',
        placeholderIndex: null,
      });
      fixture.detectChanges();

      expect(directive.isActive()).toBe(false);
      expect(droppableNative.classList.contains('vdnd-droppable-active')).toBe(false);

      dragStateService.endDrag();
    });
  });

  describe('isActive computed', () => {
    it('should return false when not dragging', () => {
      expect(directive.isActive()).toBe(false);
    });

    it('should return true when this droppable is active', () => {
      const item = createMockDraggedItem();
      dragStateService.startDrag(item);
      dragStateService.updateDragPosition({
        cursorPosition: { x: 100, y: 100 },
        activeDroppableId: 'test-list',
        placeholderIndex: null,
      });
      fixture.detectChanges();

      expect(directive.isActive()).toBe(true);

      dragStateService.endDrag();
    });

    it('should return false when different droppable is active', () => {
      const item = createMockDraggedItem();
      dragStateService.startDrag(item);
      dragStateService.updateDragPosition({
        cursorPosition: { x: 100, y: 100 },
        activeDroppableId: 'other-list',
        placeholderIndex: null,
      });
      fixture.detectChanges();

      expect(directive.isActive()).toBe(false);

      dragStateService.endDrag();
    });
  });

  describe('active state class', () => {
    it('should add vdnd-droppable-active class when active', () => {
      const item = createMockDraggedItem();
      dragStateService.startDrag(item);
      dragStateService.updateDragPosition({
        cursorPosition: { x: 100, y: 100 },
        activeDroppableId: 'test-list',
        placeholderIndex: null,
      });
      fixture.detectChanges();

      expect(droppableNative.classList.contains('vdnd-droppable-active')).toBe(true);

      dragStateService.endDrag();
    });

    it('should remove vdnd-droppable-active class when inactive', () => {
      const item = createMockDraggedItem();
      dragStateService.startDrag(item);
      dragStateService.updateDragPosition({
        cursorPosition: { x: 100, y: 100 },
        activeDroppableId: 'test-list',
        placeholderIndex: null,
      });
      fixture.detectChanges();

      dragStateService.updateDragPosition({
        cursorPosition: { x: 100, y: 100 },
        activeDroppableId: null,
        placeholderIndex: null,
      });
      fixture.detectChanges();

      expect(droppableNative.classList.contains('vdnd-droppable-active')).toBe(false);

      dragStateService.endDrag();
    });

    it('has the component around the list not checked when a drag comes over it or leaves', () => {
      const counted = TestBed.createComponent(CountedHostComponent);
      counted.autoDetectChanges();
      const { classList } = counted.nativeElement.querySelector('.vdnd-droppable') as HTMLElement;
      const isActiveIn = (activeDroppableId: string | null): boolean => {
        dragStateService.updateDragPosition({
          cursorPosition: { x: 100, y: 100 },
          activeDroppableId,
          placeholderIndex: null,
        });
        TestBed.tick();
        return classList.contains('vdnd-droppable-active');
      };
      dragStateService.startDrag(createMockDraggedItem());
      TestBed.tick();
      counted.componentInstance.renders = 0;

      expect(isActiveIn('counted-list')).toBe(true);
      expect(isActiveIn(null)).toBe(false);
      expect(counted.componentInstance.renders).toBe(0);
      counted.destroy();
    });
  });

  describe('drop emission', () => {
    it('calculates source index when the source droppable ID has selector-sensitive characters', () => {
      const unsafeDroppableId = 'source-"quoted"\\[one]';
      component.droppableId.set(unsafeDroppableId);
      fixture.detectChanges();

      const item = createMockDraggedItem({
        draggableId: 'item-2',
        droppableId: unsafeDroppableId,
      });

      dragStateService.startDrag(item);
      dragStateService.updateDragPosition({
        cursorPosition: { x: 100, y: 100 },
        activeDroppableId: unsafeDroppableId,
        placeholderIndex: null,
      });
      fixture.detectChanges();

      dragStateService.endDrag();
      fixture.detectChanges();

      expect(component.dropEvents.at(-1)?.source.index).toBe(1);
    });

    it('puts an item dropped without a placeholder after the rendered ones', () => {
      const item = createMockDraggedItem({ draggableId: 'item-9', droppableId: 'other-list' });
      const rendered = fixture.nativeElement.querySelectorAll('[data-draggable-id]').length;

      dragStateService.startDrag(item, undefined, undefined, null, 'test-list', null, 0);
      dragStateService.endDrag();

      expect(rendered).toBeGreaterThan(0);
      expect(component.dropEvents.at(-1)?.destination.index).toBe(rendered);
    });

    it('emits the drop when the target becomes active only at release (pointer-up flush)', () => {
      // The dragged item originates from another list; this droppable is never the active
      // target DURING the drag — it becomes active only in the same synchronous block as
      // endDrag (the pointer-up flush processes the final position, then clears state), so
      // no change detection ever renders it active.
      const item = createMockDraggedItem({ draggableId: 'item-2', droppableId: 'other-list' });

      dragStateService.startDrag(item, { x: 0, y: 0 }, { x: 0, y: 0 }, null, 'other-list', null, 0);
      fixture.detectChanges(); // rendered inactive

      // Flush + end in one task, with no change detection in between.
      dragStateService.updateDragPosition({
        cursorPosition: { x: 100, y: 100 },
        activeDroppableId: 'test-list',
        placeholderIndex: 2,
      });
      dragStateService.endDrag();
      fixture.detectChanges();

      expect(component.dropEvents.length).toBe(1);
      expect(component.dropEvents.at(-1)?.destination.droppableId).toBe('test-list');
    });

    it('does not emit a drop for a droppable the release did not target', () => {
      const item = createMockDraggedItem({ draggableId: 'item-2', droppableId: 'other-list' });

      dragStateService.startDrag(item, { x: 0, y: 0 }, { x: 0, y: 0 }, null, 'other-list', null, 0);
      fixture.detectChanges();

      // Release resolves to a DIFFERENT droppable — this one must stay silent.
      dragStateService.updateDragPosition({
        cursorPosition: { x: 100, y: 100 },
        activeDroppableId: 'somewhere-else',
        placeholderIndex: 1,
      });
      dragStateService.endDrag();
      fixture.detectChanges();

      expect(component.dropEvents.length).toBe(0);
    });

    it('does not replay a completed drop when disabled toggles after the drag ends', () => {
      // A cross-list drop lands on this droppable via the pointer-up flush.
      const item = createMockDraggedItem({ draggableId: 'item-2', droppableId: 'other-list' });

      dragStateService.startDrag(item, { x: 0, y: 0 }, { x: 0, y: 0 }, null, 'other-list', null, 0);
      fixture.detectChanges();

      dragStateService.updateDragPosition({
        cursorPosition: { x: 100, y: 100 },
        activeDroppableId: 'test-list',
        placeholderIndex: 2,
      });
      dragStateService.endDrag();
      fixture.detectChanges();

      expect(component.dropEvents.length).toBe(1);

      // endedDragState still names this droppable until the next drag; a later input change
      // must NOT re-emit that historical drop.
      component.disabled.set(true);
      fixture.detectChanges();
      component.disabled.set(false);
      fixture.detectChanges();

      expect(component.dropEvents.length).toBe(1);
    });

    it('does not emit a drop when the active target is disabled before release', () => {
      const item = createMockDraggedItem({ draggableId: 'item-2', droppableId: 'other-list' });

      dragStateService.startDrag(item, { x: 0, y: 0 }, { x: 0, y: 0 }, null, 'other-list', null, 0);
      fixture.detectChanges();

      dragStateService.updateDragPosition({
        cursorPosition: { x: 100, y: 100 },
        activeDroppableId: 'test-list',
        placeholderIndex: 2,
      });
      fixture.detectChanges();
      expect(directive.isActive()).toBe(true);

      // Disabled after it became the target, with no pointer move since to re-resolve it
      component.disabled.set(true);
      fixture.detectChanges();
      dragStateService.endDrag();
      fixture.detectChanges();

      expect(component.dropEvents.length).toBe(0);

      // Re-enabling after the drag ended must not resurrect the suppressed drop either.
      component.disabled.set(false);
      fixture.detectChanges();

      expect(component.dropEvents.length).toBe(0);
    });

    it('uses the latest placeholder index when emitting a same-list drop', () => {
      const item = createMockDraggedItem({
        draggableId: 'item-2',
        droppableId: 'test-list',
      });

      dragStateService.startDrag(
        item,
        { x: 100, y: 100 },
        { x: 0, y: 0 },
        null,
        'test-list',
        2,
        1,
        true,
      );
      fixture.detectChanges();

      dragStateService.setKeyboardTargetIndex(2);

      dragStateService.endDrag();
      fixture.detectChanges();

      expect(component.dropEvents.at(-1)?.destination.index).toBe(2);
    });
  });

  describe('drop delivery at release', () => {
    const dragOntoFrom = (
      targetId: string,
      detectChanges: () => void,
      sourceId = 'other-list',
    ): void => {
      dragStateService.startDrag(
        createMockDraggedItem({ draggableId: 'item-2', droppableId: sourceId }),
        { x: 0, y: 0 },
        { x: 0, y: 0 },
        null,
        sourceId,
        null,
        0,
      );
      detectChanges();
      dragStateService.updateDragPosition({
        cursorPosition: { x: 100, y: 100 },
        activeDroppableId: targetId,
        placeholderIndex: 1,
      });
    };

    it('emits the drop inside endDrag, before any change detection', () => {
      dragOntoFrom('test-list', () => fixture.detectChanges());

      dragStateService.endDrag();

      expect(component.dropEvents.length).toBe(1);
      expect(component.dropEvents[0].destination).toEqual({
        droppableId: 'test-list',
        index: 1,
        data: { listId: 'list-1' },
      });
    });

    it('does not take a file dropped on the list for an item', () => {
      const list = fixture.debugElement.query(By.directive(VdndDroppable));

      list.nativeElement.dispatchEvent(new DragEvent('drop', { bubbles: true }));

      expect(component.dropEvents).toEqual([]);
    });

    it('lets the drop handler see the drag as over', () => {
      let draggingDuringDrop: boolean | null = null;
      directive.itemDrop.subscribe(() => (draggingDuringDrop = dragStateService.isDragging()));
      dragOntoFrom('test-list', () => fixture.detectChanges());

      dragStateService.endDrag();

      expect(draggingDuringDrop).toBe(false);
    });

    it('delivers the drop to a drop zone that is rendered only while dragging', () => {
      const host = TestBed.createComponent(DragOnlyDropZoneHostComponent);
      host.detectChanges();

      dragOntoFrom('trash', () => host.detectChanges());
      dragStateService.endDrag();
      host.detectChanges();

      expect(host.componentInstance.dropEvents.length).toBe(1);
      expect(host.componentInstance.dropEvents[0].destination.droppableId).toBe('trash');
      host.destroy();
    });

    it('warns about duplicate IDs and skips the ambiguous drop', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const host = TestBed.createComponent(DuplicateIdDroppablesHostComponent);
      host.detectChanges();
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('dup-list'));
      dragOntoFrom('dup-list', () => host.detectChanges());
      dragStateService.endDrag();
      expect(host.componentInstance.dropEvents).toEqual([]);
      host.destroy();
      warn.mockRestore();
    });

    it('follows the rendered disabled state when disabled changes without a render', () => {
      // Hit-testing and dragEnd read the rendered data-droppable-disabled attribute, so the
      // drop follows it too: a pending disable does not suppress the drop dragEnd reported.
      dragOntoFrom('test-list', () => fixture.detectChanges());
      component.disabled.set(true);

      dragStateService.endDrag();

      expect(droppableNative.hasAttribute('data-droppable-disabled')).toBe(false);
      expect(component.dropEvents.length).toBe(1);
    });

    it('does not deliver a cancelled drag', () => {
      dragOntoFrom('test-list', () => fixture.detectChanges());

      dragStateService.cancelDrag();
      fixture.detectChanges();

      expect(component.dropEvents.length).toBe(0);
    });
  });

  describe('drop emission with re-created droppables', () => {
    let host: ComponentFixture<RecreatingDroppableHostComponent>;

    const dragOnto = (targetId: string, sourceId = 'other-list'): void => {
      dragStateService.startDrag(
        createMockDraggedItem({ draggableId: 'item-2', droppableId: sourceId }),
        { x: 0, y: 0 },
        { x: 0, y: 0 },
        null,
        sourceId,
        null,
        0,
      );
      host.detectChanges();
      dragStateService.updateDragPosition({
        cursorPosition: { x: 100, y: 100 },
        activeDroppableId: targetId,
        placeholderIndex: 0,
      });
    };

    const droppableInstance = (id: string): VdndDroppable | undefined =>
      host.debugElement
        .queryAll(By.directive(VdndDroppable))
        .map((el) => el.injector.get(VdndDroppable))
        .find((instance) => instance.vdndDroppable() === id);

    beforeEach(() => {
      host = TestBed.createComponent(RecreatingDroppableHostComponent);
      host.detectChanges();
    });

    afterEach(() => {
      host.destroy();
    });

    it('emits exactly one drop when the drop handler re-creates the target', () => {
      const original = droppableInstance('recreated-list');

      dragOnto('recreated-list');
      dragStateService.endDrag();
      host.detectChanges();

      // The handler replaced the list, so a new instance with the same ID now exists.
      expect(droppableInstance('recreated-list')).not.toBe(original);
      expect(host.componentInstance.dropEvents.length).toBe(1);
      expect(host.componentInstance.dropEvents[0].destination.droppableId).toBe('recreated-list');
    });

    it('emits exactly one drop when the target was rendered active before release', () => {
      dragOnto('recreated-list');
      host.detectChanges();
      dragStateService.endDrag();
      host.detectChanges();

      expect(host.componentInstance.dropEvents.length).toBe(1);
    });

    it('does not emit a drop from a droppable created after a keyboard drop ended', () => {
      dragStateService.startDrag(
        createMockDraggedItem({ draggableId: 'item-2', droppableId: 'late-list' }),
        { x: 0, y: 0 },
        { x: 0, y: 0 },
        null,
        'late-list',
        0,
        0,
        true,
      );
      host.detectChanges();
      dragStateService.endDrag();
      host.detectChanges();

      // A droppable with the snapshot's target ID mounts after the drag is over.
      host.componentInstance.showLate.set(true);
      host.detectChanges();

      expect(droppableInstance('late-list')).toBeDefined();
      expect(host.componentInstance.dropEvents.length).toBe(0);
    });

    it('delivers the drop to a target whose re-creation is pending at release', () => {
      // E.g. a (dragEnd) handler replaces the lists; the swap renders only after the drop.
      dragOnto('recreated-list');
      host.componentInstance.recreate();
      dragStateService.endDrag();
      host.detectChanges();

      expect(host.componentInstance.dropEvents.length).toBe(1);
      expect(host.componentInstance.dropEvents[0].destination.droppableId).toBe('recreated-list');
    });

    it('emits the drop on a droppable that mounted during the drag', () => {
      dragOnto('late-list');
      host.componentInstance.showLate.set(true);
      host.detectChanges();

      dragStateService.endDrag();
      host.detectChanges();

      expect(host.componentInstance.dropEvents.length).toBe(1);
      expect(host.componentInstance.dropEvents[0].destination.droppableId).toBe('late-list');
    });

    it('emits the drop on a target re-created with the same ID during the drag', () => {
      dragOnto('recreated-list');
      host.detectChanges();
      const original = droppableInstance('recreated-list');

      host.componentInstance.recreate();
      host.detectChanges();
      expect(droppableInstance('recreated-list')).not.toBe(original);

      // The replacement is not the active target until the next pointer move re-resolves it.
      dragStateService.updateDragPosition({
        cursorPosition: { x: 101, y: 101 },
        activeDroppableId: 'recreated-list',
        placeholderIndex: 0,
      });
      dragStateService.endDrag();
      host.detectChanges();

      expect(host.componentInstance.dropEvents.length).toBe(1);
    });

    it('emits the next drop on a re-created droppable', () => {
      dragOnto('recreated-list');
      dragStateService.endDrag();
      host.detectChanges();

      dragOnto('recreated-list');
      dragStateService.endDrag();
      host.detectChanges();

      expect(host.componentInstance.dropEvents.length).toBe(2);
    });

    it('does not emit a drop from a droppable created after a cancelled drag', () => {
      dragOnto('late-list');
      dragStateService.cancelDrag();
      host.detectChanges();

      host.componentInstance.showLate.set(true);
      host.detectChanges();

      expect(host.componentInstance.dropEvents.length).toBe(0);
    });
  });

  describe('final placeholder index', () => {
    it('still emits the final placeholder index after placeholder-only updates', () => {
      // Removing per-frame caching must not lose the last placeholder position: endDrag()
      // snapshots the live signals, so the drop still carries the final index. Cross-list
      // drop keeps the index free of the same-list hidden-source adjustment.
      const item = createMockDraggedItem({ draggableId: 'item-2', droppableId: 'other-list' });
      dragStateService.startDrag(
        item,
        { x: 100, y: 100 },
        { x: 0, y: 0 },
        null,
        'other-list',
        0,
        0,
      );
      fixture.detectChanges();

      // First frame becomes the active target, later frames move the placeholder only.
      dragStateService.updateDragPosition({
        cursorPosition: { x: 100, y: 120 },
        activeDroppableId: 'test-list',
        placeholderIndex: 0,
      });
      fixture.detectChanges();

      dragStateService.updateDragPosition({
        cursorPosition: { x: 100, y: 200 },
        activeDroppableId: 'test-list',
        placeholderIndex: 3,
      });
      fixture.detectChanges();

      dragStateService.endDrag();
      fixture.detectChanges();

      expect(component.dropEvents.length).toBe(1);
      expect(component.dropEvents.at(-1)?.destination.index).toBe(3);
    });
  });

  describe('placeholderMove emission', () => {
    /** Start a same-list drag of item-1 (index 0) with the placeholder in its own slot. */
    const startSameListDrag = (): void => {
      dragStateService.startDrag(
        createMockDraggedItem(),
        { x: 0, y: 0 },
        { x: 0, y: 0 },
        null,
        'test-list',
        1, // same-list placeholder index includes the +1 hidden-source adjustment
        0,
      );
      fixture.detectChanges();
    };

    const movePlaceholder = (placeholderIndex: number | null, activeDroppableId = 'test-list') => {
      dragStateService.updateDragPosition({
        cursorPosition: { x: 0, y: 0 },
        activeDroppableId,
        placeholderIndex,
      });
      fixture.detectChanges();
    };

    it('does not emit for the initial placeholder in the dragged item own slot', () => {
      startSameListDrag();

      expect(component.placeholderMoveEvents).toEqual([]);
    });

    it('emits every displacement with drop-convention indexes', () => {
      startSameListDrag();

      movePlaceholder(3);
      movePlaceholder(4);
      movePlaceholder(1);

      expect(component.placeholderMoveEvents.map((e) => [e.previousIndex, e.currentIndex])).toEqual(
        [
          [0, 2],
          [2, 3],
          [3, 0],
        ],
      );
      expect(component.placeholderMoveEvents[0]).toEqual({
        draggableId: 'item-1',
        sourceDroppableId: 'test-list',
        droppableId: 'test-list',
        previousIndex: 0,
        currentIndex: 2,
        data: { id: 'item-1', name: 'Item 1' },
      });
    });

    it('does not emit when the placeholder index is unchanged', () => {
      startSameListDrag();

      movePlaceholder(3);
      movePlaceholder(3);

      expect(component.placeholderMoveEvents.length).toBe(1);
    });

    it('reports the source index as previous for a first placement away from the own slot', () => {
      dragStateService.startDrag(
        createMockDraggedItem(),
        { x: 0, y: 0 },
        { x: 0, y: 0 },
        null,
        'test-list',
        3,
        0,
      );
      fixture.detectChanges();

      expect(component.placeholderMoveEvents.map((e) => e.previousIndex)).toEqual([0]);
      expect(component.placeholderMoveEvents.map((e) => e.currentIndex)).toEqual([2]);
    });

    it('emits with a null previous index when entering from another droppable', () => {
      dragStateService.startDrag(
        createMockDraggedItem({ droppableId: 'other-list' }),
        { x: 0, y: 0 },
        { x: 0, y: 0 },
        null,
        'other-list',
        1,
        0,
      );
      fixture.detectChanges();

      movePlaceholder(2);

      expect(component.placeholderMoveEvents.length).toBe(1);
      expect(component.placeholderMoveEvents[0]).toEqual(
        expect.objectContaining({
          sourceDroppableId: 'other-list',
          droppableId: 'test-list',
          previousIndex: null,
          // Cross-list indexes have no hidden-source adjustment
          currentIndex: 2,
        }),
      );
    });

    it('emits on re-entering the source list after leaving it', () => {
      startSameListDrag();

      movePlaceholder(1, 'other-list');
      movePlaceholder(1);

      expect(component.placeholderMoveEvents.map((e) => [e.previousIndex, e.currentIndex])).toEqual(
        [[null, 0]],
      );
    });

    it('does not emit when the placeholder leaves or the drag ends', () => {
      startSameListDrag();
      movePlaceholder(3);
      component.placeholderMoveEvents = [];

      movePlaceholder(0, 'other-list');
      movePlaceholder(3);
      component.placeholderMoveEvents = [];
      dragStateService.endDrag();
      fixture.detectChanges();

      expect(component.placeholderMoveEvents).toEqual([]);
    });

    it('does not emit for a droppable the placeholder never enters', () => {
      dragStateService.startDrag(
        createMockDraggedItem({ droppableId: 'other-list' }),
        { x: 0, y: 0 },
        { x: 0, y: 0 },
        null,
        'other-list',
        1,
        0,
      );
      fixture.detectChanges();

      movePlaceholder(4, 'other-list');

      expect(component.placeholderMoveEvents).toEqual([]);
    });
  });

  describe('public methods', () => {
    it('getElement should return native element', () => {
      expect(directive.getElement()).toBe(droppableNative);
    });

    it('scrollBy should adjust scrollTop', () => {
      makeScrollable(droppableNative);
      directive.scrollBy(50);
      expect(droppableNative.scrollTop).toBe(50);
    });

    it('getScrollTop should return current scrollTop', () => {
      makeScrollable(droppableNative);
      droppableNative.scrollTop = 100;
      expect(directive.getScrollTop()).toBe(100);
    });

    it('getScrollHeight should return scrollHeight', () => {
      makeScrollable(droppableNative);
      expect(directive.getScrollHeight()).toBe(600);
    });
  });

  describe('cleanup on destroy', () => {
    it('should destroy cleanly before its first change detection with a bound ID', () => {
      const unrendered = TestBed.createComponent(TestHostComponent);

      expect(() => unrendered.destroy()).not.toThrow();
    });

    it('should destroy cleanly before its first change detection inside a bound group', () => {
      const unrendered = TestBed.createComponent(BoundGroupHostComponent);

      expect(() => unrendered.destroy()).not.toThrow();
    });

    it('should clean up a subclass with its own ngOnInit when destroyed while active', () => {
      const extended = TestBed.createComponent(ExtendedDroppableHostComponent);
      extended.detectChanges();
      dragStateService.startDrag(createMockDraggedItem());
      dragStateService.updateDragPosition({
        cursorPosition: { x: 100, y: 100 },
        activeDroppableId: 'extended-list',
        placeholderIndex: null,
      });
      extended.detectChanges();
      const extendedDirective = extended.debugElement
        .query(By.directive(ExtendedDroppableDirective))
        .injector.get(ExtendedDroppableDirective);

      extended.destroy();

      expect(extendedDirective.initCalls).toBe(1);
      expect(dragStateService.activeDroppableId()).toBeNull();
    });

    it('should clear active droppable if destroyed while active', () => {
      const item = createMockDraggedItem();
      dragStateService.startDrag(item);
      dragStateService.updateDragPosition({
        cursorPosition: { x: 100, y: 100 },
        activeDroppableId: 'test-list',
        placeholderIndex: null,
      });
      fixture.detectChanges();

      expect(dragStateService.activeDroppableId()).toBe('test-list');

      fixture.destroy();

      expect(dragStateService.activeDroppableId()).toBeNull();

      dragStateService.endDrag();
    });
  });

  describe('droppable registry', () => {
    it('registers its element under its ID and group once rendered', () => {
      const registry = TestBed.inject(DroppableRegistryService);

      expect(registry.getById('test-list')).toBe(droppableNative);
      expect(registry.getGroup('test-group')).toEqual([droppableNative]);
    });

    it('does not register before its first render', () => {
      const registry = TestBed.inject(DroppableRegistryService);
      const unrendered = TestBed.createComponent(BoundGroupHostComponent);

      expect(registry.getById('grouped-list')).toBeNull();

      unrendered.detectChanges();
      const element = unrendered.debugElement.query(By.directive(VdndDroppable))
        .nativeElement as HTMLElement;
      expect(registry.getById('grouped-list')).toBe(element);

      unrendered.destroy();
    });

    it('is registered by the time afterNextRender hooks of the render that created it run', async () => {
      // The drop animation and keyboard focus restore look droppables up from an
      // afterNextRender hook scheduled with the drop. A drop that re-creates the lists
      // must not leave that lookup empty.
      const registry = TestBed.inject(DroppableRegistryService);
      const host = TestBed.createComponent(RecreatedListsHostComponent);
      await host.whenStable();

      let seen: HTMLElement | null | undefined;
      host.componentInstance.lists.set([{ id: 'list-a' }, { id: 'list-b' }]);
      afterNextRender(() => (seen = registry.getById('list-b')), {
        injector: TestBed.inject(EnvironmentInjector),
      });
      await host.whenStable();

      const rendered = host.nativeElement.querySelector('[data-droppable-id="list-b"]');
      expect(rendered).not.toBeNull();
      expect(seen).toBe(rendered);
      host.destroy();
    });

    it('registers in a view refreshed only by its own change detection', async () => {
      const registry = TestBed.inject(DroppableRegistryService);
      const ref = createComponent(StandaloneDroppableComponent, {
        environmentInjector: TestBed.inject(EnvironmentInjector),
      });
      document.body.appendChild(ref.location.nativeElement);
      try {
        ref.changeDetectorRef.detectChanges();
        await TestBed.inject(ApplicationRef).whenStable();

        expect(registry.getById('standalone-list')).toBe(
          ref.location.nativeElement.querySelector('[data-droppable-id="standalone-list"]'),
        );
      } finally {
        ref.destroy();
        ref.location.nativeElement.remove();
      }
    });

    it('re-registers under the new ID when the droppable ID changes', () => {
      const registry = TestBed.inject(DroppableRegistryService);

      component.droppableId.set('renamed-list');
      fixture.detectChanges();

      expect(registry.getById('test-list')).toBeNull();
      expect(registry.getById('renamed-list')).toBe(droppableNative);
      expect(registry.getGroup('test-group')).toEqual([droppableNative]);
    });

    it('unregisters on destroy, even if its element stays in the document', () => {
      const registry = TestBed.inject(DroppableRegistryService);

      fixture.destroy();
      // Put the element back to prove it is gone from the registry, not only from the DOM.
      document.body.appendChild(droppableNative);
      try {
        expect(registry.getById('test-list')).toBeNull();
        expect(registry.getGroup('test-group')).toEqual([]);
      } finally {
        droppableNative.remove();
      }
    });
  });

  describe('auto-scroll integration', () => {
    it('should register even when the element is not scrollable at init', () => {
      // Registration must NOT depend on live DOM dimensions: a list populated from an
      // observable/HTTP renders empty first (scrollHeight === clientHeight), then grows
      // scrollable. DOM size is not reactive, so gating registration on it would leave
      // such a list permanently unregistered. AutoScrollService checks scrollability
      // fresh per drag instead.
      const registerSpy = vi.spyOn(autoScrollService, 'registerContainer');
      registerSpy.mockClear();

      const newFixture = TestBed.createComponent(TestHostComponent);
      newFixture.detectChanges();

      const newDroppableEl = newFixture.debugElement.query(By.directive(VdndDroppable))
        .nativeElement as HTMLElement;

      // No makeScrollable() call — element reports scrollHeight === clientHeight.
      expect(newDroppableEl.scrollHeight).toBe(newDroppableEl.clientHeight);
      expect(registerSpy).toHaveBeenCalledWith('test-list', newDroppableEl, {});

      newFixture.destroy();
    });

    it('should register when autoScrollEnabled changes to true after init', () => {
      const registerSpy = vi.spyOn(autoScrollService, 'registerContainer');
      registerSpy.mockClear();

      const newFixture = TestBed.createComponent(TestHostComponent);
      newFixture.componentInstance.autoScrollEnabled.set(false);
      newFixture.detectChanges();

      const newDroppableEl = newFixture.debugElement.query(By.directive(VdndDroppable))
        .nativeElement as HTMLElement;
      makeScrollable(newDroppableEl);
      newFixture.componentInstance.autoScrollConfig.set({ threshold: 80 });

      newFixture.componentInstance.autoScrollEnabled.set(true);
      newFixture.detectChanges();

      expect(registerSpy).toHaveBeenCalledWith('test-list', newDroppableEl, { threshold: 80 });

      newFixture.destroy();
    });

    it('should re-register when droppable ID changes', () => {
      const registerSpy = vi.spyOn(autoScrollService, 'registerContainer');
      const unregisterSpy = vi.spyOn(autoScrollService, 'unregisterContainer');
      registerSpy.mockClear();
      unregisterSpy.mockClear();

      const newFixture = TestBed.createComponent(TestHostComponent);
      newFixture.componentInstance.autoScrollEnabled.set(false);
      newFixture.detectChanges();

      const newDroppableEl = newFixture.debugElement.query(By.directive(VdndDroppable))
        .nativeElement as HTMLElement;
      makeScrollable(newDroppableEl);

      newFixture.componentInstance.autoScrollEnabled.set(true);
      newFixture.detectChanges();
      registerSpy.mockClear();
      unregisterSpy.mockClear();

      newFixture.componentInstance.droppableId.set('updated-list');
      newFixture.detectChanges();

      expect(unregisterSpy).toHaveBeenCalledWith('test-list', newDroppableEl);
      expect(registerSpy).toHaveBeenCalledWith('updated-list', newDroppableEl, {});

      newFixture.destroy();
    });

    it('should unregister from auto-scroll on destroy', () => {
      const unregisterSpy = vi.spyOn(autoScrollService, 'unregisterContainer');

      fixture.destroy();

      expect(unregisterSpy).toHaveBeenCalledWith('test-list', droppableNative);
    });
  });
});
