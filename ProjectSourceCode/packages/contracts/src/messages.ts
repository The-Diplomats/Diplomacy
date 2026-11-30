// Chat rules every sender goes through, players over HTTP and AI powers in the worker alike.

export type MessageTextCheck =
  { readonly ok: true; readonly text: string } | { readonly ok: false; readonly problem: string };

// Zero-width characters and the soft hyphen: they show nothing, and can hide a word from a filter.
const INVISIBLE = new Set([0xad, 0x200b, 0x200c, 0x200d, 0x2060, 0xfeff]);

/** Removes characters that show nothing, so what is checked and stored is what players see. */
export function stripInvisible(text: string): string {
  return Array.from(text)
    .filter((character) => !INVISIBLE.has(character.codePointAt(0) ?? 0))
    .join('');
}

/**
 * Strips invisible characters, trims, and refuses what can't be sent: nothing left, or a NUL
 * Postgres text can't store.
 */
export function checkMessageText(raw: string): MessageTextCheck {
  const text = stripInvisible(raw).trim();
  if (text.length === 0) {
    return { ok: false, problem: 'Message cannot be empty.' };
  }
  if (text.includes('\u0000')) {
    return { ok: false, problem: 'Message contains an invalid character.' };
  }
  return { ok: true, text };
}
