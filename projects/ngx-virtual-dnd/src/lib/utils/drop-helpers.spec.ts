import type { Mock } from 'vitest';
import { effect, Injector, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DropEvent, END_OF_LIST } from '../models/drag-drop.models';
import { applyMove, moveItem, reorderItems } from './drop-helpers';

const dropEvent = (
  sourceIndex: number,
  destinationIndex: number,
  destinationList = 'list',
): DropEvent => ({
  source: { draggableId: 'dragged', droppableId: 'list', index: sourceIndex },
  destination: {
    droppableId: destinationList,
    placeholderId: END_OF_LIST,
    index: destinationIndex,
  },
});

/**
 * Runs `apply` from an effect, as an app does when it applies a drop once a signal allows it
 * (for example after a confirmation). Returns how many times the effect ran.
 */
function applyFromEffect(apply: () => void): number {
  const ready = signal(false);
  let runs = 0;
  effect(
    () => {
      if (!ready()) return;
      runs++;
      // Stop an effect that keeps re-triggering itself, so a failure can't hang the test
      if (runs > 5) return;
      apply();
    },
    { injector: TestBed.inject(Injector) },
  );
  ready.set(true);
  TestBed.tick();
  return runs;
}

describe('drop helpers', () => {
  let warnSpy: Mock;

  beforeEach(() => {
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  describe('reorderItems', () => {
    it('should move the item to the destination index', () => {
      const list = signal(['a', 'b', 'c', 'd']);

      reorderItems(dropEvent(0, 2), list);

      expect(list()).toEqual(['b', 'c', 'a', 'd']);
    });

    it('should leave the list untouched when the source index is out of range', () => {
      // e.g. the list shrank while the item was being dragged
      const list = signal(['a', 'b']);
      const before = list();

      reorderItems(dropEvent(5, 0), list);

      expect(list()).toBe(before);
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('index 5'));
    });

    it('should not make an effect that applies the drop depend on the list', () => {
      const list = signal(['a', 'b', 'c', 'd']);

      const runs = applyFromEffect(() => reorderItems(dropEvent(0, 2), list));

      expect(runs).toBe(1);
      expect(list()).toEqual(['b', 'c', 'a', 'd']);
    });
  });

  describe('moveItem', () => {
    it('should leave a same-list reorder untouched when the source index is out of range', () => {
      const list = signal(['a', 'b']);
      const before = list();

      moveItem(dropEvent(5, 0), { list });

      expect(list()).toBe(before);
    });

    it('should not make an effect that applies a move between lists depend on the lists', () => {
      const list = signal(['a', 'b', 'c']);
      const other = signal(['x']);

      const runs = applyFromEffect(() => moveItem(dropEvent(0, 1, 'other'), { list, other }));

      expect(runs).toBe(1);
      expect(list()).toEqual(['b', 'c']);
      expect(other()).toEqual(['x', 'a']);
    });
  });

  describe('applyMove', () => {
    it('should move an item between lists into new arrays', () => {
      const lists = { list: ['a', 'b', 'c'], other: ['x'] };

      const result = applyMove(dropEvent(0, 1, 'other'), lists);

      expect(result).toEqual({ list: ['b', 'c'], other: ['x', 'a'] });
      expect(lists).toEqual({ list: ['a', 'b', 'c'], other: ['x'] });
    });

    // A record built with groupBy has no key for an empty list
    it('should put the item in a new array for a destination the record leaves out', () => {
      const lists = { list: ['a', 'b', 'c'] };

      const result = applyMove(dropEvent(0, 0, 'done'), lists);

      expect(result).toEqual({ list: ['b', 'c'], done: ['a'] });
      expect(lists).toEqual({ list: ['a', 'b', 'c'] });
      expect(warnSpy).not.toHaveBeenCalled();
    });

    // lists['constructor'] reads Object.prototype.constructor, which is no array
    it('should treat a destination ID that names an Object.prototype member as a new list', () => {
      const result = applyMove(dropEvent(0, 0, 'constructor'), { list: ['a', 'b'] });

      expect(result['list']).toEqual(['b']);
      expect(result['constructor']).toEqual(['a']);
    });

    // Assigning to `__proto__` sets the record's prototype instead of adding a key
    it('should give a destination ID __proto__ a list of its own', () => {
      const result = applyMove(dropEvent(0, 0, '__proto__'), { list: ['a', 'b'] });

      expect(result['list']).toEqual(['b']);
      expect(Object.getOwnPropertyDescriptor(result, '__proto__')?.value).toEqual(['a']);
      expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
    });

    it('should change nothing when the source list is missing', () => {
      const lists = { other: ['x'] };

      const result = applyMove(dropEvent(0, 0, 'other'), lists);

      expect(result).toEqual({ other: ['x'] });
      expect(result['other']).toBe(lists.other);
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('"list"'));
    });

    it('should change nothing when the source item is missing (the list changed during the drag)', () => {
      const lists = { list: ['a'], other: ['x'] };

      const result = applyMove(dropEvent(3, 0, 'other'), lists);

      expect(result).toEqual({ list: ['a'], other: ['x'] });
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('index 3'));
    });
  });
});
