import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Keep the server platform independent of the browser TestBed initialized by ng test.
export default defineConfig({
  resolve: {
    alias: { 'ngx-virtual-dnd': fileURLToPath(new URL('./dist/ngx-virtual-dnd', import.meta.url)) },
  },
  test: {
    globals: true,
    silent: 'passed-only',
    reporters: ['dot'],
    environment: 'node',
    include: [
      'projects/ngx-virtual-dnd/src/lib/{server-render-application,server-teardown,hydration}.spec.ts',
      'projects/ngx-virtual-dnd/migrations/**/*.spec.ts',
    ],
  },
});
