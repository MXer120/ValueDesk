/**
 * One bundle for previews and renders. The public folder (fonts, stills) is copied in as usual, but the
 * takes are far too big to copy: a junction in the bundle points at them.
 */
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(HERE, '..');
export const DEPS = join(homedir(), 'vd-video-deps');
const require = createRequire(join(ROOT, 'package.json'));
const { bundle } = require('@remotion/bundler');

export async function makeBundle() {
  const serveUrl = await bundle({ entryPoint: join(ROOT, 'src', 'index.ts'), publicDir: join(DEPS, 'public') });
  const r = spawnSync('cmd', ['/c', 'mklink', '/J', join(serveUrl, 'public', 'footage'), join(DEPS, 'takes')], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`junction: ${r.stdout} ${r.stderr}`);
  return serveUrl;
}
