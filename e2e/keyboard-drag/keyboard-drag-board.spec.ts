import { expect, type Locator, type Page, test } from '@playwright/test';
import { waitForActiveDroppable } from '../fixtures/drag-sync';
import { poll } from '../fixtures/polling';

const columnOf = (page: Page, number: number): Locator =>
  page.locator(`[data-droppable-id="column-${number}"]`);

/** How far the column's list reaches out of the part of the board that shows (px) */
async function hiddenWidth(page: Page, column: number): Promise<number> {
  const [board, list] = [
    await page.getByTestId('board').boundingBox(),
    await columnOf(page, column).boundingBox(),
  ];
  return Math.max(0, board!.x - list!.x, list!.x + list!.width - board!.x - board!.width);
}

async function pickUp(page: Page, cardId: string): Promise<void> {
  await page.locator(`[data-draggable-id="${cardId}"]`).focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('vdnd-drag-preview')).toBeVisible();
}

test.describe('Keyboard Drag - Board', () => {
  for (const { direction, forward, back } of [
    { direction: 'ltr', forward: 'ArrowRight', back: 'ArrowLeft' },
    { direction: 'rtl', forward: 'ArrowLeft', back: 'ArrowRight' },
  ]) {
    test(`should scroll sideways to the target column (${direction})`, async ({ page }) => {
      await page.goto(`/board?rtl=${direction === 'rtl'}`, { waitUntil: 'domcontentloaded' });
      await pickUp(page, 'card-1-1');
      expect(await hiddenWidth(page, 4)).toBeGreaterThan(100);

      for (const column of [2, 3, 4]) {
        await page.keyboard.press(forward);
        await waitForActiveDroppable(page, `column-${column}`);
      }
      await poll(() => hiddenWidth(page, 4)).toBeLessThan(1);
      await expect(page.getByTestId('vdnd-drag-preview')).toBeVisible();

      // Up and down show it again after the user scrolled away
      await page.getByTestId('board').evaluate((board) => (board.scrollLeft = 0));
      expect(await hiddenWidth(page, 4)).toBeGreaterThan(100);
      await page.keyboard.press('ArrowDown');
      await poll(() => hiddenWidth(page, 4)).toBeLessThan(1);

      for (const column of [3, 2, 1]) {
        await page.keyboard.press(back);
        await waitForActiveDroppable(page, `column-${column}`);
      }
      await poll(() => hiddenWidth(page, 1)).toBeLessThan(1);
    });

    test(`should go through a wrapped board row by row (${direction})`, async ({ page }) => {
      await page.goto(`/board?wrap=true&rtl=${direction === 'rtl'}`, {
        waitUntil: 'domcontentloaded',
      });
      const tops = [3, 4].map(async (column) => (await columnOf(page, column).boundingBox())?.y);
      const [endOfRow, nextRow] = await Promise.all(tops);
      expect(nextRow).toBeGreaterThan(endOfRow!);
      await pickUp(page, 'card-1-1');

      for (const column of [2, 3, 4, 5]) {
        await page.keyboard.press(forward);
        await waitForActiveDroppable(page, `column-${column}`);
      }
      for (const column of [4, 3, 2, 1]) {
        await page.keyboard.press(back);
        await waitForActiveDroppable(page, `column-${column}`);
      }
    });
  }
});
