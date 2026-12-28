import { expect, test } from '@playwright/test';
import { DemoPage } from '../fixtures/demo.page';

test.describe('Keyboard Drag - Accessibility', () => {
  let demoPage: DemoPage;

  test.beforeEach(async ({ page }) => {
    demoPage = new DemoPage(page);
    await demoPage.goto();
  });

  test('should mark the item as dragged only during its keyboard drag', async ({ page }) => {
    const sourceItem = demoPage.list1Items.first();

    await expect(sourceItem).not.toContainClass('vdnd-draggable-dragging');

    await sourceItem.focus();
    await page.keyboard.press('Space');

    await expect(sourceItem).toContainClass('vdnd-draggable-dragging');

    await page.keyboard.press('Space');

    await expect(sourceItem).not.toContainClass('vdnd-draggable-dragging');
  });

  test('should not mark the item as dragged after its drag is cancelled', async ({ page }) => {
    const sourceItem = demoPage.list1Items.first();

    await sourceItem.focus();
    await page.keyboard.press('Space');

    // During drag
    await expect(sourceItem).toContainClass('vdnd-draggable-dragging');

    // Cancel with Escape
    await page.keyboard.press('Escape');

    await expect(sourceItem).not.toContainClass('vdnd-draggable-dragging');
  });

  test('should keep the item marked as dragged while it crosses lists', async ({ page }) => {
    const sourceItem = demoPage.list1Items.first();
    const itemId = await sourceItem.getAttribute('data-draggable-id');

    await sourceItem.focus();
    await page.keyboard.press('Space');

    // During drag in original list
    await expect(sourceItem).toContainClass('vdnd-draggable-dragging');

    // Move to other list
    await page.keyboard.press('ArrowRight');
    await expect(demoPage.list2Container.locator('.vdnd-drag-placeholder-visible')).toBeVisible();

    // Still dragged during cross-list movement
    await expect(sourceItem).toContainClass('vdnd-draggable-dragging');

    await page.keyboard.press('Space');

    // The item now lives in list2 and is no longer dragged
    const movedItem = demoPage.list2Items.first();
    await expect(movedItem).toHaveAttribute('data-draggable-id', itemId!);
    await expect(movedItem).not.toContainClass('vdnd-draggable-dragging');
  });

  test('should keep draggable items focusable', async () => {
    const firstItem = demoPage.list1Items.first();

    // Draggable items should be in the tab order
    await expect(firstItem).toHaveAttribute('tabindex', '0');

    // Focus should work
    await firstItem.focus();
    await expect(firstItem).toBeFocused();
  });
});
