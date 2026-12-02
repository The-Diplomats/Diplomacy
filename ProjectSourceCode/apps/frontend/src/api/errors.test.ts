import { describe, expect, test } from 'vitest';

import { ApiError } from './client';
import { isRetryable, problemMessage, shouldRetryQuery } from './errors';

describe('problemMessage', () => {
  test("shows the server's detail, falling back to its title", () => {
    expect(problemMessage(new ApiError(409, { detail: 'This game is full.' }))).toBe(
      'This game is full.',
    );
    expect(problemMessage(new ApiError(404, { title: 'Not Found' }))).toBe('Not Found');
  });

  test('explains a bare 429 and a network failure', () => {
    expect(problemMessage(new ApiError(429))).toMatch(/Too many requests/);
    expect(problemMessage(new TypeError('Failed to fetch'))).toMatch(/Couldn't reach the server/);
  });
});

describe('isRetryable', () => {
  test('offers a retry for server, network and rate limit failures only', () => {
    expect(isRetryable(new ApiError(503))).toBe(true);
    expect(isRetryable(new TypeError('Failed to fetch'))).toBe(true);
    expect(isRetryable(new ApiError(429))).toBe(true);
    expect(isRetryable(new ApiError(404))).toBe(false);
  });
});

describe('shouldRetryQuery', () => {
  test("never retries a 4xx, including 429, since another try won't change it", () => {
    expect(shouldRetryQuery(0, new ApiError(429))).toBe(false);
    expect(shouldRetryQuery(0, new ApiError(404))).toBe(false);
  });

  test('retries server and network errors up to three times', () => {
    expect(shouldRetryQuery(0, new ApiError(503))).toBe(true);
    expect(shouldRetryQuery(2, new TypeError('Failed to fetch'))).toBe(true);
    expect(shouldRetryQuery(3, new ApiError(500))).toBe(false);
  });
});
