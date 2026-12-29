# Contributing

Requires npm 12 (the version pinned in `packageManager`): `npm install -g npm@12`.

```bash
npm ci
npx playwright install chromium firefox webkit
npm start              # Demo app (localhost:4200)
npm run build:lib      # Build the library (required after library edits)
npm run docs:dev       # Docs site (localhost:3000); live examples load from the demo on :4200
npm test               # Build the library and run all Vitest tests
npm run e2e            # E2E tests
npm run site:build     # Full GitHub Pages build: docs at /, demo at /demo/
```

Angular CLI runs the library and demo specs in headless Chromium with Vitest and Playwright.
For a focused run, use `npm run test:lib -- --include='**/keyboard-drag.session.spec.ts'`.
Use `npx ng test ngx-virtual-dnd --watch --no-headless` to debug in a visible browser.
After building the library, `npm run test:demo` runs the demo specs and `npm run test:ssr`
runs the server, hydration and migration specs in Node. The hydration client uses jsdom.

Commits follow [Conventional Commits](https://www.conventionalcommits.org/) (`type(scope): description`); a commit-msg hook checks them.
