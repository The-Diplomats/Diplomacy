export const UNIQUE_VIOLATION = '23505';
export const FOREIGN_KEY_VIOLATION = '23503';

/** The constraint a Postgres error with this SQLSTATE broke, searching the errors it wraps. */
export function violatedConstraint(error: unknown, sqlState: string): string | null {
  for (let current = error; typeof current === 'object' && current !== null;) {
    if ('code' in current && current.code === sqlState) {
      return 'constraint' in current && typeof current.constraint === 'string'
        ? current.constraint
        : null;
    }
    current = 'cause' in current ? current.cause : null;
  }
  return null;
}
