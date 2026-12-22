/* Custom gdluxx artwork completion tracking, GPL-2.0. */
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  buildPixivPostprocessorOverlay,
  preparePixivPostprocessorOverlay,
} from '../src/lib/server/jobs/pixivPostprocessorOverlay';

describe('Pixiv per-job postprocessor preservation', () => {
  const ugoira = { name: 'ugoira', whitelist: ['pixiv', 'danbooru'], extension: 'mp4' };
  const metadata = { name: 'metadata', mode: 'tags', whitelist: ['danbooru', 'sankaku'] };

  test('keeps every root postprocessor in order without mutating original config', () => {
    const config = {
      postprocessors: [ugoira, metadata],
      extractor: { pixiv: { 'refresh-token': 'private-value' } },
    };
    const original = JSON.stringify(config);
    expect(buildPixivPostprocessorOverlay(config)).toEqual({
      extractor: { postprocessors: [ugoira, metadata] },
    });
    expect(JSON.stringify(config)).toBe(original);
  });

  test('combines existing extractor-level processors before the inherited root processors', () => {
    const existing = { name: 'mtime' };
    expect(
      buildPixivPostprocessorOverlay({
        postprocessors: ugoira,
        extractor: { postprocessors: existing },
      }),
    ).toEqual({ extractor: { postprocessors: [existing, ugoira] } });
  });

  test.each([undefined, null, false, [], {}])(
    'does not add an overlay for empty root list %j',
    (root) => {
      expect(
        buildPixivPostprocessorOverlay({
          postprocessors: root,
          extractor: { postprocessors: [ugoira] },
        }),
      ).toBeUndefined();
    },
  );

  test('writes only the overlay privately, preserves source file bytes and cleans up', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'gdluxx-overlay-test-'));
    const source = path.join(directory, 'config.json');
    const original = JSON.stringify({
      postprocessors: [ugoira, metadata],
      extractor: { pixiv: { 'refresh-token': 'private-value' } },
    });
    try {
      await writeFile(source, original);
      const overlay = await preparePixivPostprocessorOverlay(source);
      expect(overlay).toBeDefined();
      try {
        expect(JSON.parse(await readFile(overlay!.path, 'utf8'))).toEqual({
          extractor: { postprocessors: [ugoira, metadata] },
        });
        expect(await readFile(source, 'utf8')).toBe(original);
        if (process.platform !== 'win32') {
          expect((await stat(overlay!.path)).mode & 0o777).toBe(0o600);
          expect((await stat(path.dirname(overlay!.path))).mode & 0o777).toBe(0o700);
        }
      } finally {
        await overlay!.cleanup();
      }
      await expect(stat(overlay!.path)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
