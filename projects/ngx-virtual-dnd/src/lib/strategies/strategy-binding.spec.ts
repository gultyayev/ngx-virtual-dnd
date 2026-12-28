import {
  createEnvironmentInjector,
  EnvironmentInjector,
  Injector,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DragIndexCalculatorService } from '../services/drag-index-calculator.service';
import { DragStateService } from '../services/drag-state.service';
import { DynamicHeightStrategy } from './dynamic-height.strategy';
import { FixedHeightStrategy } from './fixed-height.strategy';
import { bindListStrategy, createHeightStrategy } from './strategy-binding';
import type { VirtualScrollStrategy } from '../models/virtual-scroll-strategy';

describe('strategy binding', () => {
  describe('createHeightStrategy', () => {
    it('creates a fixed or a measured strategy', () => {
      expect(createHeightStrategy(40, false)).toBeInstanceOf(FixedHeightStrategy);
      expect(createHeightStrategy(40, true)).toBeInstanceOf(DynamicHeightStrategy);
    });
  });

  describe('bindListStrategy', () => {
    const strategy = signal<VirtualScrollStrategy>(new DynamicHeightStrategy(50));
    const items = signal(['a', 'b', 'c']);
    const droppableId = signal<string | null>('list');
    const excludedIndex = signal(-1);
    let keyReads: number;
    let calculator: DragIndexCalculatorService;

    beforeEach(() => {
      strategy.set(new DynamicHeightStrategy(50));
      items.set(['a', 'b', 'c']);
      droppableId.set('list');
      excludedIndex.set(-1);
      keyReads = 0;
      calculator = TestBed.inject(DragIndexCalculatorService);
      runInInjectionContext(TestBed.inject(Injector), () =>
        bindListStrategy({
          strategy,
          itemHeight: () => 50,
          itemCount: () => items().length,
          itemKeys: () => {
            keyReads++;
            return items();
          },
          droppableId,
          excludedIndex,
          placeholderHeight: () => 50,
        }),
      );
      TestBed.tick();
    });

    it("gives the strategy the list's items and registers it under the list's ID", () => {
      expect(strategy().getItemCount()).toBe(3);
      expect(calculator.getStrategyForDroppable('list')).toBe(strategy());
    });

    it('moves the registration when the ID changes', () => {
      droppableId.set('renamed');
      TestBed.tick();

      expect(calculator.getStrategyForDroppable('list')).toBeUndefined();
      expect(calculator.getStrategyForDroppable('renamed')).toBe(strategy());
    });

    it('registers and fills a replacement strategy', () => {
      const replacement = new FixedHeightStrategy(30);
      strategy.set(replacement);
      TestBed.tick();

      expect(calculator.getStrategyForDroppable('list')).toBe(replacement);
      expect(replacement.getItemCount()).toBe(3);
    });

    it("excludes the dragged item's slot without reading the keys again", () => {
      const reads = keyReads;

      excludedIndex.set(1);
      TestBed.tick();
      // The slot of b closes up: c starts where b did
      expect(strategy().getOffsetForIndex(2)).toBe(50);

      excludedIndex.set(-1);
      TestBed.tick();
      expect(strategy().getOffsetForIndex(2)).toBe(100);
      expect(keyReads).toBe(reads);
    });

    describe('next to another list', () => {
      const otherId = signal('other');
      const otherExcludedIndex = signal(-1);
      const other = new FixedHeightStrategy(30);
      let otherList: EnvironmentInjector;

      beforeEach(() => {
        otherId.set('other');
        otherExcludedIndex.set(-1);
        otherList = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
        runInInjectionContext(otherList, () =>
          bindListStrategy({
            strategy: () => other,
            itemHeight: () => 30,
            itemCount: () => 1,
            itemKeys: () => ['x'],
            droppableId: otherId,
            excludedIndex: otherExcludedIndex,
            placeholderHeight: () => 30,
          }),
        );
        TestBed.tick();
      });

      it('keeps both registrations when the lists swap their IDs', () => {
        droppableId.set('other');
        otherId.set('list');
        TestBed.tick();

        expect(calculator.getStrategyForDroppable('other')).toBe(strategy());
        expect(calculator.getStrategyForDroppable('list')).toBe(other);
      });

      it('goes by the last of two lists with the same ID, then by the one that is left', () => {
        otherId.set('list');
        TestBed.tick();
        expect(calculator.getStrategyForDroppable('list')).toBe(other);

        otherList.destroy();
        expect(calculator.getStrategyForDroppable('list')).toBe(strategy());
      });

      // A page opened above another of its kind, both showing the dragged item
      it("moves the drag's source index by the list whose strategy counts", () => {
        otherId.set('list');
        TestBed.tick();
        const dragState = TestBed.inject(DragStateService);
        dragState.startDrag(
          {
            draggableId: 'b',
            droppableId: 'list',
            element: document.createElement('div'),
            height: 30,
            width: 100,
          },
          undefined,
          undefined,
          null,
          'list',
          null,
          0,
        );

        // An item added above the copy in the list below
        excludedIndex.set(2);
        TestBed.tick();
        expect(dragState.sourceIndex()).toBe(0);

        otherExcludedIndex.set(1);
        TestBed.tick();
        expect(dragState.sourceIndex()).toBe(1);
      });
    });
  });
});
