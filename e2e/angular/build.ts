import { execFileSync } from 'node:child_process';
import type { FullConfig } from '@playwright/test';

// The test host is separate from the demo and the published package. CI builds
// it once alongside the demo. Local runs compile the current sources once.
export default function buildFixtures(config: FullConfig): void {
  if (
    process.env['VDND_FIXTURES_BUILT'] === '1' ||
    config.projects.every((project) => project.name.endsWith('-mobile'))
  )
    return;
  execFileSync(
    process.execPath,
    ['node_modules/@angular/cli/bin/ng.js', 'build', 'dnd', '--configuration', 'fixtures'],
    { stdio: 'inherit' },
  );
}
