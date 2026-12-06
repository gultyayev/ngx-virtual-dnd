import { expect, type Locator, type Page, test } from '@playwright/test';
import { waitForActiveDroppable, waitForFrames } from './fixtures/drag-sync';
import { poll } from './fixtures/polling';

// A card 200px tall, as on a board's detailed list, dragged into lists of 50px rows. Held 180px
// down, its top is far above the pointer, and the slot goes by the top.

type ListName = 'fixed' | 'footer' | 'dynamic' | 'viewport';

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
 * Open the page with lists of `rows` rows, scroll `list` to its end and pick up the tall card,
 * held 180px down. Returns the box of the list's scroll element.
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
  return (await scroller.boundingBox())!;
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
