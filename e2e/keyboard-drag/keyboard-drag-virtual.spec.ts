import { expect, test } from '@playwright/test';
import { DemoPage } from '../fixtures/demo.page';
import { waitForFrames } from '../fixtures/drag-sync';
import { poll } from '../fixtures/polling';

test.describe('Keyboard Drag - Virtual Scroll Integration', () => {
  let demoPage: DemoPage;

  test.beforeEach(async ({ page }) => {
    demoPage = new DemoPage(page);
    await demoPage.goto();
  });

  test('should auto-scroll when navigating to item below visible range', async () => {
    await demoPage.startKeyboardDrag('list1', 0);
    await expect(demoPage.dragPreview).toBeVisible();

    // Navigate far past the visible items (8 fit in the 400px list)
    await demoPage.keyboardMoveDown(20);

    // The list follows the placeholder so it stays in view
    await poll(() => demoPage.getScrollTop('list1')).toBeGreaterThan(0);
    await poll(() => demoPage.isPlaceholderInView('list1')).toBe(true);
  });

  test('should auto-scroll when navigating to item above visible range', async ({ page }) => {
    // Retry the scroll write with the read: it clips to 0 if content height isn't ready yet
    await expect(async () => {
      await demoPage.scrollList('list1', 500);
      expect(await demoPage.getScrollTop('list1')).toBe(500);
    }).toPass({ timeout: 2000 });

    // Focus the item at the top of the scrolled viewport without scrolling it (a plain focus()
    // would scroll the list itself and satisfy the assertion below on its own).
    const topItem = page.locator('[data-draggable-id="list1-10"]');
    await topItem.evaluate((el: HTMLElement) => el.focus({ preventScroll: true }));
    await page.keyboard.press('Space');
    await expect(demoPage.dragPreview).toBeVisible();
    expect(await demoPage.getScrollTop('list1')).toBe(500);

    await demoPage.keyboardMoveUp(10);

    await poll(() => demoPage.getScrollTop('list1')).toBeLessThan(500);
    await poll(() => demoPage.isPlaceholderInView('list1')).toBe(true);
  });

  test('should complete drag after navigating through virtual scroll boundary', async ({
    page,
  }) => {
    const draggedId = await demoPage.getItemId('list1', 0);

    await demoPage.startKeyboardDrag('list1', 0);
    await expect(demoPage.dragPreview).toBeVisible();

    // Navigate past the visible area, then drop
    await demoPage.keyboardMoveDown(15);
    await page.keyboard.press('Space');
    await expect(demoPage.dragPreview).not.toBeVisible();

    await expect(demoPage.host).toHaveAttribute('data-last-drop-destination-index', '15');
    await poll(() => demoPage.getRenderedIndexOf('list1', draggedId!)).toBe(15);
    // Arrow keys scroll synchronously, so an immediate drop still lands in view with focus
    await expect(page.locator(':focus')).toHaveAttribute('data-draggable-id', draggedId!);
  });

  // The 400px list shows 8 rows: a page brings the last one to the top
  for (const { keys, index } of [
    { keys: ['End', 'PageUp', 'PageUp'], index: 49 - 2 * 7 },
    { keys: ['PageDown', 'PageDown', 'Home', 'PageDown'], index: 7 },
    { keys: ['PageDown', 'End'], index: 49 },
  ]) {
    test(`should move the item with ${keys.join(', ')}`, async ({ page }) => {
      const draggedId = await demoPage.getItemId('list1', 0);
      await demoPage.startKeyboardDrag('list1', 0);
      await expect(demoPage.dragPreview).toBeVisible();

      for (const key of keys) {
        await page.keyboard.press(key);
        await poll(() => demoPage.isPlaceholderInView('list1')).toBe(true);
      }
      await page.keyboard.press('Space');

      await expect(demoPage.host).toHaveAttribute('data-last-drop-destination-index', `${index}`);
      await poll(() => demoPage.getRenderedIndexOf('list1', draggedId!)).toBe(index);
      await expect(page.locator(':focus')).toHaveAttribute('data-draggable-id', draggedId!);
    });
  }

  test('should show each slot at once where everything scrolls smoothly', async ({ page }) => {
    await page.addStyleTag({ content: '* { scroll-behavior: smooth }' });
    const draggedId = await demoPage.getItemId('list1', 0);
    await demoPage.startKeyboardDrag('list1', 0);
    await expect(demoPage.dragPreview).toBeVisible();

    for (const key of ['End', 'PageUp', 'Home', 'PageDown', 'PageDown']) {
      await page.keyboard.press(key);
      // Two frames to render it, not the length of an animation
      await waitForFrames(page, 2);
      expect(await demoPage.isPlaceholderInView('list1')).toBe(true);
    }
    await page.keyboard.press('Space');

    await expect(demoPage.host).toHaveAttribute('data-last-drop-destination-index', '14');
    await expect(page.locator(':focus')).toHaveAttribute('data-draggable-id', draggedId!);
  });

  test('should scroll smoothly without jumps during continuous navigation', async ({ page }) => {
    await demoPage.startKeyboardDrag('list1', 0);
    await expect(demoPage.dragPreview).toBeVisible();

    const scrollPositions: number[] = [];

    // Navigate and track scroll positions
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press('ArrowDown');
      scrollPositions.push(await demoPage.getScrollTop('list1'));
    }

    // Verify scroll positions are monotonically non-decreasing
    // (may stay same if still in visible area, but never decrease)
    for (let i = 1; i < scrollPositions.length; i++) {
      expect(scrollPositions[i]).toBeGreaterThanOrEqual(scrollPositions[i - 1]);
    }
    // Ten slots down in a list that shows eight: it scrolled
    expect(scrollPositions.at(-1)).toBeGreaterThan(0);

    await page.keyboard.press('Space');
  });

  test('should handle rapid navigation without missing items', async ({ page }) => {
    const draggedId = await demoPage.getItemId('list1', 0);

    await demoPage.startKeyboardDrag('list1', 0);
    await expect(demoPage.dragPreview).toBeVisible();

    // Back-to-back presses, no waiting for renders in between: every one must count
    await demoPage.keyboardMoveDown(10);
    await page.keyboard.press('Space');
    await expect(demoPage.dragPreview).not.toBeVisible();

    await expect(demoPage.host).toHaveAttribute('data-last-drop-destination-index', '10');
    await poll(() => demoPage.getRenderedIndexOf('list1', draggedId!)).toBe(10);
  });

  test('should keep the rows in place when the placeholder scrolls out of view', async () => {
    await demoPage.startKeyboardDrag('list1', 0);
    await expect(demoPage.dragPreview).toBeVisible();

    // The placeholder fills the held item's slot, so every other row stays where it was
    await jumpTo('list1', 1500);
    await poll(() => demoPage.getRenderedIndexOf('list1', 'list1-30')).toBe(30);
    expect(await demoPage.coversVisibleArea('list1')).toBe(true);

    await jumpTo('list1', 0);
    await poll(() => demoPage.getRenderedIndexOf('list1', 'list1-1')).toBe(1);
  });

  test('should keep the rows of another list where the placeholder pushed them', async () => {
    await demoPage.startKeyboardDrag('list1', 0);
    await expect(demoPage.dragPreview).toBeVisible();
    await demoPage.keyboardMoveToList('right');
    // The placeholder takes the first slot of list 2, and pushes every row one slot down
    await poll(() => demoPage.getRenderedIndexOf('list2', 'list2-0')).toBe(1);

    await jumpTo('list2', 1500);
    await poll(() => demoPage.getRenderedIndexOf('list2', 'list2-30')).toBe(31);

    // 50 rows and the placeholder in a 400px list
    await jumpTo('list2', 51 * 50 - 400);
    await poll(() => demoPage.getRenderedIndexOf('list2', 'list2-49')).toBe(50);
    expect(await demoPage.coversVisibleArea('list2')).toBe(true);
  });

  /**
   * Scroll a list away from the slot of a keyboard drag. Each key scrolls to its slot once more
   * after the next render, which would undo a jump made before it.
   */
  async function jumpTo(list: 'list1' | 'list2', scrollTop: number): Promise<void> {
    await waitForFrames(demoPage.page, 2);
    await demoPage.scrollList(list, scrollTop);
    expect(await demoPage.getScrollTop(list)).toBe(scrollTop);
  }
});

test.describe('Keyboard Drag - Virtual Scroll List Ends', () => {
  test('should keep the placeholder in view when entering a list at its end', async ({ page }) => {
    const demoPage = new DemoPage(page);
    // List 1 gets 50 items, list 2 gets 51
    await demoPage.goto({ itemCount: 101 });

    // Scroll list 2 to its bottom. Retry the write with the read: it clips to 0 if content
    // height isn't ready yet.
    await expect(async () => {
      await demoPage.scrollList('list2', 51 * 50);
      expect(await demoPage.getScrollTop('list2')).toBe(51 * 50 - 400);
    }).toPass({ timeout: 2000 });

    // Pick up list 2's last item (index 50) without letting focus() scroll anything
    const lastItem = page.locator('[data-draggable-id="list2-50"]');
    await expect(lastItem).toBeVisible();
    await lastItem.evaluate((el: HTMLElement) => el.focus({ preventScroll: true }));
    await page.keyboard.press('Space');
    await expect(demoPage.dragPreview).toBeVisible();

    // Target index 50 carries over: list 1's end, after its last row. The content grows by the
    // placeholder only once it renders, so the list must scroll for it after that render.
    await demoPage.keyboardMoveToList('left');
    await expect(demoPage.list1Container.locator('.vdnd-drag-placeholder-visible')).toBeVisible();
    await poll(() => demoPage.isPlaceholderInView('list1')).toBe(true);

    await demoPage.keyboardDrop();
    await expect(demoPage.dragPreview).not.toBeVisible();
    await expect(demoPage.host).toHaveAttribute('data-last-drop-destination-index', '50');
  });
});
