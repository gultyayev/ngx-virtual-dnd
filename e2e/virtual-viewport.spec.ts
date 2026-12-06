import { expect, Page, test } from '@playwright/test';
import { settleDragPosition, waitForActiveDroppable, waitForFrames } from './fixtures/drag-sync';
import { poll } from './fixtures/polling';

type ViewportId = 'viewport-a' | 'viewport-b';

/**
 * `vdnd-virtual-viewport` as the droppable, rendering its rows with `*vdndVirtualFor`.
 * Fixture: /virtual-viewport. Tasks (viewport-a) holds 60 rows; Backlog (viewport-b) holds 30 and
 * reserves 80px above them with `contentOffset` (`?contentOffset=` sets another offset). Rows are
 * 50px tall, both viewports 300px.
 */
test.describe('Virtual viewport', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/virtual-viewport', { waitUntil: 'domcontentloaded' });
    await expect(row(page, 'a-1')).toBeVisible();
    await expect(row(page, 'b-1')).toBeVisible();
  });

  test('renders only the rows around the scroll position', async ({ page }) => {
    const tasks = viewport(page, 'viewport-a');
    expect(await tasks.locator('[data-draggable-id]').count()).toBeLessThan(20);
    await expect(row(page, 'a-60')).toHaveCount(0);

    // Write and check the scroll together: a write made before the rows have their height is lost
    await expect(async () => {
      const atBottom = await tasks.evaluate((element) => {
        element.scrollTop = element.scrollHeight;
        return (
          element.scrollTop > 0 &&
          element.scrollTop + element.clientHeight >= element.scrollHeight - 1
        );
      });
      expect(atBottom).toBe(true);
    }).toPass();

    await expect(row(page, 'a-60')).toBeInViewport();
    await expect(row(page, 'a-1')).toHaveCount(0);
  });

  test('reorders a row with the pointer', async ({ page }) => {
    await dragRowOnto(page, 'a-1', 'a-4', 'viewport-a');

    await expectDrop(page, 0, 3);
    await expectOrder(page, 'viewport-a', ['a-2', 'a-3', 'a-4', 'a-1', 'a-5']);
  });

  test('drops at the right index after the viewport is scrolled', async ({ page }) => {
    // 9 rows: Task 11 sits one row below the top edge, so the drag stays clear of the
    // autoscroll threshold (a row at the edge would scroll the list as soon as it is picked up)
    await scrollViewportTo(page, 'viewport-a', 450);
    await expect(row(page, 'a-14')).toBeInViewport();

    await dragRowOnto(page, 'a-11', 'a-14', 'viewport-a');

    await expectDrop(page, 10, 13);
    await expectOrder(page, 'viewport-a', ['a-12', 'a-13', 'a-14', 'a-11', 'a-15']);
  });

  test('moves a row into another viewport', async ({ page }) => {
    await dragRowOnto(page, 'a-1', 'b-2', 'viewport-b');

    await expectDrop(page, 0, 1);
    await expect(page.getByTestId('viewport-a-count')).toHaveText('59');
    await expect(page.getByTestId('viewport-b-count')).toHaveText('31');
    await expectOrder(page, 'viewport-b', ['b-1', 'a-1', 'b-2']);
  });

  test('reorders a row below the content offset', async ({ page }) => {
    await dragRowOnto(page, 'b-1', 'b-3', 'viewport-b');

    await expectDrop(page, 0, 2);
    await expectOrder(page, 'viewport-b', ['b-2', 'b-3', 'b-1', 'b-4']);
  });

  test('reorders a row with the keyboard', async ({ page }) => {
    await keyboardMoveDown(page, 'a-1', 2);

    await expectDrop(page, 0, 2);
    await expectOrder(page, 'viewport-a', ['a-2', 'a-3', 'a-1', 'a-4']);
  });

  test('scrolls to follow a keyboard drag past its bottom edge', async ({ page }) => {
    // 6 rows show in the 300px viewport; target 12 is far below them
    await keyboardHoldDown(page, 'a-1', 12);

    // The placeholder for target 12 (right below Task 13: Task 1 is the one held) shows inside
    // the viewport, within 2px
    const tasks = viewport(page, 'viewport-a');
    await poll(() =>
      tasks.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const slot = element
          .querySelector('.vdnd-drag-placeholder-visible')
          ?.getBoundingClientRect();
        const above = element.querySelector('[data-draggable-id="a-13"]')?.getBoundingClientRect();
        return (
          !!slot &&
          !!above &&
          Math.abs(slot.top - above.bottom) <= 2 &&
          slot.top >= box.top - 2 &&
          slot.bottom <= box.bottom + 2
        );
      }),
    ).toBe(true);
    expect(await tasks.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);

    await page.keyboard.press('Space');
    await expectDrop(page, 0, 12);
  });

  // A jump (a dragged scrollbar thumb) renders rows that were not next to the slot. The placeholder
  // goes where the whole list has it: after the rows above its slot, before the rows below it.
  test('keeps the rows in place when a jump leaves the slot below them', async ({ page }) => {
    // Target 29 is far below the rows rendered at the top
    await keyboardHoldDown(page, 'a-1', 29);
    await jumpTo(page, 'viewport-a', 0);

    // Task 1 is the one held: Task 2 is the first row, with no placeholder above it
    await poll(() => rowTop(page, 'viewport-a', 'a-2')).toBe(0);

    await page.keyboard.press('Space');
    await expectDrop(page, 0, 29);
  });

  test('keeps the rows below the slot when a jump leaves it above them', async ({ page }) => {
    // Target 1 is far above the rows rendered 1500px down
    await keyboardHoldDown(page, 'a-1', 1);
    await jumpTo(page, 'viewport-a', 1500);

    // 30 rows down with the slot among them (Task 1 is the one held): Task 31 at the top, as a
    // scroll there shows it
    await poll(() => rowTop(page, 'viewport-a', 'a-31')).toBe(0);
  });

  test('reorders a row below the content offset with the keyboard', async ({ page }) => {
    await keyboardMoveDown(page, 'b-1', 1);

    await expectDrop(page, 0, 1);
    await expectOrder(page, 'viewport-b', ['b-2', 'b-1', 'b-3']);
  });

  test('scrolls while a row is held near its bottom edge', async ({ page }) => {
    const tasks = viewport(page, 'viewport-a');
    const box = await tasks.boundingBox();
    if (!box) throw new Error('The Tasks viewport has no bounding box');

    await startDrag(page, 'a-1');
    // 25px inside the edge reaches the autoscroll threshold in every browser (E2E.md rule 6)
    const x = box.x + box.width / 2;
    const y = box.y + box.height - 25;
    await page.mouse.move(x, y, { steps: 10 });
    await page.mouse.move(x, y);

    await poll(() => tasks.evaluate((element) => element.scrollTop), {
      message: 'The viewport should scroll while the row is held near its bottom edge',
    }).toBeGreaterThan(100);

    await page.mouse.up();
    await expect(preview(page)).toBeHidden();
  });
});

/**
 * Backlog reserves 400px above its rows, more than the 3 rows of overscan: which rows it renders
 * depends on the offset, not only on the scroll position.
 */
test.describe('Virtual viewport with a content offset deeper than the overscan', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/virtual-viewport?contentOffset=400', { waitUntil: 'domcontentloaded' });
    await expect(row(page, 'b-1')).toBeAttached();
  });

  /** Scroll 200px into Backlog's rows, and wait for the render that follows the scroll. */
  async function scrollIntoRows(page: Page): Promise<void> {
    await scrollViewportTo(page, 'viewport-b', 600);
    // Until then the rows rendered for the top of the list are still there (Backlog items 1-10),
    // scrolled into view: the item 1 above the overscan leaves with that render
    await expect(row(page, 'b-1')).toHaveCount(0);
  }

  test('renders the rows in view once scrolled into the list', async ({ page }) => {
    // Backlog item 5 (index 4) is at the top edge
    await scrollIntoRows(page);

    const topRow = row(page, 'b-5');
    await expect(topRow).toBeInViewport();
    const rowBox = await topRow.boundingBox();
    const viewportBox = await viewport(page, 'viewport-b').boundingBox();
    if (!rowBox || !viewportBox) throw new Error('Backlog item 5 or its viewport has no box');
    expect(Math.abs(rowBox.y - viewportBox.y)).toBeLessThanOrEqual(1);
  });

  test('drops at the right index once scrolled into the list', async ({ page }) => {
    // Backlog item 6 sits one row below the top edge, clear of the autoscroll threshold
    await scrollIntoRows(page);
    await expect(row(page, 'b-8')).toBeInViewport();

    await dragRowOnto(page, 'b-6', 'b-8', 'viewport-b');

    await expectDrop(page, 5, 7);
    await expectOrder(page, 'viewport-b', ['b-7', 'b-8', 'b-6', 'b-9']);
  });
});

/** `?insets=true`: Tasks has a 40px header and a 30px footer overlaid on its rows. */
test.describe('Virtual viewport with a header and a footer overlaid on its rows', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/virtual-viewport?insets=true', { waitUntil: 'domcontentloaded' });
    await expect(row(page, 'a-1')).toBeVisible();
  });

  /** Viewport y of an element's top or bottom edge */
  async function edge(page: Page, testId: string, side: 'top' | 'bottom'): Promise<number> {
    return page.getByTestId(testId).evaluate((el, s) => el.getBoundingClientRect()[s], side);
  }

  /**
   * The keyboard drag's placeholder in Tasks, once it sits next to the row `beside` it (above
   * that row, or below it with `below`): the poll can't pass on a frame before the last move.
   */
  async function placeholderNextTo(
    page: Page,
    beside: string,
    below = false,
  ): Promise<{ top: number; bottom: number }> {
    let edges = { top: Number.NaN, bottom: Number.NaN };
    await expect(async () => {
      const found = await viewport(page, 'viewport-a').evaluate(
        (element, args) => {
          const slot = element
            .querySelector('.vdnd-drag-placeholder-visible')
            ?.getBoundingClientRect();
          const row = element
            .querySelector(`[data-draggable-id="${args.beside}"]`)
            ?.getBoundingClientRect();
          if (!slot || !row || slot.height === 0) return null;
          const gap = args.below ? slot.top - row.bottom : row.top - slot.bottom;
          return Math.abs(gap) <= 2 ? { top: slot.top, bottom: slot.bottom } : null;
        },
        { beside, below },
      );
      expect(found).not.toBeNull();
      edges = found!;
    }).toPass({ timeout: 5000 });
    return edges;
  }

  test('shows its first and last rows clear of the header and footer', async ({ page }) => {
    const headerBottom = await edge(page, 'viewport-a-header', 'bottom');
    const footerTop = await edge(page, 'viewport-a-footer', 'top');
    expect((await row(page, 'a-1').boundingBox())!.y).toBeGreaterThanOrEqual(headerBottom - 1);

    const tasks = viewport(page, 'viewport-a');
    await scrollViewportTo(
      page,
      'viewport-a',
      await tasks.evaluate((el) => el.scrollHeight - el.clientHeight),
    );
    await expect(row(page, 'a-60')).toBeVisible();
    await poll(async () => {
      const box = await row(page, 'a-60').boundingBox();
      return box ? box.y + box.height : Number.NaN;
    }).toBeLessThanOrEqual(footerTop + 1);
  });

  test('reveals the first slot below the header in a keyboard drag', async ({ page }) => {
    await scrollViewportTo(page, 'viewport-a', 150);
    await row(page, 'a-6').focus();
    await page.keyboard.press('Space');
    await expect(preview(page), 'The keyboard drag should start').toBeVisible();
    for (let step = 0; step < 6; step++) {
      await page.keyboard.press('ArrowUp');
    }

    // The placeholder of the first slot, above Task 1
    const slot = await placeholderNextTo(page, 'a-1');
    expect(slot.top).toBeGreaterThanOrEqual((await edge(page, 'viewport-a-header', 'bottom')) - 1);

    await page.keyboard.press('Space');
    await expectDrop(page, 5, 0);
  });

  test('reveals the last slot above the footer in a keyboard drag', async ({ page }) => {
    const tasks = viewport(page, 'viewport-a');
    await scrollViewportTo(
      page,
      'viewport-a',
      await tasks.evaluate((el) => el.scrollHeight - el.clientHeight),
    );
    await expect(row(page, 'a-58')).toBeVisible();
    await row(page, 'a-58').focus();
    await page.keyboard.press('Space');
    await expect(preview(page), 'The keyboard drag should start').toBeVisible();
    for (let step = 0; step < 4; step++) {
      await page.keyboard.press('ArrowDown');
    }

    // The placeholder of the last slot, below Task 60
    const slot = await placeholderNextTo(page, 'a-60', true);
    expect(slot.bottom).toBeLessThanOrEqual((await edge(page, 'viewport-a-footer', 'top')) + 1);

    await page.keyboard.press('Space');
    await expectDrop(page, 57, 59);
  });
});

/** `?addOnDrag=true`: a drag start adds a task above the others, as a live update would. */
test.describe('Virtual viewport with a task added during a drag', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/virtual-viewport?addOnDrag=true', { waitUntil: 'domcontentloaded' });
    await expect(row(page, 'a-1')).toBeVisible();
  });

  test('moves the row that was dragged', async ({ page }) => {
    await startDrag(page, 'a-3');
    // The new task is first, so Task 3 is at index 3
    await expect(page.getByTestId('viewport-a-count')).toHaveText('61');

    // Onto Task 4 where it is now (index 4), clear of the autoscroll edge
    const target = await row(page, 'a-4').boundingBox();
    if (!target) throw new Error('Row a-4 has no bounding box');
    const x = target.x + target.width / 2;
    const y = target.y + target.height / 2;
    await page.mouse.move(x, y, { steps: 10 });
    await settleDragPosition(page, x, y);
    await waitForActiveDroppable(page, 'viewport-a');
    await page.mouse.up();
    await expect(preview(page)).toBeHidden();

    await expectDrop(page, 3, 4);
    await expectOrder(page, 'viewport-a', ['a-new-1', 'a-1', 'a-2', 'a-4', 'a-3', 'a-5']);
  });

  test('moves a row with the keyboard from where it is now', async ({ page }) => {
    await row(page, 'a-3').focus();
    await page.keyboard.press('Space');
    await expect(preview(page)).toBeVisible();
    await expect(page.getByTestId('viewport-a-count')).toHaveText('61');

    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');
    await expect(preview(page)).toBeHidden();

    await expectDrop(page, 3, 4);
    await expectOrder(page, 'viewport-a', ['a-new-1', 'a-1', 'a-2', 'a-4', 'a-3', 'a-5']);
  });

  // The task added above moves the slot of a row picked up at the bottom of the view out of it
  test('keeps the keyboard slot in view when the task added above moves it', async ({ page }) => {
    // 50px rows in a 300px viewport: Task 6 is the last row in view
    await row(page, 'a-6').focus();
    await page.keyboard.press('Space');
    await expect(page.getByTestId('viewport-a-count')).toHaveText('61');

    await expect(async () => {
      const view = (await viewport(page, 'viewport-a').boundingBox())!;
      const slot = (await viewport(page, 'viewport-a')
        .locator('.vdnd-drag-placeholder-visible')
        .boundingBox())!;
      expect(slot.y).toBeGreaterThanOrEqual(view.y - 1);
      expect(slot.y + slot.height).toBeLessThanOrEqual(view.y + view.height + 1);
    }).toPass();
    // The preview shows on the slot
    await expect(preview(page)).toBeVisible();

    await page.keyboard.press('Space');
    await expect(preview(page)).toBeHidden();
    await expectDrop(page, 6, 6);
    await expect(row(page, 'a-6')).toBeFocused();
  });
});

function viewport(page: Page, id: ViewportId) {
  return page.locator(`[data-droppable-id="${id}"]`);
}

function row(page: Page, id: string) {
  return page.locator(`[data-draggable-id="${id}"]`);
}

function preview(page: Page) {
  return page.getByTestId('vdnd-drag-preview');
}

/**
 * Scroll a viewport, writing and checking the scroll together: a write made before the rows have
 * their height is clamped for good (E2E.md, "Scroll Commands Before Content Height Is Ready").
 */
async function scrollViewportTo(page: Page, id: ViewportId, scrollTop: number): Promise<void> {
  await expect(async () => {
    const actual = await viewport(page, id).evaluate((element, top) => {
      element.scrollTop = top;
      return element.scrollTop;
    }, scrollTop);
    expect(actual).toBe(scrollTop);
  }).toPass();
}

/**
 * Scroll away from the slot of a keyboard drag. Each key scrolls to its slot once more after the
 * next render, which would undo a jump made before it.
 */
async function jumpTo(page: Page, id: ViewportId, scrollTop: number): Promise<void> {
  await waitForFrames(page, 2);
  await scrollViewportTo(page, id, scrollTop);
}

/** Press on the center of a row and move past the drag threshold. */
async function startDrag(page: Page, rowId: string): Promise<void> {
  const box = await row(page, rowId).boundingBox();
  if (!box) throw new Error(`Row ${rowId} has no bounding box`);

  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 10, y + 10, { steps: 2 });
  await expect(preview(page), 'The drag should start').toBeVisible();
}

/**
 * Drag a row by its center onto the center of another row, so the preview covers the target and
 * takes its index. The target is measured first: once the pointer enters another list, its
 * placeholder shifts the rows below it.
 */
async function dragRowOnto(
  page: Page,
  sourceId: string,
  targetId: string,
  targetList: ViewportId,
): Promise<void> {
  const target = await row(page, targetId).boundingBox();
  if (!target) throw new Error(`Row ${targetId} has no bounding box`);

  await startDrag(page, sourceId);
  const x = target.x + target.width / 2;
  const y = target.y + target.height / 2;
  await page.mouse.move(x, y, { steps: 10 });
  await settleDragPosition(page, x, y);
  await waitForActiveDroppable(page, targetList);
  await page.mouse.up();
  await expect(preview(page)).toBeHidden();
}

/** Pick a row up with Space and move it down `steps` rows, still holding it. */
async function keyboardHoldDown(page: Page, rowId: string, steps: number): Promise<void> {
  await row(page, rowId).focus();
  await page.keyboard.press('Space');
  await expect(preview(page), 'The keyboard drag should start').toBeVisible();
  for (let step = 0; step < steps; step++) {
    await page.keyboard.press('ArrowDown');
  }
}

/** Pick a row up with Space, move it down `steps` rows and drop it with Space. */
async function keyboardMoveDown(page: Page, rowId: string, steps: number): Promise<void> {
  await keyboardHoldDown(page, rowId, steps);
  await page.keyboard.press('Space');
  await expect(preview(page)).toBeHidden();
}

/** How far below the top edge of its viewport a rendered row starts (px), or null if not rendered */
async function rowTop(page: Page, list: ViewportId, rowId: string): Promise<number | null> {
  return viewport(page, list).evaluate((element, id) => {
    const rendered = element.querySelector(`[data-draggable-id="${id}"]`);
    if (!rendered) return null;
    return Math.round(rendered.getBoundingClientRect().top - element.getBoundingClientRect().top);
  }, rowId);
}

async function expectDrop(page: Page, sourceIndex: number, destinationIndex: number) {
  const demo = page.getByTestId('viewport-demo');
  await expect(demo).toHaveAttribute('data-last-drop-source-index', String(sourceIndex));
  await expect(demo).toHaveAttribute('data-last-drop-destination-index', String(destinationIndex));
}

/** The rendered rows of a viewport contain `ids` as one contiguous run, in this order. */
async function expectOrder(page: Page, list: ViewportId, ids: string[]): Promise<void> {
  await poll(async () => {
    const rendered = await viewport(page, list)
      .locator('[data-draggable-id]')
      .evaluateAll((rows) => rows.map((element) => element.getAttribute('data-draggable-id')));
    const start = rendered.indexOf(ids[0]);
    return start === -1 ? rendered : rendered.slice(start, start + ids.length);
  }).toEqual(ids);
}
