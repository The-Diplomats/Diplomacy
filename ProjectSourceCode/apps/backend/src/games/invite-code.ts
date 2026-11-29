import { randomInt } from 'node:crypto';

// No 0/O, 1/I/L or U, so codes read aloud or typed by hand don't get mixed up.
const ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
const LENGTH = 8;

export function generateInviteCode(): string {
  return Array.from({ length: LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
}

// Lets players type the code in any case and with stray spaces.
export function normalizeInviteCode(code: string): string {
  return code.replace(/\s+/g, '').toUpperCase();
}
