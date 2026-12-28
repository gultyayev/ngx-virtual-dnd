import { Component, TemplateRef, viewChild, ViewContainerRef } from '@angular/core';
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
    <ng-container #outlet />
  `,
})
class RowsHostComponent {
  readonly template = viewChild.required<TemplateRef<LabelContext>>('row');
  readonly outlet = viewChild.required('outlet', { read: ViewContainerRef });
}

describe('RowRenderer', () => {
  let host: RowsHostComponent;
  let root: HTMLElement;
  let renderer: RowRenderer<LabelContext>;

  const rows = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('.row')];

  /** Render a recycled row per key, which it shows */
  const render = (keys: string[]): void => {
    const entries = keys.map((key, index) => ({ key, context: { $implicit: key, index } }));
    const options = { recycle: true, viewCheckPending: false };
    renderer.render(host.outlet(), host.template(), entries, options);
  };

  beforeEach(() => {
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

  it('gives each of the rows that share a key its own view back', () => {
    render(['a', 'a', 'b']);
    const rendered = rows();

    render(['b', 'a', 'a']);

    expect(rows().map((row) => rendered.indexOf(row))).toEqual([2, 0, 1]);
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
    const texts = (): (string | null)[] => rows().map((row) => row.textContent);

    expect(() => render(['a', 'bad', 'b'])).toThrow('bad row');
    expect(texts()).toEqual(['a', 'b']);

    render(['b', 'c']);
    expect(texts()).toEqual(['b', 'c']);
  });

  it('hands each row to the measurer by its draggable, or by its first element without one', () => {
    render(['a', 'b']);
    const [a, b] = rows();
    const header = document.createElement('p');
    // Row b as a template with two root elements renders it, the draggable second
    vi.spyOn(renderer.rows[1].view, 'rootNodes', 'get').mockReturnValue([header, b]);
    b.setAttribute('data-draggable-id', 'b');

    expect([...renderer.measurableRows(({ key }) => `${key}!`)]).toEqual([
      ['a!', a],
      ['b!', b],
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
