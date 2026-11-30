import {
  createSimpleTransformer,
  englishDataset,
  englishRecommendedBlacklistMatcherTransformers,
  englishRecommendedWhitelistMatcherTransformers,
  RegExpMatcher,
} from 'obscenity';

import { normalizeChatText } from './messages.js';

// Its own entry point, so the frontend doesn't bundle the word list with the rest of contracts.

// obscenity's English list covers profanity and slurs; its transformers catch l33t-speak and
// stretched words, and its whitelist keeps innocent phrases that contain a match.
const matcher = new RegExpMatcher({
  ...englishDataset.build(),
  blacklistMatcherTransformers: [baseLetters(), ...englishRecommendedBlacklistMatcherTransformers],
  whitelistMatcherTransformers: [baseLetters(), ...englishRecommendedWhitelistMatcherTransformers],
});

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/**
 * Masks profanity and slurs with asterisks. Each match is widened to the whole word around it, so
 * a partly masked slur can't still be read, while punctuation and neighbouring words stay. Used for
 * every chat message, public or DM, from players and AI powers alike. Linear in the text's length:
 * a match inside a word already masked is skipped, so no character is widened over twice.
 */
export function maskProfanity(raw: string): string {
  const text = normalizeChatText(raw);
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

const COMBINING_MARK = /^\p{M}$/u;

/**
 * Matches letters by their base form: an accented letter counts as the plain one, and combining
 * marks stacked on a letter are skipped, so "f\u00fack" or a word buried in marks is still caught.
 * Used for the whitelist too, so an accented innocent word ("Mont\u00e9n\u00e9gro") is still let
 * through. Only for matching; the stored text keeps its accents.
 */
function baseLetters() {
  return createSimpleTransformer((code) => {
    const character = String.fromCodePoint(code);
    if (COMBINING_MARK.test(character)) {
      return undefined;
    }
    return character.normalize('NFD').codePointAt(0);
  });
}
