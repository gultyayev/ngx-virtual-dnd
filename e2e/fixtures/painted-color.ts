import { Page } from '@playwright/test';

/**
 * The color the page shows at a point of the viewport, as `[red, green, blue]`, read from a
 * screenshot: what is painted there, whichever element is on top. (`elementFromPoint()` can't
 * tell: it skips inert elements and those without pointer events, such as the drag preview.)
 */
export async function paintedColor(page: Page, x: number, y: number): Promise<number[]> {
  const clip = { x: Math.round(x), y: Math.round(y), width: 1, height: 1 };
  const screenshot = await page.screenshot({ clip });
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No 2D canvas context');
    context.drawImage(image, 0, 0);
    return Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3));
  }, screenshot.toString('base64'));
}
