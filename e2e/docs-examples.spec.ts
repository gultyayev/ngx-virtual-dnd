import { expect, test } from '@playwright/test';
import { EXAMPLE_SLUGS, ExamplesPage } from './fixtures/examples.page';
import { poll } from './fixtures/polling';

/**
 * The docs site embeds these pages as live examples and shows their source verbatim,
 * so they must keep working exactly as documented.
 */
test.describe('Docs live examples', () => {
  let examples: ExamplesPage;

  test.beforeEach(({ page }) => {
    examples = new ExamplesPage(page);
  });

  test('quick start virtualizes 1,000 items and reorders by drag', async () => {
    await examples.goto('quick-start');
    const listId = await examples.singleListId();

    const before = await examples.renderedIds(listId);
    expect(before[0]).toBe('task-1');
    // Only the visible rows plus overscan are in the DOM.
    expect(before.length).toBeLessThan(30);

    const list = await examples.droppable(listId).boundingBox();
    if (!list) throw new Error('No bounding box for the list');
    // Release over the third row slot: task-1 moves below task-2 and task-3.
    await examples.dragTo('task-1', list.x + list.width / 2, list.y + 48 * 2.5, listId);

    await poll(async () => (await examples.renderedIds(listId)).slice(0, 3)).toEqual([
      'task-2',
      'task-3',
      'task-1',
    ]);
  });

  test('quick start reorders with the keyboard, as the FAQ testing recipe does', async ({
    page,
  }) => {
    await examples.goto('quick-start');
    const listId = await examples.singleListId();

    await examples.draggable('task-1').focus();
    await page.keyboard.press('Space');
    await expect(examples.dragPreview).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');

    await poll(async () => (await examples.renderedIds(listId)).slice(0, 2)).toEqual([
      'task-2',
      'task-1',
    ]);
  });

  // A style of the page can stop it: the overflow of a list is the library's own
  test('the list of every example scrolls with the wheel', async ({ page }) => {
    for (const slug of EXAMPLE_SLUGS) {
      await examples.goto(slug);
      const scroller = examples.scroller();
      const box = await scroller.boundingBox();
      if (!box) throw new Error(`No bounding box for the list of ${slug}`);

      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 100);

      await expect(async () => {
        expect(await scroller.evaluate((element) => element.scrollTop), slug).toBeGreaterThan(0);
      }).toPass({ timeout: 2000 });
    }
  });

  test('multiple lists move an item across lists', async ({ page }) => {
    await examples.goto('multiple-lists');

    const todoHeading = page.getByRole('heading', { name: /^To do/ });
    const doneHeading = page.getByRole('heading', { name: /^Done/ });
    await expect(todoHeading).toContainText('200');
    await expect(doneHeading).toContainText('200');

    const done = await examples.droppable('done').boundingBox();
    if (!done) throw new Error('No bounding box for the done list');
    await examples.dragTo('todo-1', done.x + done.width / 2, done.y + 24, 'done');

    await expect(todoHeading).toContainText('199');
    await expect(doneHeading).toContainText('201');
    await expect(examples.droppable('done').locator('[data-draggable-id="todo-1"]')).toBeVisible();
    await expect(examples.droppable('todo').locator('[data-draggable-id="todo-1"]')).toHaveCount(0);
  });

  test('drag handle: only the handle starts a drag', async ({ page }) => {
    await examples.goto('drag-handle');

    const row = examples.draggable('track-1');
    const rowBox = await row.boundingBox();
    if (!rowBox) throw new Error('No bounding box for the row');
    const before = await examples.renderedIds('playlist');

    // Pressing the row outside the handle does not start a drag, even after a long move.
    const startX = rowBox.x + rowBox.width - 40;
    const startY = rowBox.y + rowBox.height / 2;
    await examples.pressAndMove(startX, startY);
    await page.mouse.move(startX, startY + 120, { steps: 10 });
    await examples.settleFrames();
    expect(await examples.isDragging()).toBe(false);
    await expect(examples.dragPreview).toBeHidden();
    await page.mouse.up();
    expect(await examples.renderedIds('playlist')).toEqual(before);

    // Pressing the handle does.
    const handleBox = await row.locator('[data-drag-handle]').boundingBox();
    if (!handleBox) throw new Error('No bounding box for the handle');
    await examples.pressAndMove(
      handleBox.x + handleBox.width / 2,
      handleBox.y + handleBox.height / 2,
    );
    await expect(examples.dragPreview).toBeVisible({ timeout: 2000 });
    expect(await examples.isDragging()).toBe(true);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(examples.dragPreview).toBeHidden();
  });

  test('dynamic height renders rows of different heights', async ({ page }) => {
    await examples.goto('dynamic-height');

    await expect(async () => {
      const heights = await page
        .locator('[data-droppable-id="notes"] [data-draggable-id]')
        .evaluateAll((rows) => rows.map((row) => Math.round(row.getBoundingClientRect().height)));
      expect(new Set(heights).size).toBeGreaterThan(1);
    }).toPass({ timeout: 2000 });
  });

  test('page scroll renders rows below the header and reorders by drag', async ({ page }) => {
    await examples.goto('page-scroll');

    const header = page.getByRole('heading', { name: 'Today' });
    const headerBox = await header.boundingBox();
    const firstRow = await examples.draggable('task-1').boundingBox();
    if (!headerBox || !firstRow) throw new Error('No bounding box for the header or first row');
    // vdndContentHeader is measured and offsets the rows.
    expect(firstRow.y).toBeGreaterThanOrEqual(headerBox.y + headerBox.height - 1);

    const third = await examples.draggable('task-3').boundingBox();
    if (!third) throw new Error('No bounding box for task-3');
    await examples.dragTo('task-1', third.x + third.width / 2, third.y + third.height / 2, 'today');

    await poll(async () => (await examples.renderedIds('today')).slice(0, 3)).toEqual([
      'task-2',
      'task-3',
      'task-1',
    ]);

    // The footer after the list scrolls with it, inside the vdndScrollable element.
    const footer = page.getByText('Regular content after the list');
    await footer.scrollIntoViewIfNeeded();
    await expect(footer).toBeInViewport();
  });

  test('custom preview renders the template with the dragged item', async ({ page }) => {
    await examples.goto('custom-preview');

    const box = await examples.draggable('task-1').boundingBox();
    if (!box) throw new Error('No bounding box for task-1');
    await examples.pressAndMove(box.x + box.width / 2, box.y + box.height / 2);

    await expect(examples.dragPreview).toBeVisible({ timeout: 2000 });
    await expect(examples.dragPreview).toHaveText('Moving Task 1');

    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(examples.dragPreview).toBeHidden();
  });

  test('shift animation slides displaced rows and counts placeholder moves', async ({ page }) => {
    // The slide is skipped under reduced motion; pin it so the host OS setting cannot leak in.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await examples.goto('shift-animation');
    const moves = page.locator('[data-placeholder-moves]');
    await expect(moves).toHaveText('0');

    await examples.draggable('task-1').focus();
    await page.keyboard.press('Space');
    await expect(examples.dragPreview).toBeVisible();
    // Picking up does not move the placeholder.
    await expect(moves).toHaveText('0');

    // Record which rows start an animation (the 200 ms slide is too short to poll reliably).
    await page.evaluate(() => {
      const animated: string[] = [];
      (window as unknown as { animatedRows: string[] }).animatedRows = animated;
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (this: HTMLElement, ...args) {
        animated.push(this.dataset['draggableId'] ?? '');
        return animate.apply(this, args);
      };
    });

    await page.keyboard.press('ArrowDown');
    await expect(moves).toHaveText('1');
    await expect(page.locator('[data-last-placeholder-move]')).toHaveText('0 → 1');
    // task-2 was displaced by the placeholder and slides into its new slot.
    await poll(() =>
      page.evaluate(() => (window as unknown as { animatedRows: string[] }).animatedRows),
    ).toContain('task-2');

    await page.keyboard.press('Escape');
    await expect(examples.dragPreview).toBeHidden();
    expect((await examples.renderedIds('tasks')).slice(0, 2)).toEqual(['task-1', 'task-2']);
  });

  test('move buttons move the selected row and show where it went', async ({ page }) => {
    await examples.goto('move-buttons');
    const status = page.getByRole('status');
    const row = examples.draggable('task-2');

    // A click beside the handle, on the task's title, selects it.
    await row.click();
    await expect(status).toHaveText('Task 2 is number 2 of 300');

    // Past the seven rows in view: the list follows the row.
    for (let position = 3; position <= 9; position++) {
      await page.getByRole('button', { name: 'Down' }).click();
      await expect(status).toHaveText(`Task 2 is number ${position} of 300`);
    }
    await expect(row).toBeInViewport({ ratio: 0.9 });

    // Far beyond the rendered rows: the list scrolls there to render it.
    await page.getByRole('button', { name: 'To end' }).click();
    await expect(status).toHaveText('Task 2 is number 300 of 300');
    await expect(row).toBeInViewport({ ratio: 0.9 });
    expect((await examples.renderedIds('tasks')).slice(-2)).toEqual(['task-300', 'task-2']);

    // The button keeps the focus, also when there is nothing left for it to do.
    const toTop = page.getByRole('button', { name: 'To top' });
    await toTop.press('Enter');
    await expect(status).toHaveText('Task 2 is number 1 of 300');
    await expect(row).toBeInViewport({ ratio: 0.9 });
    expect((await examples.renderedIds('tasks')).slice(0, 2)).toEqual(['task-2', 'task-1']);
    await expect(toTop).toHaveAttribute('aria-disabled', 'true');
    await expect(toTop).toBeFocused();
  });

  test('move buttons: the focus selects no row on its way back to the buttons', async ({
    page,
  }) => {
    await examples.goto('move-buttons');
    const status = page.getByRole('status');

    await page.getByRole('button', { name: 'Task 4', exact: true }).press('Enter');
    await expect(status).toHaveText('Task 4 is number 4 of 300');
    // Shift+Tab goes through the rows above: Safari's leaves out the buttons in them
    for (const id of ['task-4', 'task-3', 'task-2', 'task-1']) {
      await examples.draggable(id).focus();
    }
    await page.getByRole('button', { name: 'Down' }).press('Enter');

    await expect(status).toHaveText('Task 4 is number 5 of 300');
  });

  test('move buttons stay under the pointer where the page scrolls, too', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 360 });
    await examples.goto('move-buttons');
    const down = await page.getByRole('button', { name: 'Down' }).boundingBox();
    if (!down) throw new Error('Could not get the bounding box of the button');

    for (let i = 0; i < 12; i++) {
      await page.mouse.click(down.x + down.width / 2, down.y + down.height / 2);
    }

    await expect(page.getByRole('status')).toHaveText('Task 1 is number 13 of 300');
  });

  test('announcements say each step of a keyboard drag, and where a pointer drag ends', async ({
    page,
  }) => {
    const task = examples.draggable('task-1');
    const press = async (key: string, announcement: string): Promise<void> => {
      await page.keyboard.press(key);
      await expect(page.locator('[aria-live]')).toHaveText(announcement);
    };
    await examples.goto('announcements');
    const said = await examples.recordAnnouncements();
    const listId = await examples.singleListId();

    await task.focus();
    await press('Space', 'Picked up Task 1, position 1 of 300');
    await press('ArrowDown', 'Position 2 of 300');
    await press('PageDown', 'Position 8 of 300');
    await press('Space', 'Dropped at position 8');
    await expect(task).toBeFocused();
    await press('Space', 'Picked up Task 1, position 8 of 300');
    await press('ArrowUp', 'Position 7 of 300');
    await press('Escape', 'Cancelled. Back at position 8');
    // Nothing else on the way, such as the slot the drag starts at
    expect(await said()).toHaveLength(7);

    await examples.goto('announcements');
    const saidNow = await examples.recordAnnouncements();
    const list = await examples.droppable(listId).boundingBox();
    if (!list) throw new Error('No bounding box for the list');
    await examples.dragTo('task-1', list.x + list.width / 2, list.y + 48 * 2.5, listId);
    await poll(saidNow).toEqual(['Picked up Task 1, position 1 of 300', 'Dropped at position 3']);
  });

  test('?theme=dark applies the dark theme without persisting it', async ({ page }) => {
    // Same URL shape as the docs' <LiveDemo> iframe (trailing slash + query).
    await page.goto('/examples/quick-start/?theme=dark', { waitUntil: 'domcontentloaded' });
    await expect(examples.draggable('task-1')).toBeVisible();

    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await page.evaluate(() => localStorage.getItem('vdnd-theme'))).toBeNull();
  });
});
