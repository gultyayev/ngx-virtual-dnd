import {
  followInsertionIndex,
  insertionToPlaceholderIndex,
  placeholderToInsertionIndex,
} from './index-semantics';

describe('index semantics', () => {
  describe('insertionToPlaceholderIndex', () => {
    // [A, B, C, D], dragging B (source 1): without B the list is [A, C, D]
    it('counts the hidden source in for a slot at or after it in its own list', () => {
      expect(insertionToPlaceholderIndex(1, 1, true)).toBe(2); // where B was
      expect(insertionToPlaceholderIndex(3, 1, true)).toBe(4); // the end
    });

    it('leaves a slot before the source as it is', () => {
      expect(insertionToPlaceholderIndex(0, 1, true)).toBe(0);
    });

    it('leaves a slot in another list as it is', () => {
      expect(insertionToPlaceholderIndex(3, 1, false)).toBe(3);
    });

    it('leaves the slot as it is without a known source index', () => {
      expect(insertionToPlaceholderIndex(3, null, true)).toBe(3);
      expect(insertionToPlaceholderIndex(3, -1, true)).toBe(3);
    });
  });

  describe('placeholderToInsertionIndex', () => {
    const sameList = { sourceDroppableId: 'list', activeDroppableId: 'list' };

    it('takes the hidden source out for a slot after it in its own list', () => {
      expect(
        placeholderToInsertionIndex({ ...sameList, sourceIndex: 1, placeholderIndex: 4 }),
      ).toBe(3);
    });

    it('leaves the slot of the source and the slots before it as they are', () => {
      expect(
        placeholderToInsertionIndex({ ...sameList, sourceIndex: 1, placeholderIndex: 1 }),
      ).toBe(1);
      expect(
        placeholderToInsertionIndex({ ...sameList, sourceIndex: 1, placeholderIndex: 0 }),
      ).toBe(0);
    });

    it('leaves a slot in another list as it is', () => {
      expect(
        placeholderToInsertionIndex({
          sourceDroppableId: 'a',
          activeDroppableId: 'b',
          sourceIndex: 1,
          placeholderIndex: 4,
        }),
      ).toBe(4);
    });

    it('returns null without a placeholder', () => {
      expect(
        placeholderToInsertionIndex({ ...sameList, sourceIndex: 1, placeholderIndex: null }),
      ).toBeNull();
    });

    it('undoes insertionToPlaceholderIndex for every slot of a same-list drag', () => {
      const sourceIndex = 2;
      // Without the source a list of 5 has slots 0..4
      for (let insertion = 0; insertion <= 4; insertion++) {
        const placeholderIndex = insertionToPlaceholderIndex(insertion, sourceIndex, true);
        expect(placeholderToInsertionIndex({ ...sameList, sourceIndex, placeholderIndex })).toBe(
          insertion,
        );
      }
    });
  });

  describe('followInsertionIndex', () => {
    /** Follow the slot `|` marks in `before` into the items `after` */
    const follow = (before: string, after: string, preferred?: number): string => {
      const slots = before.split(' ');
      const index = slots.indexOf('|');
      const items = after.split(' ').filter(Boolean);
      const followed = followInsertionIndex(
        index,
        slots.filter((key) => key !== '|'),
        items,
        preferred,
      );
      return [...items.slice(0, followed), '|', ...items.slice(followed)].join(' ');
    };

    it('stays between the same items when others are added or removed', () => {
      expect(follow('a b | c d', 'x a b c d')).toBe('x a b | c d');
      expect(follow('a b | c d', 'a b c x d')).toBe('a b | c x d');
      expect(follow('a b | c d', 'b c d')).toBe('b | c d');
      expect(follow('a b | c d', 'a d')).toBe('a | d');
    });

    it('stays at the end it is at', () => {
      expect(follow('| a b', 'a c b')).toBe('| a c b');
      expect(follow('a b c |', 'c a b')).toBe('c a b |');
      expect(follow('a b c |', 'a')).toBe('a |');
    });

    it('lets an item sorted to the other side go', () => {
      expect(follow('a b c | d e', 'd a b c e')).toBe('d a b c | e');
      expect(follow('a b c | d e', 'b c d e a')).toBe('b c | d e a');
    });

    it('takes the slot nearest to the old one, or to the preferred one, among new items', () => {
      expect(follow('a | b', 'a x y z b')).toBe('a | x y z b');
      expect(follow('a | b', 'a x y z b', 3)).toBe('a x y | z b');
      expect(follow('a b | c', 'x y z')).toBe('x y | z');
      expect(follow('a b | c', 'x')).toBe('x |');
      expect(follow('a b | c', '')).toBe('|');
    });
  });
});
