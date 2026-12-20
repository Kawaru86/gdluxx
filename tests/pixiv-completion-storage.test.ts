/* Custom gdluxx artwork completion tracking, GPL-2.0. */
import { describe, expect, test, vi } from 'vitest';

const { db } = await vi.hoisted(async () => {
  const { default: Database } = await import('better-sqlite3');
  const { readFileSync } = await import('node:fs');
  const database = new Database(':memory:');
  database.exec(readFileSync(new URL('../src/lib/server/schema.sql', import.meta.url), 'utf8'));
  return { db: database };
});
vi.mock('$lib/server/database', () => ({ openDatabase: () => db, getSharedDatabase: () => db }));
vi.mock('$lib/server/logger', () => ({
  serverLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
const { recordCompletedPixivArtworks, readJobsByIds, deleteJob } =
  await import('$lib/server/jobs/jobsManager');

describe('completed Pixiv artwork persistence', () => {
  test('persists unique IDs during running jobs, exposes them only when requested, and cascades deletion', async () => {
    db.prepare("INSERT INTO jobs (id, url, status, startTime, createdAt, updatedAt) VALUES (?, ?, 'running', 1, 1, 1)")
      .run('pixiv-job', 'https://www.pixiv.net/en/users/123');
    recordCompletedPixivArtworks('pixiv-job', ['153494124', '153494125', '153494124']);
    recordCompletedPixivArtworks('missing-job', ['999']);
    expect(readJobsByIds(['pixiv-job'])[0].completedPixivArtworkIds).toBeUndefined();
    expect(readJobsByIds(['pixiv-job'], true)[0].completedPixivArtworkIds).toEqual(['153494124', '153494125']);
    db.prepare("UPDATE jobs SET status='error' WHERE id=?").run('pixiv-job');
    expect(readJobsByIds(['pixiv-job'], true)[0].completedPixivArtworkIds).toHaveLength(2);
    await deleteJob('pixiv-job');
    expect(db.prepare('SELECT * FROM custom_completed_pixiv_artworks').all()).toEqual([]);
  });
});
