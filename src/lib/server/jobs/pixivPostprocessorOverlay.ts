/* Custom gdluxx artwork completion tracking, GPL-2.0. */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { assertConfigObjectAllowed, parseConfigText } from '$lib/server/validation/exec-policy';

type Config = Record<string, unknown>;

function asConfig(value: unknown): Config {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Config) : {};
}

function postprocessors(value: unknown): unknown[] {
  if (!value || (typeof value === 'object' && !Object.keys(value).length)) return [];
  return Array.isArray(value) ? value : [value];
}

/**
 * gallery-dl's --Print replaces the root postprocessors setting. Move the
 * configured root processors into the extractor-level list for this job only.
 * gallery-dl accumulates extractor/category/CLI lists, so retain their order.
 * The real config and all non-postprocessor settings remain untouched.
 */
export function buildPixivPostprocessorOverlay(config: unknown): Config | undefined {
  const root = asConfig(config);
  const inherited = postprocessors(root.postprocessors);
  if (!inherited.length) return;
  const extractor = asConfig(root.extractor);
  return {
    extractor: { postprocessors: [...postprocessors(extractor.postprocessors), ...inherited] },
  };
}

export interface PixivPostprocessorOverlay {
  path: string;
  cleanup: () => Promise<void>;
}

export async function preparePixivPostprocessorOverlay(
  configPath: string,
): Promise<PixivPostprocessorOverlay | undefined> {
  let content: string;
  try {
    content = await readFile(configPath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }

  // Check the exact snapshot used to construct this extra config rather than
  // copying unvalidated settings following a concurrent configuration edit.
  const config = parseConfigText(content);
  assertConfigObjectAllowed(config);
  const overlay = buildPixivPostprocessorOverlay(config);
  if (!overlay) return;
  assertConfigObjectAllowed(overlay);

  // Only postprocessor settings are copied, never the full configuration.
  // A private directory and file keep custom settings out of process arguments.
  const directory = await mkdtemp(path.join(tmpdir(), 'gdluxx-pixiv-'));
  const overlayPath = path.join(directory, 'config.json');
  const cleanup = () => rm(directory, { recursive: true, force: true });
  try {
    await writeFile(overlayPath, JSON.stringify(overlay), { mode: 0o600, flag: 'wx' });
  } catch (error) {
    await cleanup();
    throw error;
  }
  return { path: overlayPath, cleanup };
}
