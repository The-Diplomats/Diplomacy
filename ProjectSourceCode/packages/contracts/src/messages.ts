// Chat rules every sender goes through, players over HTTP and AI powers in the worker alike.

export type MessageTextCheck =
  { readonly ok: true; readonly text: string } | { readonly ok: false; readonly problem: string };

/** Trims the text and refuses what can't be sent: nothing left, or a NUL Postgres text can't store. */
export function checkMessageText(raw: string): MessageTextCheck {
  const text = raw.trim();
  if (text.length === 0) {
    return { ok: false, problem: 'Message cannot be empty.' };
  }
  if (text.includes('\u0000')) {
    return { ok: false, problem: 'Message contains an invalid character.' };
  }
  return { ok: true, text };
}
