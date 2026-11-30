// Chat rules every sender goes through, players over HTTP and AI powers in the worker alike.

// Matches SendMessageRequest.text maxLength, counted in characters (code points) as the API counts
// them; normalising can lengthen text, so it is checked again.
export const MESSAGE_MAX_LENGTH = 2000;

export type MessageTextCheck =
  { readonly ok: true; readonly text: string } | { readonly ok: false; readonly problem: string };

// Control characters other than tab and line breaks: nothing a person types, and NUL can't be
// stored in Postgres text at all.
const CONTROL = /(?![\t\n\r])\p{Cc}/u;

// Unicode's own list of characters that render as nothing (zero-width spaces and joiners,
// direction marks, the combining grapheme joiner, variation selectors, tag characters, fillers).
const IGNORABLE = /\p{Default_Ignorable_Code_Point}/u;
const IGNORABLES = /\p{Default_Ignorable_Code_Point}/gu;
// Unicode's list of valid emoji sequences (UTS #51), which use some of those characters.
const EMOJI_SEQUENCE = /\p{RGI_Emoji}/gv;

/**
 * The form chat text is checked and stored in, following Unicode's guidance for user text (UTS
 * #39, TR36): NFKC folds look-alike forms such as full-width or styled letters into plain ones, and
 * characters that render as nothing are removed, so filters see what readers see. NFKC runs again
 * after the removal, since characters either side of a removed one can then combine. Idempotent.
 */
export function normalizeChatText(text: string): string {
  return dropIgnorable(text.normalize('NFKC')).normalize('NFKC');
}

/** The length the API's maxLength counts: characters, so an emoji is one, not two. */
export function characterCount(text: string): number {
  let count = 0;
  for (const _character of text) {
    count += 1;
  }
  return count;
}

/**
 * Normalises the text, trims it, and refuses what can't be sent: control characters, nothing
 * visible left, or more than the length limit once normalised.
 */
export function checkMessageText(raw: string): MessageTextCheck {
  if (CONTROL.test(raw)) {
    return { ok: false, problem: 'Message contains an invalid character.' };
  }
  const text = normalizeChatText(raw).trim();
  if (text.length === 0) {
    return { ok: false, problem: 'Message cannot be empty.' };
  }
  if (characterCount(text) > MESSAGE_MAX_LENGTH) {
    return { ok: false, problem: `Message can't be longer than ${MESSAGE_MAX_LENGTH} characters.` };
  }
  return { ok: true, text };
}

/**
 * Removes ignorable characters everywhere except inside a valid emoji sequence, which needs its
 * joiners, selectors and tags (family emoji, keycaps, flags like England's). Linear in the length.
 */
function dropIgnorable(text: string): string {
  if (!IGNORABLE.test(text)) {
    return text;
  }
  let kept = '';
  let from = 0;
  for (const emoji of text.matchAll(EMOJI_SEQUENCE)) {
    kept += text.slice(from, emoji.index).replace(IGNORABLES, '') + emoji[0];
    from = emoji.index + emoji[0].length;
  }
  return kept + text.slice(from).replace(IGNORABLES, '');
}
