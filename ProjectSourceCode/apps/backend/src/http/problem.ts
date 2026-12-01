import type { ProblemDetails } from '@diplomacy/contracts';
import type { Response } from 'express';

const TITLES: Readonly<Record<number, string>> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  422: 'Unprocessable Entity',
  429: 'Too Many Requests',
};

export interface Failure {
  readonly status: 400 | 403 | 404 | 409;
  readonly detail: string;
}

/** Sends an RFC 7807 problem response. */
export function problem<Body>(
  res: Response<Body | ProblemDetails>,
  status: number,
  detail: string,
) {
  return res
    .status(status)
    .json({ type: 'about:blank', title: TITLES[status] ?? 'Error', status, detail });
}
