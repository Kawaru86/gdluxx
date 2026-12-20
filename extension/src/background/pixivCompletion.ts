/* Custom gdluxx artwork completion tracking, GPL-2.0. */
import {
  PIXIV_COMPLETED_KEY, PIXIV_VISITED_KEY, MAX_PIXIV_COMPLETIONS,
  pixivArtworkUrl, validPixivIds,
} from '#src/shared/pixivCompletion';

export interface PixivCompletion { id: string; source: string }

/** Called exclusively from jobTracker's serialized mutation queue. */
export async function storePixivCompletions(entries: PixivCompletion[]): Promise<void> {
  if (!entries.length) return;
  const stored = await browser.storage.local.get([PIXIV_COMPLETED_KEY, PIXIV_VISITED_KEY]);
  const existing = validPixivIds(stored[PIXIV_COMPLETED_KEY]);
  const requested = new Map<string, string>();
  for (const entry of entries) {
    if (validPixivIds([entry.id]).length) requested.set(entry.id, entry.source);
  }
  const ids = [...new Set([...requested.keys(), ...existing])].slice(0, MAX_PIXIV_COMPLETIONS);
  await browser.storage.local.set({ [PIXIV_COMPLETED_KEY]: ids });

  // Separate, explicit opt-in: the old preference covered dropped links only.
  if (stored[PIXIV_VISITED_KEY] !== true) return;
  try {
    if (!(await browser.permissions.contains({ permissions: ['history'] }))) return;
    // Limit simultaneous history writes for a large artist gallery.
    const requests = [...requested];
    for (let i = 0; i < requests.length; i += 25) {
      await Promise.all(requests.slice(i, i + 25).map(async ([id, source]) => {
        try {
          await browser.history.addUrl({ url: pixivArtworkUrl(id, source) });
        } catch (error) {
          console.warn('gdluxx: could not mark completed Pixiv artwork visited', error);
        }
      }));
    }
  } catch (error) {
    console.warn('gdluxx: artwork history permission check failed', error);
  }
}
