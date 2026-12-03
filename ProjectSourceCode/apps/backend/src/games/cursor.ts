const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Postgres's text form of a timestamptz, e.g. "2026-11-28 22:27:05.088123+00". Postgres accepts
// UTC offsets only up to 15 hours.
const TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2}) ([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,6})?[+-](0\d|1[0-5])(:[0-5]\d){0,2}$/;

// Where a row sits in a newest-first list. `createdAt` is Postgres's text form, which keeps the
// microseconds a JS Date would drop.
export interface ListPosition {
  readonly createdAt: string;
  readonly id: string;
}

export interface ListPage {
  readonly limit: number;
  // The last row of the previous page; omit for the first page.
  readonly after?: ListPosition;
}

export function encodeCursor(position: ListPosition): string {
  return Buffer.from(`${position.createdAt}|${position.id}`).toString('base64url');
}

// Null for anything that isn't a cursor this server issued, so it can be rejected before it reaches
// a query.
export function decodeCursor(cursor: string): ListPosition | null {
  const text = Buffer.from(cursor, 'base64url').toString('utf8');
  const separator = text.lastIndexOf('|');
  const createdAt = text.slice(0, separator);
  const id = text.slice(separator + 1);
  if (separator < 0 || !UUID.test(id) || !isRealTimestamp(createdAt)) {
    return null;
  }
  return { createdAt, id };
}

// The pattern alone would let a day like February 31 through, which Postgres rejects.
function isRealTimestamp(text: string): boolean {
  const match = TIMESTAMP.exec(text);
  const [year, month, day] = [match?.[1], match?.[2], match?.[3]].map(Number);
  if (!match || !year || !month || !day) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
