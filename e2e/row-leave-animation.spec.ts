import { expect, Locator, Page, test } from '@playwright/test';
import { waitForFrames } from './fixtures/drag-sync';
import { poll } from './fixtures/polling';

/**
 * Rows with a leave animation (`animate.leave`): Angular removes a leaving row's element when that
 * animation ends, so a view whose row left the range must not be recycled for a row that comes in.
 * Until then it is no item of its list any more.
 * Fixture: /row-leave-animation, where even rows fade out and odd rows don't. "Rows" (`row-0`…
 * `row-99`) is a `vdnd-sortable-list` with `recycleRows`, "Viewport rows" (`vrow-0`…`vrow-99`)
 * renders with `*vdndVirtualFor`. Both are 400px tall, with 50px rows. "Plain rows" (`plain-0` to
 * `plain-2`) is an `@for`; a drag from it replaces `plain-0` with `plain-new`.
 */
test.describe('Rows with a leave animation', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/row-leave-animation', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-draggable-id="row-0"]')).toBeVisible();
    await expect(page.locator('[data-draggable-id="vrow-0"]')).toBeVisible();
  });

  test.describe('in vdnd-virtual-scroll', () => {
    test('keeps the rows that scroll in, recycling only rows without a leave animation', async ({
      page,
    }) => {
      const list = page.locator('[data-droppable-id="rows"] [data-item-height]');
      await tagRenderedRows(list);

      // Row 20 at the top: rows 0-11 leave the range (the even ones fade out), rows 17-31 render
      await scrollTo(list, 1000);
      await expect(page.locator('[data-draggable-id="row-20"]')).toBeAttached();
      await settleAnimations(page);

      expect(await renderedIds(list)).toEqual(range('row', 17, 31));
      // The views of the odd rows that left render odd rows that came in, with their element
      expect(await list.locator('[data-test-tagged]').count()).toBeGreaterThan(0);
    });
  });

  test.describe('in *vdndVirtualFor', () => {
    test('keeps the rows that scroll in, recycling only rows without a leave animation', async ({
      page,
    }) => {
      const list = page.locator('[data-droppable-id="viewport-rows"]');
      await tagRenderedRows(list);

      // Row 20 at the top: rows 0-11 leave the range (the even ones fade out)
      await scrollTo(list, 1000);
      await expect(page.locator('[data-draggable-id="vrow-20"]')).toBeAttached();
      await settleAnimations(page);

      const ids = await renderedIds(list);
      const first = Number(ids[0]?.replace('vrow-', ''));
      expect(ids).toEqual(range('vrow', first, first + ids.length - 1));
      // Rows 20-27 fill the viewport
      expect(ids).toEqual(expect.arrayContaining(range('vrow', 20, 27)));
      expect(await list.locator('[data-test-tagged]').count()).toBeGreaterThan(0);
    });
  });

  test.describe('in an @for', () => {
    test('moves the dragged item past the rows of its list, not past one that fades out', async ({
      page,
    }) => {
      // The row that leaves stays in the page for the whole test
      await page.addStyleTag({ content: '.rla-leave { animation-duration: 60s !important; }' });
      const rows = page.getByTestId('plain-rows');
      await page.locator('[data-draggable-id="plain-1"]').focus();

      await page.keyboard.press('Space');
      await expect(rows).toHaveAttribute('data-order', 'plain-new plain-1 plain-2');
      await expect(rows.getByText('Plain row 0')).toBeVisible();
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('Space');

      await expect(rows).toHaveAttribute('data-order', 'plain-1 plain-new plain-2');
      await expect(rows.getByText('Plain row 0')).toBeVisible();
    });
  });
});

/** Tag the row elements rendered now, to recognize the recycled ones after a scroll */
async function tagRenderedRows(list: Locator): Promise<void> {
  await list.evaluate((element) =>
    element
      .querySelectorAll('[data-draggable-id]')
      .forEach((row) => row.setAttribute('data-test-tagged', '')),
  );
}

async function scrollTo(list: Locator, scrollTop: number): Promise<void> {
  await list.evaluate((element, top) => {
    element.scrollTop = top;
    element.dispatchEvent(new Event('scroll'));
  }, scrollTop);
}

/**
 * Wait for the leave, shift and drop animations to end. Leave animations start after the next
 * render, and Angular removes a row once its leave animation has ended.
 */
async function settleAnimations(page: Page): Promise<void> {
  await waitForFrames(page, 5);
  await poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
  await waitForFrames(page, 2);
}

async function renderedIds(list: Locator): Promise<(string | null)[]> {
  return list.evaluate((element) =>
    Array.from(element.querySelectorAll('[data-draggable-id]')).map((row) =>
      row.getAttribute('data-draggable-id'),
    ),
  );
}

/** `${prefix}-${from}` to `${prefix}-${to}`, both included. */
function range(prefix: string, from: number, to: number): string[] {
  return Array.from({ length: to - from + 1 }, (_, i) => `${prefix}-${from + i}`);
}
