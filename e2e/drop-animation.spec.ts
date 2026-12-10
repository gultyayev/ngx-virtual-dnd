import { expect, Locator, test } from '@playwright/test';
import { DemoPage } from './fixtures/demo.page';
import { afterInputHandled } from './fixtures/drag-sync';
import { poll } from './fixtures/polling';

/**
 * Long enough never to finish on its own during a test: the tests pause the animation and
 * seek it (WAAPI) to the moments they check, instead of waiting for them in real time.
 */
const DROP_MS = 60_000;

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Pause the element's animation at `progress` (0–1) and return its box at that moment. */
async function boxAt(locator: Locator, progress: number): Promise<Rect> {
  return locator.evaluate((el, fraction) => {
    const [animation] = el.getAnimations();
    const duration = Number(animation.effect?.getComputedTiming().duration ?? 0);
    animation.pause();
    animation.currentTime = duration * fraction;
    const { x, y, width, height } = el.getBoundingClientRect();
    return { x, y, width, height };
  }, progress);
}

async function finishAnimations(locator: Locator): Promise<void> {
  await locator.evaluate((el) => el.getAnimations().forEach((animation) => animation.finish()));
}

/** Current opacity, including running animations. */
async function opacity(locator: Locator): Promise<number> {
  return locator.evaluate((el) => Number(getComputedStyle(el).opacity));
}

/**
 * Pause the animation of the preview's held layer (the `::after` the demo draws the held edge
 * and lift with) at `progress` (0–1) and return the layer's opacity then; null without one.
 */
async function heldLayerOpacityAt(preview: Locator, progress: number): Promise<number | null> {
  return preview.evaluate((el, fraction) => {
    const animation = document.getAnimations().find((candidate) => {
      const effect = candidate.effect;
      return (
        effect instanceof KeyframeEffect &&
        effect.pseudoElement === '::after' &&
        !!effect.target &&
        el.contains(effect.target)
      );
    });
    const effect = animation?.effect;
    if (!animation || !(effect instanceof KeyframeEffect) || !effect.target) return null;
    animation.pause();
    animation.currentTime = Number(effect.getComputedTiming().duration ?? 0) * fraction;
    return Number(getComputedStyle(effect.target, '::after').opacity);
  }, progress);
}

/**
 * Press ArrowDown `rows` times, and return the preview's box once it is on the slot there: it
 * follows the keys with the next frame.
 */
async function moveDown(demoPage: DemoPage, rows: number): Promise<Rect> {
  const top = async (): Promise<number> => (await demoPage.dragPreview.boundingBox())!.y;
  const start = await top();
  await demoPage.keyboardMoveDown(rows);
  await poll(top).toBeCloseTo(start + rows * 50, 0);
  return (await demoPage.dragPreview.boundingBox())!;
}

function expectSameBox(actual: Rect, expected: Rect): void {
  expect(actual.x).toBeCloseTo(expected.x, 0);
  expect(actual.y).toBeCloseTo(expected.y, 0);
  expect(actual.width).toBeCloseTo(expected.width, 0);
  expect(actual.height).toBeCloseTo(expected.height, 0);
}

test.describe('Drop animation', () => {
  test('the preview disappears immediately on drop by default', async ({ page }) => {
    const demoPage = new DemoPage(page);
    await demoPage.goto();

    await demoPage.startKeyboardDrag('list1', 0);
    await expect(demoPage.dragPreview).toBeVisible();
    await demoPage.keyboardMoveDown();
    await afterInputHandled(page, 'keyup', () => demoPage.keyboardDrop());

    await expect(demoPage.dragPreview).toBeHidden();
    await expect(demoPage.dropGhost).toHaveCount(0);
  });

  test('the preview glides from the release point onto the dropped item', async ({ page }) => {
    const demoPage = new DemoPage(page);
    await demoPage.goto({ dropAnimation: DROP_MS });
    const draggedId = (await demoPage.getItemId('list1', 0))!;

    await demoPage.startKeyboardDrag('list1', 0);
    await expect(demoPage.dragPreview).toBeVisible();
    const releaseBox = await moveDown(demoPage, 2);
    await demoPage.keyboardDrop();

    // The drop itself is not delayed: the list is already reordered
    await expect(demoPage.host).toHaveAttribute('data-last-drop-destination-index', '2');
    expect(await demoPage.getItemId('list1', 2)).toBe(draggedId);
    const dropped = demoPage.list1Container.locator(`[data-draggable-id="${draggedId}"]`);

    await expect(demoPage.dropGhost).toBeVisible();
    // The real item stays invisible while the ghost travels to it...
    expect(await opacity(dropped)).toBe(0);
    // ...the ghost starts where the drag was released...
    expectSameBox(await boxAt(demoPage.dropGhost, 0), releaseBox);
    // ...and lands exactly on the dropped item.
    expectSameBox(await boxAt(demoPage.dropGhost, 1), (await dropped.boundingBox())!);

    await finishAnimations(demoPage.dropGhost);
    await expect(demoPage.dropGhost).toHaveCount(0);
    expect(await opacity(dropped)).toBe(1);
  });

  test('a translate the app sets on the preview is kept while it settles', async ({ page }) => {
    const demoPage = new DemoPage(page);
    await demoPage.goto({ dropAnimation: DROP_MS });
    // An app style that nudges the preview off the pointer
    await page.addStyleTag({
      content: '[data-testid^="vdnd-drag-preview"] { translate: 6px 6px; }',
    });
    const draggedId = (await demoPage.getItemId('list1', 0))!;

    await demoPage.startKeyboardDrag('list1', 0);
    await expect(demoPage.dragPreview).toBeVisible();
    const releaseBox = await moveDown(demoPage, 2);
    await demoPage.keyboardDrop();

    await expect(demoPage.host).toHaveAttribute('data-last-drop-destination-index', '2');
    const dropped = demoPage.list1Container.locator(`[data-draggable-id="${draggedId}"]`);
    await expect(demoPage.dropGhost).toBeVisible();
    // The glide neither drops the nudge at the release point nor lands short of the item by it
    expectSameBox(await boxAt(demoPage.dropGhost, 0), releaseBox);
    expectSameBox(await boxAt(demoPage.dropGhost, 1), (await dropped.boundingBox())!);
  });

  // Night: on drop, the lift and the held edge return to rest while the preview travels.
  test('the held edge fades back to rest while the preview settles', async ({ page }) => {
    const demoPage = new DemoPage(page);
    await demoPage.goto({ dropAnimation: DROP_MS });

    await demoPage.startKeyboardDrag('list1', 0);
    await expect(demoPage.dragPreview).toBeVisible();
    await demoPage.keyboardMoveDown();
    await demoPage.keyboardDrop();
    await expect(demoPage.dropGhost).toBeVisible();

    // Still held when the settle starts (not cut at the drop), at rest when it ends
    expect(await heldLayerOpacityAt(demoPage.dropGhost, 0)).toBe(1);
    expect(await heldLayerOpacityAt(demoPage.dropGhost, 1)).toBe(0);
  });

  test('a pointer drop into another list lands on the item there', async ({ page }) => {
    const demoPage = new DemoPage(page);
    await demoPage.goto({ dropAnimation: DROP_MS });
    const draggedId = (await demoPage.getItemId('list1', 0))!;

    await demoPage.dragItemToList('list1', 0, 'list2', 1);

    await expect(demoPage.host).toHaveAttribute('data-last-drop-destination-index', '1');
    const dropped = demoPage.list2Container.locator(`[data-draggable-id="${draggedId}"]`);
    await expect(demoPage.dropGhost).toBeVisible();
    expectSameBox(await boxAt(demoPage.dropGhost, 1), (await dropped.boundingBox())!);

    await finishAnimations(demoPage.dropGhost);
    await expect(demoPage.dropGhost).toHaveCount(0);
  });

  test('a drop after the last row of a list scrolled to its bottom lands on the row, scrolled into view', async ({
    page,
  }) => {
    const demoPage = new DemoPage(page);
    await demoPage.goto({ dropAnimation: DROP_MS });
    const draggedId = (await demoPage.getItemId('list1', 0))!;
    await expect(async () => {
      await demoPage.scrollList('list2', 1_000_000);
      const max = await demoPage.list2VirtualScroll.evaluate(
        (el) => el.scrollHeight - el.clientHeight,
      );
      expect(max).toBeGreaterThan(0);
      expect(await demoPage.getScrollTop('list2')).toBe(max);
    }).toPass({ timeout: 2000 });

    // Past the last item: the row lands below the visible rows, and the list scrolls to show it
    await demoPage.dragItemToList('list1', 0, 'list2', 999);

    await expect(demoPage.host).toHaveAttribute('data-last-drop-destination-index', '50');
    const dropped = demoPage.list2Container.locator(`[data-draggable-id="${draggedId}"]`);
    await expect(demoPage.dropGhost).toBeVisible();
    const droppedBox = (await dropped.boundingBox())!;
    const listBox = (await demoPage.list2VirtualScroll.boundingBox())!;
    expect(droppedBox.y).toBeGreaterThanOrEqual(listBox.y - 1);
    expect(droppedBox.y + droppedBox.height).toBeLessThanOrEqual(listBox.y + listBox.height + 1);
    expectSameBox(await boxAt(demoPage.dropGhost, 1), droppedBox);

    await finishAnimations(demoPage.dropGhost);
    await expect(demoPage.dropGhost).toHaveCount(0);
  });

  test('a cancelled drag glides back to the original slot', async ({ page }) => {
    const demoPage = new DemoPage(page);
    await demoPage.goto({ dropAnimation: DROP_MS });
    const original = demoPage.list1Items.nth(0);
    const originalBox = (await original.boundingBox())!;

    await demoPage.startKeyboardDrag('list1', 0);
    await expect(demoPage.dragPreview).toBeVisible();
    await demoPage.keyboardMoveDown(3);
    await demoPage.keyboardCancel();

    await expect(demoPage.dropGhost).toBeVisible();
    expectSameBox(await boxAt(demoPage.dropGhost, 1), originalBox);
    await finishAnimations(demoPage.dropGhost);
    await expect(demoPage.dropGhost).toHaveCount(0);
  });

  test('starting a new drag cuts the drop animation short', async ({ page }) => {
    const demoPage = new DemoPage(page);
    await demoPage.goto({ dropAnimation: DROP_MS });
    const draggedId = (await demoPage.getItemId('list1', 0))!;

    await demoPage.startKeyboardDrag('list1', 0);
    await expect(demoPage.dragPreview).toBeVisible();
    await demoPage.keyboardMoveDown();
    await demoPage.keyboardDrop();
    await expect(demoPage.dropGhost).toBeVisible();

    await demoPage.startKeyboardDrag('list1', 3);
    await expect(demoPage.dragPreview).toBeVisible();
    await expect(demoPage.dropGhost).toHaveCount(0);
    // The previously dropped item is revealed right away
    const dropped = demoPage.list1Container.locator(`[data-draggable-id="${draggedId}"]`);
    expect(await opacity(dropped)).toBe(1);

    await demoPage.keyboardCancel();
  });
});
