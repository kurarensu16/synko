import { MINUTE, RateLimiter } from '@convex-dev/rate-limiter';
import { SECURITY_LIMITS } from '@synko/shared';
import { components } from '../_generated/api';

export const rateLimiter = new RateLimiter(components.rateLimiter, {
  mcpRequests: {
    kind: 'token bucket',
    rate: SECURITY_LIMITS.MCP_RATE_LIMIT_PER_MINUTE,
    period: MINUTE,
    capacity: SECURITY_LIMITS.MCP_RATE_LIMIT_PER_MINUTE,
  },
  mcpTokenCreate: {
    kind: 'fixed window',
    rate: 10,
    period: 60 * MINUTE,
  },
});
