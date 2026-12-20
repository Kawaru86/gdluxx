/* Custom gdluxx extension controls, GPL-2.0. */
import { describe, expect, test } from 'vitest';
import { chooseDroppedUrl, normalizeDroppedUrl } from '../src/shared/droppedUrl';

describe('dropped links', () => {
  test('prefers the linked artwork over its thumbnail', () => {
    const artwork = 'https://www.pixiv.net/en/artworks/123456';
    const image = 'https://i.pximg.net/img-master/example.jpg';
    expect(chooseDroppedUrl(artwork, image, image)).toBe(artwork);
  });
  test('reads a URI list with comments and CRLF', () => {
    expect(chooseDroppedUrl(undefined, '# comment\r\nhttps://example.org/artist/1\r\n', ''))
      .toBe('https://example.org/artist/1');
  });
  test('accepts plain URL and refuses text selections', () => {
    expect(chooseDroppedUrl(undefined, '', 'https://example.org/art')).toBe('https://example.org/art');
    expect(chooseDroppedUrl(undefined, '', 'some text https://example.org/art')).toBeUndefined();
    expect(chooseDroppedUrl(undefined, '', 'https://a.example/ https://b.example/')).toBeUndefined();
  });
  test.each(['file:///C:/secret.txt', 'javascript:alert(1)', 'data:image/png;base64,x',
    'blob:https://example.org/x', 'https://user:pass@example.org/', '/relative', 'not a link'])(
      'rejects non-web or credential-bearing URL %s', (url) => {
        expect(normalizeDroppedUrl(url)).toBeUndefined();
        expect(chooseDroppedUrl(undefined, url, url)).toBeUndefined();
      },
    );
});
