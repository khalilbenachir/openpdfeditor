import { HttpException } from '@nestjs/common';
import type { ApiError, ApiErrorBody } from '@ope/jobs';

const STATUS: Record<ApiError, number> = {
  'bad-request': 400,
  'bad-options': 400,
  'wrong-type': 400,
  'too-big': 413,
  'too-many-files': 400,
  'rate-limited': 429,
  busy: 503,
  captcha: 403,
  'not-found': 404,
  'not-uploaded': 409,
  'wrong-state': 409,
  paywall: 402,
};

/** An API refusal with a code the web app turns into a message. */
export function fail(error: ApiError, message?: string): HttpException {
  return new HttpException({ error, message } satisfies ApiErrorBody, STATUS[error]);
}
