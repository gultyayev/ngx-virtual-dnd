import { expect, type Locator, test } from '@playwright/test';
import { DemoPage } from './fixtures/demo.page';
import { poll } from './fixtures/polling';

/** Where a row is in its scroller's viewport: its top (px), and whether any of it shows */
const placeIn = async (scroller: Locator, row: Locator): Promise<{ top: number; shows: boolean }> =>
  scroller.evaluate(
    (element, rowElement) => {
      const box = element.getBoundingClientRect();
      const rect = (rowElement as HTMLElement).getBoundingClientRect();
      return {
        top: Math.round(rect.top - box.top),
        shows: rect.bottom > box.top && rect.top < box.bottom,
      };
    },
    await row.elementHandle(),
  );

test.describe('Sticky rows', () => {
  test('a hidden drag source keeps its own positioning throughout a scroll', async ({ page }) => {
    const demo = new DemoPage(page);
    await demo.goto({ api: 'simplified' });
    const row = demo.list1Container.locator('[data-draggable-id="list1-1"]');
    await row.evaluate((el) => Object.assign(el.style, { position: 'relative', left: '3px' }));
    await demo.startKeyboardDrag('list1', 1);
    await expect(demo.dragPreview).toBeVisible();
    await demo.list1VirtualScroll.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await expect(demo.list1Container.locator('[data-draggable-id="list1-49"]')).toBeVisible();
    const position = () => row.evaluate((el) => [el.style.position, el.style.left]);
    expect(await position()).toEqual(['relative', '3px']);
    await demo.list1VirtualScroll.evaluate((el) => (el.scrollTop = 0));
    await expect(demo.list1Container.locator('[data-draggable-id="list1-0"]')).toBeVisible();
    await demo.keyboardCancel();
    await expect(row).toBeVisible();
    expect(await position()).toEqual(['relative', '3px']);
  });

  test('a kept row recovers inline positioning and priorities without resetting other styles', async ({
    page,
  }) => {
    const demo = new DemoPage(page);
    await demo.goto({ sticky: 'list1-2' });
    const row = demo.list1Container.locator('[data-draggable-id="list1-2"]');
    await row.evaluate((el) => {
      Object.assign(el.style, { position: 'relative', left: '3px', right: 'auto' });
      el.style.setProperty('top', '1px', 'important');
    });
    await demo.list1VirtualScroll.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await expect(demo.list1Container.locator('[data-draggable-id="list1-49"]')).toBeVisible();
    await row.evaluate((el) => {
      el.style.opacity = '0.5';
      // A newer app binding must survive the return to normal flow.
      el.style.right = '6px';
    });
    await demo.list1VirtualScroll.evaluate((el) => (el.scrollTop = 0));
    await expect(demo.list1Container.locator('[data-draggable-id="list1-0"]')).toBeVisible();
    expect(
      await row.evaluate(({ style }) => [
        style.position,
        style.left,
        style.right,
        style.top,
        style.getPropertyPriority('top'),
        style.opacity,
      ]),
    ).toEqual(['relative', '3px', '6px', '1px', 'important', '0.5']);
  });

  // An app keeps a row rendered while it scrolls away: an open editor, a playing video
  test('a row kept rendered stays in its own slot while the list scrolls away from it', async ({
    page,
  }) => {
    const demo = new DemoPage(page);
    await demo.goto({ sticky: 'list1-2' });
    const scroller = demo.list1VirtualScroll;
    const sticky = demo.list1Container.locator('[data-draggable-id="list1-2"]');
    await sticky.evaluate((row) => (row.dataset['kept'] = 'true'));

    // Twice: a scroll range one row too long would show a row more at the end
    for (let i = 0; i < 2; i++) {
      await scroller.evaluate((element) => (element.scrollTop = element.scrollHeight));
      await expect(demo.list1Container.locator('[data-draggable-id="list1-49"]')).toBeVisible();
    }

    // The same element, out of view above, and the list no longer than its 50 rows of 50px
    await expect(sticky).toHaveAttribute('data-kept', 'true');
    await poll(async () => (await placeIn(scroller, sticky)).shows).toBe(false);
    expect(await scroller.evaluate((element) => element.scrollHeight)).toBe(2500);

    // Back in the rendered rows, in its slot
    await scroller.evaluate((element) => (element.scrollTop = 0));
    await poll(async () => (await placeIn(scroller, sticky)).top).toBe(100);
    await expect(sticky).toHaveAttribute('data-kept', 'true');
  });

  // Moved in the DOM, the row would lose the focus, and a phone would close its keyboard
  test('a field in a row kept rendered keeps the focus while the list scrolls away from it', async ({
    page,
  }) => {
    const demo = new DemoPage(page);
    await demo.goto({ sticky: 'list1-2' });
    const field = demo.list1Container.locator('[data-draggable-id="list1-2"] input.kept');
    await demo.list1Container.locator('[data-draggable-id="list1-2"]').evaluate((row) => {
      const input = row.appendChild(document.createElement('input'));
      input.className = 'kept';
      input.focus({ preventScroll: true });
    });
    await expect(field).toBeFocused();

    // In steps, so the row leaves while those below it stay rendered
    for (let index = 2; index <= 16; index += 2) {
      await demo.list1VirtualScroll.evaluate((el, top) => (el.scrollTop = top), index * 50);
      await expect(
        demo.list1Container.locator(`[data-draggable-id="list1-${index}"]`),
      ).toBeInViewport();
    }

    await expect(demo.list1Container.locator('[data-draggable-id="list1-3"]')).toHaveCount(0);
    await expect(field).toBeFocused();
  });
});
