/* Custom gdluxx artwork completion tracking, GPL-2.0. */
export const PIXIV_COMPLETED_KEY = 'gdluxx_custom_completed_pixiv';
export const PIXIV_VISITED_KEY = 'gdluxx_custom_mark_completed_pixiv_visited';
export const MAX_PIXIV_COMPLETIONS = 15000;

export function pixivPage(value: string | undefined): URL | undefined {
  if (!value) return;
  try {
    const url = new URL(value);
    if (['http:', 'https:'].includes(url.protocol) &&
        ['pixiv.net', 'www.pixiv.net'].includes(url.hostname) &&
        !url.username && !url.password) return url;
  } catch { /* Not a Pixiv page. */ }
}

export function pixivArtworkId(value: string): string | undefined {
  return pixivPage(value)?.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?artworks\/([1-9]\d{0,15})\/?$/i)?.[1];
}

export function validPixivIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.slice(0, MAX_PIXIV_COMPLETIONS)
    .filter((id): id is string => typeof id === 'string' && /^[1-9]\d{0,15}$/.test(id)))];
}

export function pixivArtworkUrl(id: string, source?: string): string {
  const locale = pixivPage(source)?.pathname.match(/^\/([a-z]{2}(?:-[a-z]{2})?)\//i)?.[1];
  return 'https://www.pixiv.net/' + (locale ? locale + '/' : '') + 'artworks/' + id;
}
