import { expect, type Locator, type Page, test } from '@playwright/test';
import { DemoPage } from './fixtures/demo.page';
import { dispatchTouch, type TouchEventType } from './fixtures/touch';

interface TouchPoint {
  identifier: number;
  clientX: number;
  clientY: number;
}

/** Dispatch a touch event about `changed` while `touches` are down (several fingers). */
async function dispatchMultiTouch(
  locator: Locator,
  type: TouchEventType,
  touches: TouchPoint[],
  changed: TouchPoint[],
): Promise<void> {
  await locator.evaluate(
    (el, payload) => {
      const toTouch = (point: TouchPoint) => ({ ...point, target: el });
      const event = new Event(payload.type, { bubbles: true, cancelable: true });
      const touches = payload.touches.map(toTouch);
      Object.defineProperty(event, 'touches', { value: touches, configurable: true });
      Object.defineProperty(event, 'targetTouches', { value: touches, configurable: true });
      Object.defineProperty(event, 'changedTouches', {
        value: payload.changed.map(toTouch),
        configurable: true,
      });
      el.dispatchEvent(event);
    },
    { type, touches, changed },
  );
}

async function centerOf(locator: Locator): Promise<{ x: number; y: number }> {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (!box) throw new Error('Could not get the item bounding box');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test.describe('Touch (Mobile)', () => {
  let demoPage: DemoPage;

  test.beforeEach(({ page }) => {
    demoPage = new DemoPage(page);
  });

  test('should not preventDefault before drag delay expires (allows native scroll gesture)', async ({
    page,
  }) => {
    // Fake timers (time still flows) let the test jump past the delay instead of sleeping
    await page.clock.install();
    await demoPage.goto({ dragDelay: 500 });

    const firstItem = demoPage.list1Items.first();
    const start = await centerOf(firstItem);

    // Critical regression guard: with a delay configured, touchstart must NOT be prevented.
    // Preventing touchstart blocks native scroll on mobile.
    expect(await dispatchTouch(firstItem, 'touchstart', start.x, start.y)).toBe(false);

    // Move past threshold before delay is satisfied -> cancels drag attempt and must NOT prevent default.
    expect(await dispatchTouch(firstItem, 'touchmove', start.x, start.y - 120)).toBe(false);
    await dispatchTouch(firstItem, 'touchend', start.x, start.y - 120);

    // The cancelled attempt must have cleared its delay timer: past the delay, nothing arms.
    await page.clock.runFor(600);
    await expect(firstItem).not.toHaveClass(/vdnd-drag-pending/);
    await expect(demoPage.dragPreview).not.toBeVisible();
  });

  test('should start drag after holding for the default delay then preventDefault on touchmove', async () => {
    await demoPage.goto();

    const firstItem = demoPage.list1Items.first();
    const start = await centerOf(firstItem);

    expect(await dispatchTouch(firstItem, 'touchstart', start.x, start.y)).toBe(false);

    // Pending state should appear when the delay passes.
    await expect(firstItem).toHaveClass(/vdnd-drag-pending/);

    // Moving past the threshold after the delay should start drag and prevent native scrolling.
    expect(await dispatchTouch(firstItem, 'touchmove', start.x, start.y + 120)).toBe(true);

    await expect(firstItem).not.toHaveClass(/vdnd-drag-pending/);
    await expect(demoPage.dragPreview).toBeVisible();

    await dispatchTouch(firstItem, 'touchend', start.x, start.y + 120);
    await expect(demoPage.dragPreview).not.toBeVisible();
  });

  for (const [name, settings] of [
    ['an item', {}],
    ['a drag handle with a delay', { dragHandle: true, dragDelay: 200 }],
  ] as const) {
    test(`a tap on ${name} clicks it, and gives the item the focus`, async () => {
      await demoPage.goto(settings);
      const item = demoPage.list1Items.nth(1);
      const target = 'dragHandle' in settings ? item.getByTestId('demo-item-handle') : item;
      const clicked = await target.evaluateHandle((element) => {
        const clicks = { count: 0 };
        element.addEventListener('click', () => clicks.count++);
        return clicks;
      });

      await target.tap();

      await expect.poll(() => clicked.evaluate(({ count }) => count)).toBe(1);
      await expect(item).toBeFocused();
      await expect(demoPage.dragPreview).toBeHidden();
    });
  }

  test.describe('with a real finger', () => {
    // Scripted touch events never scroll. Only Chromium lets a test touch the screen.
    test.skip(({ browserName }) => browserName !== 'chromium');

    /** Put a finger on the center of `target`. Returns what moves it by a distance and lifts it. */
    async function touchScreen(page: Page, target: Locator) {
      const { x, y } = await centerOf(target);
      const session = await page.context().newCDPSession(page);
      const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: { y: number }[]) =>
        session.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: touchPoints.map((point) => ({ x, ...point })),
        });
      await send('touchStart', [{ y }]);
      return {
        move: async (distance: number) => {
          for (let step = 1; step <= 8; step++) {
            await send('touchMove', [{ y: y + (distance * step) / 8 }]);
          }
        },
        lift: () => send('touchEnd', []),
      };
    }

    test('a swipe on an item scrolls the list', async ({ page }) => {
      await demoPage.goto();

      const finger = await touchScreen(page, demoPage.list1Items.nth(4));
      await finger.move(-120);
      await finger.lift();

      await expect.poll(() => demoPage.getScrollTop('list1')).toBeGreaterThan(50);
      await expect(demoPage.dragPreview).toBeHidden();
    });

    test("holding an item keeps the browser's own long press from taking the touch", async ({
      page,
    }) => {
      await demoPage.goto();
      const label = demoPage.list1Items.nth(4).getByText('Item').first();
      const { x, y } = await centerOf(label);
      const menus = await page.evaluateHandle(() => {
        const cancelled: boolean[] = [];
        window.addEventListener('contextmenu', (event) => cancelled.push(event.defaultPrevented));
        return cancelled;
      });
      const session = await page.context().newCDPSession(page);

      // Chromium's long press comes after half a second
      await session.send('Input.synthesizeTapGesture', { x, y, duration: 900 });

      expect(await menus.jsonValue()).toEqual([true]);
      expect(await page.evaluate(() => getSelection()?.toString())).toBe('');
    });

    for (const { name, settings, target, ready } of [
      {
        name: 'an item that is held first',
        settings: {},
        target: (item: Locator) => item,
        ready: (item: Locator) => expect(item).toContainClass('vdnd-drag-pending'),
      },
      {
        name: 'a drag handle at once',
        settings: { dragHandle: true },
        target: (item: Locator) => item.getByTestId('demo-item-handle'),
        ready: () => undefined,
      },
    ]) {
      test(`a finger drags ${name}, and scrolls nothing`, async ({ page }) => {
        await demoPage.goto(settings);
        await demoPage.scrollList('list1', 200);
        const item = demoPage.list1Items.nth(6);

        const finger = await touchScreen(page, target(item));
        await ready(item);
        const scrollTop = await demoPage.getScrollTop('list1');
        await finger.move(-60);

        await expect(demoPage.dragPreview).toBeVisible();
        expect(await demoPage.getScrollTop('list1')).toBe(scrollTop);
        await finger.lift();
        await expect(demoPage.dragPreview).toBeHidden();
      });
    }
  });

  test('a disabled item shows no sign of being held', async ({ page }) => {
    // Fake timers (time still flows) let the test step past the delay instead of sleeping
    await page.clock.install();
    await demoPage.goto({ dragEnabled: false });
    const firstItem = demoPage.list1Items.first();
    const start = await centerOf(firstItem);

    await dispatchTouch(firstItem, 'touchstart', start.x, start.y);
    await page.clock.runFor(250);
    expect(await dispatchTouch(firstItem, 'touchmove', start.x, start.y + 120)).toBe(false);

    await expect(firstItem).not.toHaveClass(/vdnd-drag-pending/);
    await expect(demoPage.dragPreview).not.toBeVisible();
  });

  test('a second touch that lands before the drag starts does not replace it', async ({ page }) => {
    await demoPage.goto({ dragDelay: 0 });

    const firstId = await demoPage.getItemId('list1', 0);
    const thirdId = await demoPage.getItemId('list1', 2);
    const first = page.locator(`[data-draggable-id="${firstId}"]`);
    const third = page.locator(`[data-draggable-id="${thirdId}"]`);
    const firstStart = await centerOf(first);
    const thirdStart = await centerOf(third);

    // Two fingers down on different items, then one move past the threshold: the first item's
    // press starts the drag, and the third item's press must give up.
    await dispatchTouch(first, 'touchstart', firstStart.x, firstStart.y);
    await dispatchTouch(third, 'touchstart', thirdStart.x, thirdStart.y);
    await dispatchTouch(first, 'touchmove', firstStart.x, firstStart.y + 20);

    await expect(demoPage.dragPreview).toBeVisible();
    await expect(first).toContainClass('vdnd-draggable-dragging');
    await expect(third).not.toContainClass('vdnd-draggable-dragging');
    await expect(third).toBeVisible();

    await dispatchTouch(first, 'touchend', firstStart.x, firstStart.y);
    await expect(demoPage.dragPreview).not.toBeVisible();
    await expect(first).not.toContainClass('vdnd-draggable-dragging');
    await expect(third).not.toContainClass('vdnd-draggable-dragging');
    await expect(demoPage.host).toHaveAttribute('data-last-drag-end-cancelled', 'false');
  });

  test('a touch the system cancels mid-drag cancels the drag instead of dropping', async () => {
    await demoPage.goto({ dragDelay: 0 });

    const firstId = await demoPage.getItemId('list1', 0);
    const firstItem = demoPage.list1Items.first();
    const start = await centerOf(firstItem);
    const finger = { identifier: 4, clientX: start.x, clientY: start.y };
    const moved = { ...finger, clientY: start.y + 120 };

    await dispatchMultiTouch(firstItem, 'touchstart', [finger], [finger]);
    await dispatchMultiTouch(firstItem, 'touchmove', [moved], [moved]);
    await expect(demoPage.dragPreview).toBeVisible();

    // An incoming call or an OS gesture takes the touch: the finger was never lifted
    await dispatchMultiTouch(firstItem, 'touchcancel', [], [moved]);

    await expect(demoPage.dragPreview).not.toBeVisible();
    await expect(demoPage.host).toHaveAttribute('data-last-drag-end-cancelled', 'true');
    expect(await demoPage.getItemId('list1', 0)).toBe(firstId);
    await expect(demoPage.countBadge('list1')).toHaveText('50');
  });

  test('a touch drag follows the finger that started it, not another finger', async () => {
    await demoPage.goto({ dragDelay: 0 });

    const firstItem = demoPage.list1Items.first();
    const start = await centerOf(firstItem);
    const dragFinger = { identifier: 5, clientX: start.x, clientY: start.y };
    // A second finger resting elsewhere on the screen, listed first by the browser
    const otherFinger = { identifier: 2, clientX: start.x, clientY: start.y + 250 };

    await dispatchMultiTouch(firstItem, 'touchstart', [dragFinger], [dragFinger]);
    await dispatchMultiTouch(
      demoPage.page.locator('body'),
      'touchstart',
      [otherFinger, dragFinger],
      [otherFinger],
    );
    const moved = { ...dragFinger, clientY: start.y + 30 };
    await dispatchMultiTouch(firstItem, 'touchmove', [otherFinger, moved], [moved]);
    await expect(demoPage.dragPreview).toBeVisible();

    // The preview sits under the dragging finger, not the other one
    let previewTop = 0;
    await expect(async () => {
      const box = await demoPage.dragPreview.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.y).toBeLessThanOrEqual(moved.clientY);
      expect(box!.y + box!.height).toBeGreaterThanOrEqual(moved.clientY);
      previewTop = box!.y;
    }).toPass();

    // The other finger lifting does not drop the item: the drag goes on following its finger
    await dispatchMultiTouch(demoPage.page.locator('body'), 'touchend', [moved], [otherFinger]);
    const movedAgain = { ...moved, clientY: start.y + 60 };
    await dispatchMultiTouch(firstItem, 'touchmove', [movedAgain], [movedAgain]);
    await expect(async () => {
      const box = await demoPage.dragPreview.boundingBox();
      expect(box).not.toBeNull();
      // It moved down with the finger (30px), so the drag did not end at the other finger's lift
      expect(Math.abs(box!.y - previewTop - 30)).toBeLessThanOrEqual(2);
    }).toPass();

    await dispatchMultiTouch(firstItem, 'touchend', [], [movedAgain]);
    await expect(demoPage.dragPreview).not.toBeVisible();
    await expect(demoPage.host).toHaveAttribute('data-last-drag-end-cancelled', 'false');
  });

  test('should apply pending class when delay passes and clear it on touchend without drag', async () => {
    await demoPage.goto({ dragDelay: 200 });

    const firstItem = demoPage.list1Items.first();
    const start = await centerOf(firstItem);

    expect(await dispatchTouch(firstItem, 'touchstart', start.x, start.y)).toBe(false);
    await expect(firstItem).toHaveClass(/vdnd-drag-pending/);

    await dispatchTouch(firstItem, 'touchend', start.x, start.y);

    await expect(firstItem).not.toHaveClass(/vdnd-drag-pending/);
    await expect(demoPage.dragPreview).not.toBeVisible();
  });

  test('a touch drag marks the body as a touch drag and gets no grabbing cursor', async ({
    page,
  }) => {
    await demoPage.goto({ dragDelay: 0 });

    const firstItem = demoPage.list1Items.first();
    const start = await centerOf(firstItem);
    const body = page.locator('body');

    await dispatchTouch(firstItem, 'touchstart', start.x, start.y);
    await dispatchTouch(firstItem, 'touchmove', start.x, start.y + 30);
    await expect(demoPage.dragPreview).toBeVisible();

    // The documented body class is set for every drag; the touch class turns the cursor rule off
    await expect(body).toHaveClass(/(^|\s)vdnd-dragging(\s|$)/);
    await expect(body).toHaveClass(/(^|\s)vdnd-dragging-touch(\s|$)/);
    await expect(demoPage.list1Container).not.toHaveCSS('cursor', 'grabbing');
    await expect(demoPage.list2Items.first()).not.toHaveCSS('cursor', 'grabbing');

    await dispatchTouch(firstItem, 'touchend', start.x, start.y + 30);
    await expect(demoPage.dragPreview).not.toBeVisible();
    await expect(body).not.toHaveClass(/vdnd-dragging/);
  });
});
