// HMAC-SHA256 helpers using Web Crypto (available in Convex actions and HTTP actions).
// Signed message format, both directions: `${timestamp}.${rawBody}`
// Headers: X-LendLoop-Timestamp (unix ms), X-LendLoop-Signature (hex)

const encoder = new TextEncoder();
export const MAX_SKEW_MS = 5 * 60 * 1000;

export async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function getSecret(): string {
  const secret = process.env.LENDLOOP_WEBHOOK_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("LENDLOOP_WEBHOOK_SECRET is missing or shorter than 32 characters.");
  }
  return secret;
}

export async function verifySignedRequest(
  timestamp: string | null,
  signature: string | null,
  rawBody: string,
  now = Date.now(),
): Promise<boolean> {
  if (!timestamp || !signature) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(now - ts) > MAX_SKEW_MS) return false;
  const expected = await hmacHex(getSecret(), `${timestamp}.${rawBody}`);
  return constantTimeEqual(expected, signature.toLowerCase());
}
