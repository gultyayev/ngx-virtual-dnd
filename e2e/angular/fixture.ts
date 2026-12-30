import { readFileSync } from 'node:fs';
import { test as base, expect, type Frame, type Page } from '@playwright/test';

// Transfer the Angular bundle once per worker. Every case gets a fresh document,
// injector, observers and event listeners without launching a new page.
export const test = base.extend<{ app: Frame }, { host: Page }>({
  host: [
    async ({ browser }, use) => {
      const host = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      // Use a non-opaque origin for module scripts in the child document.
      const url = 'http://127.0.0.1:4200/angular-fixtures';
      await host.route(url, (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><body style="margin:0"></body>',
        }),
      );
      await host.goto(url);
      await host.evaluate(
        (source) => {
          const bundle = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
          document.body.dataset['bundle'] = bundle;
        },
        readFileSync('dist/angular-fixtures/browser/main.js', 'utf8'),
      );
      await use(host);
      await host.close();
    },
    { scope: 'worker' },
  ],
  app: async ({ host }, use) => {
    const errors: Error[] = [];
    const onError = (error: Error): void => {
      errors.push(error);
    };
    host.on('pageerror', onError);
    try {
      await host.evaluate(async () => {
        const frame = document.createElement('iframe');
        frame.name = 'fixture';
        frame.style.cssText = 'display:block;border:0;width:100vw;height:100vh';
        frame.srcdoc = `<!doctype html><body><script type="module" src="${document.body.dataset['bundle']}"></script></body>`;
        const loaded = new Promise<void>((resolve) =>
          frame.addEventListener('load', () => resolve(), { once: true }),
        );
        document.body.appendChild(frame);
        await loaded;
      });
      const frame = host.frame({ name: 'fixture' })!;
      expect(errors).toEqual([]);
      expect(await frame.evaluate(() => !!window.vdnd)).toBe(true);
      await use(frame);
      expect(errors).toEqual([]);
    } finally {
      host.off('pageerror', onError);
      await host.evaluate(() => document.body.replaceChildren());
    }
  },
});
