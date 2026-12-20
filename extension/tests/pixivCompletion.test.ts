/* Custom gdluxx artwork completion tracking, GPL-2.0. */
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { getMockBrowser, resetMockBrowser } from './support/mockBrowser';
import { storePixivCompletions } from '#src/background/pixivCompletion';
import { pixivArtworkId, validPixivIds } from '#src/shared/pixivCompletion';

describe('Pixiv completion history', () => {
  beforeEach(async () => { await resetMockBrowser(); });
  test('normalizes localized artwork URLs without allowing arbitrary websites', () => {
    expect(pixivArtworkId('https://www.pixiv.net/en/artworks/123?x=1')).toBe('123');
    expect(pixivArtworkId('https://pixiv.net/artworks/123')).toBe('123');
    expect(pixivArtworkId('https://pixiv.net.evil.test/en/artworks/123')).toBeUndefined();
    expect(validPixivIds(['123', '123', '0', 123, '4a'])).toEqual(['123']);
  });
  test('records green state without writing history unless explicitly opted in', async () => {
    const mock = getMockBrowser();
    const addUrl = vi.fn();
    Object.assign(mock, { history: { addUrl }, permissions: { contains: vi.fn().mockResolvedValue(true) } });
    await storePixivCompletions([{ id: '123', source: 'https://www.pixiv.net/en/users/1' }]);
    expect(addUrl).not.toHaveBeenCalled();
    expect((await mock.storage.local.get('gdluxx_custom_completed_pixiv')).gdluxx_custom_completed_pixiv).toEqual(['123']);
  });
  test('does not write history if host has not granted permission', async () => {
    const mock = getMockBrowser();
    const addUrl = vi.fn();
    Object.assign(mock, { history: { addUrl }, permissions: { contains: vi.fn().mockResolvedValue(false) } });
    await mock.storage.local.set({ gdluxx_custom_mark_completed_pixiv_visited: true });
    await storePixivCompletions([{ id: '456', source: 'https://www.pixiv.net/en/users/1' }]);
    expect(addUrl).not.toHaveBeenCalled();
  });
});
