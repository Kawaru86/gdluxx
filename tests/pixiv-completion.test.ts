/* Custom gdluxx artwork completion tracking, GPL-2.0. */
import { describe, expect, test } from 'vitest';
import { isPixivPage, PixivCompletionTracker } from '../src/lib/server/jobs/pixivCompletion';
const line = (id: string, index: number, count: number, type = 'illust') =>
  `GDLUXX_PIXIV_DONE_job|pixiv|${id}|${index}|${count}|${type}\r\n`;

describe('Pixiv completion tracking', () => {
  test('reports only all unique pages of an artwork, even across chunks', () => {
    const tracker = new PixivCompletionTracker('job');
    const first = line('153494124', 0, 3);
    expect(tracker.accept(first.slice(0, 15))).toEqual([]);
    expect(tracker.accept(first.slice(15) + first + line('153494124', 2, 3))).toEqual([]);
    expect(tracker.accept(line('153494124', 1, 3))).toEqual(['153494124']);
    expect(tracker.accept(first)).toEqual([]);
  });
  test('does not treat skips, logs, malformed records, partial works or animation as completed', () => {
    const tracker = new PixivCompletionTracker('job');
    expect(tracker.accept('# file.jpg\r\n' + line('11', 0, 2))).toEqual([]);
    expect(tracker.accept(line('12', 0, 1, 'ugoira'))).toEqual([]);
    expect(tracker.accept(line('13', 1, 1))).toEqual([]);
    expect(tracker.accept(line('11', 1, 3))).toEqual([]);
    expect(tracker.accept(line('11', 1, 2))).toEqual([]);
    expect(tracker.accept('untrusted log ' + line('14', 0, 1))).toEqual([]);
    expect(tracker.accept(line('15', 0, 1))).toEqual(['15']);
  });
  test('restricts instrumentation to Pixiv and uses the downloading form of Print', () => {
    expect(isPixivPage('https://www.pixiv.net/en/users/123')).toBe(true);
    expect(isPixivPage('https://pixiv.net.evil.test/en/users/123')).toBe(false);
    expect(new PixivCompletionTracker('job').args[0]).toBe('--Print');
  });
});
