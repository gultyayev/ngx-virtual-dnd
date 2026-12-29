import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DynamicHeightStrategy } from '../strategies/dynamic-height.strategy';
import { createRowMeasurer, MeasurableRow, RowMeasurer } from './row-measurer';

/** Resolves once the browser has delivered the size changes of the current frame. */
const sizesReported = async (): Promise<void> => {
  for (let i = 0; i < 2; i++) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
};

describe('createRowMeasurer', () => {
  const enabled = signal(true);
  const strategy = signal(new DynamicHeightStrategy(50));
  let rows: MeasurableRow[];
  let measurer: RowMeasurer;
  let list: HTMLElement;

  /** A strategy for the rows a, b and c, estimated at 50px */
  const newStrategy = (): DynamicHeightStrategy => {
    const created = new DynamicHeightStrategy(50);
    created.setItemKeys(['a', 'b', 'c']);
    return created;
  };

  /** The heights the strategy has for a, b and c */
  const heights = (): number[] => [0, 1, 2].map((index) => strategy().getItemHeight(index));

  const addRow = (height: number): HTMLElement => {
    const row = document.createElement('div');
    row.style.height = `${height}px`;
    list.append(row);
    return row;
  };

  const create = (): void => {
    measurer = TestBed.runInInjectionContext(() =>
      createRowMeasurer({
        strategy,
        enabled,
        rows: () => rows,
        updateScrollRange: () => undefined,
      }),
    );
    TestBed.tick();
  };

  beforeEach(() => {
    enabled.set(true);
    strategy.set(newStrategy());
    list = document.createElement('div');
    document.body.append(list);
    rows = [
      ['a', addRow(30)],
      ['b', addRow(80)],
    ];
  });

  afterEach(() => {
    list.remove();
  });

  it('measures the border box of each rendered row, and again when it changes', async () => {
    rows[0][1].style.padding = '5px';
    create();
    await sizesReported();
    expect(heights()).toEqual([40, 80, 50]);

    rows[1][1].style.height = '95px';
    await sizesReported();

    expect(heights()).toEqual([40, 95, 50]);
  });

  it('measures the rows of the last update only', async () => {
    create();
    await sizesReported();
    const [[, left]] = rows;

    rows = [rows[1], ['c', addRow(20)]];
    measurer.update();
    left.style.height = '200px';
    await sizesReported();

    expect(heights()).toEqual([30, 80, 20]);
  });

  it('measures an element as the row it shows now, though its size is the same', async () => {
    create();
    await sizesReported();

    // The element of row a is recycled for row c
    rows = [['c', rows[0][1]], rows[1]];
    measurer.update();
    await sizesReported();

    expect(heights()).toEqual([30, 80, 30]);
  });

  it('measures a row that comes back in the element it had', async () => {
    create();
    await sizesReported();
    const [a, b] = rows;

    rows = [b];
    measurer.update();
    rows = [a, b];
    measurer.update();
    a[1].style.height = '60px';
    await sizesReported();

    expect(heights()).toEqual([60, 80, 50]);
  });

  it('scrolls until the rows that brings in are measured, and no more', () => {
    create();
    const c = addRow(20);
    const scroll = vi.fn(() => {
      rows = [['c', c]];
      measurer.update();
    });

    measurer.scrollUntilMeasured(scroll);

    // Once by the heights of a and b, and once more by that of c
    expect(scroll).toHaveBeenCalledTimes(2);
    expect(heights()).toEqual([30, 80, 20]);
  });

  it('keeps the height of a hidden row', async () => {
    create();
    await sizesReported();

    rows[1][1].style.display = 'none';
    await sizesReported();

    expect(heights()).toEqual([30, 80, 50]);
  });

  it('gives a new strategy the heights of the rendered rows', async () => {
    create();
    await sizesReported();

    strategy.set(newStrategy());
    TestBed.tick();
    await sizesReported();

    expect(heights()).toEqual([30, 80, 50]);
  });

  it('measures only while enabled', async () => {
    enabled.set(false);
    create();
    measurer.update();
    await sizesReported();
    expect(heights()).toEqual([50, 50, 50]);

    enabled.set(true);
    TestBed.tick();
    await sizesReported();
    expect(heights()).toEqual([30, 80, 50]);

    enabled.set(false);
    TestBed.tick();
    rows[0][1].style.height = '60px';
    await sizesReported();
    expect(heights()).toEqual([30, 80, 50]);
  });

  it('stops with its list', async () => {
    create();
    await sizesReported();

    TestBed.resetTestingModule();
    rows[0][1].style.height = '60px';
    measurer.update();
    await sizesReported();

    expect(heights()).toEqual([30, 80, 50]);
  });

  it('observes nothing during server rendering', () => {
    TestBed.configureTestingModule({ providers: [{ provide: PLATFORM_ID, useValue: 'server' }] });
    const observe = vi.spyOn(ResizeObserver.prototype, 'observe');

    create();
    measurer.update();

    expect(observe).not.toHaveBeenCalled();
    observe.mockRestore();
  });
});
