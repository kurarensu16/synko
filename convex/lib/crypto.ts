import { SECURITY_LIMITS } from '@synko/shared';

const encoder = new TextEncoder();

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i]!.toString(16).padStart(2, '0');
  }
  return out;
}

/**
 * Generates a high-entropy MCP Bearer token (192 bits CSPRNG) using V8 Web Crypto.
 * Raw token is returned once to the user; only `tokenHash` is persisted.
 */
export async function generateMcpToken(): Promise<{
  rawToken: string;
  tokenPrefix: string;
  tokenHash: string;
}> {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const rawToken = `${SECURITY_LIMITS.MCP_TOKEN_PREFIX_STRING}${bytesToHex(bytes)}`;
  const tokenPrefix = rawToken.slice(0, SECURITY_LIMITS.MCP_TOKEN_DISPLAY_PREFIX_LENGTH);
  const tokenHash = await sha256Hex(rawToken);
  return { rawToken, tokenPrefix, tokenHash };
}

/**
 * Generates a high-entropy single-use workspace invite token (192 bits CSPRNG).
 * Only `tokenHash` is persisted in `organizationInvites`.
 */
export async function generateInviteToken(): Promise<{
  rawToken: string;
  tokenPrefix: string;
  tokenHash: string;
}> {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const rawToken = `sy_inv_${bytesToHex(bytes)}`;
  const tokenPrefix = rawToken.slice(0, 14);
  const tokenHash = await sha256Hex(rawToken);
  return { rawToken, tokenPrefix, tokenHash };
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(input));
  return bytesToHex(new Uint8Array(digest));
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return bytesToHex(new Uint8Array(signature));
}

/**
 * Constant-time string comparison to prevent timing attacks on HMAC signatures and token hashes.
 */
export function timingSafeEqualString(a: string, b: string): boolean {
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i++) {
    const ab = i < aBytes.length ? aBytes[i]! : 0;
    const bb = i < bBytes.length ? bBytes[i]! : 0;
    diff |= ab ^ bb;
  }
  return diff === 0;
}

export async function verifyGithubWebhookSignature(
  secret: string,
  rawBody: string,
  signatureHeader: string,
): Promise<boolean> {
  if (!signatureHeader.startsWith('sha256=')) return false;
  const expected = `sha256=${await hmacSha256Hex(secret, rawBody)}`;
  return timingSafeEqualString(expected, signatureHeader);
}

export interface SignedOAuthStatePayload {
  organizationId: string;
  userId: string;
  profileId: string;
  nonce: string;
  exp: number;
}

function toBase64Url(str: string): string {
  const bytes = encoder.encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export async function signStateToken(
  secret: string,
  payload: Omit<SignedOAuthStatePayload, 'nonce' | 'exp'>,
  ttlMs = 10 * 60 * 1000,
): Promise<string> {
  const nonceBytes = new Uint8Array(12);
  crypto.getRandomValues(nonceBytes);
  const fullPayload: SignedOAuthStatePayload = {
    ...payload,
    nonce: bytesToHex(nonceBytes),
    exp: Date.now() + ttlMs,
  };
  const encoded = toBase64Url(JSON.stringify(fullPayload));
  const sig = await hmacSha256Hex(secret, encoded);
  return `${encoded}.${sig}`;
}

export async function verifyStateToken(
  secret: string,
  token: string,
  nowMs = Date.now(),
): Promise<SignedOAuthStatePayload | null> {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;
  const expectedSig = await hmacSha256Hex(secret, encoded);
  if (!timingSafeEqualString(expectedSig, providedSig)) return null;
  try {
    const parsed = JSON.parse(fromBase64Url(encoded)) as Partial<SignedOAuthStatePayload>;
    if (
      typeof parsed.organizationId !== 'string' ||
      typeof parsed.userId !== 'string' ||
      typeof parsed.profileId !== 'string' ||
      typeof parsed.nonce !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (parsed.exp <= nowMs) return null;
    return parsed as SignedOAuthStatePayload;
  } catch {
    return null;
  }
}
