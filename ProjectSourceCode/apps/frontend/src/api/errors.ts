import { ApiError } from './client';

const MAX_QUERY_RETRIES = 3;

export function problemMessage(error: unknown): string {
  if (!(error instanceof ApiError)) {
    return "Couldn't reach the server. Check your connection and try again.";
  }
  if (error.detail || error.title) {
    return error.detail || error.title || '';
  }
  if (error.status === 429) {
    return 'Too many requests. Wait a moment and try again.';
  }
  return 'Something went wrong. Please try again.';
}

// Unlike shouldRetryQuery, a 429 counts: the player has waited by the time they press retry.
export function isRetryable(error: unknown): boolean {
  return !(error instanceof ApiError) || error.status >= 500 || error.status === 429;
}

// A 4xx won't change on retry, and retrying a 429 only digs the rate limit deeper.
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status < 500) {
    return false;
  }
  return failureCount < MAX_QUERY_RETRIES;
}
