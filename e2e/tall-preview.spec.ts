import { expect, type Locator, type Page, test } from '@playwright/test';
import { waitForActiveDroppable, waitForFrames } from './fixtures/drag-sync';
import { poll } from './fixtures/polling';

// A card 200px tall, as on a board's detailed list, dragged into lists of 50px rows. Held 180px
// down, its top is far above the pointer, and the slot goes by the top.

type ListName = 'fixed' | 'footer' | 'dynamic' | 'viewport' | 'page';

const scrollerOf = (page: Page, list: ListName): Locator =>
  page.locator(`[data-scroller="${list}"]`);
const lastDrop = (page: Page): Locator => page.getByTestId('last-drop');

async function placeholderIndex(page: Page): Promise<number | null> {
  const raw = await page.getByTestId('drag-state-debug').textContent();
  return (JSON.parse(raw ?? '{}') as { placeholderIndex?: number | null }).placeholderIndex ?? null;
}

interface SlotsWindow {
  vdndSlots?: number[];
}

/** Record each placeholder index the drag state shows in `list` from now on, in order */
async function recordSlots(page: Page, list: ListName): Promise<void> {
  await page.getByTestId('drag-state-debug').evaluate((debug, id) => {
    const slots: number[] = [];
    (window as SlotsWindow).vdndSlots = slots;
    const record = (): void => {
      const state = JSON.parse(debug.textContent ?? '{}') as {
        activeDroppable?: string | null;
        placeholderIndex?: number | null;
      };
      const slot = state.placeholderIndex;
      if (state.activeDroppable === id && typeof slot === 'number' && slots.at(-1) !== slot) {
        slots.push(slot);
      }
    };
    record();
    new MutationObserver(record).observe(debug, {
      characterData: true,
      childList: true,
      subtree: true,
    });
  }, list);
}

const recordedSlots = (page: Page): Promise<number[]> =>
  page.evaluate(() => (window as SlotsWindow).vdndSlots ?? []);

/**
 * The part of a list the pointer moves in: its scroll element, or where a page-scrolled list shows
 * (more of the page follows it)
 */
async function listArea(page: Page, list: ListName) {
  const scroller = (await scrollerOf(page, list).boundingBox())!;
  if (list !== 'page') {
    return scroller;
  }
  const droppable = (await page.locator('[data-droppable-id="page"]').boundingBox())!;
  const top = Math.max(scroller.y, droppable.y);
  const bottom = Math.min(scroller.y + scroller.height, droppable.y + droppable.height);
  return { x: droppable.x, y: top, width: droppable.width, height: bottom - top };
}

/**
 * Open the page with lists of `rows` rows, scroll `list` to its end and pick up the tall card,
 * held 180px down. Returns the part of the list the pointer moves in (see listArea).
 */
async function pickUpCard(page: Page, list: ListName, rows: number) {
  await page.goto(`/tall-card?rows=${rows}`, { waitUntil: 'domcontentloaded' });
  const scroller = scrollerOf(page, list);
  await expect(scroller).toBeVisible();
  // Measured rows change the scroll range on the way
  await expect(async () => {
    await scroller.evaluate((element) => (element.scrollTop = element.scrollHeight));
    await waitForFrames(page, 2);
    const left = await scroller.evaluate(
      (element) => element.scrollHeight - element.clientHeight - element.scrollTop,
    );
    expect(left).toBeLessThanOrEqual(1);
  }).toPass();

  const card = (await page.locator('[data-draggable-id="card-0"]').boundingBox())!;
  await page.mouse.move(card.x + 60, card.y + 180);
  await page.mouse.down();
  await page.mouse.move(card.x + 70, card.y + 180, { steps: 2 });
  await expect(page.getByTestId('vdnd-drag-preview')).toBeVisible();
  return listArea(page, list);
}

/** Move the pointer to (x, y), and make sure the page has it there */
async function moveTo(page: Page, x: number, y: number): Promise<void> {
  await page.mouse.move(x, y, { steps: 4 });
  await page.mouse.move(x, y);
}

test.describe('A card taller than the rows', () => {
  for (const { list, rows } of [
    { list: 'fixed', rows: 30 },
    { list: 'footer', rows: 30 },
    { list: 'dynamic', rows: 30 },
    { list: 'viewport', rows: 30 },
    { list: 'fixed', rows: 3 },
    { list: 'dynamic', rows: 3 },
    { list: 'viewport', rows: 3 },
    { list: 'page', rows: 30 },
    { list: 'page', rows: 3 },
  ] as const) {
    test(`keeps its slot as it enters a ${list} list of ${rows} rows`, async ({ page }) => {
      const box = await pickUpCard(page, list, rows);
      // Above the band that autoscrolls
      const y = box.y + box.height - 100;
      await moveTo(page, box.x - 10, y);
      await recordSlots(page, list);

      await moveTo(page, box.x + 60, y);
      await waitForActiveDroppable(page, list);
      // The placeholder renders, and the list makes room for it
      await waitForFrames(page, 10);
      const slots = await recordedSlots(page);
      expect(slots).toHaveLength(1);

      await page.mouse.up();
      await expect(lastDrop(page)).toHaveText(`${list}:${slots[0]}`);
    });
  }

  for (const list of ['fixed', 'footer', 'dynamic', 'viewport'] as const) {
    test(`reaches the end of a ${list} list`, async ({ page }) => {
      const box = await pickUpCard(page, list, 30);
      await moveTo(page, box.x + 60, box.y + box.height - 25);
      await waitForActiveDroppable(page, list);

      // Autoscroll takes the list to its end, with the room it makes for the placeholder
      await poll(() => placeholderIndex(page)).toBe(30);
      await page.mouse.up();
      await expect(lastDrop(page)).toHaveText(`${list}:30`);
    });
  }

  // Page scroll: the list is as tall as its rows, with more of the page below it
  test('pushes the content below a page-scrolled list down with its rows', async ({ page }) => {
    await pickUpCard(page, 'page', 3);
    const first = (await page.locator('[data-draggable-id="page-0"]').boundingBox())!;
    await moveTo(page, first.x + 60, first.y + 10);
    await waitForActiveDroppable(page, 'page');
    await expect(page.locator('.vdnd-drag-placeholder-visible')).toBeVisible();

    await expect(async () => {
      const lastRow = (await page.locator('[data-draggable-id="page-2"]').boundingBox())!;
      const below = (await page.getByTestId('below-page').boundingBox())!;
      expect(below.y).toBeGreaterThanOrEqual(lastRow.y + lastRow.height - 1);
    }).toPass();
    await page.mouse.up();
  });

  // The list grows by the card where its placeholder is, and the page below it moves down: scroll
  // the page on to the end of the list (as a wheel would) and point at its last pixels, clear of
  // the edge that autoscrolls
  for (const rows of [30, 3]) {
    test(`reaches the end of a page-scrolled list of ${rows} rows`, async ({ page }) => {
      const area = await pickUpCard(page, 'page', rows);
      await moveTo(page, area.x + 60, area.y + area.height - 10);
      await waitForActiveDroppable(page, 'page');
      const list = page.locator('[data-droppable-id="page"]');

      await expect(async () => {
        await scrollerOf(page, 'page').evaluate((el) => (el.scrollTop = el.scrollHeight));
        const end = (await list.boundingBox())!;
        await moveTo(page, end.x + 60, end.y + end.height - 30);
        await moveTo(page, end.x + 60, end.y + end.height - 10);
        expect(await placeholderIndex(page)).toBe(rows);
      }).toPass();
      await page.mouse.up();
      await expect(lastDrop(page)).toHaveText(`page:${rows}`);
    });
  }

  // Dropped, the card's row counts at the rows' estimate until it is measured: the list must not
  // shrink by the difference for a frame, or the browser clamps the page's scroll position for good
  test('keeps the page where it is when a card drops at the end of a page-scrolled list', async ({
    page,
  }) => {
    const area = await pickUpCard(page, 'page', 30);
    await moveTo(page, area.x + 60, area.y + area.height - 10);
    await waitForActiveDroppable(page, 'page');
    const list = page.locator('[data-droppable-id="page"]');
    const scroller = scrollerOf(page, 'page');
    await expect(async () => {
      await scroller.evaluate((el) => (el.scrollTop = el.scrollHeight));
      const end = (await list.boundingBox())!;
      await moveTo(page, end.x + 60, end.y + end.height - 30);
      await moveTo(page, end.x + 60, end.y + end.height - 10);
      expect(await placeholderIndex(page)).toBe(30);
      const left = await scroller.evaluate(
        (el) => el.scrollHeight - el.clientHeight - el.scrollTop,
      );
      expect(left).toBeLessThanOrEqual(1);
    }).toPass();
    await waitForFrames(page, 5);
    const placeholder = (await page.locator('.vdnd-drag-placeholder-visible').boundingBox())!;
    const scrollTop = await scroller.evaluate((el) => el.scrollTop);

    await page.mouse.up();
    await expect(lastDrop(page)).toHaveText('page:30');
    await waitForFrames(page, 20);

    expect(await scroller.evaluate((el) => el.scrollTop)).toBe(scrollTop);
    const card = page.locator('[data-draggable-id="card-0"]');
    await expect
      .poll(async () => Math.abs((await card.boundingBox())!.y - placeholder.y))
      .toBeLessThanOrEqual(1);
  });

  test('keeps the end slot in the footer below the rows', async ({ page }) => {
    const box = await pickUpCard(page, 'footer', 30);
    const x = box.x + 60;
    await moveTo(page, x, box.y + box.height - 25);
    await poll(() => placeholderIndex(page)).toBe(30);
    await recordSlots(page, 'footer');

    // The footer is 60px tall
    for (const below of [5, 20, 40, 55]) {
      await moveTo(page, x, box.y + box.height + below);
      await waitForFrames(page, 3);
    }
    expect(await recordedSlots(page)).toEqual([30]);

    await page.mouse.up();
    await expect(lastDrop(page)).toHaveText('footer:30');
  });
});
