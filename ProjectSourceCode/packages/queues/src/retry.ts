// The backoff type both job queues use; workers register retryByErrorMs for it.
export const RETRY_BY_ERROR = 'by-error';
const FIRST_RETRY_MS = 5_000;
const MAX_RETRY_MS = 5 * 60_000;
// Each delay is drawn from its last 20%, so jobs that failed together don't all retry together.
const RETRY_JITTER = 0.2;
// Attempts allowed for an error a retry won't fix, before the job fails and is logged.
export const PERMANENT_ERROR_ATTEMPTS = 5;

// Errors that mean a service is briefly unavailable rather than that the job is wrong. Retrying
// them costs little: the attempt fails before it does real work.
const TRANSIENT_NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EPIPE',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
]);

// SQLSTATEs: connection exceptions (08), serialization failure and deadlock (40001, 40P01),
// insufficient resources such as too many connections (53), and server shutdown or startup
// (57P01-57P03).
const TRANSIENT_SQLSTATE = /^(08|53)|^40001$|^40P01$|^57P0[123]$/;

// node-postgres, pg-pool and ioredis report a lost connection without a code.
const TRANSIENT_MESSAGES = [
  'Connection terminated',
  'timeout exceeded when trying to connect',
  'Connection is closed.',
];

/**
 * BullMQ backoff given how many attempts have failed and the last error. A transient error
 * (database or Redis unreachable, deadlock) is retried indefinitely: the attempt fails before
 * doing work, so it costs almost nothing, and the job finishes once the service is back. Any
 * other error is a bug or bad data that retrying won't fix and every attempt would wake the
 * database for, so after PERMANENT_ERROR_ATTEMPTS it returns -1 and BullMQ fails the job. Delays
 * run 5 s, doubling, capped at 5 minutes, with jitter.
 */
export function retryByErrorMs(attemptsMade: number, _type?: string, err?: Error): number {
  if (!isTransientError(err) && attemptsMade >= PERMANENT_ERROR_ATTEMPTS) {
    return -1;
  }
  const delay = Math.min(FIRST_RETRY_MS * 2 ** Math.max(0, attemptsMade - 1), MAX_RETRY_MS);
  return Math.round(delay * (1 - RETRY_JITTER * Math.random()));
}

/**
 * Whether `err`, or any error in its `cause` chain (drizzle wraps driver errors), is one a later
 * attempt can succeed past without a code change.
 */
export function isTransientError(err: unknown): boolean {
  for (let current = err, depth = 0; current && depth < 5; depth += 1) {
    if (isTransientOne(current)) {
      return true;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

function isTransientOne(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) {
    return false;
  }
  const { code, name, message } = err as { code?: unknown; name?: unknown; message?: unknown };
  if (
    typeof code === 'string' &&
    (TRANSIENT_NETWORK_CODES.has(code) || TRANSIENT_SQLSTATE.test(code))
  ) {
    return true;
  }
  if (name === 'MaxRetriesPerRequestError') {
    return true;
  }
  return (
    typeof message === 'string' && TRANSIENT_MESSAGES.some((prefix) => message.startsWith(prefix))
  );
}
