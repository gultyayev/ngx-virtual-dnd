import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { HostTree } from '@angular-devkit/schematics';
import { SchematicTestRunner, UnitTestTree } from '@angular-devkit/schematics/testing';

/** As the Angular CLI finds them */
const PACKAGE = new URL('../../../../dist/ngx-virtual-dnd/package.json', import.meta.url);
const { 'ng-update': update } = JSON.parse(readFileSync(PACKAGE, 'utf8'));
const MIGRATIONS = fileURLToPath(new URL(update.migrations, PACKAGE));

const APP = {
  '/angular.json': JSON.stringify({
    version: 1,
    projects: {
      app: {
        projectType: 'application',
        root: '',
        sourceRoot: 'src',
        architect: {
          build: { builder: '@angular/build:application', options: { browser: 'src/main.ts' } },
        },
      },
      ui: { projectType: 'library', root: 'projects/ui', sourceRoot: 'projects/ui/src' },
    },
  }),
  '/src/main.ts': `
import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app.config';
import { App } from './app';

bootstrapApplication(App, appConfig);
`,
  '/src/app.config.ts': `
import { ApplicationConfig } from '@angular/core';

export const appConfig: ApplicationConfig = {
  providers: [],
};
`,
};

/** Run the migration on an app with these files */
async function migrate(files: Record<string, string>) {
  const tree = new UnitTestTree(new HostTree());
  for (const [path, content] of Object.entries({ ...APP, ...files })) tree.create(path, content);
  const runner = new SchematicTestRunner('ngx-virtual-dnd', MIGRATIONS);
  const warnings: string[] = [];
  runner.logger.subscribe(({ level, message }) => {
    if (level === 'warn') warnings.push(message);
  });
  const result = await runner.runSchematic('v4', {}, tree);
  return { read: (path: string) => result.readText(path), warnings };
}

/** Run it on a component with this template, and return the new one */
async function migrateTemplate(template: string): Promise<string> {
  const { read } = await migrate({
    '/src/page.ts': `@Component({ templateUrl: './page.html' }) export class Page {}`,
    '/src/page.html': template,
  });
  return read('/src/page.html');
}

describe('migration to 4.0', () => {
  describe('names in TypeScript', () => {
    it('should import what two names stand for now under both', async () => {
      const { read } = await migrate({
        '/src/page.ts': `
import type { VirtualForContext, VirtualScrollItemContext } from 'ngx-virtual-dnd';
type Row = VirtualForContext<Task> | VirtualScrollItemContext<Task>;
`,
      });

      expect(read('/src/page.ts')).toBe(`
import type { VirtualForContext, VirtualForContext as VirtualScrollItemContext } from 'ngx-virtual-dnd';
type Row = VirtualForContext<Task> | VirtualScrollItemContext<Task>;
`);
    });

    it('should use the new names of the classes', async () => {
      const { read } = await migrate({
        '/src/page.ts': `
import { Component, viewChild } from '@angular/core';
import { DraggableDirective, DroppableDirective as Base, moveItem } from 'ngx-virtual-dnd';

export class DroppableDirective extends Base {}

@Component({ template: '', imports: [DraggableDirective, DroppableDirective] })
export class Page {
  readonly item = viewChild<DraggableDirective>(DraggableDirective);
  readonly other = this.names.DraggableDirective;
}
`,
      });

      expect(read('/src/page.ts')).toBe(`
import { Component, viewChild } from '@angular/core';
import { VdndDraggable, VdndDroppable as Base, moveItem } from 'ngx-virtual-dnd';

export class DroppableDirective extends Base {}

@Component({ template: '', imports: [VdndDraggable, DroppableDirective] })
export class Page {
  readonly item = viewChild<VdndDraggable>(VdndDraggable);
  readonly other = this.names.DraggableDirective;
}
`);
    });

    it("should leave the keys of the app's own objects alone", async () => {
      const { read } = await migrate({
        '/src/registry.ts': `
import { DraggableDirective, DroppableDirective } from 'ngx-virtual-dnd';
export const registry = { DraggableDirective, DroppableDirective: DroppableDirective };
const { DroppableDirective: List } = registry;
class Registry { DraggableDirective = DraggableDirective; }
`,
      });

      expect(read('/src/registry.ts')).toBe(`
import { VdndDraggable, VdndDroppable } from 'ngx-virtual-dnd';
export const registry = { DraggableDirective: VdndDraggable, DroppableDirective: VdndDroppable };
const { DroppableDirective: List } = registry;
class Registry { DraggableDirective = VdndDraggable; }
`);
    });

    it('should use the new name of the drop event where code listens to that of a list', async () => {
      const page = (List: string, SortableList: string, drop: string) => `
import { ${List}, ${SortableList} } from 'ngx-virtual-dnd';
class Page {
  readonly drop = output<string>();
  readonly list = viewChild.required<${SortableList}<Task>>('list');
  readonly drops = outputToObservable(this.list().${drop});
  readonly uploader = viewChild.required(Uploader);
  readonly events: { list: ${List}; drop: Subject<File> } = events;
  constructor(private other: ${List}) {
    const first = this.list()!;
    first.${drop}.subscribe(({ draggedId }) => this.drop.emit(draggedId));
    other.${drop}.subscribe(save);
    this.other.${drop}.subscribe(save);
    inject(${List}).${drop}.subscribe(save);
    this.uploader().drop.subscribe(upload);
    this.events.drop.subscribe(upload);
  }
  upload(list: Uploader) {
    list.drop.subscribe(upload);
  }
}
class Files {
  readonly list = viewChild.required(Uploader);
  readonly drops = outputToObservable(this.list().drop);
}
const one = two, two = one;
one.drop.subscribe(upload);
`;
      const { read } = await migrate({
        '/src/page.ts': page('DroppableDirective', 'VirtualSortableListComponent', 'drop'),
      });

      expect(read('/src/page.ts')).toBe(page('VdndDroppable', 'VdndSortableList', 'itemDrop'));
    });

    it('should use the new name of the source list in the events of an item', async () => {
      const { read } = await migrate({
        '/src/page.ts': `
import type { DragEndEvent, DragStartEvent, DropEvent } from 'ngx-virtual-dnd';

export class Page {
  onStart(event: DragStartEvent): void {
    this.from.set(event.droppableId);
    const log = (event: DragStartEvent) => event.droppableId;
  }
  onEnd = ({ item }: Other, end: DragEndEvent): string => end.droppableId ?? item.droppableId;
  onDrop(event: DropEvent): void {
    this.from.set(event.source.droppableId);
  }
}
`,
      });

      expect(read('/src/page.ts')).toContain('this.from.set(event.sourceDroppableId)');
      expect(read('/src/page.ts')).toContain('(event: DragStartEvent) => event.sourceDroppableId;');
      expect(read('/src/page.ts')).toContain('=> end.sourceDroppableId ?? item.droppableId');
      expect(read('/src/page.ts')).toContain('this.from.set(event.source.droppableId)');
    });
  });

  describe('templates', () => {
    it('should rename the drop event of lists only', async () => {
      expect(
        await migrateTemplate(`
<div [vdndDroppable]="id()" (drop)="onDrop($event)"></div>
@if (isOpen()) {
  <vdnd-sortable-list [recycleRows]="true" (drop)="onDrop($event)" />
}
<div (drop)="onFile($event)"></div>
`),
      ).toBe(`
<div [vdndDroppable]="id()" (itemDrop)="onDrop($event)"></div>
@if (isOpen()) {
  <vdnd-sortable-list [recycleRows]="true" (itemDrop)="onDrop($event)" />
}
<div (drop)="onFile($event)"></div>
`);
    });

    it('should use the new name of the source list in the events of an item', async () => {
      expect(
        await migrateTemplate(
          `<p vdndDraggable="1" (dragStart)="from.set($event.droppableId)" (dragEnd)="end($event)"></p>`,
        ),
      ).toBe(
        `<p vdndDraggable="1" (dragStart)="from.set($event.sourceDroppableId)" (dragEnd)="end($event)"></p>`,
      );
    });

    it('should leave the events of the window and the document alone', async () => {
      const files = '(window:drop)="onFiles($event)" (document:drop)="onFiles($event)"';

      expect(
        await migrateTemplate(`<p vdndDroppable="a" ${files} (drop)="onDrop($event)"></p>`),
      ).toBe(`<p vdndDroppable="a" ${files} (itemDrop)="onDrop($event)"></p>`);
    });

    it('should leave classes, styles and attributes with the name of an input alone', async () => {
      const html = `
<p vdndDraggable="1" [class.dragStart]="isUp()" [attr.dragEnd]="isUp()"></p>
<div vdndDroppable [class.drop]="isOver()" (@drop.done)="end()"></div>
<vdnd-sortable-list [recycleRows]="true" [class.group]="isGroup()" [style.containerHeight]="1" />
`;

      expect(await migrateTemplate(html)).toBe(html);
    });

    it('should size a sortable list with a style, and remove its trackByFn', async () => {
      expect(
        await migrateTemplate(`
<vdnd-sortable-list
  [containerHeight]="height()"
  [trackByFn]="trackById"
  [items]="items()"
/>`),
      ).toBe(`
<vdnd-sortable-list
  [style.height.px]="height()"
  [items]="items()"
/>`);
    });

    it('should change an inline template', async () => {
      const { read } = await migrate({
        '/src/page.ts': `
@Component({ template: "<div vdndDroppable (drop)=\\"onDrop('a')\\"></div>" })
export class Page {}
@Component({
  template: \`
    <div vdndDroppable (drop)="onDrop()">\\\`</div>
  \`,
})
export class Other {}
`,
      });

      expect(read('/src/page.ts')).toBe(`
@Component({ template: "<div vdndDroppable (itemDrop)=\\"onDrop('a')\\"></div>" })
export class Page {}
@Component({
  template: \`
    <div vdndDroppable (itemDrop)="onDrop()">\\\`</div>
  \`,
})
export class Other {}
`);
    });
  });

  it('should tell which templates it could not read', async () => {
    const files = {
      '/src/constant.ts': `
const TEMPLATE = \`
  <div vdndDroppable vdndDroppableGroup="tasks"></div>\`;
@Component({ template: TEMPLATE }) export class Constant {}
`,
      '/src/parts.ts': `
@Component({
  template: '<div vdndDroppable ' +
    'vdndDroppableGroup="tasks"></div>',
})
export class Parts {}
`,
      '/src/value.ts': `
@Component({ template: \`<p vdndDraggable="1" [dragDelay]="\${DELAY}"></p>\` })
export class Value {}
`,
      '/src/broken.ts': `@Component({ templateUrl: './broken.html' }) export class Broken {}`,
      '/src/broken.html': `<vdnd-sortable-list group="tasks"></div>`,
      '/src/partial.html': `<vdnd-sortable-list group="tasks" />`,
      '/src/fine.ts': `
@Component({ template: '<div vdndDroppable></div>' })
export class Fine {
  readonly rows = viewChildren('[vdndDraggable]');
}
`,
    };
    const { read, warnings } = await migrate(files);

    for (const [path, content] of Object.entries(files)) expect(read(path)).toBe(content);
    expect(warnings.map((warning) => /^\S+:\d+: This template/.exec(warning)?.[0])).toEqual([
      'src/broken.html:1: This template',
      'src/constant.ts:2: This template',
      'src/partial.html:1: This template',
      'src/parts.ts:3: This template',
      'src/value.ts:2: This template',
    ]);
  });

  describe('groups', () => {
    it('should name them with vdndGroup on the lists, and not on the items in these', async () => {
      expect(
        await migrateTemplate(`
<div vdndDroppable="a" vdndDroppableGroup="tasks">
  @for (task of tasks(); track task.id) {
    <p [vdndDraggable]="task.id" vdndDraggableGroup="tasks"></p>
  }
</div>
<vdnd-sortable-list [group]="group()" [itemTemplate]="row" />
<ng-template #row let-task>
  <p [vdndDraggable]="task.id" [vdndDraggableGroup]="group()"></p>
</ng-template>
`),
      ).toBe(`
<div vdndDroppable="a" vdndGroup="tasks">
  @for (task of tasks(); track task.id) {
    <p [vdndDraggable]="task.id"></p>
  }
</div>
<vdnd-sortable-list [vdndGroup]="group()" [itemTemplate]="row" />
<ng-template #row let-task>
  <p [vdndDraggable]="task.id"></p>
</ng-template>
`);
    });

    it('should keep the group of an item whose list is not in the template', async () => {
      expect(
        await migrateTemplate(
          `<p *ngIf="task()" [vdndDraggable]="task().id" vdndDraggableGroup="tasks"></p>`,
        ),
      ).toBe(`<p *ngIf="task()" [vdndDraggable]="task().id" vdndGroup="tasks"></p>`);
    });

    describe('of an item in a template', () => {
      const template = (group: string) =>
        `<ng-template #itemTemplate let-item><p [vdndDraggable]="item.id"${group}></p></ng-template>`;
      const list = (group: string) =>
        `<vdnd-sortable-list droppableId="a" ${group}="g" [items]="tasks()" [recycleRows]="false" [itemTemplate]="itemTemplate" />`;

      it('should not keep one that only sortable lists show', async () => {
        expect(
          await migrateTemplate(
            template(' vdndDraggableGroup="g"') + list('group') + list('group'),
          ),
        ).toBe(template('') + list('vdndGroup') + list('vdndGroup'));
      });

      it.each([
        ['an outlet', '<ng-container *ngTemplateOutlet="itemTemplate" />'],
        ['a list and an outlet', `${list('vdndGroup')}<p [ngTemplateOutlet]="itemTemplate"></p>`],
        ['a component of the app', '<app-palette [itemTemplate]="itemTemplate" />'],
        ['code', ''],
      ])('should keep one that %s shows, maybe in no list', async (_, use) => {
        expect(await migrateTemplate(template(' vdndDraggableGroup="g"') + use)).toBe(
          template(' vdndGroup="g"') + use,
        );
      });
    });

    it('should give an item that is a list too the group of that list', async () => {
      expect(
        await migrateTemplate(
          `<ul [vdndDraggable]="id()" vdndDraggableGroup="columns" vdndDroppable="1" vdndDroppableGroup="cards"></ul>`,
        ),
      ).toBe(`<ul [vdndDraggable]="id()" vdndDroppable="1" vdndGroup="cards"></ul>`);
    });

    // In 3.x the group of a list was not for the lists in it: those had the one around them all
    it('should leave the lists in a list the group they had', async () => {
      expect(
        await migrateTemplate(`
<div [vdndGroup]="cards()">
  <div vdndDroppable="board" vdndDroppableGroup="columns">
    <section vdndDraggable="1" vdndDraggableGroup="columns">
      <div vdndDroppable="todo"></div>
      <vdnd-sortable-list
        droppableId="done"
      />
      <div vdndDroppable="notes" vdndDroppableGroup="notes"></div>
    </section>
  </div>
  <div vdndDroppable="archive"></div>
</div>
<div vdndDroppable="other" vdndDroppableGroup="columns" vdndGroup="cards">
  <div vdndDroppable="more"></div>
</div>
<div vdndGroup="cards">
  <div vdndDroppable="same" vdndDroppableGroup="cards"><div vdndDroppable="in-it"></div></div>
</div>
`),
      ).toBe(`
<div [vdndGroup]="cards()">
  <div vdndDroppable="board" vdndGroup="columns">
    <section vdndDraggable="1">
      <div [vdndGroup]="cards()" vdndDroppable="todo"></div>
      <vdnd-sortable-list
        [vdndGroup]="cards()"
        droppableId="done"
      />
      <div vdndDroppable="notes" vdndGroup="notes"></div>
    </section>
  </div>
  <div vdndDroppable="archive"></div>
</div>
<div vdndDroppable="other" vdndGroup="columns">
  <div vdndGroup="cards" vdndDroppable="more"></div>
</div>
<div vdndGroup="cards">
  <div vdndDroppable="same" vdndGroup="cards"><div vdndDroppable="in-it"></div></div>
</div>
`);
    });

    it('should leave the lists in an item the group they had', async () => {
      expect(
        await migrateTemplate(`
<section vdndDraggable="1" vdndDraggableGroup="columns"><p vdndDroppable="a"></p><p></p></section>
<section vdndDraggable="2" vdndDraggableGroup="columns" vdndDroppable="b"></section>
<section vdndDraggable="3" vdndDraggableGroup="columns" vdndGroup="cards"></section>
<section vdndDraggable="4" vdndDraggableGroup="columns">
  <div vdndGroup="cards"><div vdndDroppable="c"></div></div>
</section>
`),
      ).toBe(`
<section vdndDraggable="1"><p vdndDroppable="a"></p><p></p></section>
<section vdndDraggable="2" vdndDroppable="b"></section>
<section vdndDraggable="3" vdndGroup="cards"></section>
<section vdndDraggable="4" vdndGroup="columns">
  <div vdndGroup="cards"><div vdndDroppable="c"></div></div>
</section>
`);
    });

    it('should tell which list in another one had its group from outside the template', async () => {
      const { warnings } = await migrate({
        '/src/page.ts': `
@Component({
  template: \`
    <div vdndDroppable="board" vdndDroppableGroup="columns">
      <div vdndDroppable="todo"></div>
    </div>
  \`,
})
export class Page {}
`,
      });

      expect(warnings).toEqual([expect.stringMatching(/^src\/page\.ts:5: .*`vdndGroup`/)]);
    });

    it('should import VdndGroup where a template needs it', async () => {
      const { read } = await migrate({
        '/src/list.ts': `
import { DraggableDirective, DroppableDirective } from 'ngx-virtual-dnd';
import type { DropEvent } from 'ngx-virtual-dnd';

@Component({
  template: '<div vdndDroppable vdndDroppableGroup="tasks"></div>',
  imports: [DraggableDirective, DroppableDirective],
})
export class List {}
@Component({ template: '<div vdndDroppable></div>', imports: [DroppableDirective] })
export class Other {}
`,
        '/src/has-it.ts': `
import { DroppableDirective, DroppableGroupDirective } from 'ngx-virtual-dnd';

@Component({
  template: '<div vdndDroppable vdndDroppableGroup="tasks"></div>',
  imports: [DroppableDirective, DroppableGroupDirective],
})
export class HasIt {}
`,
        '/src/host.ts': `
import { DroppableDirective } from 'ngx-virtual-dnd';

@Component({
  template: '<p vdndDraggable="1" vdndDraggableGroup="tasks"></p>',
  hostDirectives: [DroppableDirective],
})
export class Host {}
`,
        '/src/module.ts': `
import { VirtualSortableListComponent } from 'ngx-virtual-dnd';

@NgModule({ imports: [VirtualSortableListComponent], declarations: [Page] })
export class PageModule {}
`,
      });

      expect(read('/src/list.ts')).toContain(
        `import { VdndDraggable, VdndGroup, VdndDroppable } from 'ngx-virtual-dnd';`,
      );
      expect(read('/src/list.ts')).toContain('imports: [VdndDraggable, VdndDroppable, VdndGroup],');
      expect(read('/src/list.ts')).toContain('imports: [VdndDroppable] })');
      expect(read('/src/has-it.ts')).toContain(
        `import { VdndDroppable, VdndGroup } from 'ngx-virtual-dnd';`,
      );
      expect(read('/src/has-it.ts')).toContain('imports: [VdndDroppable, VdndGroup],');
      expect(read('/src/host.ts')).toContain('hostDirectives: [VdndDroppable],');
      expect(read('/src/module.ts')).toContain('imports: [VdndSortableList, VdndGroup],');
    });
  });

  describe('item IDs of *vdndVirtualFor', () => {
    const rows = (trackBy: string) => `
<ng-container *vdndVirtualFor="let task of tasks(); ${trackBy}; overscan: 5">{{ task.id }}</ng-container>
`;

    it('should turn the function for trackBy into one for itemIdFn', async () => {
      const { read, warnings } = await migrate({
        '/src/page.ts': `
@Component({ templateUrl: './page.html' })
export class Page {
  readonly trackById = (_index: number, task: Task): string => task.id;
}
@Component({ templateUrl: './page.html' })
export class Other {
  trackById(this: void, _: number, { id }: Task) {
    return id;
  }
}
`,
        '/src/page.html': rows('trackBy: trackById'),
      });

      expect(read('/src/page.html')).toBe(rows('itemIdFn: trackById'));
      expect(read('/src/page.ts')).toContain('trackById = (task: Task): string => task.id;');
      expect(read('/src/page.ts')).toContain('trackById(this: void, { id }: Task) {');
      expect(warnings).toEqual([]);
    });

    it.each([
      ['uses the index', 'trackBy: byId', 'byId = (index: number, task: Task) => task.id + index;'],
      [
        'uses the index for another parameter',
        'trackBy: byId',
        'byId = (index: number, task: Task, id = task.id + index) => id;',
      ],
      ['is imported', 'trackBy: byId', 'byId = byId;'],
      [
        'a base class may call',
        'trackBy: byId',
        'override byId(_: number, task: any) { return task.id; }',
      ],
      [
        'has a type of its own',
        'trackBy: byId',
        'byId: TrackByFunction<Task> = (_, task) => task.id;',
      ],
      [
        'is called in the class',
        'trackBy: byId',
        'byId = (_: number, t: Task) => t.id; a = this.byId(0, b);',
      ],
      ['is not one of the class', "trackBy: by('id')", ''],
      [
        'is used by a @for',
        'trackBy: byId',
        'byId = (_, task) => task.id;',
        '@for (a of b; track byId(0, a)) {}',
      ],
    ])(
      'should tell where a function that %s is to be changed',
      async (_, trackBy, member, more = '') => {
        const source = `
@Component({ templateUrl: './page.html' })
export class Page {
  ${member}
}
`;
        const { read, warnings } = await migrate({
          '/src/page.ts': source,
          '/src/page.html': rows(trackBy) + more,
        });

        expect(read('/src/page.html')).toBe(rows(trackBy.replace('trackBy', 'itemIdFn')) + more);
        expect(read('/src/page.ts')).toBe(source);
        expect(warnings).toEqual([expect.stringContaining('src/page.html:2: ')]);
      },
    );
  });

  // The compiler gives offsets in the value of an attribute as it reads it, not as it is written
  describe('values of attributes', () => {
    const rows = (value: string) =>
      `<p *vdndVirtualFor="${value}" vdndDraggable="1" (dragEnd)="a(\r\n$event.droppableId)"></p>`;
    const renamed = (value: string) => rows(value).replace('$event.d', '$event.sourceD');

    it.each([
      ['Windows line ends', 'let task of tasks();\r\n  let i = index;\r\n  '],
      ['an entity', 'let task of isOpen() &amp;&amp; tasks(); '],
      ['another trackBy', 'let task of lists.trackBy; '],
    ])('should find what to change after %s', async (_, before) => {
      expect(await migrateTemplate(rows(`${before}trackBy: byId`))).toBe(
        renamed(`${before}itemIdFn: byId`),
      );
    });

    it('should find what to change after the escapes of a string', async () => {
      const list = (template: string, params: string) => `
@Component({ template: '${template.replace('\r\n', '\\\r\n')}' })
export class List {
  readonly byId = (${params}): string => task.id;
}
`;
      const { read, warnings } = await migrate({
        '/projects/ui/src/list.ts': list(
          rows("let task of tasks[\\'open\\'];\\ntrackBy: byId;\\n"),
          '_: number, task: Task',
        ),
      });

      expect(read('/projects/ui/src/list.ts')).toBe(
        list(
          renamed("let task of tasks[\\'open\\'];\\nitemIdFn: byId;\\n; recycleRows: true"),
          'task: Task',
        ),
      );
      expect(warnings).toEqual([]);
    });
  });

  describe('recycled rows', () => {
    const page = {
      '/src/page.ts': `@Component({ templateUrl: './page.html' }) export class Page {}`,
      '/src/page.html': `
<ng-template vdndVirtualFor let-task [vdndVirtualForOf]="tasks()" [vdndVirtualForTrackBy]="id" />
<vdnd-sortable-list
  [items]="tasks()"
/>
<vdnd-sortable-list [recycleRows]="true" />
`,
    };
    const list = {
      '/projects/ui/src/list.ts': `@Component({ templateUrl: './list.html' }) export class List {}`,
      '/projects/ui/src/list.html': `<ng-template *vdndVirtualFor="let a of all(); trackBy: id; " />`,
    };

    it('should go on in an app with a *vdndVirtualFor, and not in its sortable lists', async () => {
      const { read } = await migrate(page);

      expect(read('/src/app.config.ts')).toContain(
        `import { provideVdndRecycleRows } from 'ngx-virtual-dnd';`,
      );
      expect(read('/src/app.config.ts')).toContain('providers: [provideVdndRecycleRows(true)]');
      expect(read('/src/page.html')).toBe(`
<ng-template vdndVirtualFor let-task [vdndVirtualForOf]="tasks()" [vdndVirtualForItemIdFn]="id" />
<vdnd-sortable-list
  [recycleRows]="false"
  [items]="tasks()"
/>
<vdnd-sortable-list [recycleRows]="true" />
`);
    });

    it('should go on in each list of a library', async () => {
      const { read } = await migrate(list);

      expect(read('/projects/ui/src/list.html')).toBe(
        `<ng-template *vdndVirtualFor="let a of all(); itemIdFn: id; recycleRows: true; " />`,
      );
      expect(read('/src/app.config.ts')).toBe(APP['/src/app.config.ts']);
    });

    it('should go on in each list of an app that has no place for a provider', async () => {
      const main = APP['/src/main.ts'].replace('appConfig);', 'configFor(environment));');
      const { read } = await migrate({ ...page, '/src/main.ts': main });

      expect(read('/src/main.ts')).toBe(main);
      expect(read('/src/page.html')).toBe(`
<ng-template vdndVirtualFor let-task [vdndVirtualForOf]="tasks()" [vdndVirtualForItemIdFn]="id" [vdndVirtualForRecycleRows]="true" />
<vdnd-sortable-list
  [items]="tasks()"
/>
<vdnd-sortable-list [recycleRows]="true" />
`);
    });

    it('should go on in each list of the apps whose providers come from elsewhere', async () => {
      const workspace = JSON.parse(APP['/angular.json']);
      const files: Record<string, string> = {
        '/projects/config/src/main.ts': APP['/src/main.ts'],
        '/projects/config/src/app.config.ts': `
import { APP_PROVIDERS } from './providers';

export const appConfig: ApplicationConfig = { providers: APP_PROVIDERS };
`,
        '/projects/module/src/main.ts': `
import { platformBrowser } from '@angular/platform-browser';
import { AppModule } from './app.module';

platformBrowser().bootstrapModule(AppModule);
`,
        '/projects/module/src/app.module.ts': `
import { NgModule } from '@angular/core';
import { APP_PROVIDERS } from './providers';

@NgModule({ providers: APP_PROVIDERS })
export class AppModule {}
`,
      };
      const lists: Record<string, string> = {};
      for (const name of ['config', 'module']) {
        const root = `projects/${name}`;
        const build = { ...workspace.projects.app.architect.build };
        build.options = { browser: `${root}/src/main.ts` };
        workspace.projects[name] = { projectType: 'application', root, architect: { build } };
        lists[`/${root}/src/page.ts`] = page['/src/page.ts'];
        lists[`/${root}/src/page.html`] = page['/src/page.html'];
      }
      const { read } = await migrate({
        ...page,
        ...files,
        ...lists,
        '/angular.json': JSON.stringify(workspace),
      });

      expect(read('/src/app.config.ts')).toContain('providers: [provideVdndRecycleRows(true)]');
      expect(read('/src/page.html')).not.toContain('RecycleRows');
      for (const [path, content] of Object.entries(files)) expect(read(path)).toBe(content);
      for (const name of ['config', 'module']) {
        expect(read(`/projects/${name}/src/page.html`)).toContain('RecycleRows]="true"');
      }
    });

    it('should write quotes that a string allows', async () => {
      const list = `
@Component({ template: "<vdnd-sortable-list /><p *vdndVirtualFor = \\"let a of b; trackBy: c\\"></p>" })
export class List {}
`;
      const { read } = await migrate({ ...page, '/src/list.ts': list });

      expect(read('/src/list.ts')).toBe(
        list.replace('list ', `list [recycleRows]='false' `).replace('trackBy', 'itemIdFn'),
      );
    });

    it('should not start in an app that is on 4.0, as after a pre-release', async () => {
      const files = {
        '/src/page.ts': `
@Component({ templateUrl: './page.html' })
export class Page {
  readonly trackById = (task: Task): string => task.id;
}
`,
        '/src/page.html': `
<ng-container *vdndVirtualFor="let task of tasks(); itemIdFn: trackById">{{ task.id }}</ng-container>
<vdnd-sortable-list [items]="tasks()" />
`,
      };
      const { read } = await migrate(files);

      expect(read('/src/page.ts')).toBe(files['/src/page.ts']);
      expect(read('/src/page.html')).toBe(files['/src/page.html']);
      expect(read('/src/app.config.ts')).toBe(APP['/src/app.config.ts']);
    });

    it('should stay off in an app on 4.0 that has turned it off', async () => {
      const files = {
        '/src/app.config.ts': `
import { ApplicationConfig } from '@angular/core';
import { provideVdndRecycleRows } from 'ngx-virtual-dnd';

export const appConfig: ApplicationConfig = {
  providers: [provideVdndRecycleRows(false)],
};
`,
        '/src/page.html': `
<p *vdndVirtualFor="let task of tasks(); itemIdFn: trackBy; droppableId: 'a'"></p>
<p *ngFor="let user of users; trackBy: trackById"></p>
`,
      };
      const { read } = await migrate(files);

      expect(read('/src/app.config.ts')).toBe(files['/src/app.config.ts']);
      expect(read('/src/page.html')).toBe(files['/src/page.html']);
    });

    it('should leave out apps that come from a pre-release, which it ran for', () => {
      // To the CLI, every pre-release of 4.0 is 4.0.0-0: it runs the migrations of later versions
      expect(JSON.parse(readFileSync(MIGRATIONS, 'utf8')).schematics.v4.version).toBe('4.0.0-0');
    });

    it('should not start in an app with sortable lists only', async () => {
      const html = `<vdnd-sortable-list [items]="tasks()" />`;
      const { read } = await migrate({ ...page, '/src/page.html': html });

      expect(read('/src/page.html')).toBe(html);
      expect(read('/src/app.config.ts')).toBe(APP['/src/app.config.ts']);
    });
  });
});
