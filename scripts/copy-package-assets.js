import { copyFileSync } from 'node:fs';

// Each clean build must contain the files we publish.
for (const file of ['README.md', 'LICENSE']) {
  copyFileSync(file, `dist/ngx-virtual-dnd/${file}`);
}
