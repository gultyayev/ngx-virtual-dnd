import { PLAIN_LISTS, useListOfRows, VIRTUAL_LISTS } from './keyboard-drag-lists.harness';

describe('KeyboardDragService (page keys in each kind of list)', () => {
  const { pickUp, pickUpItem, press, render, settle } = useListOfRows();

  // Four rows of 50px show at once: the last one shown comes to the top
  it.each([...VIRTUAL_LISTS, ...PLAIN_LISTS])('moves by what %s shows at once', async (kind) => {
    await pickUp(kind);

    expect(press('PageDown')).toBe(3);
    await settle();
    expect(press('PageDown')).toBe(6);
    expect(press('PageUp')).toBe(3);
    expect(press('PageUp')).toBe(0);
    expect(press('PageUp')).toBe(0);
  });

  it.each([...VIRTUAL_LISTS, ...PLAIN_LISTS])('moves to the ends of %s', async (kind) => {
    await pickUp(kind);

    expect(press('End')).toBe(19);
    expect(press('PageDown')).toBe(19);
    await settle();
    expect(press('PageUp')).toBe(16);
    expect(press('Home')).toBe(0);
  });

  it.each(VIRTUAL_LISTS)('leaves what a header covers of %s out of a page', async (kind) => {
    const { covered } = await pickUp(kind);
    covered.set(50);
    await settle();

    expect(press('PageDown')).toBe(2);
  });

  // Eight rows of 50px, estimated at 20px, are a page
  it.each(VIRTUAL_LISTS)('skips no row taller than its estimate in %s', async (kind) => {
    const { height, estimate } = await render(kind, Array(60).fill(50));
    height.set(400);
    estimate.set(20);
    await settle();
    await pickUpItem('row-0');

    for (const index of [7, 14, 21, 28]) {
      expect(press('PageDown')).toBe(index);
      await settle();
    }
  });

  it.each([...VIRTUAL_LISTS, ...PLAIN_LISTS])(
    'counts rows of a fractional height into a page of %s',
    async (kind) => {
      await pickUp(kind, Array(20).fill(200 / 3));

      expect(press('PageDown')).toBe(2);
      await settle();
      expect(press('PageDown')).toBe(4);
    },
  );

  // 60px from row to row
  it.each(PLAIN_LISTS)('counts the gaps between %s', async (kind) => {
    const { gap } = await pickUp(kind);
    gap.set(10);
    await settle();

    expect(press('PageDown')).toBe(2);
    await settle();
    expect(press('PageDown')).toBe(4);
    expect(press('PageUp')).toBe(2);
  });
});
