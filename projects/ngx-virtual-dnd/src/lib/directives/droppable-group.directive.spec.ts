import { NgTemplateOutlet } from '@angular/common';
import { Component, signal, type Type } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { MockInstance } from 'vitest';
import { VirtualSortableListComponent } from '../components/virtual-sortable-list.component';
import { AutoScrollService } from '../services/auto-scroll.service';
import { DragStateService } from '../services/drag-state.service';
import { DroppableRegistryService } from '../services/droppable-registry.service';
import { DraggableDirective } from './draggable.directive';
import { DroppableGroupDirective } from './droppable-group.directive';
import { DroppableDirective } from './droppable.directive';

/** Lists around which, or on which, a group is named, and lists without one. */
@Component({
  template: `
    <ng-template #card let-id><div [vdndDraggable]="id"></div></ng-template>
    <div [vdndGroup]="board()">
      <div vdndDroppable="todo">
        <ng-container *ngTemplateOutlet="card; context: { $implicit: 'todo-card' }" />
      </div>
      <div vdndDroppable="done"></div>
      <div vdndDroppable="archive" vdndGroup="old"><div vdndDraggable="old-card"></div></div>
    </div>
    <div vdndDroppable="same-name" vdndGroup="board"></div>
    <vdnd-sortable-list
      vdndGroup="old"
      droppableId="sortable"
      [items]="['sorted-card']"
      [itemHeight]="20"
      [containerHeight]="40"
      [itemIdFn]="idOf"
      [itemTemplate]="card"
    />
    <div vdndDroppable="board"><div vdndDraggable="lone-card"></div></div>
    <div vdndDroppable="lone-list"><div vdndDraggable="other-card"></div></div>
  `,
  imports: [
    DraggableDirective,
    DroppableDirective,
    DroppableGroupDirective,
    NgTemplateOutlet,
    VirtualSortableListComponent,
  ],
})
class BoardHostComponent {
  readonly board = signal('board');
  readonly idOf = (id: string): string => id;
}

/** Folders that are items of one list and lists of files. */
@Component({
  template: `
    <div vdndDroppable="folders" [vdndGroup]="group()">
      <div vdndDraggable="folder-1" vdndDroppable="files-1" [vdndGroup]="files()">
        <div vdndDraggable="file"></div>
      </div>
      <div vdndDraggable="folder-2">
        <div vdndDroppable="files-2" [vdndGroup]="files()"></div>
        <div vdndDroppable="notes"></div>
      </div>
    </div>
    <div vdndDroppable="more-folders" vdndGroup="folders"></div>
  `,
  imports: [DraggableDirective, DroppableDirective, DroppableGroupDirective],
})
class FoldersHostComponent {
  readonly group = signal('folders');
  readonly files = signal('files');
}

/** Items in no list. */
@Component({
  template: `
    <div vdndGroup="board">
      <div vdndDraggable="stamp"></div>
      <div vdndDraggable="folder" vdndDroppable="files" vdndGroup="files"></div>
      <div vdndDroppable="todo"></div>
    </div>
    <div vdndDraggable="sticker" vdndGroup="board"></div>
    <div vdndDraggable="stray"></div>
  `,
  imports: [DraggableDirective, DroppableDirective, DroppableGroupDirective],
})
class PaletteHostComponent {}

/** Tasks that move between lists, with a checklist in each that keeps its steps to itself. */
@Component({
  template: `
    <div vdndGroup="page">
      @for (list of ['todo', 'done']; track list) {
        <vdnd-sortable-list
          vdndGroup="tasks"
          [droppableId]="list"
          [items]="[list + '-task']"
          [itemHeight]="60"
          [containerHeight]="80"
          [itemIdFn]="idOf"
          [itemTemplate]="task"
        />
      }
      <div [vdndGroup]="people()"><div vdndDroppable="team"></div></div>
    </div>
    <ng-template #task let-id>
      <div [vdndDraggable]="id" group="of something else">
        <vdnd-sortable-list
          [droppableId]="'steps-of-' + id"
          [items]="[id + '-step']"
          [itemHeight]="20"
          [containerHeight]="40"
          [itemIdFn]="idOf"
          [itemTemplate]="step"
        />
      </div>
    </ng-template>
    <ng-template #step let-id><div [vdndDraggable]="id"></div></ng-template>
  `,
  imports: [
    DraggableDirective,
    DroppableDirective,
    DroppableGroupDirective,
    VirtualSortableListComponent,
  ],
})
class ChecklistsHostComponent {
  readonly people = signal('people');
  readonly idOf = (id: string): string => id;
}

/** Components that name a group without importing the directive. */
@Component({
  template: `
    <div vdndGroup="board"><div vdndDroppable="todo"></div></div>
    <div vdndDroppable="done" vdndGroup="board"></div>
  `,
  imports: [DroppableDirective],
})
class NoImportHostComponent {}

@Component({
  selector: 'vdnd-no-import-list',
  template: `<div vdndDroppable="todo" vdndGroup="board"></div>`,
  imports: [DroppableDirective],
})
class NoImportListComponent {}

@Component({
  template: `<div vdndGroup="page"><vdnd-no-import-list /></div>`,
  imports: [NoImportListComponent, DroppableGroupDirective],
})
class NoImportInGroupHostComponent {}

/** A list whose template is declared outside the element that names its group. */
@Component({
  template: `
    <ng-template #list><div vdndDroppable="todo"></div></ng-template>
    <div vdndGroup="board"><ng-container *ngTemplateOutlet="list" /></div>
  `,
  imports: [DroppableDirective, DroppableGroupDirective, NgTemplateOutlet],
})
class ListOutsideHostComponent {}

/** Templates as they were written for 3.x. */
@Component({
  template: `
    <div vdndDroppable="todo" vdndDroppableGroup="board"></div>
    <vdnd-sortable-list
      group="board"
      droppableId="done"
      [items]="[]"
      [itemHeight]="20"
      [containerHeight]="40"
      [itemIdFn]="idOf"
      [itemTemplate]="card"
    />
    <ng-template #card></ng-template>
  `,
  imports: [DroppableDirective, VirtualSortableListComponent],
})
class OldNamesHostComponent {
  readonly idOf = (id: string): string => id;
}

/** Lists that name a group in vain, in an element with another one: only `archive` gets its own. */
@Component({
  template: `
    <div vdndGroup="board">
      <div vdndDroppable="archive" vdndGroup="old"></div>
      <div vdndDroppable="same-name" vdndDroppableGroup="board"></div>
      <div vdndDroppable="done" vdndDroppableGroup="tags"></div>
      <vdnd-sortable-list
        group="tags"
        droppableId="todo"
        [items]="[]"
        [itemHeight]="20"
        [containerHeight]="40"
        [itemIdFn]="idOf"
        [itemTemplate]="card"
      />
    </div>
    <ng-template #card></ng-template>
  `,
  imports: [DroppableDirective, DroppableGroupDirective, VirtualSortableListComponent],
})
class OldNamesInGroupHostComponent {
  readonly idOf = (id: string): string => id;
}

describe('groups', () => {
  let fixture: ComponentFixture<unknown>;
  let dragState: DragStateService;
  let warn: MockInstance<typeof console.warn>;
  let styles: HTMLStyleElement;

  beforeEach(() => {
    // Not the components' own: `ng test` never exits with two components of the same styles
    styles = document.createElement('style');
    styles.textContent = `
      [data-droppable-id] { min-height: 40px }
      [data-draggable-id] { height: 20px }
    `;
    document.head.append(styles);
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    dragState = TestBed.inject(DragStateService);
  });

  afterEach(() => {
    dragState.cancelDrag();
    fixture.destroy();
    styles.remove();
    vi.restoreAllMocks();
  });

  const render = async <T>(component: Type<T>): Promise<T> => {
    const created = TestBed.createComponent(component);
    fixture = created;
    created.autoDetectChanges();
    await created.whenStable();
    return created.componentInstance;
  };

  const element = (id: string): HTMLElement =>
    fixture.nativeElement.querySelector(`[data-draggable-id="${id}"]`);

  const press = (key: string, target: EventTarget = document): string | null => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    return dragState.activeDroppableId();
  };

  /** The lists the arrow keys take an item to, first to last. */
  const listsOf = (id: string): (string | null)[] => {
    press(' ', element(id));
    for (let i = 0; i < 6; i++) press('ArrowLeft');
    const lists = new Set([dragState.activeDroppableId()]);
    for (let i = 0; i < 6; i++) lists.add(press('ArrowRight'));
    press('Escape');
    return [...lists];
  };

  const mouse = (type: string, target: EventTarget, over: Element): MouseEvent => {
    const { left, top } = over.getBoundingClientRect();
    const event = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: left + 10,
      clientY: top + 10,
    });
    target.dispatchEvent(event);
    return event;
  };

  const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

  const moveOver = (droppableId: string): void => {
    const list = fixture.nativeElement.querySelector(`[data-droppable-id="${droppableId}"]`);
    mouse('mousemove', document, list);
  };

  /** Drag an item over a list with the mouse. Returns the press. */
  const dragOver = (id: string, droppableId: string): MouseEvent => {
    const pressed = mouse('mousedown', element(id), element(id));
    moveOver(droppableId);
    return pressed;
  };

  /** The lists that warned about a group they don't get. */
  const listsThatWarned = (): string[] =>
    warn.mock.calls
      .flatMap(([message]) => /The list "(.+?)" doesn't get the/.exec(String(message))?.[1] ?? [])
      .sort();

  it('moves items between the lists of one name, wherever their templates and lists are', async () => {
    await render(BoardHostComponent);

    expect(listsOf('todo-card')).toEqual(['todo', 'done', 'same-name']);
    expect(listsOf('old-card')).toEqual(['archive', 'sortable']);
    expect(listsOf('sorted-card')).toEqual(['archive', 'sortable']);
    expect(warn).not.toHaveBeenCalled();
  });

  it('keeps the items of a list without a group in it, also when its ID is the name of one', async () => {
    await render(BoardHostComponent);

    expect(listsOf('lone-card')).toEqual(['board']);
    expect(listsOf('other-card')).toEqual(['lone-list']);
    expect(warn).not.toHaveBeenCalled();
  });

  it('scrolls a list at its edges, in a group or in none', async () => {
    const register = vi.spyOn(TestBed.inject(AutoScrollService), 'registerContainer');

    await render(PaletteHostComponent);
    await render(NoImportHostComponent);

    expect(register.mock.calls.map(([id]) => id).sort()).toEqual(['done', 'files', 'todo', 'todo']);
  });

  it('follows a group that gets another name', async () => {
    const host = await render(BoardHostComponent);

    host.board.set('old');
    await fixture.whenStable();

    expect(listsOf('todo-card')).toEqual(['todo', 'done', 'archive', 'sortable']);
  });

  it.each(['mouse', 'keyboard'])(
    'follows a group that gets another name during a drag by %s',
    async (input) => {
      const host = await render(BoardHostComponent);
      if (input === 'mouse') {
        dragOver('todo-card', 'done');
      } else {
        press(' ', element('todo-card'));
        press('ArrowRight');
      }
      expect(dragState.activeDroppableId()).toBe('done');

      host.board.set('renamed');
      await fixture.whenStable();
      if (input === 'mouse') moveOver('todo');
      else press('ArrowLeft');
      await nextFrame();

      expect(dragState.activeDroppableId()).toBe('todo');
    },
  );

  it('looks for the lists once after the group of the dragged item gets another name', async () => {
    const host = await render(BoardHostComponent);
    dragOver('todo-card', 'done');
    const getGroup = vi.spyOn(TestBed.inject(DroppableRegistryService), 'getGroup');

    host.board.set('renamed');
    await fixture.whenStable();
    for (const list of ['todo', 'done', 'todo']) {
      moveOver(list);
      await nextFrame();
      expect(dragState.activeDroppableId()).toBe(list);
    }

    expect(getGroup).toHaveBeenCalledTimes(1);
  });

  it('takes a list nested in one of a group into that group, unless it is in another', async () => {
    await render(FoldersHostComponent);

    expect(listsOf('folder-2')).toEqual(['folders', 'notes', 'more-folders']);
  });

  it('moves an item that is a list by the list it is in', async () => {
    await render(FoldersHostComponent);

    expect(listsOf('folder-1')).toEqual(['folders', 'notes', 'more-folders']);
    expect(listsOf('file')).toEqual(['files-1', 'files-2']);
  });

  it('drags an item in no list by the group around it', async () => {
    await render(PaletteHostComponent);

    const pressed = dragOver('stamp', 'todo');

    expect(pressed.defaultPrevented).toBe(true);
    expect(dragState.draggedItem()?.draggableId).toBe('stamp');
    expect(dragState.activeDroppableId()).toBe('todo');
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining("can't be dragged"));
  });

  it.each(['folder', 'sticker'])(
    'drags an item in no list by the group on it, unless that is of the list it is: %s',
    async (id) => {
      await render(PaletteHostComponent);

      dragOver(id, 'todo');

      expect(dragState.draggedItem()?.draggableId).toBe(id);
      expect(dragState.activeDroppableId()).toBe('todo');
    },
  );

  it('leaves the press on an item with no list and no group alone, and tells why', async () => {
    await render(PaletteHostComponent);

    const pressed = dragOver('stray', 'todo');

    expect(pressed.defaultPrevented).toBe(false);
    expect(dragState.isDragging()).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('"stray" can\'t be dragged'));
  });

  it.each([
    ['an attribute without its directive', NoImportHostComponent, ['done', 'todo']],
    [
      'an attribute without its directive, in another group',
      NoImportInGroupHostComponent,
      ['todo'],
    ],
    ['an attribute of 3.x', OldNamesHostComponent, ['done', 'todo']],
    ['an attribute of 3.x, in another group', OldNamesInGroupHostComponent, ['done', 'todo']],
    ['an element its template is not in', ListOutsideHostComponent, ['todo']],
  ])('warns about a list that misses the group of %s', async (_, host, lists) => {
    await render(host);

    expect(listsThatWarned()).toEqual(lists);
  });

  it('keeps a list without a group to itself in the rows of one with a group, and warns not', async () => {
    await render(ChecklistsHostComponent);

    expect(listsOf('todo-task')).toEqual(['todo', 'done']);
    expect(listsOf('todo-task-step')).toEqual(['steps-of-todo-task']);
    expect(listsThatWarned()).toEqual([]);
  });
});
