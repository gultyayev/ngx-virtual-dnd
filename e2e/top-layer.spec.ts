import { expect, Locator, Page, test } from '@playwright/test';
import { settleDragPosition } from './fixtures/drag-sync';
import { paintedColor } from './fixtures/painted-color';
import { poll } from './fixtures/polling';

/** The swatch colors of tasks 1, 3 and 4 */
const RED = [255, 0, 0];
const BLUE = [0, 0, 255];
const ORANGE = [255, 160, 0];

/**
 * Lists in a modal dialog and in a popover, which the browser shows in its top layer: above every
 * `z-index` of the page. Each task has a swatch of its own color. The dragged row is hidden, so
 * only its preview can paint its color.
 */
test.describe('Lists in the top layer', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/top-layer', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('open-dialog')).toBeVisible();
  });

  test('shows the preview above a modal dialog, and drops in it', async ({ page }) => {
    await page.getByTestId('open-dialog').click();

    await dragOnto(page, 'dialog-1', 'dialog-3');
    await poll(() => isPainted(page, previewSwatch(page), RED)).toBe(true);

    await page.mouse.up();
    await expect(tasks(page, 'dialog')).toHaveText(['Task 2', 'Task 3', 'Task 1', 'Task 4']);
  });

  test('shows the preview above a popover opened after an earlier drag', async ({ page }) => {
    await page.getByTestId('open-dialog').click();
    await dragOnto(page, 'dialog-1', 'dialog-3');
    await page.mouse.up();
    await page.getByTestId('close-dialog').click();

    await page.getByTestId('open-popover').click();
    await dragOnto(page, 'popover-3', 'popover-1');
    await poll(() => isPainted(page, previewSwatch(page), BLUE)).toBe(true);

    await page.mouse.up();
    await expect(tasks(page, 'popover')).toHaveText(['Task 3', 'Task 1', 'Task 2', 'Task 4']);
  });

  test('shows the preview of a keyboard drag in a popover positioned in a box that clips', async ({
    page,
  }) => {
    // The box clips none of the popover, which shows in the top layer
    await page.getByTestId('open-positioned-popover').click();
    const row = page
      .getByTestId('positioned-popover')
      .locator('[data-draggable-id="positioned-1"]');
    await row.focus();
    await page.keyboard.press('Space');
    await expect(row).toContainClass('vdnd-draggable-dragging');
    await page.keyboard.press('ArrowDown');

    await expect(page.getByTestId('vdnd-drag-preview')).toBeVisible();
  });

  for (const layer of ['dialog', 'popover'] as const) {
    test(`Escape during a drag in a ${layer} only cancels the drag`, async ({ page }) => {
      const panel = page.getByTestId(layer);
      await page.getByTestId(`open-${layer}`).click();
      await dragOnto(page, `${layer}-1`, `${layer}-3`);

      await page.keyboard.press('Escape');
      await expect(page.getByTestId('vdnd-drag-preview')).toBeHidden();
      await expect(panel).toBeVisible();
      await page.mouse.up();
      await expect(tasks(page, layer)).toHaveText(['Task 1', 'Task 2', 'Task 3', 'Task 4']);

      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
    });
  }

  test("keeps the page's popover styles off the preview", async ({ page }) => {
    await page.addStyleTag({
      content: `
        [popover]:popover-open {
          padding: 40px;
          border: 9px solid;
          opacity: 0.1;
          transform: translate(90px, 90px);
        }
        ::backdrop { background: black; }
      `,
    });
    await page.getByTestId('open-dialog').click();

    const held = await dragOnto(page, 'dialog-1', 'dialog-2');
    await poll(() => isPainted(page, previewSwatch(page), RED)).toBe(true);

    // Held by its center, and with no backdrop over the dialog
    const box = await page.getByTestId('vdnd-drag-preview').boundingBox();
    if (!box) throw new Error('The preview has no bounding box');
    expect(Math.abs(box.x + box.width / 2 - held.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.y + box.height / 2 - held.y)).toBeLessThanOrEqual(1);
    const lastSwatch = tasks(page, 'dialog').last().locator('[data-swatch]');
    expect(await isPainted(page, lastSwatch, ORANGE)).toBe(true);
  });
});

function tasks(page: Page, list: 'dialog' | 'popover'): Locator {
  return page.locator(`[data-droppable-id="${list}"] [data-draggable-id]`);
}

function previewSwatch(page: Page): Locator {
  return page.getByTestId('vdnd-drag-preview').locator('[data-swatch]');
}

/**
 * Drag a row by its center onto the center of another one, and keep holding it there. Returns
 * that point.
 */
async function dragOnto(
  page: Page,
  sourceId: string,
  targetId: string,
): Promise<{ x: number; y: number }> {
  const centerOf = async (id: string): Promise<{ x: number; y: number }> => {
    const row = page.locator(`[data-draggable-id="${id}"]`);
    await expect(row).toBeVisible();
    const box = await row.boundingBox();
    if (!box) throw new Error(`Row ${id} has no bounding box`);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const source = await centerOf(sourceId);
  const target = await centerOf(targetId);

  await page.mouse.move(source.x, source.y);
  await page.mouse.down();
  await page.mouse.move(source.x, source.y + 10, { steps: 2 });
  await expect(page.getByTestId('vdnd-drag-preview'), 'The drag should start').toBeVisible();
  await page.mouse.move(target.x, target.y, { steps: 5 });
  await settleDragPosition(page, target.x, target.y);
  return target;
}

/** Whether the page shows about this color in the middle of `swatch` (screenshots convert colors) */
async function isPainted(page: Page, swatch: Locator, color: number[]): Promise<boolean> {
  const box = await swatch.boundingBox();
  if (!box) return false;
  const painted = await paintedColor(page, box.x + box.width / 2, box.y + box.height / 2);
  return painted.every((channel, i) => Math.abs(channel - color[i]) < 60);
}
