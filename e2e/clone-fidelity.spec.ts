import { expect, Locator, Page, test } from '@playwright/test';

/** Each `data-part` in `box`, as [left, top, width, height] relative to its top left corner */
function partsOf(box: Locator): Promise<Record<string, number[]>> {
  return box.evaluate((element) => {
    const origin = element.getBoundingClientRect();
    const parts: Record<string, number[]> = {};
    for (const part of element.querySelectorAll<HTMLElement>('[data-part]')) {
      const rect = part.getBoundingClientRect();
      parts[part.dataset['part'] ?? ''] = [
        rect.left - origin.left,
        rect.top - origin.top,
        rect.width,
        rect.height,
      ].map(Math.round);
    }
    return parts;
  });
}

/** Press `row` by its right edge, clear of its content, and move past the drag threshold */
async function pickUp(page: Page, row: Locator): Promise<void> {
  const box = await row.boundingBox();
  if (!box) {
    throw new Error('pickUp: the row has no bounding box');
  }
  const x = box.x + box.width - 4;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 12, { steps: 3 });
  await expect(page.getByTestId('vdnd-drag-preview'), 'The drag should start').toBeVisible();
}

/**
 * The drag preview clones the row (`/clone-fidelity`): each part of the row must be where it is in
 * the row, relative to the preview's box and the row's.
 */
test.describe('The drag preview of a row', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/clone-fidelity', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-draggable-id="canvas"]')).toBeVisible();
  });

  for (const id of ['grid', 'canvas', 'select']) {
    test(`lays out the ${id} row as the row`, async ({ page }) => {
      const row = page.locator(`[data-draggable-id="${id}"]`);
      const inRow = await partsOf(row);

      await pickUp(page, row);
      const inPreview = await partsOf(page.getByTestId('vdnd-drag-preview'));

      expect(Object.keys(inPreview).sort()).toEqual(Object.keys(inRow).sort());
      for (const [part, rect] of Object.entries(inRow)) {
        const off = rect.map((value, i) => Math.abs(inPreview[part][i] - value));
        expect(
          Math.max(...off),
          `${part}: ${inPreview[part]} in the preview, ${rect} in the row`,
        ).toBeLessThanOrEqual(1);
      }
    });
  }

  test('shows the option chosen in a select', async ({ page }) => {
    const row = page.locator('[data-draggable-id="select"]');
    await row.locator('select').selectOption('Done');

    await pickUp(page, row);

    await expect(page.getByTestId('vdnd-drag-preview').locator('select')).toHaveValue('Done');
  });
});
