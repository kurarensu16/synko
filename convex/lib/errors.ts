import { ConvexError, type Value } from 'convex/values';
import type { ErrorCode } from '@synko/shared';

export type ConvexAppErrorPayload = {
  code: ErrorCode;
  message: string;
  details?: Record<string, Value>;
};

export function appError(
  code: ErrorCode,
  message: string,
  details?: Record<string, Value>,
): ConvexError<ConvexAppErrorPayload> {
  return new ConvexError<ConvexAppErrorPayload>({
    code,
    message,
    ...(details ? { details } : {}),
  });
}

export function isAppError(err: unknown): err is ConvexError<ConvexAppErrorPayload> {
  if (!(err instanceof ConvexError)) return false;
  const data = err.data as Partial<ConvexAppErrorPayload> | null | undefined;
  return Boolean(data && typeof data.code === 'string' && typeof data.message === 'string');
}
