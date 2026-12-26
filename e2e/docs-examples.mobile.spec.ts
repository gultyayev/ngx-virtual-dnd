import { expect, test } from '@playwright/test';
import { ExamplesPage } from './fixtures/examples.page';

test.describe('Docs live examples (Mobile)', () => {
  test('move buttons: a tap selects a row, and taps on a button move it', async ({ page }) => {
    const examples = new ExamplesPage(page);
    await examples.goto('move-buttons');
    const status = page.getByRole('status');

    await examples.draggable('task-3').tap();
    await expect(status).toHaveText('Task 3 is number 3 of 300');

    await page.getByRole('button', { name: 'Down' }).tap();
    await expect(status).toHaveText('Task 3 is number 4 of 300');
    await page.getByRole('button', { name: 'Down' }).tap();
    await expect(status).toHaveText('Task 3 is number 5 of 300');
    expect((await examples.renderedIds('tasks')).slice(0, 5)).toEqual([
      'task-1',
      'task-2',
      'task-4',
      'task-5',
      'task-3',
    ]);
  });
});
