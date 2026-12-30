import type { Mock } from 'vitest';
import {
  ChangeDetectionStrategy,
  Component,
  DebugElement,
  Directive,
  ErrorHandler,
  inject,
  input,
  InputSignal,
  OnInit,
  OutputEmitterRef,
  signal,
  ViewEncapsulation,
} from '@angular/core';
import { EventDispatcher } from '@angular/core/primitives/event-dispatch';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideVdndPreviewTopLayer } from '../tokens/preview-top-layer.token';
import { VdndDraggable } from './draggable.directive';
import { VdndDroppable } from './droppable.directive';
import { VdndScrollable } from './scrollable.directive';
import { VdndVirtualViewport } from '../components/virtual-viewport.component';
import { VdndPlaceholder } from '../components/placeholder.component';
import { OverlayContainerService } from '../services/overlay-container.service';
import { DragStateService } from '../services/drag-state.service';
import { PositionCalculatorService } from '../services/position-calculator.service';
import { AutoScrollService } from '../services/auto-scroll.service';
import { ElementCloneService } from '../services/element-clone.service';
import { KeyboardDragService } from '../services/keyboard-drag.service';
import { DragStartEvent, DragEndEvent, DropEvent } from '../models/drag-drop.models';
import { VdndGroup } from './droppable-group.directive';

// A web component whose input lives in its shadow DOM, like the form controls of many UI libraries
class ShadowInputElement extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' }).innerHTML = '<input type="text" />';
  }
}
if (!customElements.get('test-shadow-input')) {
  customElements.define('test-shadow-input', ShadowInputElement);
}

// The same with a closed shadow root, which the draggable can't look into
class ClosedShadowInputElement extends HTMLElement {
  readonly input = document.createElement('input');

  constructor() {
    super();
    this.attachShadow({ mode: 'closed' }).append(this.input);
  }
}
if (!customElements.get('test-closed-shadow-input')) {
  customElements.define('test-closed-shadow-input', ClosedShadowInputElement);
}

// A web component that is a button: what is in it goes into a <button> in its shadow DOM
class ShadowButtonElement extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' }).innerHTML = '<button><slot></slot></button>';
  }
}
if (!customElements.get('test-shadow-button')) {
  customElements.define('test-shadow-button', ShadowButtonElement);
}

// A row component that renders its controls in a shadow DOM of its own
@Component({
  selector: 'vdnd-test-shadow-row',
  encapsulation: ViewEncapsulation.ShadowDom,
  template: `<input /><button>Open</button>`,
})
class ShadowRowComponent {}

@Component({
  template: `
    <div vdndDroppable="shadow-rows" vdndGroup="test-group">
      <vdnd-test-shadow-row vdndDraggable="row" />
      <vdnd-test-shadow-row vdndDraggable="disabled-row" [disabled]="true" />
    </div>
  `,
  imports: [ShadowRowComponent, VdndDraggable, VdndDroppable, VdndGroup],
})
class ShadowRowsHostComponent {}

// Test host component
@Component({
  template: `
    <div
      [vdndDroppable]="listId()"
      vdndGroup="test-group"
      style="height: 400px; overflow: auto; padding-top: 20px; row-gap: 10px;"
      (itemDrop)="onDrop($event)"
    >
      <div data-draggable-id="preceding-item-1"></div>
      <div data-draggable-id="preceding-item-2"></div>
      <div
        [vdndDraggable]="draggableId()"
        [vdndDraggableData]="itemData()"
        [disabled]="disabled()"
        [dragHandle]="dragHandle()"
        [dragThreshold]="dragThreshold()"
        [dragDelay]="dragDelay()"
        [lockAxis]="lockAxis()"
        style="height: 50px; width: 200px;"
        (dragStart)="onDragStart($event)"
        (dragEnd)="onDragEnd($event)"
        (keydown)="keysSeenPrevented.push($event.defaultPrevented)"
      >
        <span class="handle">Handle</span>
        <span class="content">Content</span>
        <button>Button</button>
        <input type="text" />
      </div>
      @if (followingItemId(); as id) {
        <div [attr.data-draggable-id]="id"></div>
      }
    </div>
    <div
      vdndDroppable="foreign-list"
      vdndGroup="test-group"
      style="height: 400px; overflow: auto;"
    ></div>
  `,
  imports: [VdndDraggable, VdndDroppable, VdndGroup],
})
class TestHostComponent {
  listId = signal('test-list');
  draggableId = signal('test-item');
  itemData = signal<unknown>({ id: 1, name: 'Test Item' });
  /** The item a row after the draggable renders, if any */
  followingItemId = signal<string | null>(null);
  disabled = signal(false);
  dragHandle = signal<string | undefined>(undefined);
  dragThreshold = signal(5);
  dragDelay = signal<number | undefined>(undefined);
  lockAxis = signal<'x' | 'y' | null>(null);

  dragStartEvents: DragStartEvent[] = [];
  dragEndEvents: DragEndEvent[] = [];
  dropEvents: DropEvent[] = [];
  /** `defaultPrevented` of each key event a (keydown) listener of the consumer saw on the item */
  keysSeenPrevented: boolean[] = [];
  /** Order in which the end-of-drag outputs fired */
  endOutputs: string[] = [];

  onDragStart(event: DragStartEvent): void {
    this.dragStartEvents.push(event);
  }

  onDragEnd(event: DragEndEvent): void {
    this.dragEndEvents.push(event);
    this.endOutputs.push('dragEnd');
  }

  onDrop(event: DropEvent): void {
    this.dropEvents.push(event);
    this.endOutputs.push('itemDrop');
  }
}

// Draggable whose required ID input is bound, so it has no value before the first render
@Component({
  template: `<div [vdndDraggable]="id" vdndGroup="test-group"></div>`,
  imports: [VdndDraggable, VdndGroup],
})
class BoundIdHostComponent {
  id = 'bound-item';
}

// A vdnd-virtual-viewport droppable with plain rows (no *vdndVirtualFor, so no strategy)
@Component({
  template: `
    <vdnd-virtual-viewport
      vdndDroppable="viewport-list"
      vdndGroup="test-group"
      [itemHeight]="50"
      style="height: 400px"
    >
      <div data-draggable-id="viewport-row-1"></div>
      <div data-draggable-id="viewport-row-2"></div>
      <div vdndDraggable="viewport-row-3" (dragStart)="dragStartEvents.push($event)"></div>
    </vdnd-virtual-viewport>
  `,
  imports: [VdndVirtualViewport, VdndDroppable, VdndDraggable, VdndGroup],
})
class ViewportRowsHostComponent {
  dragStartEvents: DragStartEvent[] = [];
}

// A plain list whose draggables are each wrapped in a row element, one row holding a nested list
@Component({
  template: `
    <div vdndDroppable="wrapped-list" vdndGroup="test-group" (itemDrop)="dropEvents.push($event)">
      <div>
        <div vdndDraggable="one">
          One
          <div vdndDroppable="nested-list" vdndGroup="test-group">
            <div><div vdndDraggable="nested-a"></div></div>
            <div><div vdndDraggable="nested-b"></div></div>
          </div>
        </div>
      </div>
      <div><div vdndDraggable="two">Two</div></div>
      <div>
        <div vdndDraggable="three" (dragStart)="dragStartEvents.push($event)">Three</div>
      </div>
    </div>
  `,
  imports: [VdndDroppable, VdndDraggable, VdndGroup],
})
class WrappedRowsHostComponent {
  dragStartEvents: DragStartEvent[] = [];
  dropEvents: DropEvent[] = [];
}

// Two plain lists of the same items, whose rows follow the items or stay in place as they change
@Component({
  template: `
    <div vdndDroppable="by-item" vdndGroup="test-group" (itemDrop)="dropEvents.push($event)">
      @for (id of ids(); track id) {
        <div [vdndDraggable]="id" (dragEnd)="dragEndEvents.push($event)"></div>
      }
    </div>
    <div vdndDroppable="by-index" vdndGroup="test-group" (itemDrop)="dropEvents.push($event)">
      @for (id of ids(); track $index) {
        <div [vdndDraggable]="id" (dragEnd)="dragEndEvents.push($event)"></div>
      }
    </div>
  `,
  imports: [VdndDroppable, VdndDraggable, VdndGroup],
})
class LiveListsHostComponent {
  readonly ids = signal(['a', 'b', 'c', 'd']);
  readonly dropEvents: DropEvent[] = [];
  readonly dragEndEvents: DragEndEvent[] = [];
}

// A plain list that renders the public placeholder among its items (always, or while dragging)
@Component({
  template: `
    <div
      vdndDroppable="placeholder-list"
      vdndGroup="test-group"
      (itemDrop)="dropEvents.push($event)"
    >
      <div vdndDraggable="first" style="height: 50px">First</div>
      @if (alwaysShowPlaceholder() || dragState.isDragging()) {
        <vdnd-placeholder [height]="50" />
      }
      <div vdndDraggable="second" style="height: 50px" (dragStart)="dragStartEvents.push($event)">
        Second
      </div>
    </div>
  `,
  imports: [VdndDroppable, VdndDraggable, VdndPlaceholder, VdndGroup],
})
class PlaceholderListHostComponent {
  readonly dragState = inject(DragStateService);
  readonly alwaysShowPlaceholder = signal(false);
  dragStartEvents: DragStartEvent[] = [];
  dropEvents: DropEvent[] = [];
}

// A consumer directive that extends the draggable and runs its own setup after the draggable's
@Directive({ selector: '[vdndTestExtendedDraggable]' })
class ExtendedDraggableDirective extends VdndDraggable implements OnInit {
  setUp = false;

  override ngOnInit(): void {
    super.ngOnInit();
    this.setUp = true;
  }
}

// A consumer directive that overrides a key handler
@Directive({ selector: '[vdndTestKeyOverridingDraggable]' })
class KeyOverridingDraggableDirective extends VdndDraggable {
  failure: Error | null = null;

  protected override onEnterKey(): boolean {
    return false;
  }

  protected override onKeyboardActivate(event: Event): void {
    if (this.failure) {
      throw this.failure;
    }
    super.onKeyboardActivate(event);
  }
}

@Component({
  template: `
    <div vdndDroppable="overriding-list" vdndGroup="test-group">
      <div vdndTestKeyOverridingDraggable vdndDraggable="overriding-item"></div>
    </div>
  `,
  imports: [KeyOverridingDraggableDirective, VdndDroppable, VdndGroup],
})
class KeyOverridingHostComponent {}

@Component({
  template: `
    <div vdndDroppable="extended-list" vdndGroup="test-group">
      <div vdndTestExtendedDraggable vdndDraggable="extended-item"></div>
    </div>
  `,
  imports: [ExtendedDraggableDirective, VdndDroppable, VdndGroup],
})
class ExtendedDraggableHostComponent {}

// A consumer directive that overrides the pointer press handler
@Directive({ selector: '[vdndTestPressOverridingDraggable]' })
class PressOverridingDraggableDirective extends VdndDraggable {
  failure: Error | null = null;

  protected override onPointerDown(event: MouseEvent | TouchEvent, isTouch: boolean): void {
    if (this.failure) {
      throw this.failure;
    }
    super.onPointerDown(event, isTouch);
  }
}

@Component({
  template: `
    <div
      vdndTestPressOverridingDraggable
      vdndDraggable="press-overriding-item"
      vdndGroup="test-group"
    ></div>
  `,
  imports: [PressOverridingDraggableDirective, VdndGroup],
})
class PressOverridingHostComponent {}

// Draggables that are themselves controls
@Component({
  template: `
    <div vdndDroppable="control-list" vdndGroup="test-group">
      <button type="button" vdndDraggable="button-item">
        <span class="label">Button item</span>
      </button>
      <input type="text" vdndDraggable="input-item" />
      <textarea vdndDraggable="textarea-item"></textarea>
      <select vdndDraggable="select-item">
        <option>One</option>
      </select>
      <div contenteditable="true" vdndDraggable="editable-item">
        <span class="text">Editable item</span>
      </div>
      <!-- A block that is its own editing host, with a non-editable grip -->
      <div contenteditable="true" vdndDraggable="editable-handle-item" dragHandle=".grip">
        <span class="grip" contenteditable="false" tabindex="0">::</span>
        <span class="text">Editable block</span>
      </div>
      <!-- An editable block whose handle selector matches the block itself -->
      <div contenteditable="true" class="blk" vdndDraggable="self-handle-item" dragHandle=".blk">
        <span class="text">Self-handle block</span>
      </div>
      @for (type of buttonLikeInputTypes; track type) {
        <input [type]="type" [vdndDraggable]="type + '-input-item'" />
      }
      <input type="checkbox" vdndDraggable="checkbox-item" />
    </div>
  `,
  imports: [VdndDraggable, VdndDroppable, VdndGroup],
})
class ControlDraggablesHostComponent {
  readonly buttonLikeInputTypes = ['button', 'submit', 'reset', 'image'];
}

// A draggable rendered with a drag delay from the start, as lists that scroll by touch are
@Component({
  template: `<div vdndDraggable="delayed-item" vdndGroup="test-group" [dragDelay]="300"></div>`,
  imports: [VdndDraggable, VdndGroup],
})
class DelayedHostComponent {}

// Disabled draggables, most of which do something else as well
@Component({
  template: `
    <button vdndDraggable="button" [disabled]="true">Open</button>
    <a vdndDraggable="link" href="#" [disabled]="true">Open</a>
    <input vdndDraggable="input" [disabled]="true" />
    <select vdndDraggable="select" [disabled]="true"></select>
    <textarea vdndDraggable="textarea" [disabled]="true"></textarea>
    <details><summary vdndDraggable="summary" [disabled]="true">More</summary></details>
    <div vdndDraggable="editor" contenteditable [disabled]="true">Text</div>
    <a vdndDraggable="no-link" [disabled]="true">Row</a>
    <div vdndDraggable="row" [disabled]="true">Row</div>
    <div vdndDraggable="read-only" contenteditable="false" [disabled]="true">Row</div>
  `,
  imports: [VdndDraggable],
})
class DisabledDraggablesHostComponent {}

// A constrained list inside an open shadow root, scrolled by a `.vdnd-scrollable` outside it

@Component({
  selector: 'vdnd-test-shadow-list',
  encapsulation: ViewEncapsulation.ShadowDom,
  template: `
    <div vdndDroppable="shadow-list" vdndGroup="test-group" [constrainToContainer]="true">
      <div vdndDraggable="shadow-item" style="height: 50px; width: 200px;"></div>
    </div>
  `,
  imports: [VdndDraggable, VdndDroppable, VdndGroup],
})
class ShadowListComponent {}

@Component({
  template: `<div class="vdnd-scrollable"><vdnd-test-shadow-list /></div>`,
  imports: [ShadowListComponent],
})
class ShadowListHostComponent {}

// A constrained list in a `vdndScrollable` whose top and bottom sticky content covers
@Component({
  template: `
    <div vdndScrollable [scrollInsetTop]="insetTop()" [scrollInsetBottom]="40">
      <div vdndDroppable="inset-list" vdndGroup="test-group" [constrainToContainer]="true">
        <div vdndDraggable="inset-item"></div>
      </div>
    </div>
  `,
  imports: [VdndScrollable, VdndDroppable, VdndDraggable, VdndGroup],
})
class InsetScrollableHostComponent {
  readonly insetTop = signal(60);
}

// A constrained list in a column scroller, inside a page scroller whose sticky header covers its top
@Component({
  template: `
    <div vdndScrollable [scrollInsetTop]="60" data-testid="page">
      <div vdndScrollable data-testid="column">
        <div vdndDroppable="nested-list" vdndGroup="test-group" [constrainToContainer]="true">
          <div vdndDraggable="nested-item"></div>
        </div>
      </div>
    </div>
  `,
  imports: [VdndScrollable, VdndDroppable, VdndDraggable, VdndGroup],
})
class NestedInsetScrollableHostComponent {}

// A draggable an `@if` inside its list removes, while the list itself stays
@Component({
  template: `
    <div vdndDroppable="surviving-list" vdndGroup="test-group">
      @if (show()) {
        <div
          vdndDraggable="conditional-item"
          (dragStart)="dragStartEvents.push($event)"
          (dragEnd)="dragEndEvents.push($event)"
        ></div>
      }
    </div>
  `,
  imports: [VdndDraggable, VdndDroppable, VdndGroup],
})
class ConditionalDraggableHostComponent {
  show = signal(true);
  dragStartEvents: DragStartEvent[] = [];
  dragEndEvents: DragEndEvent[] = [];
}

/** Whether `addEventListener` options make the listener passive */
function isPassive(options: boolean | AddEventListenerOptions | undefined): boolean {
  return typeof options === 'object' && options.passive === true;
}

describe('preview layer configuration', () => {
  it.each([
    { global: true, local: undefined, expected: true },
    { global: true, local: false, expected: false },
    { global: false, local: true, expected: true },
  ])('uses the nearest provider (app $global, component $local)', ({ global, local, expected }) => {
    TestBed.configureTestingModule({
      imports: [TestHostComponent],
      providers: [provideVdndPreviewTopLayer(global)],
    });
    if (local !== undefined) {
      TestBed.overrideComponent(TestHostComponent, {
        add: { providers: [provideVdndPreviewTopLayer(local)] },
      });
    }
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();
    const row = fixture.nativeElement.querySelector('[data-draggable-id="test-item"]');
    row.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    const dragState = TestBed.inject(DragStateService);
    expect(dragState.draggedItem()?.previewTopLayer).toBe(expected);
    dragState.cancelDrag();
    fixture.destroy();
  });
});

describe('errors from overridden draggable handlers', () => {
  let errors: unknown[];

  beforeEach(() => {
    errors = [];
    const handler: ErrorHandler = { handleError: (error: unknown) => errors.push(error) };
    TestBed.configureTestingModule({ providers: [{ provide: ErrorHandler, useValue: handler }] });
  });

  it('reports a press handler failure to the application ErrorHandler', () => {
    const fixture = TestBed.createComponent(PressOverridingHostComponent);
    fixture.detectChanges();
    const item = fixture.debugElement.query(By.css('[data-draggable-id="press-overriding-item"]'));
    const failure = new Error('press handler failed');
    item.injector.get(PressOverridingDraggableDirective).failure = failure;
    const touch = new Touch({
      identifier: 0,
      target: item.nativeElement,
      clientX: 100,
      clientY: 100,
    });

    item.nativeElement.dispatchEvent(
      new TouchEvent('touchstart', {
        touches: [touch],
        changedTouches: [touch],
        bubbles: true,
        cancelable: true,
      }),
    );

    expect(errors).toHaveLength(1);
    expect(errors[0]).toBe(failure);
  });

  it('reports a key handler failure to the application ErrorHandler', () => {
    const fixture = TestBed.createComponent(KeyOverridingHostComponent);
    fixture.detectChanges();
    const item = fixture.debugElement.query(By.css('[data-draggable-id="overriding-item"]'));
    const failure = new Error('key handler failed');
    item.injector.get(KeyOverridingDraggableDirective).failure = failure;

    item.nativeElement.dispatchEvent(
      new KeyboardEvent('keydown', { key: ' ', code: 'Space', cancelable: true }),
    );

    expect(errors).toHaveLength(1);
    expect(errors[0]).toBe(failure);
  });
});

describe('VdndDraggable', () => {
  let fixture: ComponentFixture<TestHostComponent>;
  let component: TestHostComponent;
  let draggableEl: DebugElement;
  let draggableNative: HTMLElement;
  let directive: VdndDraggable;
  let dragStateService: DragStateService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [TestHostComponent],
      providers: [
        DragStateService,
        PositionCalculatorService,
        AutoScrollService,
        ElementCloneService,
      ],
    });

    // These directive fixtures omit the application shell that hosts the preview.
    TestBed.inject(OverlayContainerService).setPreviewMounted(true);
    fixture = TestBed.createComponent(TestHostComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    draggableEl = fixture.debugElement.query(By.directive(VdndDraggable));
    draggableNative = draggableEl.nativeElement;
    directive = draggableEl.injector.get(VdndDraggable);
    dragStateService = TestBed.inject(DragStateService);
  });

  afterEach(() => {
    dragStateService.endDrag();
    fixture.destroy();
  });

  /**
   * Press on `target` and move the pointer past the 5px threshold — the full gesture that
   * starts a pointer drag. A mousedown alone never starts one, so negative tests must use this.
   */
  function attemptPointerDrag(target: Element, button = 0): void {
    target.dispatchEvent(
      new MouseEvent('mousedown', {
        clientX: 100,
        clientY: 100,
        button,
        bubbles: true,
        cancelable: true,
        // As the browser's own events: from inside a web component they reach the draggable too
        composed: true,
      }),
    );
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 100, clientY: 120 }));
  }

  /** A touch event of one finger on `target`, `y` px down the page */
  function touchEvent(type: 'touchstart' | 'touchmove', y: number, target: Element): TouchEvent {
    const touch = new Touch({ identifier: 0, target, clientX: 100, clientY: y });
    return new TouchEvent(type, {
      touches: [touch],
      changedTouches: [touch],
      bubbles: true,
      cancelable: true,
    });
  }

  /** Put a finger on `target`, 100px down the page */
  function touchDown(target: Element = draggableNative): TouchEvent {
    const press = touchEvent('touchstart', 100, target);
    target.dispatchEvent(press);
    return press;
  }

  /** Move that finger to 120px down the page, past the threshold */
  function touchMove(): TouchEvent {
    const move = touchEvent('touchmove', 120, draggableNative);
    document.dispatchEvent(move);
    return move;
  }

  /** Press Space on `target`, as the browser does: the event leaves a web component it is in */
  function pressSpaceOn(target: Element): KeyboardEvent {
    const space = new KeyboardEvent('keydown', {
      key: ' ',
      code: 'Space',
      bubbles: true,
      cancelable: true,
      composed: true,
    });
    target.dispatchEvent(space);
    return space;
  }

  it('should start a drag when pressing and moving past the threshold', () => {
    attemptPointerDrag(draggableNative);

    expect(dragStateService.isDragging()).toBe(true);
    expect(component.dragStartEvents.length).toBe(1);
  });

  it('should hit-test the release against the lists as they are at release', () => {
    const positionCalculator = TestBed.inject(PositionCalculatorService);
    attemptPointerDrag(draggableNative);
    const invalidate = vi.spyOn(positionCalculator, 'invalidateDroppableRects');
    const hitTest = vi.spyOn(positionCalculator, 'findDroppableAtPoint');

    document.dispatchEvent(new MouseEvent('mouseup', { clientX: 100, clientY: 120 }));

    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(hitTest).toHaveBeenCalledTimes(1);
    expect(invalidate.mock.invocationCallOrder[0]).toBeLessThan(
      hitTest.mock.invocationCallOrder[0],
    );
  });

  it('should cancel a pointer drag when the window loses focus mid-drag', () => {
    attemptPointerDrag(draggableNative);

    window.dispatchEvent(new Event('blur'));
    fixture.detectChanges();

    expect(dragStateService.isDragging()).toBe(false);
    expect(component.dragEndEvents.length).toBe(1);
    expect(component.dragEndEvents[0].cancelled).toBe(true);
    expect(draggableNative.style.display).not.toBe('none');
  });

  describe('initialization', () => {
    it('should have data-draggable-id attribute', () => {
      expect(draggableNative.getAttribute('data-draggable-id')).toBe('test-item');
    });

    it('should show a new ID in data-draggable-id', () => {
      component.draggableId.set('other-item');
      fixture.detectChanges();

      expect(draggableNative.getAttribute('data-draggable-id')).toBe('other-item');
    });

    it('should show as dragged while its ID is the dragged item', () => {
      dragStateService.startDrag({
        draggableId: 'other-item',
        droppableId: 'list',
        element: document.createElement('div'),
        height: 50,
        width: 100,
      });
      fixture.detectChanges();
      expect(draggableNative.classList.contains('vdnd-draggable-dragging')).toBe(false);

      // As a recycled row that renders the dragged item, then another one again
      component.draggableId.set('other-item');
      fixture.detectChanges();
      expect(draggableNative.classList.contains('vdnd-draggable-dragging')).toBe(true);
      expect(draggableNative.style.display).toBe('none');

      component.draggableId.set('test-item');
      fixture.detectChanges();
      expect(draggableNative.classList.contains('vdnd-draggable-dragging')).toBe(false);
      expect(draggableNative.style.display).toBe('');
    });

    it('should have vdnd-draggable class', () => {
      expect(draggableNative.classList.contains('vdnd-draggable')).toBe(true);
    });

    it('should have tabindex 0 when not disabled', () => {
      expect(draggableNative.getAttribute('tabindex')).toBe('0');
    });

    it('should not have vdnd-draggable-dragging class initially', () => {
      expect(draggableNative.classList.contains('vdnd-draggable-dragging')).toBe(false);
    });
  });

  describe('disabled state', () => {
    it('should have vdnd-draggable-disabled class when disabled', () => {
      component.disabled.set(true);
      fixture.detectChanges();

      expect(draggableNative.classList.contains('vdnd-draggable-disabled')).toBe(true);
    });

    it('should have tabindex -1 when disabled', () => {
      component.disabled.set(true);
      fixture.detectChanges();

      expect(draggableNative.getAttribute('tabindex')).toBe('-1');
    });

    it('should leave the tab order to the browser when it does more than drag', () => {
      const host = TestBed.createComponent(DisabledDraggablesHostComponent);
      host.detectChanges();

      const idsOf = (selector: string): (string | null)[] =>
        [...(host.nativeElement as HTMLElement).querySelectorAll(selector)].map((element) =>
          element.getAttribute('data-draggable-id'),
        );
      expect(idsOf('[tabindex="0"]')).toEqual([]);
      expect(idsOf('[tabindex="-1"]')).toEqual(['row', 'read-only']);
      expect(idsOf('[data-draggable-id]:not([tabindex])')).toEqual([
        'button',
        'link',
        'input',
        'select',
        'textarea',
        'summary',
        'editor',
        'no-link',
      ]);
    });

    it('should keep the controls it renders in its shadow DOM in the tab order', () => {
      const host = TestBed.createComponent(ShadowRowsHostComponent);
      host.detectChanges();
      const row = (host.nativeElement as HTMLElement).querySelector(
        '[data-draggable-id="disabled-row"]',
      )!;

      // -1 on a component takes all of its shadow DOM out of the tab order
      expect(row.hasAttribute('tabindex')).toBe(false);
    });

    it('should show it is enabled again when disabled turns off', () => {
      component.disabled.set(true);
      fixture.detectChanges();

      component.disabled.set(false);
      fixture.detectChanges();

      expect(draggableNative.classList.contains('vdnd-draggable-disabled')).toBe(false);
      expect(draggableNative.getAttribute('tabindex')).toBe('0');
    });

    it('should not start drag when disabled', () => {
      component.disabled.set(true);
      fixture.detectChanges();

      attemptPointerDrag(draggableNative);

      expect(dragStateService.isDragging()).toBe(false);
    });

    it('should not start a drag from a press made before it was disabled', () => {
      draggableNative.dispatchEvent(
        new MouseEvent('mousedown', {
          clientX: 100,
          clientY: 100,
          button: 0,
          bubbles: true,
          cancelable: true,
        }),
      );
      component.disabled.set(true);
      fixture.detectChanges();

      document.dispatchEvent(new MouseEvent('mousemove', { clientX: 100, clientY: 120 }));

      expect(dragStateService.isDragging()).toBe(false);
      expect(component.dragStartEvents).toEqual([]);
    });
  });

  // The types are what `npm run typecheck` checks: the tests run without them
  it('gives its own events the type of its data', () => {
    interface Task {
      title: string;
    }

    expectTypeOf<VdndDraggable<Task>['vdndDraggableData']>().toEqualTypeOf<InputSignal<Task>>();
    expectTypeOf<VdndDraggable<Task>['dragStart']>().toEqualTypeOf<
      OutputEmitterRef<DragStartEvent<Task>>
    >();
    expectTypeOf<VdndDraggable<Task>['dragEnd']>().toEqualTypeOf<
      OutputEmitterRef<DragEndEvent<Task>>
    >();
  });

  describe('mousedown handling', () => {
    it('should not start drag on right click', () => {
      attemptPointerDrag(draggableNative, 2);

      expect(dragStateService.isDragging()).toBe(false);
    });

    it('should leave a press alone that Angular replays after hydration', () => {
      // With withEventReplay(), Angular runs the listeners of presses from before hydration after
      // it. The pointer can be up by then, and preventDefault() and composedPath() throw.
      const pressed = document.body.appendChild(document.createElement('i'));
      const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
      pressed.dispatchEvent(press);
      pressed.remove();
      draggableNative.setAttribute('jsaction', 'mousedown:;');
      const replay = new EventDispatcher((event) =>
        draggableEl.triggerEventHandler('mousedown', event),
      );

      expect(() =>
        replay.dispatch({
          eventType: 'mousedown',
          event: press,
          targetElement: draggableNative.querySelector('.content')!,
          eic: document.body,
          timeStamp: 0,
          eirp: true,
        }),
      ).not.toThrow();

      document.dispatchEvent(new MouseEvent('mousemove', { clientX: 0, clientY: 20 }));
      expect(dragStateService.isDragging()).toBe(false);
    });

    it('should not start drag when pressing on a button', () => {
      attemptPointerDrag(draggableNative.querySelector('button')!);

      expect(dragStateService.isDragging()).toBe(false);
    });

    it('should not start drag when pressing on an input', () => {
      attemptPointerDrag(draggableNative.querySelector('input')!);

      expect(dragStateService.isDragging()).toBe(false);
    });

    it('should prevent default on mousedown', () => {
      const mousedown = new MouseEvent('mousedown', {
        clientX: 100,
        clientY: 100,
        button: 0,
        bubbles: true,
        cancelable: true,
      });
      draggableNative.dispatchEvent(mousedown);

      expect(mousedown.defaultPrevented).toBe(true);
    });

    describe('the focus after a press', () => {
      let field: HTMLInputElement;

      function press(target: Element = draggableNative): void {
        target.dispatchEvent(
          new MouseEvent('mousedown', {
            clientX: 100,
            clientY: 100,
            button: 0,
            bubbles: true,
            cancelable: true,
          }),
        );
      }

      function release(): void {
        document.dispatchEvent(new MouseEvent('mouseup', { clientX: 100, clientY: 100 }));
      }

      /** Adds an element to the item */
      function append(html: string): HTMLElement {
        draggableNative.insertAdjacentHTML('beforeend', html);
        return draggableNative.lastElementChild as HTMLElement;
      }

      beforeEach(() => {
        field = document.createElement('input');
        document.body.append(field);
        field.focus();
      });

      afterEach(() => field.remove());

      it('should go to the item on a click, without a focus ring', () => {
        press();
        // Not yet: what closes as it loses the focus could move the rows before the drag starts
        expect(document.activeElement).toBe(field);

        release();

        expect(document.activeElement).toBe(draggableNative);
        expect(draggableNative.matches(':focus-visible')).toBe(false);
      });

      it('should not scroll the list to an item that is partly in view', () => {
        const list = draggableNative.parentElement!;
        draggableNative.style.marginBottom = '1000px';
        list.scrollTop = 40;

        press();
        release();

        expect(document.activeElement).toBe(draggableNative);
        expect(list.scrollTop).toBe(40);
      });

      it('should stay where it is when the press becomes a drag', () => {
        attemptPointerDrag(draggableNative);
        expect(dragStateService.isDragging()).toBe(true);

        release();
        fixture.detectChanges();

        expect(dragStateService.isDragging()).toBe(false);
        expect(document.activeElement).toBe(field);
      });

      it('should stay where it is when the drag was cancelled before the release', () => {
        attemptPointerDrag(draggableNative);
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(dragStateService.isDragging()).toBe(false);

        release();

        expect(document.activeElement).toBe(field);
      });

      it.each<[string, () => HTMLElement, string?]>([
        ['a link', () => append('<a href="#">Open</a>')],
        ['a part that scrolls', () => append('<p style="height: 1em; overflow: auto">1<br>2</p>')],
        ['a focusable handle', () => append('<i class="grip" tabindex="0">::</i>'), '.grip'],
      ])('should go to the item when %s in it is clicked', (_, pressed, dragHandle) => {
        component.dragHandle.set(dragHandle);
        fixture.detectChanges();

        press(pressed());
        release();

        expect(document.activeElement).toBe(draggableNative);
      });

      it('should not go to what is around the item, such as a dialog', () => {
        draggableNative.parentElement!.tabIndex = -1;
        draggableNative.addEventListener('focus', () => field.focus());

        press();
        release();

        expect(document.activeElement).toBe(field);
      });

      it('should stay on a handle that has it', () => {
        const handle = draggableNative.querySelector('button')!;
        component.dragHandle.set('button');
        fixture.detectChanges();
        handle.focus();

        press(handle);
        release();

        expect(document.activeElement).toBe(handle);
      });

      it('should go to the item when what had it is gone by then', () => {
        press();
        field.remove();
        release();

        expect(document.activeElement).toBe(draggableNative);
      });

      it('should stay in an editor that the app has opened since the press', () => {
        const editor = document.createElement('input');
        field.after(editor);

        press();
        editor.focus();
        release();

        expect(document.activeElement).toBe(editor);
        editor.remove();
      });

      it('should stay in one that the app has opened in the web component that had it', () => {
        const host = document.createElement('div');
        const root = host.attachShadow({ mode: 'open' });
        root.innerHTML = '<input class="search" /><input class="editor" />';
        field.after(host);
        root.querySelector<HTMLElement>('.search')!.focus();

        press();
        root.querySelector<HTMLElement>('.editor')!.focus();
        release();

        expect(root.activeElement).toBe(root.querySelector('.editor'));
        host.remove();
      });

      it('should stay where it is when something in the item cancels the press', () => {
        const content = draggableNative.querySelector('.content')!;
        content.addEventListener('mousedown', (event) => event.preventDefault());

        press(content);
        release();

        expect(document.activeElement).toBe(field);
      });

      it.each([
        ['an item', null],
        ['an item that is not editable itself', 'false'],
      ])('should stay in the editor around %s', (_, contentEditable) => {
        const editor = draggableNative.parentElement!;
        editor.setAttribute('contenteditable', 'true');
        if (contentEditable) draggableNative.setAttribute('contenteditable', contentEditable);
        editor.focus();

        press();
        release();

        expect(document.activeElement).toBe(editor);
      });

      it('should stay in the editor around a list in a web component', () => {
        const editor = document.createElement('div');
        editor.setAttribute('contenteditable', 'true');
        editor.attachShadow({ mode: 'open' }).append(draggableNative.parentElement!);
        document.body.append(editor);
        editor.focus();

        press();
        release();

        expect(editor.shadowRoot!.activeElement).toBeNull();
        expect(document.activeElement).toBe(editor);
        editor.remove();
      });

      it('should stay where it is when the row renders another item by then', () => {
        press();
        component.draggableId.set('another-item');
        fixture.detectChanges();
        release();

        expect(document.activeElement).toBe(field);
      });

      it("should stay where it is after a touch that is the drag's from the start", () => {
        component.dragDelay.set(0);
        fixture.detectChanges();

        touchDown();
        document.dispatchEvent(new TouchEvent('touchend'));

        expect(document.activeElement).toBe(field);
      });
    });

    it('should not mark a mouse drag as a touch drag', () => {
      attemptPointerDrag(draggableNative);
      fixture.detectChanges();

      expect(document.body.classList.contains('vdnd-dragging')).toBe(true);
      expect(document.body.classList.contains('vdnd-dragging-touch')).toBe(false);
    });

    it('should not start drag when pressing inside an editable element in the row', () => {
      const editable = draggableNative.querySelector('.content') as HTMLElement;
      editable.setAttribute('contenteditable', 'true');

      attemptPointerDrag(editable);

      expect(dragStateService.isDragging()).toBe(false);
    });

    it('should start a drag when pressing a contenteditable="false" element in the row', () => {
      const notEditable = draggableNative.querySelector('.content') as HTMLElement;
      notEditable.setAttribute('contenteditable', 'false');

      attemptPointerDrag(notEditable);

      expect(dragStateService.isDragging()).toBe(true);
    });

    it('should start a drag inside a draggable that sits in a contenteditable element', () => {
      // Draggable blocks in a rich-text editor
      const editor = document.createElement('div');
      editor.setAttribute('contenteditable', 'true');
      draggableNative.parentElement!.insertBefore(editor, draggableNative);
      editor.appendChild(draggableNative);

      attemptPointerDrag(draggableNative.querySelector('.content')!);

      expect(dragStateService.isDragging()).toBe(true);
      expect(component.dragStartEvents.length).toBe(1);
    });

    it('should start a drag inside a draggable that sits in a button', () => {
      const outer = document.createElement('button');
      draggableNative.parentElement!.insertBefore(outer, draggableNative);
      outer.appendChild(draggableNative);

      attemptPointerDrag(draggableNative.querySelector('.content')!);

      expect(dragStateService.isDragging()).toBe(true);
    });

    it('should start a drag when pressing a contenteditable="FALSE" element in the row', () => {
      // Browsers read the attribute value case-insensitively
      const notEditable = draggableNative.querySelector('.content') as HTMLElement;
      notEditable.setAttribute('contenteditable', 'FALSE');

      attemptPointerDrag(notEditable);

      expect(dragStateService.isDragging()).toBe(true);
    });

    describe('on draggables that are controls', () => {
      let controlsFixture: ComponentFixture<ControlDraggablesHostComponent>;
      let buttonItem: HTMLButtonElement;

      const item = (id: string): HTMLElement =>
        controlsFixture.nativeElement.querySelector(`[data-draggable-id="${id}"]`);

      beforeEach(() => {
        controlsFixture = TestBed.createComponent(ControlDraggablesHostComponent);
        controlsFixture.detectChanges();
        buttonItem = item('button-item') as HTMLButtonElement;
      });

      afterEach(() => {
        dragStateService.endDrag();
        controlsFixture.destroy();
      });

      // A press on a text field, a select or an editable element focuses it, opens it or places
      // the caret: it keeps doing that instead of starting a drag
      it.each(['input-item', 'textarea-item', 'select-item', 'editable-item', 'checkbox-item'])(
        'should not start a pointer drag or prevent the press on %s',
        (id) => {
          const mousedown = new MouseEvent('mousedown', {
            clientX: 100,
            clientY: 100,
            button: 0,
            bubbles: true,
            cancelable: true,
          });
          item(id).dispatchEvent(mousedown);
          document.dispatchEvent(new MouseEvent('mousemove', { clientX: 100, clientY: 120 }));

          expect(mousedown.defaultPrevented).toBe(false);
          expect(dragStateService.isDragging()).toBe(false);
        },
      );

      it('should not start a pointer drag from text inside an editable draggable', () => {
        attemptPointerDrag(item('editable-item').querySelector('.text')!);

        expect(dragStateService.isDragging()).toBe(false);
      });

      it.each(['button', 'submit', 'reset', 'image'])(
        'should start a pointer drag on an input of type %s, like a button',
        (type) => {
          attemptPointerDrag(item(`${type}-input-item`));

          expect(dragStateService.isDragging()).toBe(true);
          expect(dragStateService.draggedItemId()).toBe(`${type}-input-item`);
        },
      );

      it('should keep the press on an editable draggable whose handle selector matches itself', () => {
        // The draggable is not a handle inside itself: its text stays editable with the mouse
        const mousedown = new MouseEvent('mousedown', {
          clientX: 100,
          clientY: 100,
          button: 0,
          bubbles: true,
          cancelable: true,
        });
        item('self-handle-item').querySelector('.text')!.dispatchEvent(mousedown);
        document.dispatchEvent(new MouseEvent('mousemove', { clientX: 100, clientY: 120 }));

        expect(mousedown.defaultPrevented).toBe(false);
        expect(dragStateService.isDragging()).toBe(false);
      });

      describe('with Space', () => {
        const pressSpace = (target: Element, repeat = false): KeyboardEvent => {
          const space = new KeyboardEvent('keydown', {
            key: ' ',
            code: 'Space',
            bubbles: true,
            cancelable: true,
            repeat,
          });
          target.dispatchEvent(space);
          return space;
        };

        // Space types a space (or toggles, or opens) in a draggable that takes text or a choice
        it.each(['input-item', 'textarea-item', 'select-item', 'editable-item', 'checkbox-item'])(
          'should let Space reach %s instead of starting a keyboard drag',
          (id) => {
            const space = pressSpace(item(id));

            expect(space.defaultPrevented).toBe(false);
            expect(TestBed.inject(KeyboardDragService).isActive()).toBe(false);
            expect(dragStateService.isDragging()).toBe(false);
          },
        );

        // A held Space types a run of spaces
        it.each(['input-item', 'textarea-item', 'editable-item'])(
          'should let a held Space reach %s',
          (id) => {
            const space = pressSpace(item(id), true);

            expect(space.defaultPrevented).toBe(false);
            expect(dragStateService.isDragging()).toBe(false);
          },
        );

        it('should let Space reach the text of an editable draggable with a drag handle', () => {
          const space = pressSpace(item('editable-handle-item').querySelector('.text')!);

          expect(space.defaultPrevented).toBe(false);
          expect(TestBed.inject(KeyboardDragService).isActive()).toBe(false);
        });

        it('should let Space reach an editable draggable whose handle selector matches itself', () => {
          const space = pressSpace(item('self-handle-item'));

          expect(space.defaultPrevented).toBe(false);
          expect(TestBed.inject(KeyboardDragService).isActive()).toBe(false);
        });

        it('should pick an editable draggable up with Space on its focusable drag handle', () => {
          const space = pressSpace(item('editable-handle-item').querySelector('.grip')!);

          expect(space.defaultPrevented).toBe(true);
          expect(TestBed.inject(KeyboardDragService).isActive()).toBe(true);
          expect(dragStateService.draggedItemId()).toBe('editable-handle-item');
        });

        it.each(['button-item', 'button-input-item', 'submit-input-item'])(
          'should pick %s up with Space',
          (id) => {
            const space = pressSpace(item(id));

            expect(space.defaultPrevented).toBe(true);
            expect(TestBed.inject(KeyboardDragService).isActive()).toBe(true);
            expect(dragStateService.draggedItemId()).toBe(id);
          },
        );
      });

      describe('on an editable draggable with a drag handle', () => {
        it('should start a pointer drag from the handle', () => {
          attemptPointerDrag(item('editable-handle-item').querySelector('.grip')!);

          expect(dragStateService.isDragging()).toBe(true);
          expect(dragStateService.draggedItemId()).toBe('editable-handle-item');
        });

        it('should keep the press on its text for the caret', () => {
          const mousedown = new MouseEvent('mousedown', {
            clientX: 100,
            clientY: 100,
            button: 0,
            bubbles: true,
            cancelable: true,
          });
          item('editable-handle-item').querySelector('.text')!.dispatchEvent(mousedown);
          document.dispatchEvent(new MouseEvent('mousemove', { clientX: 100, clientY: 120 }));

          expect(mousedown.defaultPrevented).toBe(false);
          expect(dragStateService.isDragging()).toBe(false);
        });
      });

      it('should start a pointer drag when pressing the button', () => {
        attemptPointerDrag(buttonItem);

        expect(dragStateService.isDragging()).toBe(true);
        expect(dragStateService.draggedItemId()).toBe('button-item');
      });

      it('should start a pointer drag when pressing content inside the button', () => {
        attemptPointerDrag(buttonItem.querySelector('.label')!);

        expect(dragStateService.isDragging()).toBe(true);
        expect(dragStateService.draggedItemId()).toBe('button-item');
      });

      it('should pick the item up with Space on the button', () => {
        const space = new KeyboardEvent('keydown', {
          key: ' ',
          code: 'Space',
          bubbles: true,
          cancelable: true,
        });
        buttonItem.dispatchEvent(space);

        expect(space.defaultPrevented).toBe(true);
        expect(TestBed.inject(KeyboardDragService).isActive()).toBe(true);
      });
    });
  });

  describe('touchstart listener', () => {
    // A swipe that starts on a row with a non-passive touchstart listener can't scroll until the
    // main thread has run the listener. With a drag delay the press never cancels the scroll, so
    // the listener must be passive; without one it must stay able to cancel it.
    interface Registration {
      element: unknown;
      listener: unknown;
      passive: boolean;
    }

    /** The touchstart listeners added to and removed from elements while `run` runs */
    function recordTouchStartListeners(run: () => void): {
      added: Registration[];
      removed: Omit<Registration, 'passive'>[];
    } {
      const add = vi.spyOn(HTMLElement.prototype, 'addEventListener');
      const remove = vi.spyOn(HTMLElement.prototype, 'removeEventListener');
      try {
        run();
        return {
          added: add.mock.calls
            .map(([type, listener, options], call) => ({
              type,
              element: add.mock.contexts[call],
              listener,
              passive: isPassive(options),
            }))
            .filter(({ type }) => type === 'touchstart')
            .map(({ element, listener, passive }) => ({ element, listener, passive })),
          removed: remove.mock.calls
            .map(([type, listener], call) => ({
              type,
              element: remove.mock.contexts[call],
              listener,
            }))
            .filter(({ type }) => type === 'touchstart')
            .map(({ element, listener }) => ({ element, listener })),
        };
      } finally {
        add.mockRestore();
        remove.mockRestore();
      }
    }

    it('should listen passively on an item rendered with a drag delay', () => {
      let delayed!: ComponentFixture<DelayedHostComponent>;
      const { added } = recordTouchStartListeners(() => {
        delayed = TestBed.createComponent(DelayedHostComponent);
        delayed.detectChanges();
      });
      const item = delayed.debugElement.query(By.directive(VdndDraggable)).nativeElement;

      const onItem = added.filter(({ element }) => element === item);
      expect(onItem.map(({ passive }) => passive)).toEqual([true]);
      delayed.destroy();
    });

    it('should listen passively on an item with the default delay', () => {
      let other!: ComponentFixture<BoundIdHostComponent>;
      const { added } = recordTouchStartListeners(() => {
        other = TestBed.createComponent(BoundIdHostComponent);
        other.detectChanges();
      });
      const item = other.debugElement.query(By.directive(VdndDraggable)).nativeElement;

      const onItem = added.filter(({ element }) => element === item);
      expect(onItem.map(({ passive }) => passive)).toEqual([true]);
      other.destroy();
    });

    it.each<[string, () => void]>([
      ['without a drag delay', () => component.dragDelay.set(0)],
      ['with a drag handle', () => component.dragHandle.set('.handle')],
    ])('should listen %s with a listener that can cancel the scroll', (_name, set) => {
      const { added, removed } = recordTouchStartListeners(() => {
        set();
        fixture.detectChanges();
      });

      expect(added.filter(({ element }) => element === draggableNative)).toEqual([
        expect.objectContaining({ passive: false }),
      ]);
      // In place of the passive one
      expect(removed.filter(({ element }) => element === draggableNative).length).toBe(1);
    });

    it('should switch to a passive listener when a drag delay is set', () => {
      component.dragDelay.set(0);
      fixture.detectChanges();

      const { added, removed } = recordTouchStartListeners(() => {
        component.dragDelay.set(300);
        fixture.detectChanges();
      });

      expect(added.filter(({ element }) => element === draggableNative)).toEqual([
        expect.objectContaining({ passive: true }),
      ]);
      expect(removed.filter(({ element }) => element === draggableNative).length).toBe(1);
    });

    it('should keep its listener while the delay changes but stays above zero', () => {
      component.dragDelay.set(300);
      fixture.detectChanges();

      const { added, removed } = recordTouchStartListeners(() => {
        component.dragDelay.set(500);
        fixture.detectChanges();
      });

      expect(added).toEqual([]);
      expect(removed).toEqual([]);
    });

    it.each([undefined, 300])('should let a tap click with a delay of %s', (delay) => {
      component.dragDelay.set(delay);
      fixture.detectChanges();

      expect(touchDown().defaultPrevented).toBe(false);
    });

    it('should not let a touch press without a drag delay scroll the page', () => {
      component.dragDelay.set(0);
      fixture.detectChanges();

      expect(touchDown().defaultPrevented).toBe(true);
    });

    it.each<[string, number, number | undefined, string | undefined]>([
      ['200 ms by default', 200, undefined, undefined],
      ['its drag delay', 100, 100, undefined],
      ['the drag delay of an item with a handle', 100, 100, '.handle'],
    ])('should drag with a touch held for %s', (_name, held, delay, handle) => {
      component.dragDelay.set(delay);
      component.dragHandle.set(handle);
      fixture.detectChanges();
      const target = draggableNative.querySelector('.handle')!;
      vi.useFakeTimers();
      try {
        // Not held long enough: the finger scrolls the page
        touchDown(target);
        vi.advanceTimersByTime(held - 1);
        expect(touchMove().defaultPrevented).toBe(false);
        expect(dragStateService.isDragging()).toBe(false);

        touchDown(target);
        vi.advanceTimersByTime(held);
        fixture.detectChanges();
        expect(draggableNative.classList.contains('vdnd-drag-pending')).toBe(true);
        expect(touchMove().defaultPrevented).toBe(true);
        expect(dragStateService.isDragging()).toBe(true);
      } finally {
        vi.useRealTimers();
      }
    });

    it.each([
      '<i class="grip"></i>',
      '<button><i class="grip"></i></button>',
      '<details><summary><i class="grip"></i></summary></details>',
    ])('should drag at once with a touch on the handle: %s', (html) => {
      draggableNative.insertAdjacentHTML('beforeend', html);
      component.dragHandle.set('.grip');
      fixture.detectChanges();

      expect(touchDown(draggableNative.querySelector('.grip')!).defaultPrevented).toBe(true);
      expect(touchMove().defaultPrevented).toBe(true);
      expect(dragStateService.isDragging()).toBe(true);
    });

    it.each([
      '<button class="grip"><i></i></button>',
      '<a class="grip" href="#"><i></i></a>',
      '<p class="grip"><a href="#"><i></i></a></p>',
      '<p class="grip" role="button"><i></i></p>',
      '<details><summary class="grip"><i></i></summary></details>',
      '<test-shadow-button class="grip"><i></i></test-shadow-button>',
    ])('should let a tap click a handle that does more than drag: %s', (html) => {
      draggableNative.insertAdjacentHTML('beforeend', html);
      component.dragHandle.set('.grip');
      fixture.detectChanges();
      const target = draggableNative.querySelector('.grip i')!;
      vi.useFakeTimers();
      try {
        // A swipe scrolls: a list of such headers has nothing else to scroll by
        expect(touchDown(target).defaultPrevented).toBe(false);
        expect(touchMove().defaultPrevented).toBe(false);
        expect(dragStateService.isDragging()).toBe(false);

        touchDown(target);
        vi.advanceTimersByTime(200);
        touchMove();
        expect(dragStateService.isDragging()).toBe(true);
      } finally {
        vi.useRealTimers();
      }
    });

    it('should drag at once with a touch on a button that is the handle when told to', () => {
      component.dragHandle.set('button');
      component.dragDelay.set(0);
      fixture.detectChanges();

      expect(touchDown(draggableNative.querySelector('button')!).defaultPrevented).toBe(true);
      expect(touchMove().defaultPrevented).toBe(true);
      expect(dragStateService.isDragging()).toBe(true);
    });

    it('should drag at once with the mouse', () => {
      component.dragDelay.set(300);
      fixture.detectChanges();

      attemptPointerDrag(draggableNative);

      expect(dragStateService.isDragging()).toBe(true);
    });

    it('should mark a touch drag on the body, which shows no grabbing cursor', () => {
      component.dragDelay.set(0);
      fixture.detectChanges();

      touchDown();
      touchMove();
      fixture.detectChanges();

      expect(dragStateService.isDragging()).toBe(true);
      expect(document.body.classList.contains('vdnd-dragging')).toBe(true);
      expect(document.body.classList.contains('vdnd-dragging-touch')).toBe(true);
    });

    it('should remove its listener when destroyed', () => {
      const { added } = recordTouchStartListeners(() => {
        component.dragDelay.set(0);
        fixture.detectChanges();
      });
      const listener = added.find(({ element }) => element === draggableNative)?.listener;
      expect(listener).toBeDefined();

      const { removed } = recordTouchStartListeners(() => fixture.destroy());

      expect(removed).toContainEqual({ element: draggableNative, listener });
    });
  });

  // With dragDelay, the row has the vdnd-drag-pending class from the end of the delay until the
  // drag starts. The class goes at the next render, after the drag measured and cloned the row:
  // the preview would keep the pending look for the whole drag.
  describe('pending look', () => {
    let pendingWhenCloned: boolean | undefined;
    let cloneElement: Mock;

    beforeEach(() => {
      component.dragDelay.set(100);
      fixture.detectChanges();
      pendingWhenCloned = undefined;
      cloneElement = vi
        .spyOn(TestBed.inject(ElementCloneService), 'cloneElement')
        .mockImplementation((element) => {
          pendingWhenCloned = element.classList.contains('vdnd-drag-pending');
          return document.createElement('div');
        });
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
      cloneElement.mockRestore();
    });

    /** Press the row and hold it until the delay has passed */
    function pressPastDelay(): void {
      touchDown();
      vi.advanceTimersByTime(100);
      fixture.detectChanges();
      expect(draggableNative.classList.contains('vdnd-drag-pending')).toBe(true);
    }

    it('should clone the row without its pending class on pointer pickup', () => {
      pressPastDelay();
      touchMove();

      expect(dragStateService.isDragging()).toBe(true);
      expect(pendingWhenCloned).toBe(false);
    });

    it('should clone the row without its pending look for a keyboard drag picked up during the press', () => {
      pressPastDelay();

      draggableNative.dispatchEvent(
        new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }),
      );

      expect(dragStateService.isDragging()).toBe(true);
      expect(dragStateService.isKeyboardDrag()).toBe(true);
      expect(pendingWhenCloned).toBe(false);
    });
  });

  describe('web component marked no-drag', () => {
    // Events from inside its shadow DOM reach the draggable retargeted to the component element.
    // The draggable can't see the input in it: only the class keeps the presses off the row.
    let shadowHost: ClosedShadowInputElement;
    let shadowInput: HTMLInputElement;
    let targetsSeen: EventTarget[];

    beforeEach(() => {
      shadowHost = document.createElement('test-closed-shadow-input') as ClosedShadowInputElement;
      shadowHost.classList.add('no-drag');
      draggableNative.append(shadowHost);
      shadowInput = shadowHost.input;
      targetsSeen = [];
      for (const type of ['mousedown', 'keydown']) {
        draggableNative.addEventListener(type, (event) => targetsSeen.push(event.target!));
      }
    });

    it('should not start a pointer drag from a press inside it', () => {
      shadowInput.dispatchEvent(
        new MouseEvent('mousedown', {
          clientX: 100,
          clientY: 100,
          button: 0,
          bubbles: true,
          cancelable: true,
          composed: true,
        }),
      );
      document.dispatchEvent(new MouseEvent('mousemove', { clientX: 100, clientY: 120 }));

      expect(targetsSeen).toEqual([shadowHost]);
      expect(dragStateService.isDragging()).toBe(false);
    });

    it('should let Space reach its input instead of starting a keyboard drag', () => {
      const space = new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
        composed: true,
      });
      shadowInput.dispatchEvent(space);

      expect(targetsSeen).toEqual([shadowHost]);
      expect(space.defaultPrevented).toBe(false);
      expect(TestBed.inject(KeyboardDragService).isActive()).toBe(false);
    });
  });

  describe('controls inside the item', () => {
    beforeEach(() => {
      draggableNative.insertAdjacentHTML(
        'beforeend',
        `<test-shadow-input></test-shadow-input>
        <span role="switch" tabindex="0"></span>
        <details><summary>More</summary></details>`,
      );
    });

    it.each<[string, () => Element]>([
      [
        'an input in a web component',
        () =>
          draggableNative.querySelector('test-shadow-input')!.shadowRoot!.querySelector('input')!,
      ],
      ['an ARIA switch', () => draggableNative.querySelector('[role="switch"]')!],
      ['a summary', () => draggableNative.querySelector('summary')!],
    ])('should leave a press and Space to %s', (_name, control) => {
      attemptPointerDrag(control());
      expect(dragStateService.isDragging()).toBe(false);

      const space = pressSpaceOn(control());
      expect(space.defaultPrevented).toBe(false);
      expect(dragStateService.isDragging()).toBe(false);
    });

    it('should leave a press and Space to a field the item renders in its shadow DOM', () => {
      const host = TestBed.createComponent(ShadowRowsHostComponent);
      host.detectChanges();
      const row = (host.nativeElement as HTMLElement).querySelector('[data-draggable-id="row"]')!;
      const field = row.shadowRoot!.querySelector('input')!;

      attemptPointerDrag(field);
      expect(dragStateService.isDragging()).toBe(false);
      const space = pressSpaceOn(field);
      expect(space.defaultPrevented).toBe(false);
      expect(dragStateService.isDragging()).toBe(false);

      // The rest of the item drags
      attemptPointerDrag(row);
      expect(dragStateService.isDragging()).toBe(true);
    });
  });

  describe('drag handle', () => {
    beforeEach(() => {
      component.dragHandle.set('.handle');
      fixture.detectChanges();
    });

    it.each<[string, () => Element]>([
      ['a button', () => draggableNative.querySelector('button')!],
      [
        'the button of a web component',
        () =>
          draggableNative.querySelector('test-shadow-button')!.shadowRoot!.querySelector('button')!,
      ],
    ])('should start a drag from %s that is the handle', (_name, handle) => {
      draggableNative.append(document.createElement('test-shadow-button'));
      component.dragHandle.set('button, test-shadow-button');
      fixture.detectChanges();

      attemptPointerDrag(handle());
      expect(dragStateService.isDragging()).toBe(true);
      expect(dragStateService.isKeyboardDrag()).toBe(false);
      dragStateService.cancelDrag();

      const space = pressSpaceOn(handle());
      expect(space.defaultPrevented).toBe(true);
      expect(dragStateService.isKeyboardDrag()).toBe(true);
    });

    it('should start a drag from a handle inside a button', () => {
      draggableNative.insertAdjacentHTML(
        'beforeend',
        '<p role="button" tabindex="0"><i class="grip" tabindex="0"></i></p>',
      );
      component.dragHandle.set('.grip');
      fixture.detectChanges();
      const grip = draggableNative.querySelector('.grip')!;

      attemptPointerDrag(grip);
      expect(dragStateService.isDragging()).toBe(true);
      dragStateService.cancelDrag();

      expect(pressSpaceOn(grip).defaultPrevented).toBe(true);
      expect(dragStateService.isKeyboardDrag()).toBe(true);
      dragStateService.cancelDrag();

      // The rest of the button is the button's
      expect(pressSpaceOn(grip.parentElement!).defaultPrevented).toBe(false);
    });

    it('should not start drag when pressing outside the handle', () => {
      attemptPointerDrag(draggableNative.querySelector('.content')!);

      expect(dragStateService.isDragging()).toBe(false);
    });

    it('should start drag when pressing on the handle', () => {
      attemptPointerDrag(draggableNative.querySelector('.handle')!);

      expect(dragStateService.isDragging()).toBe(true);
    });

    it('should not turn the whole row into a handle when an ancestor matches the selector', () => {
      const outer = document.createElement('div');
      outer.className = 'handle';
      draggableNative.parentElement!.insertBefore(outer, draggableNative);
      outer.appendChild(draggableNative);

      attemptPointerDrag(draggableNative.querySelector('.content')!);

      expect(dragStateService.isDragging()).toBe(false);
    });

    it('should still start drag from the handle inside a row whose ancestor matches the selector', () => {
      const outer = document.createElement('div');
      outer.className = 'handle';
      draggableNative.parentElement!.insertBefore(outer, draggableNative);
      outer.appendChild(draggableNative);

      attemptPointerDrag(draggableNative.querySelector('.handle')!);

      expect(dragStateService.isDragging()).toBe(true);
    });
  });

  describe('isDragging computed', () => {
    it('should return false when not dragging', () => {
      expect(directive.isDragging()).toBe(false);
    });

    it('should return false when different element is dragged', () => {
      // Simulate another element being dragged
      dragStateService.startDrag({
        draggableId: 'other-item',
        droppableId: 'test-list',
        element: document.createElement('div'),
        height: 50,
        width: 200,
      });

      expect(directive.isDragging()).toBe(false);

      dragStateService.endDrag();
    });
  });

  describe('drag state via service', () => {
    it('should show dragging class when service indicates this item is dragged', () => {
      // Directly set drag state via service
      dragStateService.startDrag({
        draggableId: 'test-item',
        droppableId: 'test-list',
        element: draggableNative,
        height: 50,
        width: 200,
      });
      fixture.detectChanges();

      expect(directive.isDragging()).toBe(true);
      expect(draggableNative.classList.contains('vdnd-draggable-dragging')).toBe(true);

      dragStateService.endDrag();
    });

    it('should hide element when dragging (display: none)', () => {
      dragStateService.startDrag({
        draggableId: 'test-item',
        droppableId: 'test-list',
        element: draggableNative,
        height: 50,
        width: 200,
      });
      fixture.detectChanges();

      expect(draggableNative.style.display).toBe('none');

      dragStateService.endDrag();
    });

    it('should remove dragging class after drag ends', () => {
      dragStateService.startDrag({
        draggableId: 'test-item',
        droppableId: 'test-list',
        element: draggableNative,
        height: 50,
        width: 200,
      });
      fixture.detectChanges();

      dragStateService.endDrag();
      fixture.detectChanges();

      expect(draggableNative.classList.contains('vdnd-draggable-dragging')).toBe(false);
    });

    it('should restore display after drag ends', () => {
      dragStateService.startDrag({
        draggableId: 'test-item',
        droppableId: 'test-list',
        element: draggableNative,
        height: 50,
        width: 200,
      });
      fixture.detectChanges();

      dragStateService.endDrag();
      fixture.detectChanges();

      expect(draggableNative.style.display).not.toBe('none');
    });
  });

  describe('while another drag is active', () => {
    let otherElement: HTMLElement;

    beforeEach(() => {
      otherElement = document.createElement('div');
      document.body.appendChild(otherElement);
    });

    afterEach(() => {
      otherElement.remove();
    });

    function startOtherDrag(isKeyboardDrag = false): void {
      dragStateService.startDrag(
        {
          draggableId: 'other-item',
          droppableId: 'foreign-list',
          element: otherElement,
          height: 50,
          width: 200,
        },
        { x: 10, y: 10 },
        undefined,
        null,
        'foreign-list',
        0,
        0,
        isKeyboardDrag,
      );
    }

    it('should not start a pointer drag that would replace an active drag', () => {
      startOtherDrag();

      attemptPointerDrag(draggableNative);

      expect(dragStateService.draggedItem()?.draggableId).toBe('other-item');
      expect(component.dragStartEvents).toEqual([]);
    });

    it('should not start a pointer drag that would replace an active keyboard drag', () => {
      startOtherDrag(true);

      attemptPointerDrag(draggableNative);

      expect(dragStateService.draggedItem()?.draggableId).toBe('other-item');
      expect(dragStateService.isKeyboardDrag()).toBe(true);
      expect(component.dragStartEvents).toEqual([]);
    });

    it("should not take focus from a press during another item's keyboard drag", () => {
      startOtherDrag(true);
      const press = new MouseEvent('mousedown', {
        clientX: 100,
        clientY: 100,
        button: 0,
        bubbles: true,
        cancelable: true,
      });

      draggableNative.dispatchEvent(press);
      document.dispatchEvent(new MouseEvent('mouseup', { clientX: 100, clientY: 100 }));

      // A focused item would take the next Space and end the keyboard drag in its own name
      expect(press.defaultPrevented).toBe(true);
      expect(document.activeElement).not.toBe(draggableNative);
      expect(dragStateService.isKeyboardDrag()).toBe(true);
    });

    it('should not start a pending press once another drag has started', () => {
      // Both presses land before either crosses the threshold (two fingers on a touch screen)
      draggableNative.dispatchEvent(
        new MouseEvent('mousedown', {
          clientX: 100,
          clientY: 100,
          button: 0,
          bubbles: true,
          cancelable: true,
        }),
      );
      startOtherDrag();
      document.dispatchEvent(new MouseEvent('mousemove', { clientX: 100, clientY: 120 }));

      expect(dragStateService.draggedItem()?.draggableId).toBe('other-item');
      expect(component.dragStartEvents).toEqual([]);
      expect(component.dragEndEvents).toEqual([]);
    });

    it('should clear the pending state of a press that loses the race to another drag', () => {
      component.dragDelay.set(100);
      fixture.detectChanges();
      vi.useFakeTimers();
      try {
        touchDown();
        vi.advanceTimersByTime(100);
        fixture.detectChanges();
        expect(draggableNative.classList.contains('vdnd-drag-pending')).toBe(true);

        startOtherDrag();
        touchMove();
        fixture.detectChanges();

        expect(draggableNative.classList.contains('vdnd-drag-pending')).toBe(false);
        expect(component.dragStartEvents).toEqual([]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('should not start a keyboard drag that would replace an active pointer drag', () => {
      startOtherDrag();
      const keyboardDrag = TestBed.inject(KeyboardDragService);

      draggableNative.dispatchEvent(
        new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }),
      );

      expect(keyboardDrag.isActive()).toBe(false);
      expect(dragStateService.draggedItem()?.draggableId).toBe('other-item');
      expect(component.dragStartEvents).toEqual([]);
    });

    describe("with keys pressed on this item during another item's keyboard drag", () => {
      let reachedDocument: string[];
      const recordKey = (event: KeyboardEvent): void => {
        reachedDocument.push(event.key);
      };

      beforeEach(() => {
        reachedDocument = [];
        // The other item's keyboard drag listens on the document
        document.addEventListener('keydown', recordKey);
      });

      afterEach(() => {
        document.removeEventListener('keydown', recordKey);
      });

      const keys = [' ', 'Enter', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

      describe.each([false, true])('(this item disabled: %s)', (disabled) => {
        beforeEach(() => {
          component.disabled.set(disabled);
          fixture.detectChanges();
        });

        it.each(keys)('should leave %p to the drag it belongs to', (key) => {
          startOtherDrag(true);
          const targetIndexBefore = dragStateService.keyboardTargetIndex();

          draggableNative.dispatchEvent(
            new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
          );
          fixture.detectChanges();

          // Not ended, moved or cancelled in this item's name...
          expect(component.dragEndEvents).toEqual([]);
          expect(dragStateService.isKeyboardDrag()).toBe(true);
          expect(dragStateService.draggedItem()?.draggableId).toBe('other-item');
          expect(dragStateService.keyboardTargetIndex()).toBe(targetIndexBefore);
          // ...but passed on to the other item's document listener
          expect(reachedDocument).toEqual([key]);
        });
      });
    });

    it('should start a pointer drag again once the other drag has ended', () => {
      startOtherDrag();
      attemptPointerDrag(draggableNative);
      document.dispatchEvent(new MouseEvent('mouseup', { clientX: 100, clientY: 120 }));
      dragStateService.endDrag();

      attemptPointerDrag(draggableNative);

      expect(dragStateService.draggedItem()?.draggableId).toBe('test-item');
      expect(component.dragStartEvents.length).toBe(1);
    });
  });

  describe('axis locking input', () => {
    it('should store null lockAxis in drag state when no axis is locked', () => {
      component.lockAxis.set(null);
      fixture.detectChanges();

      attemptPointerDrag(draggableNative);

      expect(dragStateService.isDragging()).toBe(true);
      expect(dragStateService.lockAxis()).toBeNull();
    });

    it('should pass x lockAxis to drag state and lock to the press position', () => {
      component.lockAxis.set('x');
      fixture.detectChanges();

      attemptPointerDrag(draggableNative);

      expect(dragStateService.isDragging()).toBe(true);
      expect(dragStateService.lockAxis()).toBe('x');
      // The axis locks where the pointer was pressed, not where the threshold was crossed
      expect(dragStateService.initialPosition()).toEqual({ x: 100, y: 100 });
    });

    it('should pass y lockAxis to drag state when starting a drag', () => {
      component.lockAxis.set('y');
      fixture.detectChanges();

      attemptPointerDrag(draggableNative);

      expect(dragStateService.isDragging()).toBe(true);
      expect(dragStateService.lockAxis()).toBe('y');
    });
  });

  describe('source index calculation', () => {
    function mockRect(element: HTMLElement, top: number, height: number): void {
      vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({
        x: 0,
        y: top,
        top,
        right: 200,
        bottom: top + height,
        left: 0,
        width: 200,
        height,
        toJSON: () => ({}),
      } as DOMRect);
    }

    function startPointerDrag(
      position: { x: number; y: number },
      target: HTMLElement = draggableNative,
    ): void {
      target.dispatchEvent(
        new MouseEvent('mousedown', {
          clientX: 100,
          clientY: 145,
          button: 0,
          bubbles: true,
          cancelable: true,
        }),
      );
      document.dispatchEvent(
        new MouseEvent('mousemove', {
          clientX: position.x,
          clientY: position.y,
          bubbles: true,
        }),
      );
    }

    it('should calculate the source index from the parent when activation is over another list', () => {
      const positionCalculator = TestBed.inject(PositionCalculatorService);
      const source = fixture.nativeElement.querySelector(
        '[data-droppable-id="test-list"]',
      ) as HTMLElement;
      const foreign = fixture.nativeElement.querySelector(
        '[data-droppable-id="foreign-list"]',
      ) as HTMLElement;
      mockRect(draggableNative, 140, 50);
      mockRect(source, 0, 400);
      mockRect(foreign, 500, 400);
      vi.spyOn(positionCalculator, 'findDroppableAtPoint').mockReturnValue(foreign);

      startPointerDrag({ x: 500, y: 550 });

      expect(component.dragStartEvents[0].sourceIndex).toBe(2);
    });

    it('should count preceding items for a non-virtual list with padding and gaps', () => {
      const positionCalculator = TestBed.inject(PositionCalculatorService);
      const source = fixture.nativeElement.querySelector(
        '[data-droppable-id="test-list"]',
      ) as HTMLElement;
      mockRect(draggableNative, 140, 50);
      mockRect(source, 0, 400);
      vi.spyOn(positionCalculator, 'findDroppableAtPoint').mockReturnValue(source);

      startPointerDrag({ x: 100, y: 155 });

      expect(component.dragStartEvents[0].sourceIndex).toBe(2);
    });

    it('should count preceding items in a vdnd-virtual-viewport without *vdndVirtualFor', () => {
      const viewportHost = TestBed.createComponent(ViewportRowsHostComponent);
      viewportHost.detectChanges();
      const viewport = viewportHost.nativeElement.querySelector(
        '[data-droppable-id="viewport-list"]',
      ) as HTMLElement;
      const row = viewportHost.nativeElement.querySelector(
        '[data-draggable-id="viewport-row-3"]',
      ) as HTMLElement;
      // Rows with gaps: the third row starts 140px down, which reads as index 3 by position
      mockRect(row, 140, 50);
      mockRect(viewport, 0, 400);
      vi.spyOn(TestBed.inject(PositionCalculatorService), 'findDroppableAtPoint').mockReturnValue(
        viewport,
      );

      startPointerDrag({ x: 100, y: 155 }, row);

      expect(viewportHost.componentInstance.dragStartEvents[0].sourceIndex).toBe(2);
      viewportHost.destroy();
    });

    describe('with each item wrapped in a row element', () => {
      let wrappedHost: ComponentFixture<WrappedRowsHostComponent>;
      let list: HTMLElement;
      let third: HTMLElement;

      beforeEach(() => {
        wrappedHost = TestBed.createComponent(WrappedRowsHostComponent);
        wrappedHost.detectChanges();
        list = wrappedHost.nativeElement.querySelector('[data-droppable-id="wrapped-list"]');
        third = wrappedHost.nativeElement.querySelector('[data-draggable-id="three"]');
      });

      afterEach(() => {
        wrappedHost.destroy();
      });

      it('should count the items of the list, not of a nested list, on pointer pickup', () => {
        mockRect(third, 140, 50);
        mockRect(list, 0, 400);
        vi.spyOn(TestBed.inject(PositionCalculatorService), 'findDroppableAtPoint').mockReturnValue(
          list,
        );

        startPointerDrag({ x: 100, y: 155 }, third);

        expect(wrappedHost.componentInstance.dragStartEvents[0].sourceIndex).toBe(2);
      });

      it('should report the logical source and destination on a keyboard drop', () => {
        third.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: ' ',
            code: 'Space',
            bubbles: true,
            cancelable: true,
          }),
        );
        wrappedHost.detectChanges();
        document.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }),
        );
        wrappedHost.detectChanges();
        document.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
        );

        const { dragStartEvents, dropEvents } = wrappedHost.componentInstance;
        expect({
          dragStartSource: dragStartEvents[0]?.sourceIndex,
          dropSource: dropEvents[0]?.source.index,
          dropDestination: dropEvents[0]?.destination.index,
        }).toEqual({ dragStartSource: 2, dropSource: 2, dropDestination: 1 });
      });
    });
  });

  describe.each(['by-item', 'by-index'])(
    'in a plain list (rows tracked %s) that changes during a drag',
    (listId) => {
      let liveHost: ComponentFixture<LiveListsHostComponent>;
      let list: HTMLElement;

      beforeEach(() => {
        liveHost = TestBed.createComponent(LiveListsHostComponent);
        liveHost.detectChanges();
        list = liveHost.nativeElement.querySelector(`[data-droppable-id="${listId}"]`);
      });

      afterEach(() => liveHost.destroy());

      const rowOf = (id: string): HTMLElement =>
        list.querySelector(`[data-draggable-id="${id}"]`) as HTMLElement;

      const press = (key: string, target: EventTarget = document): void => {
        target.dispatchEvent(
          new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
        );
        liveHost.detectChanges();
      };

      const addAbove = (...ids: string[]): void => {
        liveHost.componentInstance.ids.update((current) => [...ids, ...current]);
        liveHost.detectChanges();
      };

      it('should drop the item from where it is now', () => {
        vi.spyOn(TestBed.inject(PositionCalculatorService), 'findDroppableAtPoint').mockReturnValue(
          list,
        );
        rowOf('b').dispatchEvent(
          new MouseEvent('mousedown', { button: 0, bubbles: true, cancelable: true }),
        );
        document.dispatchEvent(new MouseEvent('mousemove', { clientY: 50 }));
        liveHost.detectChanges();
        expect(dragStateService.sourceIndex()).toBe(1);

        addAbove('x', 'y');
        document.dispatchEvent(new MouseEvent('mouseup', { button: 0 }));

        const { dropEvents, dragEndEvents } = liveHost.componentInstance;
        expect(dropEvents[0].source).toEqual(
          expect.objectContaining({ draggableId: 'b', droppableId: listId, index: 3 }),
        );
        expect(dragEndEvents[0].sourceIndex).toBe(3);
      });

      it('should leave the item where it is when a keyboard drag drops it right away', () => {
        press(' ', rowOf('b'));

        addAbove('x', 'y');
        press(' ');

        const { dropEvents } = liveHost.componentInstance;
        expect([dropEvents[0].source.index, dropEvents[0].destination.index]).toEqual([3, 3]);
      });

      it('should move a keyboard drag on from where the item is now', () => {
        press(' ', rowOf('b'));

        addAbove('x', 'y');
        press('ArrowDown');
        press(' ');

        const { dropEvents } = liveHost.componentInstance;
        expect([dropEvents[0].source.index, dropEvents[0].destination.index]).toEqual([3, 4]);
      });

      // A leave animation keeps the element of a removed row in the page until it ends
      it('should not count a removed row that is still in the page', () => {
        const removed = list.children[0] as HTMLElement;
        press(' ', rowOf('b'));

        liveHost.componentInstance.ids.set(['b', 'c']);
        liveHost.detectChanges();
        list.prepend(removed);
        liveHost.componentInstance.ids.set(['b', 'c', 'd']);
        liveHost.detectChanges();

        expect(dragStateService.sourceIndex()).toBe(0);
      });

      it('should report where the item is now when the drag is cancelled', () => {
        press(' ', rowOf('b'));

        addAbove('x', 'y');
        press('Escape');

        expect(liveHost.componentInstance.dragEndEvents[0]).toEqual(
          expect.objectContaining({ cancelled: true, sourceIndex: 3 }),
        );
      });

      // As when its row goes with it: rows tracked by index stay, the next item's in this one's
      describe('when the item leaves the list', () => {
        const remove = (id: string): void => {
          liveHost.componentInstance.ids.update((current) => current.filter((i) => i !== id));
          liveHost.detectChanges();
        };

        const expectCancelled = (): void => {
          const { dropEvents, dragEndEvents } = liveHost.componentInstance;
          expect({
            dragging: dragStateService.isDragging(),
            drops: dropEvents.length,
            ends: dragEndEvents.map(({ draggableId, cancelled }) => ({ draggableId, cancelled })),
          }).toEqual({
            dragging: false,
            drops: 0,
            ends: [{ draggableId: 'b', cancelled: true }],
          });
        };

        it('should cancel a pointer drag', () => {
          vi.spyOn(
            TestBed.inject(PositionCalculatorService),
            'findDroppableAtPoint',
          ).mockReturnValue(list);
          rowOf('b').dispatchEvent(
            new MouseEvent('mousedown', { button: 0, bubbles: true, cancelable: true }),
          );
          document.dispatchEvent(new MouseEvent('mousemove', { clientY: 50 }));
          liveHost.detectChanges();
          expect(dragStateService.isDragging()).toBe(true);

          remove('b');
          document.dispatchEvent(new MouseEvent('mouseup', { button: 0 }));
          liveHost.detectChanges();

          expectCancelled();
        });

        it('should cancel a keyboard drag', () => {
          press(' ', rowOf('b'));

          remove('b');
          press(' ');

          expectCancelled();
        });
      });
    },
  );

  describe('in a list that renders a vdnd-placeholder among its items', () => {
    let placeholderHost: ComponentFixture<PlaceholderListHostComponent>;

    const press = (target: EventTarget, key: string): void => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      placeholderHost.detectChanges();
    };
    const item = (id: string): HTMLElement =>
      placeholderHost.nativeElement.querySelector(`[data-draggable-id="${id}"]`);

    beforeEach(() => {
      placeholderHost = TestBed.createComponent(PlaceholderListHostComponent);
      placeholderHost.detectChanges();
    });

    afterEach(() => {
      placeholderHost.destroy();
    });

    it('should not move a keyboard drag past the last item', () => {
      press(item('first'), ' ');
      expect(placeholderHost.nativeElement.querySelector('vdnd-placeholder')).not.toBeNull();
      press(document, 'ArrowDown');
      press(document, 'ArrowDown');
      press(document, 'Enter');

      const [drop] = placeholderHost.componentInstance.dropEvents;
      expect({ source: drop?.source.index, destination: drop?.destination.index }).toEqual({
        source: 0,
        destination: 1,
      });
    });

    it('should not count the placeholder before an item it picks up', () => {
      placeholderHost.componentInstance.alwaysShowPlaceholder.set(true);
      placeholderHost.detectChanges();

      press(item('second'), ' ');

      expect(placeholderHost.componentInstance.dragStartEvents[0]?.sourceIndex).toBe(1);
      press(document, 'Escape');
    });
  });

  describe('when its pointer drag is ended through DragStateService', () => {
    let rowsHost: ComponentFixture<WrappedRowsHostComponent>;
    let two: HTMLElement;
    let three: HTMLElement;

    const nextFrame = (): Promise<void> =>
      new Promise((resolve) => requestAnimationFrame(() => resolve()));
    const mouse = (target: EventTarget, type: string, x: number, y: number): void => {
      target.dispatchEvent(
        new MouseEvent(type, {
          clientX: x,
          clientY: y,
          button: 0,
          bubbles: true,
          cancelable: true,
        }),
      );
    };
    /** Press `item` and move past the drag threshold, then let a frame process the move */
    const dragWithPointer = async (item: HTMLElement): Promise<void> => {
      mouse(item, 'mousedown', 40, 60);
      mouse(document, 'mousemove', 40, 80);
      await nextFrame();
    };

    beforeEach(() => {
      rowsHost = TestBed.createComponent(WrappedRowsHostComponent);
      rowsHost.detectChanges();
      two = rowsHost.nativeElement.querySelector('[data-draggable-id="two"]');
      three = rowsHost.nativeElement.querySelector('[data-draggable-id="three"]');
    });

    afterEach(() => {
      rowsHost.destroy();
    });

    for (const end of ['cancelDrag', 'endDrag'] as const) {
      it(`should stop its pointer session on ${end}()`, async () => {
        const autoScroll = TestBed.inject(AutoScrollService);
        const positionCalculator = TestBed.inject(PositionCalculatorService);
        await dragWithPointer(two);
        const stopMonitoring = vi.spyOn(autoScroll, 'stopMonitoring');
        const endDragSession = vi.spyOn(positionCalculator, 'endDragSession');

        dragStateService[end]();

        expect(stopMonitoring).toHaveBeenCalledTimes(1);
        expect(endDragSession).toHaveBeenCalledTimes(1);
        // The release that follows ends nothing more
        mouse(document, 'mouseup', 40, 80);
        expect(stopMonitoring).toHaveBeenCalledTimes(1);
      });
    }

    it('should let another item drag right after', async () => {
      await dragWithPointer(two);
      dragStateService.cancelDrag();
      mouse(document, 'mouseup', 40, 80);

      // The next item's drag starts before another frame
      mouse(three, 'mousedown', 40, 80);
      mouse(document, 'mousemove', 40, 100);
      expect(dragStateService.draggedItem()?.draggableId).toBe('three');
      mouse(document, 'mousemove', 120, 200);
      await nextFrame();

      expect(dragStateService.cursorPosition()).toEqual({ x: 120, y: 200 });
      mouse(document, 'mouseup', 120, 200);
      expect(dragStateService.isDragging()).toBe(false);
    });
  });

  describe('keyboard handling', () => {
    describe('with a held key (auto-repeat)', () => {
      const keydown = (key: string, repeat: boolean): KeyboardEvent =>
        new KeyboardEvent('keydown', {
          key,
          code: key === ' ' ? 'Space' : key,
          bubbles: true,
          cancelable: true,
          repeat,
        });

      it('should keep the drag that Space started while Space is held', () => {
        const keyboardDrag = TestBed.inject(KeyboardDragService);
        draggableNative.dispatchEvent(keydown(' ', false));
        expect(keyboardDrag.isActive()).toBe(true);

        // The repeats reach the item until it is hidden, then the page
        const onItem = keydown(' ', true);
        draggableNative.dispatchEvent(onItem);
        document.body.dispatchEvent(keydown(' ', true));

        expect(onItem.defaultPrevented).toBe(true);
        expect(keyboardDrag.isActive()).toBe(true);
        expect(component.dragEndEvents).toEqual([]);

        // A new press drops it
        document.body.dispatchEvent(keydown(' ', false));
        expect(keyboardDrag.isActive()).toBe(false);
        expect(component.dragEndEvents.length).toBe(1);
      });

      it('should not pick the item up with a repeated Space', () => {
        const keyboardDrag = TestBed.inject(KeyboardDragService);
        const space = keydown(' ', true);
        draggableNative.dispatchEvent(space);

        // The held key doesn't scroll the page either
        expect(space.defaultPrevented).toBe(true);
        expect(keyboardDrag.isActive()).toBe(false);
        expect(component.dragStartEvents).toEqual([]);
      });

      it('should leave a held Space to a control inside the item, or to a disabled item', () => {
        const input = draggableNative.querySelector('input') as HTMLInputElement;
        const inInput = keydown(' ', true);
        input.dispatchEvent(inInput);
        expect(inInput.defaultPrevented).toBe(false);

        component.disabled.set(true);
        fixture.detectChanges();
        const onDisabled = keydown(' ', true);
        draggableNative.dispatchEvent(onDisabled);
        expect(onDisabled.defaultPrevented).toBe(false);
      });

      // As the first keydown of the press (which picked the item up or dropped it) was
      it('should not let a repeat that it consumed reach the elements around the item', () => {
        const seen: boolean[] = [];
        const record = (event: KeyboardEvent): void => {
          seen.push(event.repeat);
        };
        const parent = draggableNative.parentElement as HTMLElement;
        parent.addEventListener('keydown', record);
        try {
          draggableNative.dispatchEvent(keydown(' ', false));
          draggableNative.dispatchEvent(keydown(' ', true));
        } finally {
          parent.removeEventListener('keydown', record);
        }

        expect(seen).toEqual([]);
      });

      it('should not drop with a repeated Enter on the item', () => {
        const keyboardDrag = TestBed.inject(KeyboardDragService);
        draggableNative.dispatchEvent(keydown(' ', false));

        const enter = keydown('Enter', true);
        draggableNative.dispatchEvent(enter);

        expect(enter.defaultPrevented).toBe(true);
        expect(keyboardDrag.isActive()).toBe(true);
        expect(component.dragEndEvents).toEqual([]);
      });
    });

    it('should prevent default on space when not disabled', () => {
      const space = new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      });
      draggableNative.dispatchEvent(space);

      expect(space.defaultPrevented).toBe(true);
    });

    it('should not prevent default on space when disabled', () => {
      component.disabled.set(true);
      fixture.detectChanges();

      const space = new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      });
      draggableNative.dispatchEvent(space);

      // When disabled, returns true which doesn't prevent default
      expect(space.defaultPrevented).toBe(false);
    });

    it('should let Space reach an input inside the draggable instead of starting a drag', () => {
      const keyboardDrag = TestBed.inject(KeyboardDragService);
      const input = draggableNative.querySelector('input') as HTMLInputElement;
      const space = new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      });
      input.dispatchEvent(space);

      expect(space.defaultPrevented).toBe(false);
      expect(keyboardDrag.isActive()).toBe(false);
      expect(component.dragStartEvents).toEqual([]);
    });

    it('should let Space activate a button inside the draggable instead of starting a drag', () => {
      const keyboardDrag = TestBed.inject(KeyboardDragService);
      const button = draggableNative.querySelector('button') as HTMLButtonElement;
      const space = new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      });
      button.dispatchEvent(space);

      expect(space.defaultPrevented).toBe(false);
      expect(keyboardDrag.isActive()).toBe(false);
      expect(component.dragStartEvents).toEqual([]);
    });

    it('should let Space reach a no-drag element inside the draggable instead of starting a drag', () => {
      const keyboardDrag = TestBed.inject(KeyboardDragService);
      const customControl = draggableNative.querySelector('.content') as HTMLElement;
      customControl.tabIndex = 0;
      customControl.classList.add('no-drag');
      const space = new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      });
      customControl.dispatchEvent(space);

      expect(space.defaultPrevented).toBe(false);
      expect(keyboardDrag.isActive()).toBe(false);
      expect(component.dragStartEvents).toEqual([]);
    });

    it('should let Space reach an element inside a no-drag element instead of starting a drag', () => {
      const keyboardDrag = TestBed.inject(KeyboardDragService);
      const region = draggableNative.querySelector('.content') as HTMLElement;
      region.classList.add('no-drag');
      const customControl = document.createElement('span');
      customControl.tabIndex = 0;
      region.appendChild(customControl);
      const space = new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      });
      customControl.dispatchEvent(space);

      expect(space.defaultPrevented).toBe(false);
      expect(keyboardDrag.isActive()).toBe(false);
      expect(component.dragStartEvents).toEqual([]);
    });

    describe('on a draggable that carries no-drag itself', () => {
      beforeEach(() => {
        draggableNative.classList.add('no-drag');
      });

      it('should still pick the item up with Space on the draggable', () => {
        const keyboardDrag = TestBed.inject(KeyboardDragService);
        const space = new KeyboardEvent('keydown', {
          key: ' ',
          code: 'Space',
          bubbles: true,
          cancelable: true,
        });
        draggableNative.dispatchEvent(space);

        expect(space.defaultPrevented).toBe(true);
        expect(keyboardDrag.isActive()).toBe(true);
      });

      it('should let Space reach an element inside it instead of starting a drag', () => {
        const keyboardDrag = TestBed.inject(KeyboardDragService);
        const content = draggableNative.querySelector('.content') as HTMLElement;
        content.tabIndex = 0;
        const space = new KeyboardEvent('keydown', {
          key: ' ',
          code: 'Space',
          bubbles: true,
          cancelable: true,
        });
        content.dispatchEvent(space);

        expect(space.defaultPrevented).toBe(false);
        expect(keyboardDrag.isActive()).toBe(false);
        expect(component.dragStartEvents).toEqual([]);
      });
    });

    it('should pick the item up with Space inside a draggable that sits in a no-drag element', () => {
      const keyboardDrag = TestBed.inject(KeyboardDragService);
      const outer = document.createElement('div');
      outer.classList.add('no-drag');
      draggableNative.parentElement!.insertBefore(outer, draggableNative);
      outer.appendChild(draggableNative);
      const content = draggableNative.querySelector('.content') as HTMLElement;
      content.tabIndex = 0;
      const space = new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      });
      content.dispatchEvent(space);

      expect(space.defaultPrevented).toBe(true);
      expect(keyboardDrag.isActive()).toBe(true);
      expect(component.dragStartEvents.length).toBe(1);
    });

    it('should pick the item up with Space on a contenteditable="false" element in the row', () => {
      const keyboardDrag = TestBed.inject(KeyboardDragService);
      const notEditable = draggableNative.querySelector('.content') as HTMLElement;
      notEditable.setAttribute('contenteditable', 'false');
      notEditable.tabIndex = 0;
      const space = new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      });
      notEditable.dispatchEvent(space);

      expect(space.defaultPrevented).toBe(true);
      expect(keyboardDrag.isActive()).toBe(true);
    });

    it('should pick the item up with Space on a button that is the drag handle', () => {
      component.dragHandle.set('button');
      fixture.detectChanges();
      const keyboardDrag = TestBed.inject(KeyboardDragService);
      const handle = draggableNative.querySelector('button') as HTMLButtonElement;
      const space = new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      });
      handle.dispatchEvent(space);

      expect(space.defaultPrevented).toBe(true);
      expect(keyboardDrag.isActive()).toBe(true);
      expect(component.dragStartEvents.length).toBe(1);
    });

    it('should let Space reach a control outside the drag handle', () => {
      component.dragHandle.set('button');
      fixture.detectChanges();
      const keyboardDrag = TestBed.inject(KeyboardDragService);
      const input = draggableNative.querySelector('input') as HTMLInputElement;
      const space = new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      });
      input.dispatchEvent(space);

      expect(space.defaultPrevented).toBe(false);
      expect(keyboardDrag.isActive()).toBe(false);
      expect(component.dragStartEvents).toEqual([]);
    });

    it('should let Space reach a control inside the drag handle', () => {
      // A handle region, such as a card header, that holds a text field
      const header = document.createElement('div');
      header.className = 'card-header';
      const input = draggableNative.querySelector('input') as HTMLInputElement;
      header.appendChild(input);
      draggableNative.appendChild(header);
      component.dragHandle.set('.card-header');
      fixture.detectChanges();
      const keyboardDrag = TestBed.inject(KeyboardDragService);
      const space = new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      });
      input.dispatchEvent(space);

      expect(space.defaultPrevented).toBe(false);
      expect(keyboardDrag.isActive()).toBe(false);
      expect(component.dragStartEvents).toEqual([]);
    });

    it('should still start a keyboard drag from a focusable non-control child such as a handle', () => {
      const keyboardDrag = TestBed.inject(KeyboardDragService);
      const handle = draggableNative.querySelector('.handle') as HTMLElement;
      handle.tabIndex = 0;
      const space = new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      });
      handle.dispatchEvent(space);

      expect(space.defaultPrevented).toBe(true);
      expect(keyboardDrag.isActive()).toBe(true);
      expect(component.dragStartEvents.length).toBe(1);
    });

    it('should listen for keydown on the item once', () => {
      const addEventListener = vi.spyOn(HTMLElement.prototype, 'addEventListener');
      // An item without keydown listeners of its own
      const other = TestBed.createComponent(BoundIdHostComponent);
      other.detectChanges();
      const item = other.debugElement.query(By.directive(VdndDraggable)).nativeElement;

      const keydownListeners = addEventListener.mock.calls.filter(
        ([type], call) => type === 'keydown' && addEventListener.mock.contexts[call] === item,
      );
      expect(keydownListeners.length).toBe(1);
      addEventListener.mockRestore();
      other.destroy();
    });

    it("should handle a key before the consumer's own keydown listener on the item", () => {
      draggableNative.dispatchEvent(
        new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }),
      );

      // The item was picked up, and the consumer's listener saw that
      expect(TestBed.inject(KeyboardDragService).isActive()).toBe(true);
      expect(component.keysSeenPrevented).toEqual([true]);
    });

    it('should prevent the default action of a key whose handler returns false', () => {
      const overriding = TestBed.createComponent(KeyOverridingHostComponent);
      overriding.detectChanges();
      const item = overriding.debugElement.query(
        By.directive(KeyOverridingDraggableDirective),
      ).nativeElement;

      const enter = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
      item.dispatchEvent(enter);

      expect(enter.defaultPrevented).toBe(true);
      overriding.destroy();
    });

    it('should not pick the item up with Space while a modifier key is held', () => {
      const keyboardDrag = TestBed.inject(KeyboardDragService);

      for (const modifier of ['shiftKey', 'ctrlKey', 'altKey', 'metaKey']) {
        const space = new KeyboardEvent('keydown', {
          key: ' ',
          code: 'Space',
          [modifier]: true,
          bubbles: true,
          cancelable: true,
        });
        draggableNative.dispatchEvent(space);

        expect(space.defaultPrevented).toBe(false);
      }
      expect(keyboardDrag.isActive()).toBe(false);
      expect(component.dragStartEvents).toEqual([]);
    });

    it('should cancel a pointer drag with Escape while a modifier key is held', () => {
      attemptPointerDrag(draggableNative);

      draggableNative.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );

      expect(dragStateService.isDragging()).toBe(false);
    });

    it('should cancel a drag with the legacy Esc key name', () => {
      attemptPointerDrag(draggableNative);

      const escape = new KeyboardEvent('keydown', { key: 'Esc', cancelable: true });
      draggableNative.dispatchEvent(escape);

      expect(dragStateService.isDragging()).toBe(false);
      expect(escape.defaultPrevented).toBe(true);
    });

    it('should leave escape alone when not dragging', () => {
      const escape = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      draggableNative.dispatchEvent(escape);

      expect(escape.defaultPrevented).toBe(false);
      expect(component.dragEndEvents).toEqual([]);
    });

    it('should move exactly one position per arrow press when the source element is still focused', () => {
      const keyboardDrag = TestBed.inject(KeyboardDragService);

      // Start a keyboard drag via Space on the element
      draggableNative.dispatchEvent(
        new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }),
      );
      expect(keyboardDrag.isActive()).toBe(true);
      const initialIndex = keyboardDrag.targetIndex() ?? 0;

      // Race window: the arrow key arrives before Angular applies display:none, so the
      // still-focused source element receives the keydown (host binding) AND it bubbles to the
      // document-level listener registered by DragSession. The item must move only ONE
      // position. (ArrowUp: the test item is last in its list, so ArrowDown would clamp and
      // mask a double move.)
      draggableNative.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }),
      );

      expect(keyboardDrag.targetIndex()).toBe(initialIndex - 1);
    });

    it("emits dragEnd, then the target list's drop, in the keypress that drops", () => {
      draggableNative.dispatchEvent(
        new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }),
      );
      fixture.detectChanges();
      expect(dragStateService.isDragging()).toBe(true);

      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      );

      expect(component.endOutputs).toEqual(['dragEnd', 'itemDrop']);
      expect(component.dropEvents[0]).toEqual(
        expect.objectContaining({
          source: expect.objectContaining({ draggableId: 'test-item', droppableId: 'test-list' }),
          destination: expect.objectContaining({
            droppableId: 'test-list',
            index: component.dragEndEvents[0].destinationIndex,
          }),
        }),
      );
      expect(component.dragEndEvents[0].destinationDroppableId).toBe('test-list');
    });

    describe('when the list shrinks during a keyboard drag', () => {
      // The test item is last of 3 (source index 2); the two rows before it then leave the list
      const pickUpAndShrink = (): void => {
        draggableNative.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: ' ',
            code: 'Space',
            bubbles: true,
            cancelable: true,
          }),
        );
        fixture.detectChanges();
        expect(TestBed.inject(KeyboardDragService).targetIndex()).toBe(2);
        fixture.nativeElement
          .querySelectorAll('[data-draggable-id^="preceding-item"]')
          .forEach((row: Element) => row.remove());
      };

      it('should clamp an arrow move to the items the list has now', () => {
        pickUpAndShrink();

        document.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
        );

        expect(TestBed.inject(KeyboardDragService).targetIndex()).toBe(0);
      });

      it('should drop at an index inside the list it has now', () => {
        pickUpAndShrink();

        document.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
        );

        expect(component.dragEndEvents[0].destinationIndex).toBe(0);
        expect(component.dropEvents[0].destination.index).toBe(0);
      });
    });

    it('should report the destination of dragEnd in drop when a dragEnd listener shrinks the list', () => {
      // The test item is last of 3 (source index 2), so its target is 2 when it is picked up
      draggableNative.dispatchEvent(
        new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }),
      );
      fixture.detectChanges();
      const onDragEnd = component.onDragEnd.bind(component);
      component.onDragEnd = (event: DragEndEvent): void => {
        onDragEnd(event);
        fixture.nativeElement
          .querySelectorAll('[data-draggable-id^="preceding-item"]')
          .forEach((row: Element) => row.remove());
      };

      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      );

      expect(component.dragEndEvents[0].destinationIndex).toBe(2);
      expect(component.dropEvents[0].destination.index).toBe(
        component.dragEndEvents[0].destinationIndex,
      );
    });

    it('should cancel drag on escape when dragging', () => {
      dragStateService.startDrag({
        draggableId: 'test-item',
        droppableId: 'test-list',
        element: draggableNative,
        height: 50,
        width: 200,
      });
      fixture.detectChanges();

      const escape = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
      });
      draggableNative.dispatchEvent(escape);
      fixture.detectChanges();

      expect(dragStateService.isDragging()).toBe(false);
      expect(dragStateService.wasCancelled()).toBe(true);
      expect(component.dragEndEvents).toEqual([
        expect.objectContaining({
          draggableId: 'test-item',
          cancelled: true,
          destinationIndex: null,
        }),
      ]);
    });
  });

  describe('when the item changes to another one during a press (a recycled row)', () => {
    const press = (): void => {
      draggableNative.dispatchEvent(
        new MouseEvent('mousedown', {
          clientX: 100,
          clientY: 100,
          button: 0,
          bubbles: true,
          cancelable: true,
        }),
      );
    };

    it('should not drag the other item', () => {
      press();
      component.draggableId.set('other-item');
      fixture.detectChanges();

      document.dispatchEvent(new MouseEvent('mousemove', { clientX: 100, clientY: 120 }));

      expect(dragStateService.isDragging()).toBe(false);
      expect(component.dragStartEvents).toEqual([]);
    });

    it('should not show the other item as ready to drag', () => {
      component.dragDelay.set(100);
      fixture.detectChanges();
      vi.useFakeTimers();
      try {
        touchDown();
        component.draggableId.set('other-item');
        fixture.detectChanges();

        vi.advanceTimersByTime(100);
        fixture.detectChanges();

        expect(draggableNative.classList.contains('vdnd-drag-pending')).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });

    it('should stop showing the item as ready to drag when it changes to another one', () => {
      component.dragDelay.set(100);
      fixture.detectChanges();
      vi.useFakeTimers();
      try {
        touchDown();
        vi.advanceTimersByTime(100);
        fixture.detectChanges();
        expect(draggableNative.classList.contains('vdnd-drag-pending')).toBe(true);

        component.draggableId.set('other-item');
        fixture.detectChanges();

        expect(draggableNative.classList.contains('vdnd-drag-pending')).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });

    it('should still drag an item pressed again after the change', () => {
      press();
      component.draggableId.set('other-item');
      fixture.detectChanges();
      document.dispatchEvent(new MouseEvent('mousemove', { clientX: 100, clientY: 120 }));
      document.dispatchEvent(new MouseEvent('mouseup', { clientX: 100, clientY: 120 }));

      attemptPointerDrag(draggableNative);

      expect(dragStateService.draggedItem()?.draggableId).toBe('other-item');
    });
  });

  describe('when the item changes to another one during its drag', () => {
    const pickedUpData = { id: 1, name: 'Test Item' };

    // As rows tracked by index do when an item arrives above: the draggable renders that item now,
    // and the row after it the one it picked up (an item no row renders cancels the drag)
    const rebind = (): void => {
      component.draggableId.set('other-item');
      component.itemData.set({ id: 2, name: 'Other Item' });
      component.followingItemId.set('test-item');
      fixture.detectChanges();
    };

    describe('of a pointer drag', () => {
      beforeEach(() => {
        attemptPointerDrag(draggableNative);
        expect(dragStateService.isDragging()).toBe(true);
        rebind();
      });

      it('should end the drag on release, once, as the item it picked up', () => {
        document.dispatchEvent(
          new MouseEvent('mouseup', { clientX: 100, clientY: 120, button: 0 }),
        );

        expect(dragStateService.isDragging()).toBe(false);
        expect(dragStateService.wasCancelled()).toBe(false);
        expect(component.dragEndEvents).toEqual([
          expect.objectContaining({
            draggableId: 'test-item',
            data: pickedUpData,
            cancelled: false,
          }),
        ]);
      });

      it('should cancel the drag with Escape', () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

        expect(dragStateService.isDragging()).toBe(false);
        expect(dragStateService.wasCancelled()).toBe(true);
        expect(component.dragEndEvents).toEqual([
          expect.objectContaining({ draggableId: 'test-item', cancelled: true }),
        ]);
      });

      it('should cancel the drag when destroyed', () => {
        fixture.destroy();

        expect(dragStateService.isDragging()).toBe(false);
        expect(dragStateService.wasCancelled()).toBe(true);
        expect(component.dragEndEvents).toEqual([
          expect.objectContaining({ draggableId: 'test-item', cancelled: true }),
        ]);
      });

      it('should still take presses once the drag has ended', () => {
        document.dispatchEvent(
          new MouseEvent('mouseup', { clientX: 100, clientY: 120, button: 0 }),
        );
        fixture.detectChanges();

        attemptPointerDrag(draggableNative);

        expect(dragStateService.draggedItem()?.draggableId).toBe('other-item');
      });
    });

    describe('of a keyboard drag', () => {
      beforeEach(() => {
        draggableNative.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: ' ',
            code: 'Space',
            bubbles: true,
            cancelable: true,
          }),
        );
        expect(dragStateService.isDragging()).toBe(true);
        rebind();
      });

      it('should report the item it picked up when dropped', () => {
        document.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
        );

        expect(dragStateService.isDragging()).toBe(false);
        expect(component.dragEndEvents).toEqual([
          expect.objectContaining({
            draggableId: 'test-item',
            data: pickedUpData,
            cancelled: false,
          }),
        ]);
        expect(component.dropEvents[0].source.draggableId).toBe('test-item');
      });

      it('should report the item it picked up when cancelled', () => {
        document.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
        );

        expect(dragStateService.isDragging()).toBe(false);
        expect(component.dragEndEvents).toEqual([
          expect.objectContaining({ draggableId: 'test-item', cancelled: true }),
        ]);
      });

      it('should cancel the drag when destroyed', () => {
        fixture.destroy();

        expect(dragStateService.isDragging()).toBe(false);
        expect(dragStateService.wasCancelled()).toBe(true);
        expect(component.dragEndEvents).toEqual([
          expect.objectContaining({ draggableId: 'test-item', cancelled: true }),
        ]);
      });
    });
  });

  describe("when its list's ID changes during its drag", () => {
    const renameList = (): void => {
      component.listId.set('renamed-list');
      fixture.detectChanges();
    };

    it('should report the list a pointer drag started from in dragEnd', () => {
      attemptPointerDrag(draggableNative);
      renameList();

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

      expect(component.dragEndEvents).toEqual([
        expect.objectContaining({ sourceDroppableId: 'test-list', cancelled: true }),
      ]);
    });

    it('should report the list a keyboard drag started from in dragEnd', () => {
      draggableNative.dispatchEvent(
        new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }),
      );
      renameList();

      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );

      expect(component.dragEndEvents).toEqual([
        expect.objectContaining({ sourceDroppableId: 'test-list', cancelled: true }),
      ]);
    });
  });

  describe('when the item keeps its ID and its data is replaced during its drag', () => {
    const pickedUpData = { id: 1, name: 'Picked Up Item' };
    const replacedData = { id: 1, name: 'Renamed Item' };

    const replaceData = (): void => {
      component.itemData.set(replacedData);
      fixture.detectChanges();
    };

    beforeEach(() => {
      component.itemData.set(pickedUpData);
      fixture.detectChanges();
    });

    describe('of a pointer drag', () => {
      beforeEach(() => {
        attemptPointerDrag(draggableNative);
        expect(dragStateService.isDragging()).toBe(true);
        replaceData();
      });

      it('should report the current data when dropped', () => {
        document.dispatchEvent(
          new MouseEvent('mouseup', { clientX: 100, clientY: 120, button: 0 }),
        );

        expect(component.dragEndEvents).toEqual([
          expect.objectContaining({
            draggableId: 'test-item',
            data: replacedData,
            cancelled: false,
          }),
        ]);
      });

      it('should report the current data when cancelled', () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

        expect(component.dragEndEvents).toEqual([
          expect.objectContaining({
            draggableId: 'test-item',
            data: replacedData,
            cancelled: true,
          }),
        ]);
      });
    });

    describe('of a keyboard drag', () => {
      beforeEach(() => {
        draggableNative.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: ' ',
            code: 'Space',
            bubbles: true,
            cancelable: true,
          }),
        );
        expect(dragStateService.isDragging()).toBe(true);
        replaceData();
      });

      it('should report the current data when dropped', () => {
        document.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
        );

        expect(component.dragEndEvents).toEqual([
          expect.objectContaining({
            draggableId: 'test-item',
            data: replacedData,
            cancelled: false,
          }),
        ]);
        // The drop reports the item as the drag picked it up
        expect(component.dropEvents[0].source.data).toBe(pickedUpData);
      });

      it('should report the current data when cancelled', () => {
        document.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
        );

        expect(component.dragEndEvents).toEqual([
          expect.objectContaining({
            draggableId: 'test-item',
            data: replacedData,
            cancelled: true,
          }),
        ]);
      });
    });
  });

  describe('cleanup', () => {
    it('should cancel an active drag when destroyed mid-drag', () => {
      attemptPointerDrag(draggableNative);
      expect(dragStateService.isDragging()).toBe(true);

      fixture.destroy();

      expect(dragStateService.isDragging()).toBe(false);
      expect(dragStateService.wasCancelled()).toBe(true);
      expect(component.dragEndEvents.at(-1)?.cancelled).toBe(true);
    });

    it('should report the source list when only the dragged item is destroyed mid-drag', () => {
      const conditional = TestBed.createComponent(ConditionalDraggableHostComponent);
      conditional.detectChanges();
      const item = conditional.nativeElement.querySelector(
        '[data-draggable-id="conditional-item"]',
      ) as HTMLElement;

      attemptPointerDrag(item);
      expect(dragStateService.sourceDroppableId()).toBe('surviving-list');

      conditional.componentInstance.show.set(false);
      conditional.detectChanges();

      const ends = conditional.componentInstance.dragEndEvents;
      expect(dragStateService.isDragging()).toBe(false);
      expect(ends.length).toBe(1);
      expect(ends[0].cancelled).toBe(true);
      expect(ends[0].sourceDroppableId).toBe('surviving-list');
      expect(ends[0].destinationDroppableId).toBeNull();
      expect(conditional.componentInstance.dragStartEvents[0].sourceDroppableId).toBe(
        'surviving-list',
      );

      conditional.destroy();
    });

    it('should report the source list when only the keyboard-dragged item is destroyed', () => {
      const conditional = TestBed.createComponent(ConditionalDraggableHostComponent);
      conditional.detectChanges();
      const item = conditional.nativeElement.querySelector(
        '[data-draggable-id="conditional-item"]',
      ) as HTMLElement;
      const keyboardDrag = TestBed.inject(KeyboardDragService);

      item.dispatchEvent(
        new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }),
      );
      expect(keyboardDrag.isActive()).toBe(true);
      expect(dragStateService.sourceDroppableId()).toBe('surviving-list');

      conditional.componentInstance.show.set(false);
      conditional.detectChanges();

      const ends = conditional.componentInstance.dragEndEvents;
      expect(dragStateService.isDragging()).toBe(false);
      expect(keyboardDrag.isActive()).toBe(false);
      expect(ends.length).toBe(1);
      expect(ends[0].cancelled).toBe(true);
      expect(ends[0].sourceDroppableId).toBe('surviving-list');

      conditional.destroy();
    });

    it('should destroy cleanly before its first change detection', () => {
      const unrendered = TestBed.createComponent(TestHostComponent);

      expect(() => unrendered.destroy()).not.toThrow();
    });

    it('should destroy cleanly before its first change detection with a bound ID', () => {
      const unrendered = TestBed.createComponent(BoundIdHostComponent);

      expect(() => unrendered.destroy()).not.toThrow();
    });
  });

  describe('inside an open shadow root', () => {
    /** A rect at the top left of the page */
    const rect = (right: number, bottom: number): DOMRect =>
      ({ top: 0, left: 0, right, bottom, width: right, height: bottom, x: 0, y: 0 }) as DOMRect;

    it('should constrain the drag to a scrollable container outside the shadow root', () => {
      const shadowFixture = TestBed.createComponent(ShadowListHostComponent);
      shadowFixture.detectChanges();
      const host: HTMLElement = shadowFixture.nativeElement;
      const scrollable = host.querySelector<HTMLElement>('.vdnd-scrollable')!;
      const shadowRoot = host.querySelector('vdnd-test-shadow-list')!.shadowRoot!;
      const list = shadowRoot.querySelector<HTMLElement>('[data-droppable-id]')!;
      const item = shadowRoot.querySelector<HTMLElement>('[data-draggable-id]')!;
      // The list is taller than the scrollable viewport that shows it
      scrollable.getBoundingClientRect = () => rect(300, 300);
      list.getBoundingClientRect = () => rect(300, 2000);
      const cursorOverride = vi.spyOn(TestBed.inject(AutoScrollService), 'setCursorOverride');

      attemptPointerDrag(item);
      expect(dragStateService.isDragging()).toBe(true);
      document.dispatchEvent(new MouseEvent('mousemove', { clientX: 100, clientY: 1000 }));
      document.dispatchEvent(new MouseEvent('mouseup', { clientX: 100, clientY: 1000 }));

      // Clamped to the scrollable's bottom (300), not the list's (2000)
      expect(cursorOverride).toHaveBeenLastCalledWith({ x: 100, y: 300 });
      shadowFixture.destroy();
    });
  });

  describe('in a scrollable with scroll insets', () => {
    /** A rect at the top left of the page */
    const rect = (top: number, right: number, bottom: number): DOMRect =>
      ({
        top,
        left: 0,
        right,
        bottom,
        width: right,
        height: bottom - top,
        x: 0,
        y: top,
      }) as DOMRect;

    let insetFixture: ComponentFixture<InsetScrollableHostComponent>;
    let item: HTMLElement;

    beforeEach(() => {
      insetFixture = TestBed.createComponent(InsetScrollableHostComponent);
      insetFixture.detectChanges();
      const host: HTMLElement = insetFixture.nativeElement;
      // A 300px tall viewport (60px covered at its top, 40px at its bottom) on a taller list
      host.querySelector<HTMLElement>('.vdnd-scrollable')!.getBoundingClientRect = () =>
        rect(0, 300, 300);
      host.querySelector<HTMLElement>('[data-droppable-id]')!.getBoundingClientRect = () =>
        rect(0, 300, 2000);
      item = host.querySelector<HTMLElement>('[data-draggable-id]')!;
      // Pressed at y 100, 20px below its top edge
      item.getBoundingClientRect = () => rect(80, 200, 130);
    });

    afterEach(() => insetFixture.destroy());

    /** Drag the item to `y`, release there, and return the clamped positions */
    function dragTo(y: number): { cursor: unknown; autoScrollCursor: unknown } {
      const cursorOverride = vi.spyOn(TestBed.inject(AutoScrollService), 'setCursorOverride');
      const updateDragPosition = vi.spyOn(dragStateService, 'updateDragPosition');
      attemptPointerDrag(item);
      expect(dragStateService.isDragging()).toBe(true);
      document.dispatchEvent(new MouseEvent('mousemove', { clientX: 150, clientY: y }));
      document.dispatchEvent(new MouseEvent('mouseup', { clientX: 150, clientY: y }));
      return {
        cursor: updateDragPosition.mock.lastCall?.[0].cursorPosition,
        autoScrollCursor: cursorOverride.mock.lastCall?.[0],
      };
    }

    it('should keep the constrained preview above the space covered at the bottom', () => {
      const { cursor, autoScrollCursor } = dragTo(1000);

      // The preview's bottom edge 1px above 260 (300 - 40): 260 - (50 - 20) - 1
      expect(cursor).toEqual({ x: 150, y: 229 });
      // The autoscroll cursor stops at the uncovered bottom edge, deep in its edge zone
      expect(autoScrollCursor).toEqual({ x: 150, y: 260 });
    });

    it('should keep the constrained preview below the space covered at the top', () => {
      const { cursor, autoScrollCursor } = dragTo(-500);

      // The preview's top edge 1px below 60: 60 + 20 + 1
      expect(cursor).toEqual({ x: 150, y: 81 });
      expect(autoScrollCursor).toEqual({ x: 150, y: 60 });
    });

    it('should not clamp a pointer inside the uncovered part', () => {
      const { cursor, autoScrollCursor } = dragTo(150);

      expect(cursor).toEqual({ x: 150, y: 150 });
      expect(autoScrollCursor).toEqual({ x: 150, y: 150 });
    });

    it('should clamp to the whole container when the space covered in it hides all of it', () => {
      // 280px at the top and 40px at the bottom cover all of the 300px container
      insetFixture.componentInstance.insetTop.set(280);
      insetFixture.detectChanges();

      const { cursor } = dragTo(-500);

      // Its top edge, as without insets: 0 + 20 + 1
      expect(cursor).toEqual({ x: 150, y: 21 });
    });

    it('should keep constraining a drag whose first move lands on the covered space', () => {
      const updateDragPosition = vi.spyOn(dragStateService, 'updateDragPosition');
      item.dispatchEvent(
        new MouseEvent('mousedown', { clientX: 100, clientY: 100, button: 0, bubbles: true }),
      );
      // Pulled up fast: the move that starts the drag is already over the space covered at the top
      document.dispatchEvent(new MouseEvent('mousemove', { clientX: 150, clientY: 40 }));
      expect(dragStateService.isDragging()).toBe(true);
      document.dispatchEvent(new MouseEvent('mousemove', { clientX: 150, clientY: -500 }));
      document.dispatchEvent(new MouseEvent('mouseup', { clientX: 150, clientY: -500 }));

      expect(updateDragPosition.mock.lastCall?.[0].cursorPosition).toEqual({ x: 150, y: 81 });
    });

    it("should keep a list in a nested scroller below what its outer scroller's header covers", () => {
      const nested = TestBed.createComponent(NestedInsetScrollableHostComponent);
      nested.detectChanges();
      const host: HTMLElement = nested.nativeElement;
      for (const id of ['page', 'column']) {
        host.querySelector<HTMLElement>(`[data-testid="${id}"]`)!.getBoundingClientRect = () =>
          rect(0, 300, 300);
      }
      host.querySelector<HTMLElement>('[data-droppable-id]')!.getBoundingClientRect = () =>
        rect(0, 300, 2000);
      const nestedItem = host.querySelector<HTMLElement>('[data-draggable-id]')!;
      nestedItem.getBoundingClientRect = () => rect(80, 200, 130);
      const updateDragPosition = vi.spyOn(dragStateService, 'updateDragPosition');

      attemptPointerDrag(nestedItem);
      document.dispatchEvent(new MouseEvent('mousemove', { clientX: 150, clientY: -500 }));
      document.dispatchEvent(new MouseEvent('mouseup', { clientX: 150, clientY: -500 }));

      // The column is the container, but the page's header covers its top 60px: 60 + 20 + 1
      expect(updateDragPosition.mock.lastCall?.[0].cursorPosition).toEqual({ x: 150, y: 81 });
      nested.destroy();
    });

    describe('when the covered space changes mid-drag', () => {
      const nextFrame = (): Promise<void> =>
        new Promise((resolve) => requestAnimationFrame(() => resolve()));

      afterEach(() => {
        document.dispatchEvent(new MouseEvent('mouseup', { clientX: 150, clientY: 150 }));
      });

      it('should stop targeting the rows it grows over', () => {
        const positionCalculator = TestBed.inject(PositionCalculatorService);
        attemptPointerDrag(item);
        expect(positionCalculator.findDroppableAtPoint(150, 100, 'test-group')).not.toBeNull();

        // A collapsed header expands over y 60..150
        insetFixture.componentInstance.insetTop.set(150);
        insetFixture.detectChanges();

        expect(positionCalculator.findDroppableAtPoint(150, 100, 'test-group')).toBeNull();
      });

      it('should clamp the resting pointer again', async () => {
        const updateDragPosition = vi.spyOn(dragStateService, 'updateDragPosition');
        attemptPointerDrag(item);
        document.dispatchEvent(new MouseEvent('mousemove', { clientX: 150, clientY: -500 }));
        await nextFrame();
        expect(updateDragPosition.mock.lastCall?.[0].cursorPosition).toEqual({ x: 150, y: 81 });

        insetFixture.componentInstance.insetTop.set(100);
        insetFixture.detectChanges();
        await nextFrame();

        // The preview's top edge 1px below the new covered space: 100 + 20 + 1
        expect(updateDragPosition.mock.lastCall?.[0].cursorPosition).toEqual({ x: 150, y: 121 });
      });
    });
  });

  describe('subclassing', () => {
    it('should run the draggable setup for a subclass that extends ngOnInit', () => {
      const extended = TestBed.createComponent(ExtendedDraggableHostComponent);
      extended.detectChanges();
      const extendedEl = extended.debugElement.query(By.directive(ExtendedDraggableDirective));

      expect(extendedEl.injector.get(ExtendedDraggableDirective).setUp).toBe(true);
      // The draggable's own setup ran as well: Space picks the item up
      extendedEl.nativeElement.dispatchEvent(
        new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }),
      );
      expect(TestBed.inject(KeyboardDragService).isActive()).toBe(true);

      extended.destroy();
    });
  });
});

/** A list of draggable items that counts the checks of its rows */
@Component({
  selector: 'vdnd-test-counting-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (id of ids(); track id) {
      <div [vdndDraggable]="id" vdndGroup="test-group">{{ countRow(id) }}</div>
    }
  `,
  imports: [VdndDraggable, VdndGroup],
})
class CountingListComponent {
  readonly ids = input.required<string[]>();
  rowChecks = 0;

  countRow(id: string): string {
    this.rowChecks++;
    return id;
  }
}

@Component({
  template: `
    <vdnd-test-counting-list [ids]="['a-1', 'a-2']" />
    <vdnd-test-counting-list [ids]="['b-1', 'b-2']" />
  `,
  imports: [CountingListComponent],
})
class TwoListsHostComponent {}

describe('VdndDraggable (lists of other items during a drag)', () => {
  it('renders only the list of the dragged item when a drag starts and ends', () => {
    const fixture = TestBed.createComponent(TwoListsHostComponent);
    fixture.detectChanges();
    const dragState = TestBed.inject(DragStateService);
    const [listA, listB] = fixture.debugElement
      .queryAll(By.directive(CountingListComponent))
      .map((list) => list.componentInstance as CountingListComponent);
    listA.rowChecks = 0;
    listB.rowChecks = 0;

    dragState.startDrag({
      draggableId: 'a-1',
      droppableId: 'list-a',
      element: document.createElement('div'),
      height: 50,
      width: 100,
    });
    fixture.detectChanges();
    dragState.endDrag();
    fixture.detectChanges();

    // The dragged row shows as dragged, then not: its list renders
    expect(listA.rowChecks).toBeGreaterThan(0);
    // No row of the other list changes
    expect(listB.rowChecks).toBe(0);
    fixture.destroy();
  });
});
