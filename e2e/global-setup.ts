import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// The embed tests run against the built site (dist-editor/). It is built here, once, before any worker starts:
// built from each worker, the builds ran at the same time and Vite's emptyOutDir removed files another worker was
// reading. As before, a dist-editor/ that is already there is used as it is.
export default function globalSetup() {
  const root = resolve(import.meta.dirname, '..');
  if (!existsSync(resolve(root, 'dist-editor', 'embed.js'))) execSync('npm run build:editor', { cwd: root, stdio: 'inherit' });
}
