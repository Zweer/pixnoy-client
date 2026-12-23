import { describe, expect, it } from 'vitest';

import { decodeEntities, htmlToText, parseCount } from '../lib/html.js';

describe('htmlToText', () => {
  it('turns <br> into newlines, strips tags, trims lines', () => {
    const html = 'Hello<br> world <a href="/p/">@nasa</a> <br> #tag &amp; more &#039;x&#039;';

    expect(htmlToText(html)).toBe("Hello\nworld @nasa\n#tag & more 'x'");
  });
});

describe('decodeEntities', () => {
  it('decodes named, decimal and hex entities and keeps unknown ones', () => {
    expect(decodeEntities('&lt;&gt;&quot;&apos;&nbsp;&#x41;&#66;&unknown;')).toBe(
      '<>"\' AB&unknown;',
    );
  });
});

describe('parseCount', () => {
  it.each([
    ['1,701', 1701],
    ['225k', 225_000],
    ['1.2M', 1_200_000],
    ['0', 0],
  ])('parses %s', (text, expected) => {
    expect(parseCount(text)).toBe(expected);
  });

  it('returns undefined for missing or malformed counters', () => {
    expect(parseCount(undefined)).toBeUndefined();
    expect(parseCount('n/a')).toBeUndefined();
  });
});
