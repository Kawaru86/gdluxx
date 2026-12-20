/* Custom gdluxx extension controls, GPL-2.0. */

/** Accept only absolute HTTP(S) URLs, not local files, scripts or credentials. */
export function normalizeDroppedUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value.trim())) return;
  try {
    const url = new URL(value.trim());
    if (url.username || url.password || !url.hostname) return;
    return url.href;
  } catch {
    return;
  }
}

/** The enclosing link wins over the browser's dragged thumbnail URL. */
export function chooseDroppedUrl(
  anchorUrl: string | undefined,
  uriList: string,
  plainText: string,
): string | undefined {
  const anchor = normalizeDroppedUrl(anchorUrl);
  if (anchor) return anchor;
  for (const line of uriList.split(/\r?\n/)) {
    const candidate = normalizeDroppedUrl(line);
    if (candidate) return candidate;
  }
  // Avoid interpreting a selection containing text or multiple URLs as a link.
  return /\s/.test(plainText.trim()) ? undefined : normalizeDroppedUrl(plainText);
}
