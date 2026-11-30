// Chat rules every sender goes through, players over HTTP and AI powers in the worker alike.

// Matches SendMessageRequest.text maxLength; normalising can lengthen text, so it is checked again.
export const MESSAGE_MAX_LENGTH = 2000;

export type MessageTextCheck =
  { readonly ok: true; readonly text: string } | { readonly ok: false; readonly problem: string };

// Control characters other than tab and line breaks: nothing a person types, and NUL can't be
// stored in Postgres text at all.
const CONTROL = /(?![\t\n\r])\p{Cc}/u;

// Unicode format characters (category Cf): zero-width spaces, direction marks and overrides, the
// soft hyphen, tag characters. They show nothing but can hide or reorder words. The zero-width
// joiner is kept only where it joins emoji into one, as in family or profession emoji.
const FORMAT = /(?!\u200d)\p{Cf}/gu;
const STRAY_JOINER =
  /(?<![\p{Extended_Pictographic}\p{Emoji_Modifier}]\ufe0f?)\u200d|\u200d(?!\p{Extended_Pictographic})/gu;

/**
 * The form chat text is checked and stored in, following Unicode's guidance for user text (UTS
 * #39, TR36): NFKC folds look-alike forms such as full-width or styled letters into plain ones, and
 * format characters are removed, so filters see what readers see. Idempotent.
 */
export function normalizeChatText(text: string): string {
  return text.normalize('NFKC').replace(STRAY_JOINER, '').replace(FORMAT, '');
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
  if (text.length > MESSAGE_MAX_LENGTH) {
    return { ok: false, problem: `Message can't be longer than ${MESSAGE_MAX_LENGTH} characters.` };
  }
  return { ok: true, text };
}
