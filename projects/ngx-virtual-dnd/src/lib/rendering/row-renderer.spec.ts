import {
  type AnimationCallbackEvent,
  Component,
  TemplateRef,
  viewChild,
  ViewContainerRef,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RowRenderer } from './row-renderer';

interface LabelContext {
  $implicit: string;
  index: number;
}

@Component({
  template: `
    <ng-template #row let-label>
      <div class="row">{{ label }}</div>
    </ng-template>
    <ng-template #conditionalRow let-label>
      @if (label) {
        <div class="row">{{ label }}</div>
      }
    </ng-template>
    <ng-template #leavingRow let-label>
      <div class="row" (animate.leave)="leaving.push($event)">{{ label }}</div>
    </ng-template>
    <ng-container #outlet />
  `,
})
class RowsHostComponent {
  readonly template = viewChild.required<TemplateRef<LabelContext>>('row');
  readonly conditionalTemplate = viewChild.required<TemplateRef<LabelContext>>('conditionalRow');
  readonly leavingTemplate = viewChild.required<TemplateRef<LabelContext>>('leavingRow');
  /** The leave animations that play */
  readonly leaving: AnimationCallbackEvent[] = [];
  readonly outlet = viewChild.required('outlet', { read: ViewContainerRef });
}

describe('RowRenderer', () => {
  let host: RowsHostComponent;
  let root: HTMLElement;
  let renderer: RowRenderer<LabelContext>;

  const rows = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('.row')];

  const labels = (): (string | null)[] =>
    rows().map(({ textContent }) => textContent?.trim() ?? null);

  /** Render a row per key, which it shows: recycled ones, unless told otherwise */
  const render = (
    keys: string[],
    {
      recycle = true,
      template = host.template(),
    }: { recycle?: boolean; template?: TemplateRef<LabelContext> | null } = {},
  ): void => {
    const entries = keys.map((key, index) => ({ key, context: { $implicit: key, index } }));
    renderer.render(host.outlet(), template, entries, { recycle, viewCheckPending: false });
  };

  beforeEach(() => {
    TestBed.configureTestingModule({ animationsEnabled: true });
    const fixture = TestBed.createComponent(RowsHostComponent);
    fixture.detectChanges();
    host = fixture.componentInstance;
    root = fixture.nativeElement;
    renderer = new RowRenderer({ shiftAnimator: null, draggedElement: () => undefined });
  });

  it('keeps at most ten spare rows', () => {
    const keys = Array.from({ length: 30 }, (_, i) => `k${i}`);
    render(keys);
    const rendered = rows();

    render(keys.slice(0, 5));
    render(keys);

    // The five rows that stayed and the ten spare ones
    expect(rows().length).toBe(30);
    expect(rows().filter((row) => rendered.includes(row)).length).toBe(15);
  });

  // Removals, insertions and moves, the same ones in every run
  it.each([true, false])('renders any mix of rows in their order (recycled: %s)', (recycle) => {
    let seed = 7;
    const random = (count: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % count;
    };
    let keys = ['a', 'b', 'c', 'd', 'e', 'f'];
    render(keys, { recycle });

    for (let step = 0; step < 60; step++) {
      const before = new Map(keys.map((key, i) => [key, rows()[i]]));
      const next = [...keys];
      if (next.length > 2 && random(3) === 0) next.splice(random(next.length), 1);
      if (next.length < 8 && random(2) === 0) next.splice(random(next.length + 1), 0, `${step}`);
      const [moved] = next.splice(random(next.length), 1);
      next.splice(random(next.length + 1), 0, moved);
      render(next, { recycle });

      expect(labels()).toEqual(next);
      // Those that were there before still have their elements
      expect(rows().every((row, i) => row === (before.get(next[i]) ?? row))).toBe(true);
      keys = next;
    }
  });

  // Angular plays the leave and enter animations of a row that moves
  it.each([true, false])(
    'moves no row that stays as others come and go (recycled: %s)',
    (recycle) => {
      render(['a', 'b', 'c', 'd'], { recycle });
      const [a, b] = rows();
      const changes = new MutationObserver(() => undefined);
      changes.observe(root, { childList: true, subtree: true });

      // As in a list that scrolls while row a is dragged
      render(['a', 'c', 'd', 'e'], { recycle });

      const removed = changes.takeRecords().flatMap(({ removedNodes }) => [...removedNodes]);
      expect(removed.length).toBe(1);
      expect(removed[0]).toBe(b);
      expect(rows()[0]).toBe(a);
      expect(rows()[3] === b).toBe(recycle);
    },
  );

  it('moves only the row out of order, with another that comes in among those that stay', () => {
    render(['a', 'b', 'c']);
    const [a] = rows();
    const changes = new MutationObserver(() => undefined);
    changes.observe(root, { childList: true, subtree: true });

    render(['b', 'new', 'c', 'a']);

    const removed = changes.takeRecords().flatMap(({ removedNodes }) => [...removedNodes]);
    expect(removed).toEqual([a]);
    expect(labels()).toEqual(['b', 'new', 'c', 'a']);
  });

  // Angular takes its element out when that ends: from the row of another item, if it were spare
  it('spares no row that a leave animation still shows', () => {
    const template = host.leavingTemplate();
    render(['a', 'b'], { template });
    const leaving = renderer.rows[1].view;

    render(['a'], { template });
    TestBed.tick();
    expect(labels()).toEqual(['a', 'b']);
    expect(leaving.destroyed).toBe(true);

    render(['a', 'c'], { template });
    host.leaving[0].animationComplete();
    expect(labels()).toEqual(['a', 'c']);
  });

  it('renders every row anew from a new template, spare ones too', () => {
    render(['a', 'b', 'c']);
    const views = renderer.rows.map(({ view }) => view);
    render(['a', 'b']);

    render(['a', 'b', 'c'], { template: host.conditionalTemplate() });

    expect(views.map(({ destroyed }) => destroyed)).toEqual([true, true, true]);
    expect(labels()).toEqual(['a', 'b', 'c']);
  });

  // An app can find its template only later, or take it away
  it('has no rows without a template', () => {
    render(['a', 'b']);

    render(['a', 'b'], { template: null });

    expect(rows()).toEqual([]);
    expect([...renderer.measurableRows()]).toEqual([]);
    render(['a', 'b']);
    expect(labels()).toEqual(['a', 'b']);
  });

  it('takes over the rows of a render that a failing row cut short', () => {
    const outlet = host.outlet();
    const create = outlet.createEmbeddedView.bind(outlet);
    vi.spyOn(outlet, 'createEmbeddedView').mockImplementation(
      (template: TemplateRef<unknown>, context?: unknown, options?: unknown) => {
        if ((context as LabelContext).$implicit === 'bad') throw new Error('bad row');
        return create(template, context, options as number);
      },
    );
    render(['b']);

    expect(() => render(['a', 'bad', 'b'])).toThrow('bad row');
    expect(labels()).toEqual(['a', 'b']);

    render(['b', 'c']);
    expect(labels()).toEqual(['b', 'c']);
  });

  it('hands each row to the measurer by its draggable, or by its first element without one', () => {
    render(['a', 'b']);
    const [a, b] = rows();
    const header = document.createElement('p');
    // Row b as a template with two root elements renders it, the draggable second
    vi.spyOn(renderer.rows[1].view, 'rootNodes', 'get').mockReturnValue([header, b]);
    b.setAttribute('data-draggable-id', 'b');

    expect([...renderer.measurableRows()]).toEqual([
      ['a', a],
      ['b', b],
    ]);
  });

  it('leaves a placeholder that is in its slot where it is', () => {
    render(['a', 'b', 'c']);
    const placeholder = document.createElement('div');
    renderer.placePlaceholder(host.outlet(), 1, placeholder);
    expect(rows()[0].nextElementSibling).toBe(placeholder);
    expect(rows()[1].previousElementSibling).toBe(placeholder);

    const changes = new MutationObserver(() => undefined);
    changes.observe(root, { childList: true, subtree: true });
    renderer.placePlaceholder(host.outlet(), 1, placeholder);

    expect(changes.takeRecords()).toEqual([]);
  });

  // Angular puts the comment it marks the block with after what it renders, and lists it first
  it('puts the placeholder before a row whose root is in a control flow block', () => {
    render(['a', 'b'], { template: host.conditionalTemplate() });
    const placeholder = document.createElement('div');

    renderer.placePlaceholder(host.outlet(), 1, placeholder);

    expect(placeholder.previousElementSibling).toBe(rows()[0]);
    expect(placeholder.nextElementSibling).toBe(rows()[1]);
  });

  it('hands the placeholder to the shift animations while it is among the rows', () => {
    render(['a', 'b']);
    const placeholder = document.createElement('div');
    const elements = (): HTMLElement[] =>
      [...renderer.shiftEntries()].map(([, element]) => element);

    renderer.placePlaceholder(host.outlet(), 1, placeholder);
    expect(elements()).toContain(placeholder);

    renderer.removePlaceholder();
    expect(placeholder.isConnected).toBe(false);
    expect(elements()).not.toContain(placeholder);
  });

  it('destroys the spare rows and takes out the placeholder with the list, not the rendered rows', () => {
    render(['a', 'b']);
    const [rendered, spare] = renderer.rows.map(({ view }) => view);
    render(['a']);
    const placeholder = document.createElement('div');
    renderer.placePlaceholder(host.outlet(), 1, placeholder);

    renderer.destroy();

    expect([rendered.destroyed, spare.destroyed]).toEqual([false, true]);
    expect(rows().length).toBe(1);
    expect(placeholder.isConnected).toBe(false);
  });
});
