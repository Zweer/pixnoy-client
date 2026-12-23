const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/** Decode the HTML entities Pixnoy emits (named and numeric). */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
    }
    if (entity.startsWith('#')) {
      return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

/**
 * Convert a caption fragment to plain text: `<br>` becomes a newline, tags are
 * removed, entities decoded, and every line trimmed (Pixnoy emits `<br> `).
 */
export function htmlToText(html: string): string {
  const withBreaks = html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '');
  return decodeEntities(withBreaks)
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .trim();
}

/** Parse "1,701", "225k", "1.2M" style counters into numbers. */
export function parseCount(text: string | undefined): number | undefined {
  if (!text) {
    return undefined;
  }
  const match = text
    .trim()
    .toLowerCase()
    .match(/^([\d.,]+)\s*([km])?$/);
  if (!match) {
    return undefined;
  }
  const suffix = match[2];
  const digits = suffix ? match[1].replace(',', '.') : match[1].replace(/[.,]/g, '');
  const value = Number.parseFloat(digits);
  if (Number.isNaN(value)) {
    return undefined;
  }
  const factor = suffix === 'k' ? 1_000 : suffix === 'm' ? 1_000_000 : 1;
  return Math.round(value * factor);
}
