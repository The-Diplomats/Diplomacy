import { englishDataset, englishRecommendedTransformers, RegExpMatcher } from 'obscenity';

// Its own entry point, so the frontend doesn't bundle the word list with the rest of contracts.

// obscenity's English list covers profanity and slurs; its transformers catch l33t-speak and
// stretched words, and its whitelist keeps innocent phrases that contain a match.
const matcher = new RegExpMatcher({
  ...englishDataset.build(),
  ...englishRecommendedTransformers,
});

// Zero-width characters and the soft hyphen, which hide a word from the matcher without showing.
const INVISIBLE = new Set([0xad, 0x200b, 0x200c, 0x200d, 0x2060, 0xfeff]);

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/**
 * Masks profanity and slurs with asterisks. Each match is widened to the whole word around it, so
 * a partly masked slur can't still be read, while punctuation and neighbouring words stay. Used for
 * every chat message, public or DM, from players and AI powers alike. Linear in the text's length:
 * a match inside a word already masked is skipped, so no character is widened over twice.
 */
export function maskProfanity(raw: string): string {
  const text = Array.from(raw)
    .filter((character) => !INVISIBLE.has(character.codePointAt(0) ?? 0))
    .join('');
  const characters = text.split('');
  let maskedThrough = -1;
  for (const { startIndex, endIndex } of matcher.getAllMatches(text, true)) {
    if (endIndex <= maskedThrough) {
      continue;
    }
    let start = Math.max(startIndex, maskedThrough + 1);
    let end = endIndex;
    while (start > maskedThrough + 1 && LETTER_OR_DIGIT.test(text[start - 1] ?? '')) {
      start -= 1;
    }
    while (end < text.length - 1 && LETTER_OR_DIGIT.test(text[end + 1] ?? '')) {
      end += 1;
    }
    characters.fill('*', start, end + 1);
    maskedThrough = end;
  }
  return characters.join('');
}
