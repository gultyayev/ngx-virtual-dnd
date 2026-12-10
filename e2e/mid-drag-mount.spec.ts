import { expect, Locator, Page, test } from '@playwright/test';
import { settleDragPosition, waitForActiveDroppable } from './fixtures/drag-sync';

/**
 * Issue #23: a droppable that mounts DURING a drag (candidate snapshot is frozen at drag
 * start) must still become a valid drop target. The mid-drag-mount demo renders the
 * "Target" list only while a drag is active.
 */
test.describe('Mid-drag mounted droppable', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/mid-drag-mount', { waitUntil: 'domcontentloaded' });
    await expect(list(page, 'source')).toBeVisible();
  });

  test('a droppable mounted mid-drag becomes a valid drop target', async ({ page }) => {
    // The target droppable must not exist before the drag starts.
    await expect(list(page, 'target')).toHaveCount(0);
    await expect(page.getByTestId('source-count')).toHaveText('4');
    await expect(page.getByTestId('target-count')).toHaveText('0');

    await dragIntoTarget(page, items(page, 'source').first());

    // The item moved into the target list.
    await expect(page.getByTestId('target-count')).toHaveText('1');
    await expect(page.getByTestId('source-count')).toHaveText('3');
    await expect(items(page, 'target')).toHaveCount(1);
  });
});

/** `?addOnDrag=true`: a drag start adds an item above the others, as a live update would. */
test.describe('An item added to a plain list during a drag from it', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/mid-drag-mount?addOnDrag=true', { waitUntil: 'domcontentloaded' });
    await expect(list(page, 'source')).toBeVisible();
  });

  test('the dragged item moves to the other list', async ({ page }) => {
    await dragIntoTarget(page, items(page, 'source').nth(1));

    await expect(items(page, 'target')).toHaveText(['Item 2']);
    await expect(items(page, 'source')).toHaveText(['New item 1', 'Item 1', 'Item 3', 'Item 4']);
  });

  test('the keyboard moves the dragged item from where it is now', async ({ page }) => {
    const preview = page.getByTestId('vdnd-drag-preview');
    await items(page, 'source').nth(1).focus();
    await page.keyboard.press('Space');
    await expect(preview).toBeVisible();
    await expect(page.getByTestId('source-count')).toHaveText('5');

    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');

    await expect(preview).toBeHidden();
    await expect(items(page, 'source')).toHaveText([
      'New item 1',
      'Item 1',
      'Item 3',
      'Item 2',
      'Item 4',
    ]);
  });
});

function list(page: Page, id: 'source' | 'target'): Locator {
  return page.locator(`[data-droppable-id="${id}"]`);
}

function items(page: Page, id: 'source' | 'target'): Locator {
  return list(page, id).locator('[data-draggable-id]');
}

/** Drag an item of the source list into the target list, which mounts as the drag starts. */
async function dragIntoTarget(page: Page, item: Locator): Promise<void> {
  const preview = page.getByTestId('vdnd-drag-preview');
  await item.scrollIntoViewIfNeeded();
  const sourceBox = await item.boundingBox();
  if (!sourceBox) throw new Error('Could not get source item bounding box');

  await item.hover();
  await page.mouse.down();
  // Small move to initiate the drag (critical for WebKit drag detection).
  await page.mouse.move(
    sourceBox.x + sourceBox.width / 2 + 10,
    sourceBox.y + sourceBox.height / 2 + 10,
    { steps: 2 },
  );
  await expect(preview).toBeVisible({ timeout: 2000 });

  // Move the pointer over the freshly mounted target droppable and drop.
  const target = list(page, 'target');
  await expect(target).toBeVisible();
  const targetBox = await target.boundingBox();
  if (!targetBox) throw new Error('Could not get target droppable bounding box');
  const targetX = targetBox.x + targetBox.width / 2;
  const targetY = targetBox.y + Math.min(60, targetBox.height - 20);

  await page.mouse.move(targetX, targetY, { steps: 15 });
  // Guarantee the release resolves to the mid-drag-mounted target.
  await settleDragPosition(page, targetX, targetY);
  await waitForActiveDroppable(page, 'target');
  await page.mouse.up();

  await expect(preview).not.toBeVisible({ timeout: 2000 });
}
