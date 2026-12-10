import { expect, type Locator, type Page, test } from '@playwright/test';
import { DemoPage } from '../fixtures/demo.page';
import { waitForFrames } from '../fixtures/drag-sync';
import { poll } from '../fixtures/polling';

const previewOf = (page: Page): Locator => page.getByTestId('vdnd-drag-preview');
const placeholderOf = (page: Page): Locator => page.locator('.vdnd-drag-placeholder-visible');

/** Wait until the preview's top-left corner is on `corner`'s */
async function expectPreviewAt(
  page: Page,
  corner: () => Promise<{ x: number; y: number } | null>,
): Promise<void> {
  await expect(async () => {
    const [preview, expected] = [await previewOf(page).boundingBox(), await corner()];
    expect(preview?.x).toBeCloseTo(expected?.x ?? Number.NaN, 0);
    expect(preview?.y).toBeCloseTo(expected?.y ?? Number.NaN, 0);
  }).toPass({ timeout: 5000 });
}

const expectPreviewOver = (page: Page, slot: Locator): Promise<void> =>
  expectPreviewAt(page, () => slot.boundingBox());

test.describe('Keyboard Drag - Preview', () => {
  test('should move to each slot the arrow keys target', async ({ page }) => {
    const demoPage = new DemoPage(page);
    await demoPage.goto();
    const item = await demoPage.list1Items.first().boundingBox();

    await demoPage.startKeyboardDrag('list1', 0);
    await expect(demoPage.dragPreview).toBeVisible();
    expect(await demoPage.dragPreview.boundingBox()).toEqual(item);

    await demoPage.keyboardMoveDown(3);
    await expectPreviewAt(page, async () => item && { x: item.x, y: item.y + 3 * 50 });
    await expectPreviewOver(page, demoPage.placeholder);

    // Far enough to scroll the list
    await demoPage.keyboardMoveDown(12);
    await expectPreviewOver(page, demoPage.placeholder);
    expect(await demoPage.isPlaceholderInView('list1')).toBe(true);

    await demoPage.keyboardMoveToList('right');
    await expectPreviewOver(
      page,
      demoPage.list2Container.locator('.vdnd-drag-placeholder-visible'),
    );
  });

  test('should scroll with its slot, and hide while that is out of view', async ({ page }) => {
    const demoPage = new DemoPage(page);
    await demoPage.goto();
    const item = await demoPage.list1Items.nth(3).boundingBox();

    await demoPage.startKeyboardDrag('list1', 3);
    await expect(demoPage.dragPreview).toBeVisible();
    await demoPage.scrollList('list1', 70);
    await expectPreviewAt(page, async () => item && { x: item.x, y: item.y - 70 });

    await demoPage.scrollList('list1', 1500);
    await expect(demoPage.dragPreview).toBeHidden();

    // The next key scrolls back to the slot
    await demoPage.keyboardMoveDown();
    await expect(demoPage.dragPreview).toBeVisible();
    await expectPreviewOver(page, demoPage.placeholder);
    expect(await demoPage.isPlaceholderInView('list1')).toBe(true);
  });

  test('should slide with the placeholder', async ({ page }) => {
    const demoPage = new DemoPage(page);
    await demoPage.goto({ shiftAnimation: 60_000 });
    const item = await demoPage.list1Items.first().boundingBox();

    await demoPage.startKeyboardDrag('list1', 0);
    await expect(demoPage.dragPreview).toBeVisible();
    await demoPage.keyboardMoveDown(2);
    await waitForFrames(page, 2);
    // Halfway through its way to the new slot
    const placeholderTop = await demoPage.placeholder.evaluate((element) => {
      for (const animation of element.getAnimations()) {
        animation.pause();
        animation.currentTime = 30_000;
      }
      return element.getBoundingClientRect().top;
    });
    expect(placeholderTop).toBeGreaterThan(item!.y);
    expect(placeholderTop).toBeLessThan(item!.y + 100);

    await expectPreviewAt(page, async () => ({ x: item!.x, y: placeholderTop }));
  });

  test('should show where the item lands in a list without a placeholder', async ({ page }) => {
    await page.goto('/nested-scroll', { waitUntil: 'domcontentloaded' });
    const row = (id: string): Locator => page.locator(`[data-draggable-id="${id}"]`);
    await row('plain-2').focus();
    await page.keyboard.press('Space');
    await expect(previewOf(page)).toBeVisible();

    // Between rows 3 and 4: in the place of row 4, which the drop moves down
    await page.keyboard.press('ArrowDown');
    await expectPreviewOver(page, row('plain-4'));

    for (let i = 0; i < 18; i++) {
      await page.keyboard.press('ArrowDown');
    }
    await expectPreviewAt(page, async () => {
      const last = await row('plain-20').boundingBox();
      return last && { x: last.x, y: last.y + last.height };
    });
  });

  for (const path of [
    '/?api=simplified',
    '/page-scroll',
    '/dynamic-height',
    '/virtual-viewport',
    '/virtual-for-scrollable',
    '/shadow-dom',
  ]) {
    test(`should sit on the placeholder of ${path}`, async ({ page }) => {
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      const item = page.locator('[data-draggable-id]').nth(1);
      await item.focus();
      const picked = await item.boundingBox();
      await page.keyboard.press('Space');
      await expect(previewOf(page)).toBeVisible();

      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');

      const placeholderTop = async (): Promise<number | undefined> =>
        (await placeholderOf(page).boundingBox())?.y;
      await poll(placeholderTop).toBeGreaterThan(picked!.y + picked!.height);
      await expectPreviewOver(page, placeholderOf(page));
    });
  }

  // Scrolled by the page, not the arrow keys: the board's overflow hides the slot
  test('should hide while a board scrolls its slot out of view', async ({ page }) => {
    await page.goto('/board', { waitUntil: 'domcontentloaded' });
    await page.locator('[data-draggable-id="card-1-1"]').focus();
    await page.keyboard.press('Space');
    await expect(previewOf(page)).toBeVisible();

    const board = page.getByTestId('board');
    await board.evaluate((element) => (element.scrollLeft = 400));
    await expect(previewOf(page)).toBeHidden();
    await board.evaluate((element) => (element.scrollLeft = 0));
    await expect(previewOf(page)).toBeVisible();
  });
});
